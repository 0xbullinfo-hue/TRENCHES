import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createCampaign,
  submitCampaignCompletion,
} from '../../src/server/campaigns-data.ts';
import {
  buildNotificationIdempotencyKey,
  buildRewardIdempotencyKey,
  ensureCampaignSubmissionSideEffects,
  getSideEffectEvent,
} from '../../src/server/campaign-side-effects.ts';

function snapshotDir(dirPath) {
  if (!fs.existsSync(dirPath)) return { count: 0, hash: 'MISSING' };
  const files = fs
    .readdirSync(dirPath)
    .sort()
    .map((name) => {
      const full = path.join(dirPath, name);
      const st = fs.statSync(full);
      const h = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      return `${name}|${st.size}|${h}`;
    });
  const agg = crypto.createHash('sha256').update(files.join('\n')).digest('hex');
  return { count: files.length, hash: agg };
}

test('Campaign data isolation: TRENCH_DATA_DIR routes all writes away from shared data/campaign_side_effects', async () => {
  const sharedSideEffectsDir = path.join(process.cwd(), 'data', 'campaign_side_effects');
  const before = snapshotDir(sharedSideEffectsDir);

  const prevDir = process.env.TRENCH_DATA_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-isolation-test-'));
  process.env.TRENCH_DATA_DIR = tmpDir;

  try {
    const camp = await createCampaign({
      title: 'Isolation Test Campaign',
      description: 'Proves TRENCH_DATA_DIR prevents shared writes',
      tweetUrl: 'https://x.com/trench/status/999999',
      rewardAmount: '100',
      postedBy: 'AdminWallet11111111111111111111111111111111',
    });

    const subRes = await submitCampaignCompletion({
      campaignId: camp.id,
      walletAddress: '4Nd1mBQtrMJVYVfKf2PJy9NZRa2rKKy79xU58N56pump',
      xHandle: '@iso_tester',
      xRetweetLink: 'https://x.com/iso_tester/status/1',
      challengeId: `iso_${crypto.randomBytes(6).toString('hex')}`,
    });

    assert.equal(subRes.ok, true);
    const seRes = await ensureCampaignSubmissionSideEffects({
      submission: subRes.submission,
      campaign: camp,
    });
    assert.equal(seRes.ok, true);
    const rewardKey = buildRewardIdempotencyKey(subRes.submission.id);
    const notifyKey = buildNotificationIdempotencyKey(subRes.submission.id);
    assert.ok(await getSideEffectEvent(rewardKey));
    assert.ok(await getSideEffectEvent(notifyKey));

    // Confirm files were written inside tmpDir ONLY
    const tmpSideEffectsDir = path.join(tmpDir, 'campaign_side_effects');
    assert.equal(fs.existsSync(tmpSideEffectsDir), true);
    assert.equal(fs.readdirSync(tmpSideEffectsDir).length, 2);

    // Confirm shared data/campaign_side_effects is byte-for-byte identical
    const after = snapshotDir(sharedSideEffectsDir);
    assert.equal(after.count, before.count, 'Shared campaign_side_effects count must never change');
    assert.equal(after.hash, before.hash, 'Shared campaign_side_effects aggregate hash must never change');
  } finally {
    if (prevDir === undefined) delete process.env.TRENCH_DATA_DIR;
    else process.env.TRENCH_DATA_DIR = prevDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
