import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialMatchState,
  simulateNextBall,
  TEAM_ONE,
  TEAM_ONE_PLAYERS,
  TEAM_TWO,
  TEAM_TWO_PLAYERS,
  type MatchSnapshot,
} from './CricketSimulator.js';

function makeState(overrides: Partial<MatchSnapshot> = {}): MatchSnapshot {
  return {
    _id: 'demo',
    ...createInitialMatchState(),
    ...overrides,
  };
}

test('simulates all supported ball outcomes', () => {
  const cases = [
    { sample: 0.1, runs: 0, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.3, runs: 1, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.55, runs: 2, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.63, runs: 3, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.7, runs: 4, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.8, runs: 6, extras: 0, isWicket: false, isLegal: true },
    { sample: 0.85, runs: 0, extras: 0, isWicket: true, isLegal: true },
    { sample: 0.92, runs: 1, extras: 1, isWicket: false, isLegal: false },
    { sample: 0.97, runs: 1, extras: 1, isWicket: false, isLegal: false },
  ];

  for (const expected of cases) {
    const { ball } = simulateNextBall(makeState(), 1, () => expected.sample);
    assert.deepEqual(
      {
        runs: ball.runs,
        extras: ball.extras,
        isWicket: ball.isWicket,
        isLegal: ball.isLegal,
      },
      {
        runs: expected.runs,
        extras: expected.extras,
        isWicket: expected.isWicket,
        isLegal: expected.isLegal,
      },
    );
  }
});

test('starts with India and Australia elevens and tracks current players', () => {
  const state = createInitialMatchState();
  assert.equal(state.team1, TEAM_ONE);
  assert.equal(state.team2, TEAM_TWO);
  assert.equal(state.scorecards[0].batting.length, 11);
  assert.equal(state.scorecards[0].bowling.length, 11);
  assert.equal(state.scorecards[1].batting.length, 11);
  assert.equal(state.scorecards[1].bowling.length, 11);

  const { ball, nextState } = simulateNextBall(makeState(), 1, () => 0.3);
  assert.equal(ball.batsman, TEAM_ONE_PLAYERS[0]);
  assert.equal(ball.bowler, TEAM_TWO_PLAYERS[1]);
  assert.deepEqual([nextState.striker, nextState.nonStriker], [
    TEAM_ONE_PLAYERS[1],
    TEAM_ONE_PLAYERS[0],
  ]);
  assert.equal(nextState.scorecards[0].batting[0].runs, 1);
  assert.equal(nextState.scorecards[0].batting[0].balls, 1);
  assert.equal(
    nextState.scorecards[0].bowling.find((player) => player.name === TEAM_TWO_PLAYERS[1])?.runs,
    1,
  );
});

test('replaces a dismissed batter and records the wicket in the scorecard', () => {
  const { ball, nextState } = simulateNextBall(makeState(), 1, () => 0.85);

  assert.equal(ball.batsman, TEAM_ONE_PLAYERS[0]);
  assert.equal(ball.isWicket, true);
  assert.equal(nextState.scorecards[0].batting[0].isOut, true);
  assert.equal(nextState.scorecards[0].batting[0].dismissal, 'b Mitchell Marsh');
  assert.deepEqual(nextState.scorecards[0].fallOfWickets, [
    { wicket: 1, player: TEAM_ONE_PLAYERS[0], score: 0, legalDeliveries: 1 },
  ]);
  assert.equal(nextState.wickets, 1);
  assert.deepEqual([nextState.striker, nextState.nonStriker], [
    TEAM_ONE_PLAYERS[2],
    TEAM_ONE_PLAYERS[1],
  ]);
});

test('normalizes persisted scorecards that predate fall-of-wickets data', () => {
  const legacyState = makeState();
  legacyState.scorecards[0].batting[0].runs = 6;
  Reflect.deleteProperty(legacyState.scorecards[0], 'fallOfWickets');
  Reflect.deleteProperty(legacyState.scorecards[0], 'bowling');

  const { nextState } = simulateNextBall(legacyState, 1, () => 0.3);

  assert.equal(nextState.scorecards[0].batting[0].runs, 7);
  assert.equal(nextState.scorecards[0].bowling.length, 11);
  assert.deepEqual(nextState.scorecards[0].fallOfWickets, []);
});

test('wide does not advance legal delivery count or ball number', () => {
  const state = makeState({ legalDeliveries: 5, overs: '0.5' });
  const { ball, nextState } = simulateNextBall(state, 23, () => 0.92);

  assert.equal(ball.over, 1);
  assert.equal(ball.ballNumber, 6);
  assert.equal(nextState.legalDeliveries, 5);
  assert.equal(nextState.overs, '0.5');
});

test('wide starts an over, while only its sixth legal delivery completes it', () => {
  const firstWide = simulateNextBall(makeState(), 1, () => 0.92);
  assert.equal(firstWide.nextState.currentOverStarted, true);
  assert.equal(firstWide.nextState.currentOverRuns, 1);
  assert.equal(firstWide.nextState.legalDeliveries, 0);

  const finalLegalBall = simulateNextBall(
    makeState({
      legalDeliveries: 5,
      overs: '0.5',
      currentOverStarted: true,
      currentOverRuns: 4,
    }),
    7,
    () => 0.1,
  );
  assert.equal(finalLegalBall.nextState.currentOverStarted, false);
  assert.equal(finalLegalBall.nextState.currentOverRuns, 0);
  assert.equal(finalLegalBall.nextState.legalDeliveries, 6);
});

test('completes the first innings and sets the chase target', () => {
  const state = makeState({
    runs: 49,
    legalDeliveries: 119,
    overs: '19.5',
  });
  const { ball, nextState } = simulateNextBall(state, 120, () => 0.3);

  assert.equal(ball.over, 20);
  assert.equal(ball.ballNumber, 6);
  assert.equal(nextState.innings, 2);
  assert.equal(nextState.inningsOneRuns, 50);
  assert.equal(nextState.target, 51);
  assert.equal(nextState.runs, 0);
  assert.equal(nextState.overs, '0.0');
  assert.equal(nextState.scorecards[0].runs, 50);
  assert.equal(nextState.scorecards[1].battingTeam, TEAM_TWO);
  assert.deepEqual([nextState.striker, nextState.nonStriker], [
    TEAM_TWO_PLAYERS[0],
    TEAM_TWO_PLAYERS[1],
  ]);
});

test('records the winner and starts the next cycle without resetting the sequence', () => {
  const state = makeState({
    matchCycle: 4,
    innings: 2,
    runs: 50,
    target: 51,
    inningsOneRuns: 50,
  });
  const { ball, nextState } = simulateNextBall(state, 987, () => 0.3);

  assert.equal(ball.seq, 987);
  assert.equal(ball.matchCycle, 4);
  assert.equal(nextState.lastResult?.matchCycle, 4);
  assert.equal(nextState.lastResult?.winner, state.team2);
  assert.equal(nextState.matchCycle, 5);
  assert.equal(nextState.innings, 1);
  assert.equal(nextState.runs, 0);
  assert.equal(nextState.target, null);
});

test('rejects invalid random source output', () => {
  assert.throws(() => simulateNextBall(makeState(), 1, () => 1), RangeError);
});
