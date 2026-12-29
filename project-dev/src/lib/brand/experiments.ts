import { getAllExperiments } from '@/lib/experiments/data';
import { getTokenLaunchState, tokenConfig } from '@/lib/config/token';

export type ExperimentStageStatus = 'LIVE' | 'IN_PROGRESS' | 'SEALED' | 'LOCKED';

export interface ExperimentRecordLegacy {
  id: string;
  number: number;
  title: string;
  status: ExperimentStageStatus;
  headline: string;
  summary: string;
  artworkSrc?: string;
  artworkAlt?: string;
}

export function isPrelaunchBrandMode(): boolean {
  return !getTokenLaunchState().isBuyLive;
}

export const TOTAL_DOCUMENTED_EXPERIMENTS = 50;

export function getFeaturedExperiment(): ExperimentRecordLegacy {
  const tokenState = getTokenLaunchState();
  const [exp01] = getAllExperiments();
  return {
    id: exp01.code,
    number: exp01.number,
    title: exp01.title,
    status: tokenState.isBuyLive ? 'LIVE' : 'IN_PROGRESS',
    headline:
      tokenState.isBuyLive && !isPrelaunchBrandMode()
        ? tokenConfig.ticker
          ? `EXP01 ${tokenConfig.ticker} LIVE`
          : 'EXP01 LIVE'
        : 'EXP01 // LAUNCHING — EXPERIMENT 01',
    summary: exp01.summary,
    artworkSrc: exp01.artworkSrc,
    artworkAlt: exp01.artworkAlt,
  };
}
