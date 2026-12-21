import assert from 'node:assert/strict';
import test from 'node:test';
import { CommentaryWorker } from './CommentaryWorker.js';
import type { CommentaryRepository } from '../../repository/commentary/CommentaryRepository.js';

test('skips balls whose commentary is already complete', async () => {
  let generationCount = 0;
  let updateCount = 0;
  const repository = {
    findForCommentary: async () => ({
      runs: 0,
      extras: 0,
      isWicket: false,
      isLegal: true,
      commentaryStatus: 'completed' as const,
    }),
    completeCommentary: async () => {
      updateCount += 1;
    },
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;

  const worker = new CommentaryWorker(
    repository,
    async () => {
      generationCount += 1;
      return 'unexpected';
    },
  );

  await worker.processBall('507f1f77bcf86cd799439011');

  assert.equal(generationCount, 0);
  assert.equal(updateCount, 0);
});

test('generates and saves commentary for a pending ball', async () => {
  let saved: { ballId: string; commentary: string; generatedAt: Date } | undefined;
  const repository = {
    findForCommentary: async () => ({
      runs: 1,
      extras: 0,
      isWicket: false,
      isLegal: true,
      commentaryStatus: 'pending' as const,
    }),
    completeCommentary: async (ballId: string, commentary: string, generatedAt: Date) => {
      saved = { ballId, commentary, generatedAt };
    },
  } satisfies Pick<CommentaryRepository, 'findForCommentary' | 'completeCommentary'>;

  const worker = new CommentaryWorker(repository);
  await worker.processBall('507f1f77bcf86cd799439011');

  assert.equal(saved?.ballId, '507f1f77bcf86cd799439011');
  assert.equal(saved?.commentary, 'The batter takes a single.');
  assert.ok(saved?.generatedAt instanceof Date);
});
