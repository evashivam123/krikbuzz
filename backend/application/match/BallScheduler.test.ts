import assert from 'node:assert/strict';
import test from 'node:test';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import { createScorecards } from './CricketSimulator.js';
import { BallScheduler } from './BallScheduler.js';
import { HttpError } from '../../errors/HttpError.js';

function ballEvent(): BallGeneratedEvent {
  return {
    eventType: 'BALL_GENERATED',
    ballId: '507f1f77bcf86cd799439011',
    matchId: 'demo',
    matchCycle: 1,
    seq: 1,
    innings: 1,
    over: 0,
    ballNumber: 1,
    runs: 0,
    extras: 0,
    extraType: null,
    batsman: null,
    bowler: null,
    currentBatsmen: ['Rohit Sharma', 'Yashasvi Jaiswal'],
    currentBowler: null,
    scorecards: createScorecards(),
    scoreAfterDelivery: { runs: 0, wickets: 0, legalBalls: 1 },
    isWicket: false,
    isLegal: true,
    createdAt: new Date().toISOString(),
  };
}

test('concurrent manual simulation requests cannot overlap', async () => {
  let resolveGeneration!: (event: BallGeneratedEvent) => void;
  let generateCalls = 0;
  const scheduler = new BallScheduler(
    {
      generateBall: async () => {
        generateCalls += 1;
        return new Promise<BallGeneratedEvent>((resolve) => {
          resolveGeneration = resolve;
        });
      },
    },
    60_000,
  );

  const first = scheduler.simulateOnce();
  await assert.rejects(
    scheduler.simulateOnce(),
    (error: unknown) => error instanceof HttpError && error.statusCode === 409,
  );
  assert.equal(generateCalls, 1);

  resolveGeneration(ballEvent());
  assert.equal((await first).seq, 1);
});

test('manual trigger is rejected while periodic generation is active', async () => {
  let startedResolve!: () => void;
  let resolveGeneration!: (event: BallGeneratedEvent) => void;
  const started = new Promise<void>((resolve) => {
    startedResolve = resolve;
  });
  const scheduler = new BallScheduler(
    {
      generateBall: () => {
        startedResolve();
        return new Promise<BallGeneratedEvent>((resolve) => {
          resolveGeneration = resolve;
        });
      },
    },
    5,
  );
  scheduler.start();
  await started;

  await assert.rejects(
    scheduler.simulateOnce(),
    (error: unknown) => error instanceof HttpError && error.statusCode === 409,
  );
  resolveGeneration(ballEvent());
  await scheduler.stop();
});
