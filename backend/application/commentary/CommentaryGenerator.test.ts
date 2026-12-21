import assert from 'node:assert/strict';
import test from 'node:test';
import { generateCommentary } from './CommentaryGenerator.js';

test('generates the requested commentary for ordinary outcomes', async () => {
  const cases = [
    { runs: 0, extras: 0, isWicket: false, isLegal: true, expected: 'A dot ball. No runs scored.' },
    { runs: 1, extras: 0, isWicket: false, isLegal: true, expected: 'The batter takes a single.' },
    { runs: 2, extras: 0, isWicket: false, isLegal: true, expected: 'Two runs added to the scoreboard.' },
    { runs: 3, extras: 0, isWicket: false, isLegal: true, expected: 'Three runs scored.' },
    { runs: 4, extras: 0, isWicket: false, isLegal: true, expected: 'FOUR! The ball reaches the boundary.' },
    { runs: 6, extras: 0, isWicket: false, isLegal: true, expected: 'SIX! A maximum for the batting side.' },
    { runs: 0, extras: 0, isWicket: true, isLegal: true, expected: 'WICKET! The batting side loses a wicket.' },
    { runs: 1, extras: 1, extraType: 'wide' as const, isWicket: false, isLegal: false, expected: 'Wide ball. An extra run is awarded.' },
    { runs: 1, extras: 1, extraType: 'no-ball' as const, isWicket: false, isLegal: false, expected: 'No-ball! An extra run is awarded.' },
  ];

  for (const { expected, ...ball } of cases) {
    assert.equal(await generateCommentary(ball), expected);
  }
});

test('describes a boundary and extra runs on the same delivery', async () => {
  assert.equal(
    await generateCommentary({
      runs: 5,
      extras: 1,
      extraType: 'no-ball',
      isWicket: false,
      isLegal: false,
    }),
    'No-ball! An extra run is awarded. FOUR! The ball reaches the boundary.',
  );
});
