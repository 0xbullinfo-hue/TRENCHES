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
  entryMc: string;
  peakMc: string;
  dexUrl: string;
  summary: string;
  recordStatus: 'ILLUSTRATIVE';
  isIllustrative: true;
}

/**
 * Static illustrative preview cards displayed on the homepage ONLY when no genuine
 * resolved calls exist in the authoritative ledger.
 *
 * Must never be persisted to `ledger_entries`, counted in `computePerformanceStats`,
 * or treated as live or resolved TRENCHLABS trade results.
 */
export const ILLUSTRATIVE_PIPELINE_EXAMPLES: readonly IllustrativePipelineExample[] = [
  {
    id: 'exp-01-lity',
    serialTag: 'EXP01',
    name: 'LITY Protocol',
    ticker: '$LITY',
    chain: 'BSC',
    logoUrl:
      'https://cdn.dexscreener.com/cms/images/gZf7k7pcCQwCEpE7?width=800&height=800&quality=95&format=auto',
    contractAddress: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8',
    pairAddress: '0x91727e4485542612e9ed4293d1021414dbf5e588',
    peakMultiple: '12.1x',
    entryMc: '$580K',
    peakMc: '$7.0M',
    dexUrl: 'https://dexscreener.com/bsc/0x91727e4485542612e9ed4293d1021414dbf5e588',
    summary:
      'Example card format for a BSC liquidity routing token showing how contract formatting, entry market cap baseline, and peak valuation multiple are structured.',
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
      'https://cdn.dexscreener.com/cms/images/16c7530aeb312896c9f5c0f6079168064e8d2d53a52a1b9cd9135b66e50d0670?width=800&height=800&quality=95&format=auto',
    contractAddress: '0x61Fc93c7C070B32B1b1479B86056d8Ec1D7125BD',
    pairAddress: '0xa02e8735cdc35aea44a770cb511513826e6c68c5',
    peakMultiple: '7.0x',
    entryMc: '$880K',
    peakMc: '$6.2M',
    dexUrl: 'https://dexscreener.com/bsc/0xa02e8735cdc35aea44a770cb511513826e6c68c5',
    summary:
      'Example card format for a BNB Chain token illustrating reference entry valuation, peak valuation comparison, and direct pair inspection link.',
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
      'https://cdn.dexscreener.com/cms/images/1lL2cKq6H5rbcLWC?width=800&height=800&quality=95&format=auto',
    contractAddress: '0x5056d8DFf13388813e4BA9B26375aef658E0044F',
    pairAddress: '0xe8d2a16a9526ca7706c4a13e8b119416791c99b0',
    peakMultiple: '15.0x',
    entryMc: '$8.0K',
    peakMc: '$120K',
    dexUrl: 'https://dexscreener.com/bsc/0xe8d2a16a9526ca7706c4a13e8b119416791c99b0',
    summary:
      'Example card format for a micro-cap BNB Chain token demonstrating how low-cap entry baselines and peak valuation multiples are displayed.',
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
      'https://cdn.dexscreener.com/cms/images/WlCy7-OsXhVq_zw0?width=800&height=800&quality=95&format=auto',
    contractAddress: '0x5963dbDC6BB18f9F1AFc07C0Cb8EBF354dB24cbB',
    pairAddress: '0x2d6025e3d98fa8d0406267dc5a06694371c93c12',
    peakMultiple: '2.6x',
    entryMc: '$21K',
    peakMc: '$55K',
    dexUrl: 'https://dexscreener.com/bsc/0x2d6025e3d98fa8d0406267dc5a06694371c93c12',
    summary:
      'Example card format for a BSC community token illustrating standardized contract copy controls and non-realised peak valuation labeling.',
    recordStatus: 'ILLUSTRATIVE',
    isIllustrative: true,
  },
];

export const ILLUSTRATIVE_PREVIEW_IDS = new Set<string>(
  ILLUSTRATIVE_PIPELINE_EXAMPLES.map((item) => item.id)
);
