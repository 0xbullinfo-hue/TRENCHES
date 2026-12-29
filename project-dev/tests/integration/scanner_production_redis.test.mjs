/**
 * Production-mode Scanner API Verification backed by real local `redis-server`
 * + Upstash REST HTTP-to-RESP bridge (zero production Redis / zero exposed secrets).
 */
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { NextRequest } from 'next/server';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';

function encodeRespCommand(args) {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    const str = String(arg);
    const byteLen = Buffer.byteLength(str, 'utf8');
    parts.push(`$${byteLen}\r\n${str}\r\n`);
  }
  return Buffer.from(parts.join(''), 'utf8');
}

function parseRespValue(buf, offset = 0) {
  if (offset >= buf.length) return null;
  const prefix = String.fromCharCode(buf[offset]);
  const lineEnd = buf.indexOf('\r\n', offset);
  if (lineEnd === -1) return null;
  const headerPayload = buf.subarray(offset + 1, lineEnd).toString('utf8');
  const nextOffset = lineEnd + 2;

  if (prefix === '+') return { value: headerPayload, nextOffset };
  if (prefix === '-') return { error: new Error(headerPayload), nextOffset };
  if (prefix === ':') return { value: Number(headerPayload), nextOffset };
  if (prefix === '$') {
    const len = Number(headerPayload);
    if (len === -1) return { value: null, nextOffset };
    const end = nextOffset + len;
    if (buf.length < end + 2) return null;
    return { value: buf.subarray(nextOffset, end).toString('utf8'), nextOffset: end + 2 };
  }
  if (prefix === '*') {
    const count = Number(headerPayload);
    if (count === -1) return { value: null, nextOffset };
    const items = [];
    let cur = nextOffset;
    for (let i = 0; i < count; i++) {
      const parsed = parseRespValue(buf, cur);
      if (!parsed) return null;
      if (parsed.error) return parsed;
      items.push(parsed.value);
      cur = parsed.nextOffset;
    }
    return { value: items, nextOffset: cur };
  }
  throw new Error(`Unexpected RESP prefix: ${prefix}`);
}

function sendRespCommand(port, args, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.write(encodeRespCommand(args));
    });
    const chunks = [];
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      const combined = Buffer.concat(chunks);
      let parsed;
      try {
        parsed = parseRespValue(combined, 0);
      } catch (err) {
        socket.destroy();
        reject(err);
        return;
      }
      if (parsed) {
        socket.end();
        if (parsed.error) reject(parsed.error);
        else resolve(parsed.value);
      }
    });
    socket.on('error', reject);
  });
}

function resolveRedisBinary() {
  if (process.env.REDIS_SERVER_BIN && fs.existsSync(process.env.REDIS_SERVER_BIN)) {
    return process.env.REDIS_SERVER_BIN;
  }
  const isWin = process.platform === 'win32';
  try {
    const cmd = isWin ? 'where.exe' : 'which';
    const out = execFileSync(cmd, [isWin ? 'redis-server.exe' : 'redis-server'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .trim()
      .split(/\r?\n/)[0];
    if (out && fs.existsSync(out)) return out;
  } catch {
    // Fallback to Windows local cache
  }
  if (isWin) {
    const cached = path.join(os.homedir(), '.cache', 'redis-win', 'redis-server.exe');
    if (fs.existsSync(cached)) return cached;
  }
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

let redisProc = null;
let redisPort = 0;
let bridgeServer = null;
let bridgePort = 0;
let prevRedisUrl;
let prevRedisToken;
const BRIDGE_TOKEN = 'local-bridge-test-token';

before(async () => {
  prevRedisUrl = process.env.UPSTASH_REDIS_REST_URL;
  prevRedisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  const bin = resolveRedisBinary();
  assert.ok(bin, 'redis-server binary must exist locally for production Redis verification');

  redisPort = await getFreePort();
  redisProc = spawn(
    bin,
    ['--port', String(redisPort), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let ready = false;
  for (let i = 0; i < 40; i++) {
    try {
      if ((await sendRespCommand(redisPort, ['PING'])) === 'PONG') {
        ready = true;
        break;
      }
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  assert.ok(ready, 'Local redis-server did not start in time');

  bridgeServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    try {
      const args = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result = await sendRespCommand(redisPort, args);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ result }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Bridge error' }));
    }
  });

  bridgePort = await getFreePort();
  await new Promise((resolve) => bridgeServer.listen(bridgePort, '127.0.0.1', resolve));

  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${bridgePort}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = BRIDGE_TOKEN;
});

afterEach(async () => {
  await sendRespCommand(redisPort, ['FLUSHALL']).catch(() => {});
});

after(async () => {
  if (bridgeServer) {
    await new Promise((resolve) => bridgeServer.close(() => resolve(undefined))).catch(() => {});
  }
  if (redisProc) {
    redisProc.kill();
    redisProc = null;
  }
  if (prevRedisUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = prevRedisUrl;
  if (prevRedisToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = prevRedisToken;
});

test('Production Redis Scanner [1/3]: GET /api/scan and GET /api/scan/report return identical sanitized projections under NODE_ENV=production + shared Redis rate limit', async () => {
  const { createScannerService } = await import('../../src/server/scanner/scan-service.ts');
  const { handleScanGet, handleScanReportGet } = await import('../../src/server/scanner/route-handler.ts');

  const prodEnv = {
    NODE_ENV: 'production',
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${bridgePort}`,
    UPSTASH_REDIS_REST_TOKEN: BRIDGE_TOKEN,
    DEXSCREENER_ENABLED: 'true',
  };

  let clock = 1_700_000_000_000;
  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('/latest/dex/tokens/')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              url: `https://dexscreener.com/solana/${SOL_PAIR}`,
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Wrapped SOL', symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '145.25',
              liquidity: { usd: 8500000 },
              marketCap: 65000000,
              volume: { h24: 12000000 },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (s.includes('api.rugcheck.xyz')) {
      return new Response(
        JSON.stringify({
          mint: SOL_MINT,
          mintAuthority: null,
          freezeAuthority: null,
          creator: null,
          totalHolders: 120000,
          topHolders: [{ owner: 'Holder11111111111111111111111111111111111', pct: 4.2 }],
          markets: [{ marketType: 'raydium', lp: { lpLockedPct: 98.5 } }],
          insiderNetworks: [],
          risks: [],
          token_extensions: {
            transferFeeConfig: {
              transferFeeConfigAuthority: 'Auth1111111111111111111111111111111111111',
              withdrawWithheldAuthority: 'Auth1111111111111111111111111111111111111',
              olderTransferFee: { epoch: 500, maximumFee: '5000000', transferFeeBasisPoints: 2500 },
              newerTransferFee: { epoch: 500, maximumFee: '5000000', transferFeeBasisPoints: 2500 },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (s.includes('api.mainnet-beta.solana.com') || s.includes('solana')) {
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: { epoch: 505 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (s.includes('/orders/v1/')) {
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected URL: ${s}`);
  };

  const svcA = createScannerService({ env: prodEnv, now: () => clock, fetch: mockFetch });
  const svcB = createScannerService({ env: prodEnv, now: () => clock, fetch: mockFetch });

  const makeReq = (p, ip = '203.0.113.42') =>
    new NextRequest(`https://trenchlabshq.xyz${p}?ca=${SOL_MINT}`, {
      headers: { 'x-real-ip': ip },
    });

  // Requests 1 & 2 across BOTH routes share Redis rate limit & cache; return identical public projections
  const r1 = await handleScanGet(makeReq('/api/scan'), { scannerService: svcA, env: prodEnv, now: () => clock });
  const r2 = await handleScanReportGet(makeReq('/api/scan/report'), { scannerService: svcB, env: prodEnv, now: () => clock });

  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const j1 = await r1.json();
  const j2 = await r2.json();
  assert.deepEqual({ ...j1, scannedAt: 'X', cache: { ...j1.cache, hit: false } }, { ...j2, scannedAt: 'X', cache: { ...j2.cache, hit: false } });
  assert.equal(j2.cache.hit, true, 'Second instance must reuse shared Redis scan cache');

  // Verify zero leakage of raw observations, internal weights/scores/gates/keys, or transfer-fee details
  const serialized = JSON.stringify(j1);
  assert.equal('security' in j1, false);
  assert.equal('discovery' in j1, false);
  assert.equal('policyGate' in j1, false);
  assert.equal('checkWeights' in j1, false);
  assert.equal(/transfer[\s_-]?fee|2500|basisPoints|newerTransferFee|olderTransferFee|cacheKey|internalScore/i.test(serialized), false);

  // Shared burst limit (4 per 10s across /api/scan + /api/scan/report combined on the same IP)
  const r3 = await handleScanGet(makeReq('/api/scan'), { scannerService: svcA, env: prodEnv, now: () => clock });
  const r4 = await handleScanReportGet(makeReq('/api/scan/report'), { scannerService: svcB, env: prodEnv, now: () => clock });
  const r5Blocked = await handleScanGet(makeReq('/api/scan'), { scannerService: svcA, env: prodEnv, now: () => clock });
  assert.equal(r3.status, 200);
  assert.equal(r4.status, 200);
  assert.equal(r5Blocked.status, 429);
  assert.ok(Number(r5Blocked.headers.get('retry-after')) >= 1);
  const j5 = await r5Blocked.json();
  assert.equal(j5.status, 'rate_limited');
});

test('Production Redis Scanner [2/3]: Shared Redis provider cooldown prevents second instance fan-out after upstream 429', async () => {
  const { createScannerService } = await import('../../src/server/scanner/scan-service.ts');
  const prodEnv = {
    NODE_ENV: 'production',
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${bridgePort}`,
    UPSTASH_REDIS_REST_TOKEN: BRIDGE_TOKEN,
    DEXSCREENER_ENABLED: 'true',
  };
  const SOL2 = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  let rugCheckCalls = 0;

  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('/latest/dex/tokens/')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              url: `https://dexscreener.com/solana/${SOL_PAIR}`,
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL2, name: 'Bonk', symbol: 'BONK' },
              quoteToken: { address: SOL_MINT, symbol: 'SOL' },
              priceUsd: '0.00002',
              liquidity: { usd: 150000 },
              marketCap: 2000000,
              volume: { h24: 90000 },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (s.includes('api.rugcheck.xyz')) {
      rugCheckCalls++;
      return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '30' } });
    }
    if (s.includes('/orders/v1/')) {
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  let clock = 1_700_000_010_000;
  const svcA = createScannerService({ env: prodEnv, now: () => clock, fetch: mockFetch });
  const svcB = createScannerService({ env: prodEnv, now: () => clock + 2_000, fetch: mockFetch });

  const { validateScannerInput } = await import('../../src/lib/scanner/input.ts');
  const parsed = validateScannerInput(SOL2);
  assert.equal(parsed.ok, true);

  const resA = await svcA.scanReport(parsed.parsed);
  assert.equal(resA.httpStatus, 200); // Partial discovery succeeds with security provider unavailable notice
  assert.equal(resA.body.assessment.classification, 'UNVERIFIED');
  assert.ok(resA.body.assessment.providerNotice);
  assert.equal(rugCheckCalls, 1);

  const resB = await svcB.scanReport(parsed.parsed);
  assert.equal(resB.httpStatus, 200);
  assert.equal(rugCheckCalls, 1, 'Second instance must respect shared Redis cooldown without calling RugCheck again');
});

test('Production Redis Scanner [3/3]: Unavailable/malformed upstream discovery maps to 502 with sanitized error under production Redis', async () => {
  const { createScannerService } = await import('../../src/server/scanner/scan-service.ts');
  const { handleScanReportGet } = await import('../../src/server/scanner/route-handler.ts');
  const prodEnv = {
    NODE_ENV: 'production',
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${bridgePort}`,
    UPSTASH_REDIS_REST_TOKEN: BRIDGE_TOKEN,
    DEXSCREENER_ENABLED: 'true',
  };
  const SOL3 = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  const svc = createScannerService({
    env: prodEnv,
    fetch: async () => new Response('{not valid json', { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });

  const res = await handleScanReportGet(
    new NextRequest(`https://trenchlabshq.xyz/api/scan/report?ca=${SOL3}`, {
      headers: { 'x-real-ip': '203.0.113.99' },
    }),
    { scannerService: svc, env: prodEnv }
  );
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, 'malformed_upstream');
  assert.equal(JSON.stringify(body).includes('BRIDGE_TOKEN'), false);

  const svcUnavailable = createScannerService({
    env: prodEnv,
    fetch: async () => new Response('Service Unavailable', { status: 503 }),
  });
  const resUnavail = await handleScanReportGet(
    new NextRequest(`https://trenchlabshq.xyz/api/scan/report?ca=${SOL3}`, {
      headers: { 'x-real-ip': '203.0.113.100' },
    }),
    { scannerService: svcUnavailable, env: prodEnv }
  );
  assert.equal(resUnavail.status, 503);
  const bodyUnavail = await resUnavail.json();
  assert.equal(bodyUnavail.ok, false);
  assert.equal(bodyUnavail.status, 'provider_unavailable');
  assert.equal(JSON.stringify(bodyUnavail).includes('BRIDGE_TOKEN'), false);
});
