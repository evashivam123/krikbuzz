import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError } from '../../errors/HttpError.js';
import { createInitialMatchState } from '../match/CricketSimulator.js';
import { createMatchDashboard } from '../match/DashboardCacheService.js';
import { PredictionApplication } from './PredictionApplication.js';

test('submission uses cached duplicate hints but persists with the current cycle', async () => {
  let submittedCycle: number | undefined;
  let cachedAfterCommit = false;
  const application = new PredictionApplication(
    {
      createPrediction: async (input) => {
        submittedCycle = input.cachedMatchCycle;
        return {
          id: 'prediction-1',
          matchId: 'demo',
          matchCycle: 2,
          innings: 1,
          over: 1,
          bucket: '6-10',
          status: 'pending',
          createdAt: new Date(),
        };
      },
      getCurrentMatchCycle: async () => 2,
      getLeaderboard: async () => [],
      getMyPredictions: async () => [],
    },
    {
      getCachedDashboard: async () =>
        createMatchDashboard(
          { _id: 'demo', ...createInitialMatchState(), matchCycle: 2 },
          6,
          new Date(),
        ),
    },
    {
      hasPrediction: async () => false,
      cachePrediction: async (_userId, _matchId, cycle) => {
        cachedAfterCommit = cycle === 2;
      },
    },
  );

  const result = await application.submit('user-1', 'demo', {
    innings: 1,
    over: 1,
    bucket: '6-10',
  });

  assert.equal(submittedCycle, 2);
  assert.equal(cachedAfterCommit, true);
  assert.equal(result.status, 'pending');
});

test('rejects invalid bucket and unavailable over inputs', async () => {
  const application = new PredictionApplication(
    {
      createPrediction: async () => {
        throw new Error('Invalid inputs must not be persisted');
      },
      getCurrentMatchCycle: async () => 1,
      getLeaderboard: async () => [],
      getMyPredictions: async () => [],
    },
    { getCachedDashboard: async () => null },
    {
      hasPrediction: async () => false,
      cachePrediction: async () => {},
    },
  );

  await assert.rejects(
    application.submit('user-1', 'demo', { innings: 1, over: 21, bucket: '6-10' }),
    (error: unknown) => error instanceof HttpError && error.statusCode === 400,
  );
  await assert.rejects(
    application.submit('user-1', 'demo', { innings: 1, over: 1, bucket: '0-10' }),
    (error: unknown) => error instanceof HttpError && error.statusCode === 400,
  );
});
