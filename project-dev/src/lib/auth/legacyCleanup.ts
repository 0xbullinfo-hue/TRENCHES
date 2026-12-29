const LEGACY_VERIFICATION_PREFIXES = [
  'trenches_verified',
  'trenches_verify_dismissed',
] as const;

/**
 * Amendment 04 §11: Remove legacy client-side verification flags on bootstrap.
 * Removes ONLY matching keys and leaves all unrelated storage intact.
 */
export function cleanupLegacyVerificationStorage(storage?: Storage | null): string[] {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;

  if (!target) return [];

  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (!key) continue;
      if (LEGACY_VERIFICATION_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      target.removeItem(key);
    }
  } catch {
    return [];
  }

  return keysToRemove;
}
