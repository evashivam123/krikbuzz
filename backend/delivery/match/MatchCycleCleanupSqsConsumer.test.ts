import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMatchCycleCompletedEvent } from './MatchCycleCleanupSqsConsumer.js';

test('parses valid SNS-wrapped match-cycle completion messages', () => {
  const event = {
    eventType: 'MATCH_CYCLE_COMPLETED',
    matchId: 'demo',
    matchCycle: 1,
    nextMatchCycle: 2,
    completedAt: '2026-12-23T00:00:00.000Z',
  };
  assert.deepEqual(
    parseMatchCycleCompletedEvent(JSON.stringify({ Message: JSON.stringify(event) })),
    event,
  );
});

test('ignores unrelated SNS events and rejects malformed cycle completion events', () => {
  assert.equal(
    parseMatchCycleCompletedEvent(JSON.stringify({ eventType: 'BALL_GENERATED' })),
    null,
  );
  assert.throws(
    () => parseMatchCycleCompletedEvent(JSON.stringify({
      eventType: 'MATCH_CYCLE_COMPLETED',
      matchId: 'demo',
      matchCycle: 2,
      nextMatchCycle: 3,
      completedAt: 'invalid',
    })),
    /invalid matchId, cycle or timestamp/,
  );
});
