import assert from 'node:assert/strict';
import test from 'node:test';
import { CommentaryWorker, type RecentBallCache } from './CommentaryWorker.js';
import type { CachedBall } from '../../models/match/Ball.js';
import type { CommentaryRepository } from '../../repository/commentary/CommentaryRepository.js';

const ballId = '507f1f77bcf86cd799439011';

function makeBall(status: 'pending' | 'completed'): CachedBall {
  return {
    ballId,
    matchId: 'demo',
    matchCycle: 1,
    seq: 1,
    innings: 1,
    over: 1,
    ballNumber: 1,
    runs: 1,
    extras: 0,
    extraType: null,
    batsman: null,
    bowler: null,
    scoreAfterDelivery: { runs: 1, wickets: 0, legalBalls: 1 },
    isWicket: false,
    isLegal: true,
    commentary: status === 'completed' ? 'Saved commentary.' : null,
    commentaryStatus: status,
    commentaryGeneratedAt: status === 'completed' ? new Date().toISOString() : null,
    createdAt: new Date().toISOString(),
  };
}

function makeCache(cachedBall: CachedBall | null): RecentBallCache {
  return {
    getCachedBall: async () => cachedBall,
    updateCommentary: async () => true,
    rebuild: async () => {},
  };
}

const event = { ballId, matchId: 'demo', seq: 1 };

test('skips balls whose commentary is already complete', async () => {
  let generationCount = 0;
  let updateCount = 0;
  const repository = {
    findForCommentary: async () => makeBall('completed'),
    completeCommentary: async () => {
      updateCount += 1;
      return {
        commentary: 'Saved commentary.',
        commentaryGeneratedAt: new Date(),
        updated: false,
      };
    },
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;

  const worker = new CommentaryWorker(
    repository,
    makeCache(makeBall('completed')),
    async () => [],
    async () => {
      generationCount += 1;
      return 'unexpected';
    },
  );

  await worker.processBall(event);

  assert.equal(generationCount, 0);
  assert.equal(updateCount, 1);
});

test('generates and saves commentary for a pending ball', async () => {
  let saved: { ballId: string; commentary: string; generatedAt: Date } | undefined;
  const repository = {
    findForCommentary: async () => makeBall('pending'),
    completeCommentary: async (ballId: string, commentary: string, generatedAt: Date) => {
      saved = { ballId, commentary, generatedAt };
      return { commentary, commentaryGeneratedAt: generatedAt, updated: true };
    },
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;

  const worker = new CommentaryWorker(repository, makeCache(null), async () => []);
  await worker.processBall(event);

  assert.equal(saved?.ballId, ballId);
  assert.equal(saved?.commentary, 'The batter takes a single.');
  assert.ok(saved?.generatedAt instanceof Date);
});

test('uses a cached ball without reading MongoDB', async () => {
  let generated = false;
  const cachedBall = makeBall('pending');
  const repository = {
    findForCommentary: async () => {
      throw new Error('MongoDB read should not be needed');
    },
    completeCommentary: async (_id: string, commentary: string, generatedAt: Date) => ({
      commentary,
      commentaryGeneratedAt: generatedAt,
      updated: true,
    }),
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;
  const cache: RecentBallCache = {
    getCachedBall: async () => cachedBall,
    updateCommentary: async () => {
      generated = true;
      return true;
    },
    rebuild: async () => {},
  };

  const worker = new CommentaryWorker(repository, cache, async () => []);
  await worker.processBall(event);

  assert.equal(generated, true);
});

test('broadcasts newly persisted commentary once and preserves its ball sequence', async () => {
  let attempts = 0;
  const broadcasts: Array<{ matchId: string; ballSeq: number; text: string }> = [];
  const repository = {
    findForCommentary: async () => makeBall('pending'),
    completeCommentary: async (_id: string, commentary: string, generatedAt: Date) => {
      attempts += 1;
      return {
        commentary,
        commentaryGeneratedAt: generatedAt,
        updated: attempts === 1,
      };
    },
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;
  const worker = new CommentaryWorker(
    repository,
    makeCache(makeBall('pending')),
    async () => [],
    undefined,
    (event) => broadcasts.push(event),
  );

  await worker.processBall(event);
  await worker.processBall(event);

  assert.deepEqual(broadcasts, [
    { matchId: 'demo', ballSeq: 1, text: 'The batter takes a single.' },
  ]);
});
