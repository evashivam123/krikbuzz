import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialMatchState,
  TEAM_TWO_PLAYERS,
} from './CricketSimulator.js';
import { createMatchDashboard } from './DashboardCacheService.js';

test('includes live score, run rates, result and latest sequence in dashboard data', () => {
  const dashboard = createMatchDashboard(
    {
      _id: 'demo',
      ...createInitialMatchState(),
      innings: 2,
      runs: 40,
      wickets: 2,
      legalDeliveries: 30,
      overs: '5.0',
      target: 101,
      inningsOneRuns: 100,
      lastResult: null,
      striker: TEAM_TWO_PLAYERS[0],
      nonStriker: TEAM_TWO_PLAYERS[1],
    },
    125,
    new Date('2026-12-21T12:00:00.000Z'),
  );

  assert.equal(dashboard.matchId, 'demo');
  assert.equal(dashboard.matchCycle, 1);
  assert.equal(dashboard.innings, 2);
  assert.equal(dashboard.currentRunRate, 8);
  assert.equal(dashboard.requiredRunRate, 4.07);
  assert.equal(dashboard.target, 101);
  assert.equal(dashboard.latestBallSequence, 125);
  assert.deepEqual(dashboard.currentBatsmen, [TEAM_TWO_PLAYERS[0], TEAM_TWO_PLAYERS[1]]);
  assert.equal(dashboard.currentBowler, null);
  assert.equal(dashboard.scorecards.length, 2);
  assert.equal(dashboard.matchStatus, 'IN_PROGRESS');
});
