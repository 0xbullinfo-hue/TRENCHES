import type {
  PublicCheckStatus,
  PublicFindingCard,
  PublicScanReportOkResponse,
} from './public-report-types';

export type MetricTone = 'positive' | 'warning' | 'danger' | 'neutral' | 'unavailable';

export interface PresentedMetricItem {
  id: string;
  label: string;
  value: string;
  sub?: string;
  tone: MetricTone;
  testId?: string;
}

export interface PresentedMetricSections {
  market: PresentedMetricItem[];
  totalHoldersValue: string;
  totalHoldersTone: MetricTone;
  distribution: PresentedMetricItem[];
  launchAndLiquidity: PresentedMetricItem[];
}

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toPrecision(4)}`;
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  return `${value.toFixed(2)}%`;
}

export function formatCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  return Math.round(value).toLocaleString('en-US');
}

export function formatTokenReserve(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return 'UNAVAILABLE';
  if (value === 0) return '0';
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (value >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return value.toPrecision(3);
}

export function formatAge(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'UNAVAILABLE';
  if (seconds < 3600) {
    const mins = Math.max(1, Math.floor(seconds / 60));
    return `${mins} min${mins === 1 ? '' : 's'}`;
  }
  if (seconds < 86_400) {
    const hrs = Math.floor(seconds / 3600);
    return `${hrs} hr${hrs === 1 ? '' : 's'}`;
  }
  const days = Math.floor(seconds / 86_400);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mo${months === 1 ? '' : 's'}`;
  const years = (days / 365).toFixed(1);
  return `${years} yrs`;
}

function checkStatusToTone(status: PublicCheckStatus | undefined): MetricTone {
  switch (status) {
    case 'PASS':
      return 'positive';
    case 'WARN':
      return 'warning';
    case 'FAIL':
      return 'danger';
    case 'UNAVAILABLE':
      return 'unavailable';
    default:
      return 'neutral';
  }
}

function indexChecks(report: PublicScanReportOkResponse): Map<string, PublicFindingCard> {
  const map = new Map<string, PublicFindingCard>();
  const all = [
    ...(report.contractSecurity?.checks ?? []),
    ...(report.tradingRisks?.checks ?? []),
    ...(report.holders?.checks ?? []),
    ...(report.liquidity?.checks ?? []),
  ];
  for (const c of all) {
    if (c && c.id && !map.has(c.id)) {
      map.set(c.id, c);
    }
  }
  return map;
}

/**
 * Builds the three responsive metric grids cleanly filtered for Solana vs EVM,
 * deriving every semantic tone strictly from verified provider evidence and
 * normalized scanner checks (never from formatted strings like "0.00%").
 */
export function buildPresentedMetricSections(
  report: PublicScanReportOkResponse
): PresentedMetricSections {
  const { overview, holders, liquidity, ecosystem } = report;
  const isSolana = ecosystem === 'solana';
  const checks = indexChecks(report);

  const liqMcapCheck = checks.get('liquidity_mcap_ratio') ?? checks.get('liq_liquidity_mcap_ratio');
  const pairAgeCheck = checks.get('pool_age') ?? checks.get('liq_pair_age');
  const lpLockCheck = checks.get('lp_lock_burn') ?? checks.get('liq_lp_lock_burn');
  const top10Check = checks.get('top_holders') ?? checks.get('hold_top10_concentration');
  const creatorCheck = checks.get('creator_holdings') ?? checks.get('hold_creator_concentration');
  const bundlerCheck = checks.get('hold_insider_bundler');

  const isPairUnresolved = liquidity.pairStatus === 'unresolved';
  const hasRawNativeReserve =
    typeof liquidity.rawQuoteReserve === 'number' &&
    Number.isFinite(liquidity.rawQuoteReserve) &&
    Boolean(liquidity.quoteDenomination);
  const resolvedPairLabel =
    liquidity.pairLabel ??
    (liquidity.quoteDenomination
      ? overview.symbol
        ? `${overview.symbol} / ${liquidity.quoteDenomination}`
        : liquidity.quoteDenomination
      : liquidity.quoteSymbol
        ? overview.symbol
          ? `${overview.symbol} / ${liquidity.quoteSymbol}`
          : liquidity.quoteSymbol
        : null);

  // 1. MARKET
  const mcapValue = formatUsd(overview.marketCapUsd);
  const volumeValue = formatUsd(overview.volume24hUsd);

  let liquidityValue: string;
  let liquiditySub: string | undefined;
  let liquidityTone: MetricTone;

  if (isPairUnresolved) {
    liquidityValue = 'UNAVAILABLE';
    liquiditySub = 'Unresolved trading pair or quote asset';
    liquidityTone = 'unavailable';
  } else if (liquidity.usdConversionStatus === 'missing_conversion' && hasRawNativeReserve) {
    liquidityValue = `${formatTokenReserve(liquidity.rawQuoteReserve ?? null)} ${liquidity.quoteDenomination}`;
    liquiditySub = resolvedPairLabel
      ? `Pair: ${resolvedPairLabel} · USD conversion unavailable`
      : 'USD conversion unavailable';
    liquidityTone = 'warning';
  } else {
    liquidityValue = formatUsd(liquidity.liquidityUsd);
    liquidityTone = liquidityValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral';
    if (liquidity.liquidityUsd !== null && liquidity.liquidityUsd <= 0) {
      liquidityTone = 'danger';
    } else if (
      liquidityTone !== 'unavailable' &&
      (liquidity.poolConsistency === 'discrepancy_detected' ||
        liquidity.poolConsistency === 'stale_data')
    ) {
      liquidityTone = 'warning';
    }

    if (liquidityValue !== 'UNAVAILABLE') {
      const reserveText =
        hasRawNativeReserve && liquidity.denominationKind === 'native'
          ? ` (${formatTokenReserve(liquidity.rawQuoteReserve ?? null)} ${liquidity.quoteDenomination} reserve)`
          : '';
      liquiditySub = resolvedPairLabel
        ? `Est. pool value · Pair: ${resolvedPairLabel}${reserveText}`
        : `Est. pool value${reserveText}`;
    } else if (resolvedPairLabel) {
      liquiditySub = `Pair: ${resolvedPairLabel}`;
    }
  }

  const effectiveLiqToMcap =
    isPairUnresolved || liquidity.usdConversionStatus === 'missing_conversion'
      ? null
      : liquidity.liquidityToMcapRatioPct;
  const liqMcapValue = formatPct(effectiveLiqToMcap);

  let liqMcapTone: MetricTone = liqMcapValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral';
  if (liqMcapValue !== 'UNAVAILABLE' && liqMcapCheck) {
    liqMcapTone = checkStatusToTone(liqMcapCheck.status);
  }

  const market: PresentedMetricItem[] = [
    {
      id: 'market_cap',
      label: 'Market Cap',
      value: mcapValue,
      tone: mcapValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral',
    },
    {
      id: 'volume_24h',
      label: 'Volume',
      value: volumeValue,
      sub: '24h trading volume',
      tone: volumeValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral',
    },
    {
      id: 'liquidity',
      label: 'Liquidity',
      value: liquidityValue,
      sub: liquiditySub,
      tone: liquidityTone,
    },
    {
      id: 'liquidity_mcap',
      label: 'Liquidity / MCap',
      value: liqMcapValue,
      sub:
        liquidity.usdConversionStatus === 'missing_conversion' && !isPairUnresolved
          ? 'USD conversion unavailable'
          : undefined,
      tone: liqMcapTone,
    },
  ];

  // 2. TOKEN DISTRIBUTION
  const totalHoldersValue = formatCount(holders.totalHolders);
  const totalHoldersTone: MetricTone =
    totalHoldersValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral';

  const devHoldingsValue =
    holders.creatorState === 'verified_known'
      ? formatPct(holders.creatorConcentrationPct)
      : holders.creatorState === 'below_top_holders'
        ? holders.creatorUpperBoundPct !== null
          ? `< ${formatPct(holders.creatorUpperBoundPct)}`
          : 'Below top holders'
        : 'UNAVAILABLE';

  const devHoldingsSub =
    holders.creatorState === 'unavailable'
      ? undefined
      : holders.creatorAttribution === 'creator_or_owner_partial'
        ? 'Creator/owner only (partial)'
        : holders.creatorAttribution === 'creator_wallet_only'
          ? 'Creator wallet only (partial)'
          : holders.creatorAttribution === 'below_top_holders_estimate'
            ? 'Creator wallet estimate'
            : 'Single-wallet attribution';

  let devHoldingsTone: MetricTone = 'unavailable';
  if (holders.creatorState !== 'unavailable' && devHoldingsValue !== 'UNAVAILABLE') {
    if (creatorCheck) {
      devHoldingsTone =
        creatorCheck.status === 'PASS' && holders.creatorState === 'verified_known'
          ? 'positive'
          : creatorCheck.status === 'UNAVAILABLE'
            ? holders.creatorState === 'below_top_holders'
              ? 'neutral'
              : 'unavailable'
            : checkStatusToTone(creatorCheck.status);
    } else if (holders.creatorState === 'verified_known') {
      devHoldingsTone = 'neutral';
    } else {
      devHoldingsTone = 'neutral';
    }
  }

  const top10Value = formatPct(holders.top10ConcentrationPct);
  let top10Tone: MetricTone = 'unavailable';
  if (top10Value !== 'UNAVAILABLE') {
    if (holders.sampleStatus !== 'complete') {
      top10Tone = top10Check?.status === 'FAIL' ? 'danger' : 'warning';
    } else if (top10Check) {
      top10Tone = checkStatusToTone(top10Check.status);
    } else {
      top10Tone = 'neutral';
    }
  }

  const largestValue = formatPct(holders.largestHolderPct);
  let largestTone: MetricTone = 'unavailable';
  if (largestValue !== 'UNAVAILABLE') {
    if (holders.sampleStatus !== 'complete') {
      largestTone = 'warning';
    } else if (top10Check?.status === 'PASS' && (holders.largestHolderPct ?? 100) < 10) {
      largestTone = 'positive';
    } else if ((holders.largestHolderPct ?? 0) >= 20 || top10Check?.status === 'FAIL') {
      largestTone = 'danger';
    } else {
      largestTone = 'neutral';
    }
  }

  const distribution: PresentedMetricItem[] = [
    {
      id: 'dev_holdings',
      label: 'Dev Holdings',
      value: devHoldingsValue,
      sub: devHoldingsSub,
      tone: devHoldingsTone,
    },
    {
      id: 'top10_concentration',
      label: 'Top 10 Concentration',
      value: top10Value,
      tone: top10Tone,
    },
    {
      id: 'largest_holder',
      label: 'Largest Holder',
      value: largestValue,
      tone: largestTone,
    },
  ];

  // Solana-only Bundle Wallet Holdings (hidden on EVM instead of implying bundle tracking applies to EVM)
  if (isSolana) {
    const bundleHoldingsValue =
      holders.bundlerHoldingPct !== null
        ? formatPct(holders.bundlerHoldingPct)
        : holders.bundlerHolderCount !== null && holders.bundlerHolderCount > 0
          ? `${holders.bundlerHolderCount} wallet${holders.bundlerHolderCount === 1 ? '' : 's'}`
          : 'UNAVAILABLE';

    const bundleHoldingsSub =
      holders.bundlerHoldingPct !== null
        ? holders.bundlerHolderCount !== null
          ? `${holders.bundlerHolderCount} bundled wallet${holders.bundlerHolderCount === 1 ? '' : 's'}`
          : undefined
        : holders.bundlerHolderCount !== null && holders.bundlerHolderCount > 0
          ? 'Holdings % unavailable'
          : undefined;

    let bundleTone: MetricTone = 'unavailable';
    if (bundleHoldingsValue !== 'UNAVAILABLE') {
      if (bundlerCheck && bundlerCheck.status !== 'UNAVAILABLE') {
        bundleTone = checkStatusToTone(bundlerCheck.status);
      } else if (holders.bundlerHoldingPct === 0 && (holders.bundlerHolderCount ?? 0) === 0) {
        bundleTone = holders.sampleStatus === 'complete' ? 'positive' : 'neutral';
      } else if ((holders.bundlerHolderCount ?? 0) > 0 || (holders.bundlerHoldingPct ?? 0) > 0) {
        bundleTone = 'warning';
      } else {
        bundleTone = 'neutral';
      }
    }

    distribution.push({
      id: 'bundle_wallet_holdings',
      label: 'Bundle Wallet Holdings',
      value: bundleHoldingsValue,
      sub: bundleHoldingsSub,
      tone: bundleTone,
    });
  }

  distribution.push({
    id: 'total_holders',
    label: 'Total Holders',
    value: totalHoldersValue,
    tone: totalHoldersTone,
    testId: 'scanner-total-holders-value',
  });

  // 3. LAUNCH & LIQUIDITY STATUS
  const ageValue = formatAge(overview.pairAgeSeconds);
  const ageTone: MetricTone =
    ageValue === 'UNAVAILABLE'
      ? 'unavailable'
      : pairAgeCheck && pairAgeCheck.status !== 'UNAVAILABLE'
        ? checkStatusToTone(pairAgeCheck.status)
        : 'neutral';

  const dexPaidValue =
    liquidity.dexPaidStatus.status === 'paid'
      ? liquidity.dexPaidStatus.approvedOrderCount !== null
        ? `Paid (${liquidity.dexPaidStatus.approvedOrderCount})`
        : 'Paid'
      : liquidity.dexPaidStatus.status === 'not_detected'
        ? 'Not Detected'
        : 'UNAVAILABLE';

  const lpValue = isPairUnresolved ? 'UNAVAILABLE' : formatPct(liquidity.lpLockedPct);
  const lpScopeSub =
    isPairUnresolved || liquidity.lpLockedPct === null
      ? isPairUnresolved
        ? 'Unresolved trading pair'
        : undefined
      : liquidity.lpScope === 'fallback_pool'
        ? 'Largest pool estimate'
        : liquidity.lpScope === 'primary_pool_matched'
          ? 'Primary pool'
          : undefined;

  let lpTone: MetricTone = 'unavailable';
  if (lpValue !== 'UNAVAILABLE') {
    if (liquidity.lpScope === 'primary_pool_matched') {
      lpTone = lpLockCheck ? checkStatusToTone(lpLockCheck.status) : 'neutral';
    } else if (liquidity.lpScope === 'fallback_pool' || liquidity.lpScope === 'unmatched') {
      lpTone = lpLockCheck?.status === 'FAIL' ? 'danger' : 'warning';
    } else {
      lpTone = lpLockCheck ? checkStatusToTone(lpLockCheck.status) : 'neutral';
    }
  }

  const launchAndLiquidity: PresentedMetricItem[] = [
    {
      id: 'pair_age',
      label: 'Launch / Pair Age',
      value: ageValue,
      tone: ageTone,
    },
  ];

  if (isSolana) {
    const bondedValue = liquidity.bondingCurve?.label ?? 'UNAVAILABLE';
    const bondedSub =
      liquidity.bondingCurve?.launchpad && liquidity.bondingCurve?.detail
        ? `${liquidity.bondingCurve.launchpad} — ${liquidity.bondingCurve.detail}`
        : liquidity.bondingCurve?.detail ?? undefined;
    const bondedTone: MetricTone =
      liquidity.bondingCurve?.status === 'migrated'
        ? 'positive'
        : liquidity.bondingCurve?.status === 'bonding_curve'
          ? 'warning'
          : 'unavailable';

    launchAndLiquidity.push({
      id: 'bonded_curve_status',
      label: 'Bonded Curve Status',
      value: bondedValue,
      sub: bondedSub,
      tone: bondedTone,
    });
  }

  launchAndLiquidity.push(
    {
      id: 'dex_paid_status',
      label: 'Paid DexScreener Status',
      value: dexPaidValue,
      tone: dexPaidValue === 'UNAVAILABLE' ? 'unavailable' : 'neutral',
      testId: 'scanner-dex-paid-status',
    },
    {
      id: 'lp_locked_burned',
      label: 'LP Locked / Burned',
      value: lpValue,
      sub: lpScopeSub,
      tone: lpTone,
    }
  );

  // EVM-only supported provider evidence (Contract Verified / verified Tax only if provided)
  if (!isSolana) {
    const openSourceInd = report.contractSecurity?.indicators?.find((i) => i.id === 'open_source');
    if (openSourceInd) {
      launchAndLiquidity.push({
        id: 'contract_verified',
        label: 'Contract Verified',
        value: openSourceInd.status === 'UNAVAILABLE' ? 'UNAVAILABLE' : openSourceInd.value,
        tone: checkStatusToTone(openSourceInd.status),
      });
    }

    const taxInd = report.tradingRisks?.indicators?.find(
      (i) => (i.id === 'buy_sell_tax' || i.id === 'trade_tax') && i.status !== 'UNAVAILABLE'
    );
    if (taxInd) {
      launchAndLiquidity.push({
        id: 'buy_sell_tax',
        label: taxInd.label,
        value: taxInd.value,
        tone: checkStatusToTone(taxInd.status),
      });
    }
  }

  return {
    market,
    totalHoldersValue,
    totalHoldersTone,
    distribution,
    launchAndLiquidity,
  };
}
