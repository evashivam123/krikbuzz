import assert from 'node:assert/strict';
import test from 'node:test';
import { MatchCycleCleanupWorker } from './MatchCycleCleanupWorker.js';
import type { MatchCycleCompletedEvent } from '../../models/match/OutboxEvent.js';
import type { MatchCycleCleanupRepository } from '../../repository/match/MatchCycleCleanupRepository.js';
import type { RecentBallCacheService } from './RecentBallCacheService.js';

const event: MatchCycleCompletedEvent = {
  eventType: 'MATCH_CYCLE_COMPLETED',
  matchId: 'demo',
  matchCycle: 1,
  nextMatchCycle: 2,
  completedAt: new Date().toISOString(),
};

test('defers cleanup until cycle processing finishes', async () => {
  let cacheClears = 0;
  const worker = new MatchCycleCleanupWorker(
    { cleanupCycle: async () => false } satisfies Pick<MatchCycleCleanupRepository, 'cleanupCycle'>,
    {
      removeCycle: async () => {
        cacheClears += 1;
        return 0;
      },
    } satisfies Pick<RecentBallCacheService, 'removeCycle'>,
  );

  assert.equal(await worker.process(event), false);
  assert.equal(cacheClears, 0);
});

test('removes the previous cycle cache only after MongoDB cleanup succeeds', async () => {
  const removed: Array<[string, number]> = [];
  const worker = new MatchCycleCleanupWorker(
    { cleanupCycle: async () => true } satisfies Pick<MatchCycleCleanupRepository, 'cleanupCycle'>,
    {
      removeCycle: async (matchId, matchCycle) => {
        removed.push([matchId, matchCycle]);
        return 2;
      },
    } satisfies Pick<RecentBallCacheService, 'removeCycle'>,
  );

  assert.equal(await worker.process(event), true);
  assert.deepEqual(removed, [['demo', 1]]);
});

test('keeps the message retryable when cache cleanup fails', async () => {
  const worker = new MatchCycleCleanupWorker(
    { cleanupCycle: async () => true } satisfies Pick<MatchCycleCleanupRepository, 'cleanupCycle'>,
    {
      removeCycle: async () => {
        throw new Error('Redis unavailable');
      },
    } satisfies Pick<RecentBallCacheService, 'removeCycle'>,
  );

  await assert.rejects(worker.process(event), /Redis unavailable/);
});
