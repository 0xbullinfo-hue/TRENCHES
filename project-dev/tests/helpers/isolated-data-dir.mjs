import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

/**
 * Isolates a test file's persistence layer inside a unique OS temp directory
 * by setting `process.env.TRENCH_DATA_DIR`, and cleans up ONLY that temp dir
 * on teardown. Prevents tests from ever writing to shared repository `data/`.
 */
export function useIsolatedDataDir(prefix = 'trench-test-') {
  const prevDir = process.env.TRENCH_DATA_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  process.env.TRENCH_DATA_DIR = tmpDir;

  after(() => {
    if (prevDir === undefined) {
      delete process.env.TRENCH_DATA_DIR;
    } else {
      process.env.TRENCH_DATA_DIR = prevDir;
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows handle cleanup races
    }
  });

  return tmpDir;
}
