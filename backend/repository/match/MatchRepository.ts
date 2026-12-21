import mongoose from 'mongoose';
import { BallModel } from '../../models/match/Ball.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import { OutboxEventModel, type BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import { SequenceCounterModel } from '../../models/match/SequenceCounter.js';
import {
  createInitialMatchState,
  MATCH_ID,
  simulateNextBall,
  type MatchSnapshot,
} from '../../application/match/CricketSimulator.js';

const SEQUENCE_ID = 'ball-sequence';

export class MatchRepository {
  async initialize(): Promise<void> {
    await Promise.all([
      BallModel.init(),
      MatchStateModel.init(),
      OutboxEventModel.init(),
      SequenceCounterModel.init(),
    ]);

    await MatchStateModel.findOneAndUpdate(
      { _id: MATCH_ID },
      { $setOnInsert: createInitialMatchState() },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).exec();

    await SequenceCounterModel.updateOne(
      { _id: SEQUENCE_ID },
      { $setOnInsert: { value: 0 } },
      { upsert: true },
    ).exec();
  }

  async generateBall(): Promise<BallGeneratedEvent> {
    const session = await mongoose.startSession();
    let committedEvent: BallGeneratedEvent | undefined;

    try {
      await session.withTransaction(async () => {
        const state = await MatchStateModel.findById(MATCH_ID).session(session).exec();
        if (!state) {
          throw new Error(`Match state '${MATCH_ID}' has not been initialized`);
        }

        const counter = await SequenceCounterModel.findOneAndUpdate(
          { _id: SEQUENCE_ID },
          { $inc: { value: 1 } },
          { new: true, session },
        ).exec();
        if (!counter) {
          throw new Error('Ball sequence counter is missing');
        }

        const snapshot: MatchSnapshot = {
          _id: state._id,
          matchCycle: state.matchCycle,
          innings: state.innings,
          team1: state.team1,
          team2: state.team2,
          runs: state.runs,
          wickets: state.wickets,
          legalDeliveries: state.legalDeliveries,
          overs: state.overs,
          target: state.target,
          inningsOneRuns: state.inningsOneRuns,
          lastResult: state.lastResult,
        };
        const simulation = simulateNextBall(snapshot, counter.value);
        const createdAt = new Date();
        const ball = new BallModel({ ...simulation.ball, createdAt });
        await ball.save({ session });

        const event: BallGeneratedEvent = {
          eventType: 'BALL_GENERATED',
          ballId: ball._id.toString(),
          ...simulation.ball,
          createdAt: createdAt.toISOString(),
        };

        await MatchStateModel.updateOne(
          { _id: MATCH_ID },
          { $set: simulation.nextState },
          { session },
        ).exec();
        await OutboxEventModel.create(
          [{ event, status: 'pending', attempts: 0, nextAttemptAt: new Date() }],
          { session },
        );

        committedEvent = event;
      });
    } finally {
      await session.endSession();
    }

    if (!committedEvent) {
      throw new Error('Ball transaction completed without producing an event');
    }

    return committedEvent;
  }
}
