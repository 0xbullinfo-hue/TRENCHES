export interface IllustrativePipelineExample {
  id: string;
  serialTag: string;
  name: string;
  ticker: string;
  chain: 'BSC';
  logoUrl: string;
  contractAddress: string;
  pairAddress: string;
  peakMultiple: string;
  profitMultiple: string;
  entryMc: string;
  peakMc: string;
  netGain: string;
  callDate: string;
  tpMilestones: string;
  dexUrl: string;
  summary: string;
  recordStatus: 'ILLUSTRATIVE';
  isIllustrative: true;
}

/**
 * Static Incubator Pipeline showcase cards mirrored between the homepage
 * `#pipeline-section` and `/ledger` preview section matching
 * `https://www.trenchlabshq.xyz/#pipeline-section`.
 *
 * Must never be persisted to `ledger_entries`, counted in `computePerformanceStats`,
 * or merged as resolved calls in `getPublicLedgerData`.
 */
export const ILLUSTRATIVE_PIPELINE_EXAMPLES: readonly IllustrativePipelineExample[] = [
  {
    id: 'exp-01-lity',
    serialTag: 'EXP01',
    name: 'LITY Protocol',
    ticker: '$LITY',
    chain: 'BSC',
    logoUrl:
      'https://cdn.dexscreener.com/cms/images/gZf7k7pcCQwCEpE7?width=128&height=128&quality=85&format=auto',
    contractAddress: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8',
    pairAddress: '0x91727e4485542612e9ed4293d1021414dbf5e588',
    peakMultiple: '12.1x',
    profitMultiple: '12.1x',
    entryMc: '$580K',
    peakMc: '$7.0M',
    netGain: '+1,106%',
    callDate: 'Oct 2026',
    tpMilestones: 'TP1 (2x) • TP2 (5x) • TP3 (10x) Hit',
    dexUrl: 'https://dexscreener.com/bsc/0x91727e4485542612e9ed4293d1021414dbf5e588',
    summary:
      'Decentralized AI liquidity routing & bridge protocol on BSC. Early alpha call alerted to Lab members at $580K market cap before a massive multi-million run surging to a $7.0M peak (12.1x profit).',
    recordStatus: 'ILLUSTRATIVE',
    isIllustrative: true,
  },
  {
    id: 'exp-02-bc400',
    serialTag: 'EXP02',
    name: 'BITCOIN CULTIVATOR 400',
    ticker: '$BC400',
    chain: 'BSC',
    logoUrl:
      'https://cdn.dexscreener.com/cms/images/16c7530aeb312896c9f5c0f6079168064e8d2d53a52a1b9cd9135b66e50d0670?width=128&height=128&quality=85&format=auto',
    contractAddress: '0x61Fc93c7C070B32B1b1479B86056d8Ec1D7125BD',
    pairAddress: '0xa02e8735cdc35aea44a770cb511513826e6c68c5',
    peakMultiple: '7.0x',
    profitMultiple: '7.0x',
    entryMc: '$880K',
    peakMc: '$6.2M',
    netGain: '+604%',
    callDate: 'Oct 2026',
    tpMilestones: 'TP1 (2x) • TP2 (5x) Hit',
    dexUrl: 'https://dexscreener.com/bsc/0xa02e8735cdc35aea44a770cb511513826e6c68c5',
    summary:
      'Bitcoin Cultivator 400 algorithmic yield and tokenized farming protocol on BNB Chain. Dispatched at $880K entry before climbing aggressively into price discovery to a $6.2M peak (7.0x profit).',
    recordStatus: 'ILLUSTRATIVE',
    isIllustrative: true,
  },
  {
    id: 'exp-03-water',
    serialTag: 'EXP03',
    name: 'Clean Water',
    ticker: '$WATER',
    chain: 'BSC',
    logoUrl:
      'https://cdn.dexscreener.com/cms/images/1lL2cKq6H5rbcLWC?width=128&height=128&quality=85&format=auto',
    contractAddress: '0x5056d8DFf13388813e4BA9B26375aef658E0044F',
    pairAddress: '0xe8d2a16a9526ca7706c4a13e8b119416791c99b0',
    peakMultiple: '15.0x',
    profitMultiple: '15.0x',
    entryMc: '$8.0K',
    peakMc: '$120K',
    netGain: '+1,400%',
    callDate: 'Nov 2026',
    tpMilestones: 'TP1 (2x) • TP2 (5x) • TP3 (10x) Hit',
    dexUrl: 'https://dexscreener.com/bsc/0xe8d2a16a9526ca7706c4a13e8b119416791c99b0',
    summary:
      'Clean Water Foundation real-world impact charity ecosystem on BNB Chain. Ultra micro-cap entry called at just $8K market cap before an explosive parabolic 15x run to $120K peak (15.0x profit).',
    recordStatus: 'ILLUSTRATIVE',
    isIllustrative: true,
  },
  {
    id: 'exp-04-azuki',
    serialTag: 'EXP04',
    name: 'AZUKI ANIME',
    ticker: '$AZUKI',
    chain: 'BSC',
    logoUrl:
      'https://cdn.dexscreener.com/cms/images/WlCy7-OsXhVq_zw0?width=128&height=128&quality=85&format=auto',
    contractAddress: '0x5963dbDC6BB18f9F1AFc07C0Cb8EBF354dB24cbB',
    pairAddress: '0x2d6025e3d98fa8d0406267dc5a06694371c93c12',
    peakMultiple: '2.6x',
    profitMultiple: '2.6x',
    entryMc: '$21K',
    peakMc: '$55K',
    netGain: '+162%',
    callDate: 'Nov 2026',
    tpMilestones: 'TP1 (2x) Hit',
    dexUrl: 'https://dexscreener.com/bsc/0x2d6025e3d98fa8d0406267dc5a06694371c93c12',
    summary:
      'Community-driven anime culture and gaming brand coin on BSC. Quick-trigger trench momentum call alerted at $21K entry, successfully hitting take-profit targets at $55K peak (2.6x profit).',
    recordStatus: 'ILLUSTRATIVE',
    isIllustrative: true,
  },
];

export const ILLUSTRATIVE_PREVIEW_IDS = new Set<string>(
  ILLUSTRATIVE_PIPELINE_EXAMPLES.map((item) => item.id)
);
