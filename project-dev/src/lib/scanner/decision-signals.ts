import type {
  PublicFindingCard,
  PublicScanReportOkResponse,
} from './public-report-types';

export type AttentionSeverity = 'CRITICAL' | 'FAIL' | 'WARN';

export interface DecisionAttentionItem {
  id: string;
  name: string;
  status: AttentionSeverity;
  reason: string;
  evidence: string | null;
}

export interface DecisionDrawerItem {
  id: string;
  name: string;
  status: 'PASS' | 'UNAVAILABLE' | 'INFO';
  reason: string;
  evidence: string | null;
}

export interface DecisionSignalBuckets {
  attentionItems: DecisionAttentionItem[];
  passItems: DecisionDrawerItem[];
  infoItems: DecisionDrawerItem[];
}

function collectUniqueChecks(report: PublicScanReportOkResponse): PublicFindingCard[] {
  const byId = new Map<string, PublicFindingCard>();
  const allSections = [
    report.contractSecurity?.checks ?? [],
    report.tradingRisks?.checks ?? [],
    report.holders?.checks ?? [],
    report.liquidity?.checks ?? [],
  ];

  for (const list of allSections) {
    for (const check of list) {
      if (!check || !check.id) continue;
      if (!byId.has(check.id)) {
        byId.set(check.id, check);
      }
    }
  }

  return Array.from(byId.values());
}

function normalizeTitleKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function poolConsistencyNotice(
  state: PublicScanReportOkResponse['liquidity']['poolConsistency'] | undefined
): string | null {
  switch (state) {
    case 'discrepancy_detected':
      return 'Market and security providers reported conflicting liquidity measurements across pools.';
    case 'stale_data':
      return 'Liquidity pool observations may reflect stale upstream indexing.';
    case 'incomplete_indexing':
      return 'Provider pool indexing is incomplete for this token.';
    case 'unmatched_pool':
      return 'Primary market pair could not be matched directly inside security pool records.';
    default:
      return null;
  }
}

/**
 * Derives Decision Signal categories from normalized report checks without
 * duplicating entries, upgrading UNAVAILABLE to PASS, or inventing passing checks.
 */
export function buildDecisionSignalBuckets(
  report: PublicScanReportOkResponse
): DecisionSignalBuckets {
  const normalizedChecks = collectUniqueChecks(report);
  const seenAttentionTitles = new Set<string>();
  const attentionItems: DecisionAttentionItem[] = [];

  // 1. Critical risk overrides remain distinctly tagged as CRITICAL.
  for (let i = 0; i < (report.assessment.criticalAlerts?.length ?? 0); i += 1) {
    const alert = report.assessment.criticalAlerts[i];
    const title = alert.title.trim();
    const key = normalizeTitleKey(title);
    if (!title || seenAttentionTitles.has(key)) continue;
    seenAttentionTitles.add(key);
    attentionItems.push({
      id: `critical-${i}-${key.replace(/[^a-z0-9]+/g, '_')}`,
      name: title,
      status: 'CRITICAL',
      reason: alert.whatDetected || alert.whyItMatters,
      evidence: alert.potentialRisk || null,
    });
  }

  // 2. Normalized failed & warning checks (deduplicated against critical alerts & keyFindings).
  const checkWarnings = normalizedChecks
    .filter((c) => c.status === 'FAIL' || c.status === 'WARN')
    .sort((a, b) => (a.status === 'FAIL' ? -1 : 1) - (b.status === 'FAIL' ? -1 : 1));

  const findingSources =
    checkWarnings.length > 0
      ? checkWarnings
      : (report.assessment.keyFindings ?? []).filter(
          (c) => c.status === 'FAIL' || c.status === 'WARN'
        );

  for (const check of findingSources) {
    const key = normalizeTitleKey(check.title);
    if (!key || seenAttentionTitles.has(key)) continue;
    seenAttentionTitles.add(key);
    attentionItems.push({
      id: check.id,
      name: check.title,
      status: check.status === 'FAIL' ? 'FAIL' : 'WARN',
      reason: check.summary,
      evidence:
        check.whatDetected && check.whatDetected !== check.summary ? check.whatDetected : null,
    });
  }

  // Preserve standalone risk/warning decision signals only when neither normalized checks nor keyFindings surfaced them.
  if (attentionItems.length === 0 && report.decision?.signals) {
    for (let i = 0; i < report.decision.signals.length; i += 1) {
      const sig = report.decision.signals[i];
      if (sig.tone !== 'RISK' && sig.tone !== 'WARNING') continue;
      const parts = sig.label.split('—');
      const title = (parts[0] ?? sig.label).trim();
      const key = normalizeTitleKey(title);
      if (!key || seenAttentionTitles.has(key)) continue;
      seenAttentionTitles.add(key);
      attentionItems.push({
        id: `signal-${i}`,
        name: title,
        status: sig.tone === 'RISK' ? 'FAIL' : 'WARN',
        reason: parts.length > 1 ? parts.slice(1).join('—').trim() : sig.label,
        evidence: null,
      });
    }
  }

  // 3. PASS signals — strictly derived from normalized PASS checks (never synthesized).
  const passItems: DecisionDrawerItem[] = normalizedChecks
    .filter((c) => c.status === 'PASS')
    .map((c) => ({
      id: c.id,
      name: c.title,
      status: 'PASS',
      reason: c.summary,
      evidence: c.whatDetected && c.whatDetected !== c.summary ? c.whatDetected : null,
    }));

  // 4. INFO & UNAVAILABLE signals — normalized unavailable checks + unavailableAreas (deduped) + informational notices.
  const infoItems: DecisionDrawerItem[] = [];
  const seenInfoTitles = new Set<string>();

  for (const check of normalizedChecks) {
    if (check.status !== 'UNAVAILABLE') continue;
    const key = normalizeTitleKey(check.title);
    if (!key || seenInfoTitles.has(key)) continue;
    seenInfoTitles.add(key);
    infoItems.push({
      id: check.id,
      name: check.title,
      status: 'UNAVAILABLE',
      reason: check.whatDetected || check.summary,
      evidence: check.whyItMatters || null,
    });
  }

  for (let i = 0; i < (report.assessment.unavailableAreas?.length ?? 0); i += 1) {
    const area = report.assessment.unavailableAreas[i];
    const key = normalizeTitleKey(area.title);
    if (!key || seenInfoTitles.has(key)) continue;
    seenInfoTitles.add(key);
    infoItems.push({
      id: `unavailable-area-${i}`,
      name: area.title,
      status: 'UNAVAILABLE',
      reason: area.reason,
      evidence: null,
    });
  }

  if (report.assessment.providerNotice) {
    const key = normalizeTitleKey('Security Provider Coverage');
    if (!seenInfoTitles.has(key)) {
      seenInfoTitles.add(key);
      infoItems.push({
        id: 'info-provider-notice',
        name: 'Security Provider Coverage',
        status: 'INFO',
        reason: report.assessment.providerNotice,
        evidence: null,
      });
    }
  }

  const liquidityNotice = poolConsistencyNotice(report.liquidity?.poolConsistency);
  if (liquidityNotice) {
    const key = normalizeTitleKey('Liquidity Pool Indexing');
    if (!seenInfoTitles.has(key)) {
      seenInfoTitles.add(key);
      infoItems.push({
        id: 'info-pool-consistency',
        name: 'Liquidity Pool Indexing',
        status: 'INFO',
        reason: liquidityNotice,
        evidence: null,
      });
    }
  }

  if (report.holders?.sampleStatus === 'partial_sample') {
    const key = normalizeTitleKey('Holder Sample Scope');
    if (!seenInfoTitles.has(key)) {
      seenInfoTitles.add(key);
      infoItems.push({
        id: 'info-holder-sample',
        name: 'Holder Sample Scope',
        status: 'INFO',
        reason: 'Holder concentration metrics reflect a partial top-holder sample returned by the provider.',
        evidence: null,
      });
    }
  }

  return {
    attentionItems,
    passItems,
    infoItems,
  };
}
