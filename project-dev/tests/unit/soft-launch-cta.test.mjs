import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Landing Page Header: Pre-launch status communicates wallet readiness without fake disabled CTA while connected DASHBOARD link remains active', () => {
  const headerSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/PublicHeader.tsx'),
    'utf8'
  );
  assert.ok(headerSrc.includes('WALLET ACCESS: PRE-LAUNCH'));
  assert.ok(!headerSrc.includes('CONNECT WALLET · LIVE SOON'));
  assert.ok(
    headerSrc.includes('href="/dashboard"') && headerSrc.includes('DASHBOARD ({shortAddress})'),
    'Authorized connected dashboard navigation must remain intact'
  );
});

test('Landing Page TierSection & TierCard: Locked Member and Pro tiers show launch status notices instead of disabled CTA buttons', () => {
  const tierSectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/landing/TierSection.tsx'),
    'utf8'
  );
  const tierCardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/landing/TierCard.tsx'),
    'utf8'
  );
  assert.ok(tierSectionSrc.includes('ctaLabel="Wallet verification opens at launch"'));
  assert.ok(tierSectionSrc.includes('ctaLabel="StakePoint staking opens at launch"'));
  assert.ok(tierSectionSrc.includes('ctaDisabled={true}'));
  assert.ok(tierCardSrc.includes('role="note"'));
  assert.ok(!tierCardSrc.includes('disabled'));
});

test('Non-landing pages (Dashboard, TerminalHeader, LockedTerminal, StakeForm, StakePointCard) remain unmodified and functional', () => {
  const dashboardPageSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(terminal)/dashboard/page.tsx'),
    'utf8'
  );
  const lockedSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/LockedTerminal.tsx'),
    'utf8'
  );
  const terminalHeaderSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/TerminalHeader.tsx'),
    'utf8'
  );
  const stakeFormSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/stake/StakeForm.tsx'),
    'utf8'
  );
  const stakePointCardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/staking/StakePointCard.tsx'),
    'utf8'
  );

  assert.ok(!dashboardPageSrc.includes('PUBLIC_DASHBOARD_ENABLED'));
  assert.ok(lockedSrc.includes('onClick={connectWallet}'));
  assert.ok(!lockedSrc.includes('LIVE SOON'));
  assert.ok(terminalHeaderSrc.includes('onClick={connectWallet}'));
  assert.ok(!terminalHeaderSrc.includes('LIVE SOON'));
  assert.ok(!stakeFormSrc.includes('LIVE SOON'));
  assert.ok(!stakePointCardSrc.includes('LIVE SOON'));
});
