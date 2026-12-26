import assert from 'node:assert/strict';
import test from 'node:test';
import { MatchAskApplication } from './MatchAskApplication.js';
import type { MatchDashboard } from './DashboardCacheService.js';

const dashboard: MatchDashboard = {
  matchId: 'demo',
  matchCycle: 1,
  teams: { team1: 'India', team2: 'Australia' },
  innings: 2,
  runs: 80,
  wickets: 2,
  overs: '10.0',
  legalDeliveries: 60,
  currentOverStarted: false,
  currentRunRate: 8,
  target: 151,
  requiredRunRate: 7.1,
  currentBatsmen: ['Batter One', 'Batter Two'],
  currentBowler: 'Bowler One',
  scorecards: [
    {
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      runs: 150,
      wickets: 5,
      legalDeliveries: 120,
      extras: 0,
      fallOfWickets: [],
      batting: [],
      bowling: [],
    },
    {
      battingTeam: 'Australia',
      bowlingTeam: 'India',
      runs: 80,
      wickets: 2,
      legalDeliveries: 60,
      extras: 0,
      fallOfWickets: [],
      batting: [],
      bowling: [],
    },
  ],
  matchStatus: 'IN_PROGRESS',
  result: null,
  latestBallSequence: 180,
  lastUpdatedAt: '2026-12-26T00:00:00.000Z',
};

function createApplication() {
  return new MatchAskApplication({
    getMatch: async () => ({ dashboard, recentBalls: [] }),
  });
}

test('answers score and chase questions from the current match dashboard', async () => {
  const application = createApplication();

  assert.equal(
    await application.answer('demo', { question: 'What is the current score?' }),
    'Innings 2: Australia are 80/2 after 10.0 overs.',
  );
  assert.equal(
    await application.answer('demo', { question: 'How many runs are needed?' }),
    'The target is 151; 71 runs are still needed.',
  );
});

test('answers batting and rate questions from the current match dashboard', async () => {
  const application = createApplication();

  assert.equal(
    await application.answer('demo', { question: 'Who is batting?' }),
    'Australia are batting, with Batter One and Batter Two at the crease.',
  );
  assert.equal(
    await application.answer('demo', { question: 'What is the required run rate?' }),
    'The required run rate is 7.10 runs per over.',
  );
});

test('rejects empty or oversized questions and avoids guessing unsupported answers', async () => {
  const application = createApplication();

  await assert.rejects(
    application.answer('demo', { question: '   ' }),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 400,
  );
  await assert.rejects(
    application.answer('demo', { question: 'x'.repeat(501) }),
    (error: unknown) => error instanceof Error && 'statusCode' in error && error.statusCode === 400,
  );
  assert.equal(
    await application.answer('demo', { question: 'Who will win?' }),
    'I can answer questions about the current score, batting or bowling team, target, and run rates.',
  );
});
