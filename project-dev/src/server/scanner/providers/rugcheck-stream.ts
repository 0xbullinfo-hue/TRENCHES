export const MAX_RUGCHECK_STREAM_BYTES = 6 * 1024 * 1024; // 6 MB hard streaming read cap
export const MAX_RUGCHECK_RETAINED_BYTES = 512 * 1024; // 512 KB hard retained-memory cap
export const MAX_RUGCHECK_MARKET_PUBKEYS = 5_000;
export const MAX_RUGCHECK_COMPACT_MARKETS = 15;
const MAX_MARKET_ELEMENT_BYTES = 64 * 1024;
const MAX_KNOWN_ACCOUNT_ENTRY_BYTES = 4 * 1024;
const MAX_KNOWN_ACCOUNTS_BUFFER_BYTES = 64 * 1024;
const MAX_TOP_HOLDERS_BYTES = 192 * 1024;
const MAX_RETAINED_KEY_BYTES = 64 * 1024;
const MAX_NESTED_JSON_DEPTH = 64;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const RETAINED_DIRECT_KEYS = new Set<string>([
  'mint',
  'tokenProgram',
  'creator',
  'token',
  'token_extensions',
  'topHolders',
  'freezeAuthority',
  'mintAuthority',
  'risks',
  'score',
  'score_normalised',
  'lockers',
  'totalMarketLiquidity',
  'totalHolders',
  'transferFee',
  'insiderNetworks',
  'launchpad',
  'deployPlatform',
]);

export type RugCheckStreamResult =
  | {
      ok: true;
      data: Record<string, unknown>;
      marketPubkeys: Set<string>;
      streamedBytes: number;
      retainedBytes: number;
      streamed: boolean;
    }
  | {
      ok: false;
      reason: 'oversized' | 'timeout' | 'malformed' | 'read_error';
      maxBytes?: number;
    };

function parseFiniteNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parsePosNum(v: unknown): number | null {
  const n = parseFiniteNum(v);
  return n !== null && n > 0 ? n : null;
}

function parseNonNegNum(v: unknown): number | null {
  const n = parseFiniteNum(v);
  return n !== null && n >= 0 ? n : null;
}

function computeMarketLiquidityUsd(market: Record<string, unknown>): number | null {
  const lp =
    market.lp && typeof market.lp === 'object' && !Array.isArray(market.lp)
      ? (market.lp as Record<string, unknown>)
      : null;

  const direct =
    parsePosNum(market.totalLiquidity) ??
    parsePosNum(market.liquidity) ??
    (lp ? parsePosNum(lp.usd) : null);
  if (direct !== null) return direct;

  if (lp) {
    const q = parseNonNegNum(lp.quoteUSD);
    const b = parseNonNegNum(lp.baseUSD);
    if (q !== null && b !== null && q + b > 0) return q + b;
    if (q !== null && q > 0) return q;
  }
  return null;
}

function compactMarketEntry(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof raw.pubkey === 'string' && raw.pubkey.trim()) out.pubkey = raw.pubkey.trim();
  if (typeof raw.marketType === 'string' && raw.marketType.trim()) out.marketType = raw.marketType.trim();
  if (raw.liquidity !== undefined) out.liquidity = raw.liquidity;
  if (raw.totalLiquidity !== undefined) out.totalLiquidity = raw.totalLiquidity;

  if (raw.lp && typeof raw.lp === 'object' && !Array.isArray(raw.lp)) {
    const lpRaw = raw.lp as Record<string, unknown>;
    const lpOut: Record<string, unknown> = {};
    for (const k of ['lpLockedPct', 'lpBurnedPct', 'usd', 'quoteUSD', 'baseUSD'] as const) {
      if (lpRaw[k] !== undefined) lpOut[k] = lpRaw[k];
    }
    if (Object.keys(lpOut).length > 0) out.lp = lpOut;
  }

  return out;
}

function collectHolderAddresses(topHolders: unknown): Set<string> {
  const addrs = new Set<string>();
  if (!Array.isArray(topHolders)) return addrs;
  for (const h of topHolders) {
    if (!h || typeof h !== 'object' || Array.isArray(h)) continue;
    const rec = h as Record<string, unknown>;
    if (typeof rec.owner === 'string' && rec.owner.trim()) addrs.add(rec.owner.trim());
    if (typeof rec.address === 'string' && rec.address.trim()) addrs.add(rec.address.trim());
  }
  return addrs;
}

function compactKnownAccountEntry(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const rec = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof rec.type === 'string' && rec.type.trim()) out.type = rec.type.trim();
  if (typeof rec.name === 'string' && rec.name.trim()) out.name = rec.name.trim();
  return Object.keys(out).length > 0 ? out : null;
}

interface MarketCandidate {
  compact: Record<string, unknown>;
  liq: number | null;
}

class RugCheckJsonStreamParser {
  private readonly primaryPair: string | null;
  private readonly data: Record<string, unknown> = {};
  private readonly marketPubkeys = new Set<string>();
  private readonly topMarkets: MarketCandidate[] = [];
  private primaryMarkets: Record<string, unknown>[] = [];
  private holderAddrs: Set<string> | null = null;
  private retainedKnownAccounts: Record<string, unknown> | null = null;
  private deferredKnownAccounts: Record<string, { compact: Record<string, unknown>; bytes: number }> | null = null;
  private pendingKnownBytes = 0;
  private knownAccountsOverflowed = false;
  private retainedBytes = 0;

  // Root-level state machine
  private state:
    | 'before_root'
    | 'root_key_or_end'
    | 'root_key_string'
    | 'root_colon'
    | 'root_value_start'
    | 'root_after_value'
    | 'after_root'
    // Direct retained key value capture
    | 'capture_value'
    // Skipping arbitrary value at root depth
    | 'skip_value'
    // Streaming `markets` array element-by-element
    | 'markets_before_first_or_end'
    | 'markets_elem_start'
    | 'markets_elem_capture'
    | 'markets_elem_skip'
    | 'markets_after_elem'
    // Streaming `knownAccounts` object entry-by-entry
    | 'known_key_or_end'
    | 'known_key_string'
    | 'known_colon'
    | 'known_value_start'
    | 'known_value_capture'
    | 'known_value_skip'
    | 'known_after_value' = 'before_root';

  private currentKey = '';
  private knownKey = '';
  private strBuf = '';
  private strEscaped = false;

  // Generic nested value capture/skip tracking
  private capBuf = '';
  private capOverflow = false;
  private capLimit = MAX_RETAINED_KEY_BYTES;
  private capDepth = 0;
  private capInStr = false;
  private capEsc = false;
  private capPrimitive = false;
  private capDone = false;

  private fatalError: 'malformed' | 'oversized' | null = null;
  private fatalMaxBytes?: number;

  constructor(primaryPairAddress?: string | null) {
    this.primaryPair = primaryPairAddress?.trim() || null;
  }

  private addRetainedBytes(delta: number): boolean {
    this.retainedBytes += delta;
    if (this.retainedBytes > MAX_RUGCHECK_RETAINED_BYTES) {
      this.fatalError = 'oversized';
      this.fatalMaxBytes = MAX_RUGCHECK_RETAINED_BYTES;
      return false;
    }
    return true;
  }

  private pushCompactMarket(raw: Record<string, unknown>) {
    const pubkey = typeof raw.pubkey === 'string' && raw.pubkey.trim() ? raw.pubkey.trim() : null;
    if (pubkey && this.marketPubkeys.size < MAX_RUGCHECK_MARKET_PUBKEYS) {
      this.marketPubkeys.add(pubkey);
    }

    const compact = compactMarketEntry(raw);
    if (this.primaryPair && pubkey === this.primaryPair) {
      if (this.primaryMarkets.length < 4) {
        this.primaryMarkets.push(compact);
      }
      return;
    }

    const liq = computeMarketLiquidityUsd(raw);
    const candidate: MarketCandidate = { compact, liq };
    if (this.topMarkets.length < MAX_RUGCHECK_COMPACT_MARKETS) {
      this.topMarkets.push(candidate);
      this.topMarkets.sort((a, b) => (b.liq ?? -1) - (a.liq ?? -1));
      return;
    }

    const worst = this.topMarkets[this.topMarkets.length - 1];
    if ((liq ?? -1) > (worst.liq ?? -1)) {
      this.topMarkets[this.topMarkets.length - 1] = candidate;
      this.topMarkets.sort((a, b) => (b.liq ?? -1) - (a.liq ?? -1));
    }
  }

  private isWs(ch: string): boolean {
    return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t';
  }

  private isDelim(ch: string): boolean {
    return ch === ',' || ch === '}' || ch === ']' || this.isWs(ch);
  }

  private startCaptureOrSkip(ch: string, capture: boolean, limit: number): boolean {
    this.capBuf = capture ? ch : '';
    this.capOverflow = false;
    this.capLimit = limit;
    this.capInStr = false;
    this.capEsc = false;
    this.capPrimitive = false;
    this.capDone = false;

    if (ch === '{' || ch === '[') {
      this.capDepth = 1;
      return true;
    }
    if (ch === '"') {
      this.capDepth = 0;
      this.capInStr = true;
      return true;
    }
    if (
      ch === '-' ||
      (ch >= '0' && ch <= '9') ||
      ch === 't' ||
      ch === 'f' ||
      ch === 'n'
    ) {
      this.capDepth = 0;
      this.capPrimitive = true;
      return true;
    }
    this.fatalError = 'malformed';
    return false;
  }

  /**
   * Advances the nested JSON value scanner by one char.
   * Returns: 'continue' | 'done' | 'done_reprocess' (when delimiter closed a primitive).
   */
  private feedNested(ch: string, capture: boolean): 'continue' | 'done' | 'done_reprocess' {
    if (this.capPrimitive) {
      if (this.isDelim(ch)) {
        this.capDone = true;
        return 'done_reprocess';
      }
      if (capture && !this.capOverflow) {
        if (this.capBuf.length + 1 > this.capLimit) {
          this.capOverflow = true;
          this.capBuf = '';
        } else {
          this.capBuf += ch;
        }
      }
      return 'continue';
    }

    if (capture && !this.capOverflow) {
      if (this.capBuf.length + 1 > this.capLimit) {
        this.capOverflow = true;
        this.capBuf = '';
      } else {
        this.capBuf += ch;
      }
    }

    if (this.capInStr) {
      if (this.capEsc) {
        this.capEsc = false;
      } else if (ch === '\\') {
        this.capEsc = true;
      } else if (ch === '"') {
        this.capInStr = false;
        if (this.capDepth === 0) {
          this.capDone = true;
          return 'done';
        }
      }
      return 'continue';
    }

    if (ch === '"') {
      this.capInStr = true;
    } else if (ch === '{' || ch === '[') {
      this.capDepth += 1;
      if (this.capDepth > MAX_NESTED_JSON_DEPTH) {
        this.fatalError = 'malformed';
        this.capBuf = '';
      }
    } else if (ch === '}' || ch === ']') {
      this.capDepth -= 1;
      if (this.capDepth === 0) {
        this.capDone = true;
        return 'done';
      }
      if (this.capDepth < 0) {
        this.fatalError = 'malformed';
      }
    }
    return 'continue';
  }

  private finalizeDirectKey() {
    if (this.capOverflow) {
      this.fatalError = 'oversized';
      this.fatalMaxBytes = MAX_RUGCHECK_RETAINED_BYTES;
      return;
    }
    const byteLen = this.capBuf.length;
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.capBuf);
    } catch {
      this.fatalError = 'malformed';
      return;
    }
    if (!this.addRetainedBytes(byteLen + this.currentKey.length + 4)) return;
    this.data[this.currentKey] = parsed;
    if (this.currentKey === 'topHolders') {
      this.holderAddrs = collectHolderAddresses(parsed);
    }
    this.capBuf = '';
  }

  private finalizeMarketElement() {
    if (this.capOverflow || !this.capBuf) {
      this.capBuf = '';
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.capBuf);
    } catch {
      this.fatalError = 'malformed';
      return;
    }
    this.capBuf = '';
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      this.pushCompactMarket(parsed as Record<string, unknown>);
    }
  }

  private finalizeKnownAccountEntry() {
    if (this.capOverflow || !this.capBuf) {
      this.capBuf = '';
      return;
    }
    if (UNSAFE_OBJECT_KEYS.has(this.knownKey)) {
      this.capBuf = '';
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.capBuf);
    } catch {
      this.fatalError = 'malformed';
      return;
    }
    this.capBuf = '';
    const compact = compactKnownAccountEntry(parsed);
    if (!compact) return;

    const estBytes = this.knownKey.length + JSON.stringify(compact).length + 4;
    if (this.holderAddrs) {
      if (!this.holderAddrs.has(this.knownKey)) return;
      if (!this.addRetainedBytes(estBytes)) return;
      const retainedTarget: Record<string, unknown> =
        this.retainedKnownAccounts ?? Object.create(null);
      this.retainedKnownAccounts = retainedTarget;
      retainedTarget[this.knownKey] = compact;
    } else if (!this.knownAccountsOverflowed) {
      if (this.pendingKnownBytes + estBytes > MAX_KNOWN_ACCOUNTS_BUFFER_BYTES) {
        this.knownAccountsOverflowed = true;
        return;
      }
      this.pendingKnownBytes += estBytes;
      const deferredTarget: Record<string, { compact: Record<string, unknown>; bytes: number }> =
        this.deferredKnownAccounts ?? Object.create(null);
      this.deferredKnownAccounts = deferredTarget;
      deferredTarget[this.knownKey] = { compact, bytes: estBytes };
    }
  }

  feed(chunk: string): boolean {
    for (let i = 0; i < chunk.length; i++) {
      if (this.fatalError) return false;
      const ch = chunk[i];

      switch (this.state) {
        case 'before_root': {
          if (this.isWs(ch)) continue;
          if (ch !== '{') {
            this.fatalError = 'malformed';
            return false;
          }
          this.state = 'root_key_or_end';
          continue;
        }
        case 'root_key_or_end': {
          if (this.isWs(ch)) continue;
          if (ch === '}') {
            this.state = 'after_root';
            continue;
          }
          if (ch === '"') {
            this.strBuf = '"';
            this.strEscaped = false;
            this.state = 'root_key_string';
            continue;
          }
          this.fatalError = 'malformed';
          return false;
        }
        case 'root_key_string': {
          if (this.strBuf.length > 512) {
            this.fatalError = 'malformed';
            return false;
          }
          this.strBuf += ch;
          if (this.strEscaped) {
            this.strEscaped = false;
          } else if (ch === '\\') {
            this.strEscaped = true;
          } else if (ch === '"') {
            try {
              this.currentKey = JSON.parse(this.strBuf) as string;
            } catch {
              this.fatalError = 'malformed';
              return false;
            }
            this.strBuf = '';
            this.state = 'root_colon';
          }
          continue;
        }
        case 'root_colon': {
          if (this.isWs(ch)) continue;
          if (ch !== ':') {
            this.fatalError = 'malformed';
            return false;
          }
          this.state = 'root_value_start';
          continue;
        }
        case 'root_value_start': {
          if (this.isWs(ch)) continue;
          if (this.currentKey === 'markets') {
            if (ch === '[') {
              this.state = 'markets_before_first_or_end';
              continue;
            }
            if (ch === 'n') {
              // null markets -> skip cleanly
              this.startCaptureOrSkip(ch, false, 16);
              this.state = 'skip_value';
              continue;
            }
            this.fatalError = 'malformed';
            return false;
          }
          if (this.currentKey === 'knownAccounts') {
            if (ch === '{') {
              this.state = 'known_key_or_end';
              continue;
            }
            if (ch === 'n') {
              this.startCaptureOrSkip(ch, false, 16);
              this.state = 'skip_value';
              continue;
            }
            this.fatalError = 'malformed';
            return false;
          }
          if (RETAINED_DIRECT_KEYS.has(this.currentKey)) {
            const limit =
              this.currentKey === 'topHolders' ? MAX_TOP_HOLDERS_BYTES : MAX_RETAINED_KEY_BYTES;
            if (!this.startCaptureOrSkip(ch, true, limit)) return false;
            this.state = 'capture_value';
            continue;
          }
          if (!this.startCaptureOrSkip(ch, false, 0)) return false;
          this.state = 'skip_value';
          continue;
        }
        case 'capture_value': {
          const step = this.feedNested(ch, true);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.finalizeDirectKey();
            if (this.fatalError) return false;
            this.state = 'root_after_value';
          } else if (step === 'done_reprocess') {
            this.finalizeDirectKey();
            if (this.fatalError) return false;
            this.state = 'root_after_value';
            i -= 1;
          }
          continue;
        }
        case 'skip_value': {
          const step = this.feedNested(ch, false);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.state = 'root_after_value';
          } else if (step === 'done_reprocess') {
            this.state = 'root_after_value';
            i -= 1;
          }
          continue;
        }
        case 'root_after_value': {
          if (this.isWs(ch)) continue;
          if (ch === ',') {
            this.state = 'root_key_or_end';
            continue;
          }
          if (ch === '}') {
            this.state = 'after_root';
            continue;
          }
          this.fatalError = 'malformed';
          return false;
        }
        case 'after_root': {
          if (this.isWs(ch)) continue;
          this.fatalError = 'malformed';
          return false;
        }

        // --- markets[] streaming ---
        case 'markets_before_first_or_end': {
          if (this.isWs(ch)) continue;
          if (ch === ']') {
            this.state = 'root_after_value';
            continue;
          }
          if (ch === '{') {
            if (!this.startCaptureOrSkip(ch, true, MAX_MARKET_ELEMENT_BYTES)) return false;
            this.state = 'markets_elem_capture';
            continue;
          }
          if (!this.startCaptureOrSkip(ch, false, 0)) return false;
          this.state = 'markets_elem_skip';
          continue;
        }
        case 'markets_elem_start': {
          if (this.isWs(ch)) continue;
          if (ch === '{') {
            if (!this.startCaptureOrSkip(ch, true, MAX_MARKET_ELEMENT_BYTES)) return false;
            this.state = 'markets_elem_capture';
            continue;
          }
          if (!this.startCaptureOrSkip(ch, false, 0)) return false;
          this.state = 'markets_elem_skip';
          continue;
        }
        case 'markets_elem_capture': {
          const step = this.feedNested(ch, true);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.finalizeMarketElement();
            if (this.fatalError) return false;
            this.state = 'markets_after_elem';
          } else if (step === 'done_reprocess') {
            this.finalizeMarketElement();
            if (this.fatalError) return false;
            this.state = 'markets_after_elem';
            i -= 1;
          }
          continue;
        }
        case 'markets_elem_skip': {
          const step = this.feedNested(ch, false);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.state = 'markets_after_elem';
          } else if (step === 'done_reprocess') {
            this.state = 'markets_after_elem';
            i -= 1;
          }
          continue;
        }
        case 'markets_after_elem': {
          if (this.isWs(ch)) continue;
          if (ch === ',') {
            this.state = 'markets_elem_start';
            continue;
          }
          if (ch === ']') {
            this.state = 'root_after_value';
            continue;
          }
          this.fatalError = 'malformed';
          return false;
        }

        // --- knownAccounts{} streaming ---
        case 'known_key_or_end': {
          if (this.isWs(ch)) continue;
          if (ch === '}') {
            this.state = 'root_after_value';
            continue;
          }
          if (ch === '"') {
            this.strBuf = '"';
            this.strEscaped = false;
            this.state = 'known_key_string';
            continue;
          }
          this.fatalError = 'malformed';
          return false;
        }
        case 'known_key_string': {
          if (this.strBuf.length > 512) {
            this.fatalError = 'malformed';
            return false;
          }
          this.strBuf += ch;
          if (this.strEscaped) {
            this.strEscaped = false;
          } else if (ch === '\\') {
            this.strEscaped = true;
          } else if (ch === '"') {
            try {
              this.knownKey = JSON.parse(this.strBuf) as string;
            } catch {
              this.fatalError = 'malformed';
              return false;
            }
            this.strBuf = '';
            this.state = 'known_colon';
          }
          continue;
        }
        case 'known_colon': {
          if (this.isWs(ch)) continue;
          if (ch !== ':') {
            this.fatalError = 'malformed';
            return false;
          }
          this.state = 'known_value_start';
          continue;
        }
        case 'known_value_start': {
          if (this.isWs(ch)) continue;
          const wanted =
            !this.holderAddrs || this.holderAddrs.has(this.knownKey);
          if (wanted && ch === '{' && !this.knownAccountsOverflowed) {
            if (!this.startCaptureOrSkip(ch, true, MAX_KNOWN_ACCOUNT_ENTRY_BYTES)) return false;
            this.state = 'known_value_capture';
            continue;
          }
          if (!this.startCaptureOrSkip(ch, false, 0)) return false;
          this.state = 'known_value_skip';
          continue;
        }
        case 'known_value_capture': {
          const step = this.feedNested(ch, true);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.finalizeKnownAccountEntry();
            if (this.fatalError) return false;
            this.state = 'known_after_value';
          } else if (step === 'done_reprocess') {
            this.finalizeKnownAccountEntry();
            if (this.fatalError) return false;
            this.state = 'known_after_value';
            i -= 1;
          }
          continue;
        }
        case 'known_value_skip': {
          const step = this.feedNested(ch, false);
          if (this.fatalError) return false;
          if (step === 'done') {
            this.state = 'known_after_value';
          } else if (step === 'done_reprocess') {
            this.state = 'known_after_value';
            i -= 1;
          }
          continue;
        }
        case 'known_after_value': {
          if (this.isWs(ch)) continue;
          if (ch === ',') {
            this.state = 'known_key_or_end';
            continue;
          }
          if (ch === '}') {
            this.state = 'root_after_value';
            continue;
          }
          this.fatalError = 'malformed';
          return false;
        }
      }
    }
    return true;
  }

  finish():
    | { ok: true; data: Record<string, unknown>; marketPubkeys: Set<string>; retainedBytes: number }
    | { ok: false; reason: 'oversized' | 'malformed'; maxBytes?: number } {
    if (this.fatalError) {
      return { ok: false, reason: this.fatalError, maxBytes: this.fatalMaxBytes };
    }
    if (this.state !== 'after_root') {
      return { ok: false, reason: 'malformed' };
    }

    const compactMarkets: Record<string, unknown>[] = [];
    for (const pm of this.primaryMarkets) compactMarkets.push(pm);
    for (const entry of this.topMarkets) {
      compactMarkets.push(entry.compact);
    }
    if (compactMarkets.length > 0 || this.marketPubkeys.size > 0) {
      const mBytes = JSON.stringify(compactMarkets).length;
      if (!this.addRetainedBytes(mBytes)) {
        return { ok: false, reason: 'oversized', maxBytes: MAX_RUGCHECK_RETAINED_BYTES };
      }
      this.data.markets = compactMarkets;
    }

    const filtered: Record<string, unknown> = Object.create(null);
    let hasKnown = false;
    if (this.retainedKnownAccounts) {
      const holderAddrs = this.holderAddrs ?? collectHolderAddresses(this.data.topHolders);
      for (const k of Object.keys(this.retainedKnownAccounts)) {
        if (!UNSAFE_OBJECT_KEYS.has(k) && holderAddrs.has(k)) {
          filtered[k] = this.retainedKnownAccounts[k];
          hasKnown = true;
        }
      }
    }
    if (this.deferredKnownAccounts) {
      const holderAddrs = this.holderAddrs ?? collectHolderAddresses(this.data.topHolders);
      for (const k of Object.keys(this.deferredKnownAccounts)) {
        if (!UNSAFE_OBJECT_KEYS.has(k) && holderAddrs.has(k)) {
          const entry = this.deferredKnownAccounts[k];
          if (!this.addRetainedBytes(entry.bytes)) {
            return { ok: false, reason: 'oversized', maxBytes: MAX_RUGCHECK_RETAINED_BYTES };
          }
          filtered[k] = entry.compact;
          hasKnown = true;
        }
      }
    }
    if (hasKnown) {
      this.data.knownAccounts = filtered;
    }

    return {
      ok: true,
      data: this.data,
      marketPubkeys: this.marketPubkeys,
      retainedBytes: this.retainedBytes,
    };
  }
}

function readStreamChunkWithSignal(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal
): Promise<ReadableStreamReadResult<Uint8Array>> {
  if (!signal) return reader.read();
  if (signal.aborted) {
    const err = new Error('aborted');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const onAbort = () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    reader.read().then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Safely consumes a RugCheck `/v1/tokens/{id}/report` HTTP response without buffering
 * multi-megabyte `markets[]` or `knownAccounts{}` payloads into memory.
 *
 * - Fast path: payloads <= 512 KB parse directly in full.
 * - Streaming path: payloads up to 6 MB are scanned chunk-by-chunk, discarding unused
 *   top-level fields, retaining only compact market entries (exact primary match + top 15
 *   by liquidity) plus all market pubkeys for holder exclusion, and filtering knownAccounts
 *   to addresses appearing in topHolders.
 * - Cancels the underlying reader immediately if either cap or signal timeout is breached.
 */
export async function readBoundedRugCheckReport(
  res: Response,
  primaryPairAddress?: string | null,
  signal?: AbortSignal
): Promise<RugCheckStreamResult> {
  if (signal?.aborted) {
    if (res.body && typeof res.body.cancel === 'function') {
      await res.body.cancel().catch(() => {});
    }
    return { ok: false, reason: 'timeout' };
  }
  const clHeader = res.headers?.get?.('content-length');
  const declaredLen = clHeader ? Number(clHeader) : NaN;
  if (Number.isFinite(declaredLen) && declaredLen > MAX_RUGCHECK_STREAM_BYTES) {
    if (res.body && typeof res.body.cancel === 'function') {
      await res.body.cancel().catch(() => {});
    }
    return { ok: false, reason: 'oversized', maxBytes: MAX_RUGCHECK_STREAM_BYTES };
  }

  // Fast path: declared content-length comfortably fits inside the 512 KB retained limit
  if (Number.isFinite(declaredLen) && declaredLen >= 0 && declaredLen <= MAX_RUGCHECK_RETAINED_BYTES && !res.body) {
    try {
      const text = await res.text();
      const byteLen = Buffer.byteLength(text, 'utf8');
      if (byteLen <= MAX_RUGCHECK_RETAINED_BYTES) {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, reason: 'malformed' };
        }
        return {
          ok: true,
          data: parsed as Record<string, unknown>,
          marketPubkeys: extractPubkeysFromArray((parsed as Record<string, unknown>).markets),
          streamedBytes: byteLen,
          retainedBytes: byteLen,
          streamed: false,
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return { ok: false, reason: 'timeout' };
      return { ok: false, reason: 'malformed' };
    }
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let streamedBytes = 0;

    // Buffer small responses (<= 512 KB) to preserve the fast path; switch to streaming parser
    // as soon as a response exceeds 512 KB without ever buffering the entire payload.
    let smallChunks: Uint8Array[] | null = [];
    let parser: RugCheckJsonStreamParser | null = null;

    try {
      while (true) {
        const { done, value } = await readStreamChunkWithSignal(reader, signal);
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        streamedBytes += value.byteLength;
        if (streamedBytes > MAX_RUGCHECK_STREAM_BYTES) {
          smallChunks = null;
          parser = null;
          await reader.cancel().catch(() => {});
          return { ok: false, reason: 'oversized', maxBytes: MAX_RUGCHECK_STREAM_BYTES };
        }

        if (smallChunks !== null) {
          if (streamedBytes <= MAX_RUGCHECK_RETAINED_BYTES) {
            smallChunks.push(value);
            continue;
          }
          // Transition seamlessly into chunk-by-chunk streaming parser
          parser = new RugCheckJsonStreamParser(primaryPairAddress);
          for (const prev of smallChunks) {
            const textChunk = decoder.decode(prev, { stream: true });
            if (!parser.feed(textChunk)) {
              const fail = parser.finish();
              await reader.cancel().catch(() => {});
              if (!fail.ok) return fail;
              return { ok: false, reason: 'malformed' };
            }
          }
          smallChunks = null;
        }

        if (parser) {
          const textChunk = decoder.decode(value, { stream: true });
          if (!parser.feed(textChunk)) {
            const fail = parser.finish();
            await reader.cancel().catch(() => {});
            if (!fail.ok) return fail;
            return { ok: false, reason: 'malformed' };
          }
        }
      }

      if (smallChunks !== null) {
        const combined = new Uint8Array(streamedBytes);
        let offset = 0;
        for (const chunk of smallChunks) {
          combined.set(chunk, offset);
          offset += chunk.byteLength;
        }
        const text = decoder.decode(combined);
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return { ok: false, reason: 'malformed' };
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { ok: false, reason: 'malformed' };
        }
        const data = parsed as Record<string, unknown>;
        return {
          ok: true,
          data,
          marketPubkeys: extractPubkeysFromArray(data.markets),
          streamedBytes,
          retainedBytes: streamedBytes,
          streamed: false,
        };
      }

      if (parser) {
        const tail = decoder.decode();
        if (tail && !parser.feed(tail)) {
          const fail = parser.finish();
          if (!fail.ok) return fail;
          return { ok: false, reason: 'malformed' };
        }
        const done = parser.finish();
        if (!done.ok) return done;
        return {
          ok: true,
          data: done.data,
          marketPubkeys: done.marketPubkeys,
          streamedBytes,
          retainedBytes: done.retainedBytes,
          streamed: true,
        };
      }

      return { ok: false, reason: 'malformed' };
    } catch (err) {
      smallChunks = null;
      parser = null;
      await reader.cancel().catch(() => {});
      if (signal?.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
        return { ok: false, reason: 'timeout' };
      }
      return { ok: false, reason: 'read_error' };
    }
  }

  // Fallback for mock Response objects without ReadableStream
  try {
    const text = await res.text();
    const byteLen = Buffer.byteLength(text, 'utf8');
    if (byteLen > MAX_RUGCHECK_STREAM_BYTES) {
      return { ok: false, reason: 'oversized', maxBytes: MAX_RUGCHECK_STREAM_BYTES };
    }
    if (byteLen <= MAX_RUGCHECK_RETAINED_BYTES) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return { ok: false, reason: 'malformed' };
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, reason: 'malformed' };
      }
      const data = parsed as Record<string, unknown>;
      return {
        ok: true,
        data,
        marketPubkeys: extractPubkeysFromArray(data.markets),
        streamedBytes: byteLen,
        retainedBytes: byteLen,
        streamed: false,
      };
    }

    const parser = new RugCheckJsonStreamParser(primaryPairAddress);
    if (!parser.feed(text)) {
      const fail = parser.finish();
      if (!fail.ok) return fail;
      return { ok: false, reason: 'malformed' };
    }
    const done = parser.finish();
    if (!done.ok) return done;
    return {
      ok: true,
      data: done.data,
      marketPubkeys: done.marketPubkeys,
      streamedBytes: byteLen,
      retainedBytes: done.retainedBytes,
      streamed: true,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'read_error' };
  }
}

function extractPubkeysFromArray(markets: unknown): Set<string> {
  const pubkeys = new Set<string>();
  if (!Array.isArray(markets)) return pubkeys;
  for (const m of markets) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
    const pk = (m as Record<string, unknown>).pubkey;
    if (typeof pk === 'string' && pk.trim() && pubkeys.size < MAX_RUGCHECK_MARKET_PUBKEYS) {
      pubkeys.add(pk.trim());
    }
  }
  return pubkeys;
}
