import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { resolveDataPath } from '@/server/data-dir';
import {
  isKvConfigured,
  kvGet,
  kvLock,
  kvRenewLock,
  kvSet,
  kvSetIfLocked,
  kvUnlock,
  kvVerifyLock,
} from '@/server/kv';
import type { ExperimentOverride } from '@/lib/experiments/resolve';

export const EXPERIMENTS_KV_KEY = 'trench:experiments:v1';
export const EXPERIMENTS_LOCK_KEY = 'trench:experiments:lock';
const DEFAULT_LOCK_TTL_SEC = 45;

interface LockContext {
  token: string;
  isDistributed: boolean;
  lost: boolean;
  lostReason?: string;
  setProtected: (dataKey: string, value: string) => Promise<boolean>;
}

const experimentsLockStorage = new AsyncLocalStorage<LockContext>();
let inProcessLockChain: Promise<void> = Promise.resolve();

function getExperimentsFilePath(): string {
  return resolveDataPath('experiments.json');
}

export function isExperimentsFilePersistenceAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ALLOW_FILE_PERSISTENCE === 'true') return true;
  if (env.NODE_ENV === 'production') return false;
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withExperimentsLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = inProcessLockChain.catch(() => undefined);
  const run = prev.then(async () => {
    if (!isKvConfigured()) {
      return experimentsLockStorage.run(
        {
          token: 'local',
          isDistributed: false,
          lost: false,
          setProtected: async () => false,
        },
        fn
      );
    }

    const token = crypto.randomBytes(16).toString('hex');
    let acquired = false;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      acquired = await kvLock(EXPERIMENTS_LOCK_KEY, token, DEFAULT_LOCK_TTL_SEC);
      if (acquired) break;
      await sleep(120);
    }
    if (!acquired) {
      throw new Error('Experiments store busy, retry shortly');
    }

    const ctx: LockContext = {
      token,
      isDistributed: true,
      lost: false,
      setProtected: async (dataKey: string, value: string) => {
        if (ctx.lost) return false;
        const ok = await kvSetIfLocked(EXPERIMENTS_LOCK_KEY, token, dataKey, value);
        if (!ok) {
          ctx.lost = true;
          ctx.lostReason = 'Experiments store lock ownership lost before save';
        }
        return ok;
      },
    };

    const renewTimer = setInterval(async () => {
      if (ctx.lost) return;
      try {
        const stillValid = await kvVerifyLock(EXPERIMENTS_LOCK_KEY, token);
        const renewed = stillValid
          ? await kvRenewLock(EXPERIMENTS_LOCK_KEY, token, DEFAULT_LOCK_TTL_SEC)
          : false;
        if (!renewed) {
          ctx.lost = true;
          ctx.lostReason = 'Experiments lock renewal failed';
          clearInterval(renewTimer);
        }
      } catch {
        ctx.lost = true;
        ctx.lostReason = 'Experiments lock renewal error';
        clearInterval(renewTimer);
      }
    }, Math.floor((DEFAULT_LOCK_TTL_SEC * 1000) / 3));

    if (typeof renewTimer.unref === 'function') {
      renewTimer.unref();
    }

    try {
      const result = await experimentsLockStorage.run(ctx, fn);
      if (ctx.lost) {
        throw new Error(ctx.lostReason || 'Experiments lock ownership lost during execution');
      }
      return result;
    } finally {
      clearInterval(renewTimer);
      await kvUnlock(EXPERIMENTS_LOCK_KEY, token).catch(() => false);
    }
  });

  inProcessLockChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function loadExperimentOverrides(): Promise<Record<string, ExperimentOverride>> {
  if (isKvConfigured()) {
    const raw = await kvGet(EXPERIMENTS_KV_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Corrupt experiments store in KV');
    }
    return parsed as Record<string, ExperimentOverride>;
  }

  if (!isExperimentsFilePersistenceAllowed()) {
    throw new Error(
      'Persistence not configured for experiments. Configure Redis KV or ALLOW_FILE_PERSISTENCE=true.'
    );
  }

  const filePath = getExperimentsFilePath();
  if (!fs.existsSync(filePath)) return {};
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Corrupt experiments store file');
  }
  return parsed as Record<string, ExperimentOverride>;
}

export async function saveExperimentOverrides(
  overrides: Record<string, ExperimentOverride>
): Promise<{ success: boolean; error?: string }> {
  try {
    const ctx = experimentsLockStorage.getStore();
    if (ctx && ctx.isDistributed) {
      if (ctx.lost) {
        return { success: false, error: ctx.lostReason || 'Experiments lock lost' };
      }
      const ok = await ctx.setProtected(EXPERIMENTS_KV_KEY, JSON.stringify(overrides));
      if (!ok) {
        return { success: false, error: ctx.lostReason || 'Experiments lock lost before save' };
      }
      return { success: true };
    }

    if (isKvConfigured()) {
      await kvSet(EXPERIMENTS_KV_KEY, JSON.stringify(overrides));
      return { success: true };
    }

    if (!isExperimentsFilePersistenceAllowed()) {
      return {
        success: false,
        error:
          'Persistence not configured for experiments. Configure Redis KV or ALLOW_FILE_PERSISTENCE=true.',
      };
    }

    const filePath = getExperimentsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(overrides, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || 'Failed to save experiment overrides',
    };
  }
}

export function defaultPublicAssetExists(publicRelPath: string): boolean {
  if (!publicRelPath || typeof publicRelPath !== 'string') return false;
  const rel = publicRelPath.replace(/^\/+/, '');
  const full = path.resolve(process.cwd(), 'public', rel);
  const publicRoot = path.resolve(process.cwd(), 'public');
  if (!full.startsWith(publicRoot + path.sep) && full !== publicRoot) {
    return false;
  }
  return fs.existsSync(full);
}
