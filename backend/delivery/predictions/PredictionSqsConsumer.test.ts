import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOverCompletedEvent } from './PredictionSqsConsumer.js';

test('parses valid raw OVER_COMPLETED messages', () => {
  assert.deepEqual(
    parseOverCompletedEvent(
      JSON.stringify({
        eventType: 'OVER_COMPLETED',
        matchId: 'demo',
        matchCycle: 1,
        innings: 1,
        over: 7,
        totalRuns: 8,
        lastBallSeq: 42,
      }),
    ),
    {
      eventType: 'OVER_COMPLETED',
      matchId: 'demo',
      matchCycle: 1,
      innings: 1,
      over: 7,
      totalRuns: 8,
      lastBallSeq: 42,
    },
  );
});

test('rejects malformed or out-of-range over events', () => {
  assert.throws(() => parseOverCompletedEvent('not-json'));
  assert.throws(() =>
    parseOverCompletedEvent(
      JSON.stringify({
        eventType: 'OVER_COMPLETED',
        matchId: 'demo',
        matchCycle: 1,
        innings: 1,
        over: 21,
        totalRuns: 8,
        lastBallSeq: 42,
      }),
    ),
  );
});

test('ignores ball-generation events delivered to the filtered queue', () => {
  assert.equal(
    parseOverCompletedEvent(JSON.stringify({ eventType: 'BALL_GENERATED' })),
    null,
  );
});
