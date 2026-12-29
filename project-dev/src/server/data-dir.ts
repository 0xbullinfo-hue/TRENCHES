import path from 'path';

/**
 * Resolves the authoritative local persistence directory.
 * Defaults to `<cwd>/data`, and honors `TRENCH_DATA_DIR` so automated tests
 * and isolated workers never read from or mutate shared repository `data/`.
 */
export function getTrenchDataDir(): string {
  const override = process.env.TRENCH_DATA_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(process.cwd(), 'data');
}

export function resolveDataPath(...segments: string[]): string {
  return path.join(getTrenchDataDir(), ...segments);
}
