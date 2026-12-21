import mongoose from 'mongoose';
import { BallModel } from '../../models/match/Ball.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import { OutboxEventModel, type BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import { SequenceCounterModel } from '../../models/match/SequenceCounter.js';
import type { CachedBall, StoredBall } from '../../models/match/Ball.js';
import {
  createInitialMatchState,
  MATCH_ID,
  simulateNextBall,
  type MatchSnapshot,
} from '../../application/match/CricketSimulator.js';
import {
  DashboardCacheService,
  createMatchDashboard,
  type MatchDashboard,
} from '../../application/match/DashboardCacheService.js';
import { RecentBallCacheService } from '../../application/match/RecentBallCacheService.js';

const SEQUENCE_ID = 'ball-sequence';

export class MatchRepository {
  constructor(
    private readonly dashboardCache: DashboardCacheService,
    private readonly recentBallCache: RecentBallCacheService,
    private readonly recentBallsLimit = 2,
  ) {}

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

    await this.rebuildCachesBestEffort(MATCH_ID);
  }

  async getDashboard(matchId: string): Promise<MatchDashboard | null> {
    return this.dashboardCache.getOrLoad(matchId, () => this.loadDashboard(matchId));
  }

  async loadRecentBalls(matchId: string): Promise<CachedBall[]> {
    const balls = await BallModel.find({ matchId })
      .sort({ seq: -1 })
      .limit(this.recentBallsLimit)
      .lean<StoredBall[]>()
      .exec();

    return Promise.all(balls.map(async (ball) => ({
      ballId: ball._id.toString(),
      matchId: ball.matchId,
      matchCycle: ball.matchCycle,
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ballNumber: ball.ballNumber,
      runs: ball.runs,
      extras: ball.extras,
      extraType: ball.extraType,
      batsman: ball.batsman ?? null,
      bowler: ball.bowler ?? null,
      scoreAfterDelivery: ball.scoreAfterDelivery ?? await this.loadHistoricalScore(ball),
      isWicket: ball.isWicket,
      isLegal: ball.isLegal,
      commentary: ball.commentary ?? null,
      commentaryStatus: ball.commentaryStatus ?? 'pending',
      commentaryGeneratedAt: ball.commentaryGeneratedAt?.toISOString() ?? null,
      createdAt: ball.createdAt.toISOString(),
      updatedAt: ball.updatedAt.toISOString(),
    })));
  }

  async generateBall(): Promise<BallGeneratedEvent> {
    const session = await mongoose.startSession();
    let committedEvent: BallGeneratedEvent | undefined;
    let committedBall: CachedBall | undefined;
    let committedDashboard: MatchDashboard | undefined;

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
        committedBall = {
          ballId: event.ballId,
          ...simulation.ball,
          commentary: null,
          commentaryStatus: 'pending',
          commentaryGeneratedAt: null,
          createdAt: event.createdAt,
          updatedAt: event.createdAt,
        };
        committedDashboard = createMatchDashboard(
          { _id: MATCH_ID, ...simulation.nextState },
          counter.value,
          createdAt,
        );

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

    if (committedBall) {
      try {
        await this.recentBallCache.cacheBall(committedBall);
      } catch (error: unknown) {
        console.warn(`Unable to cache ball seq=${committedBall.seq}:`, error);
      }
    }

    if (committedDashboard) {
      await this.dashboardCache.setIfNewer(committedDashboard);
    }

    return committedEvent;
  }

  private async loadDashboard(matchId: string): Promise<MatchDashboard | null> {
    const state = await MatchStateModel.findById(matchId)
      .lean<MatchSnapshot & { updatedAt?: Date }>()
      .exec();
    if (!state) {
      return null;
    }

    const [counter, latestBall] = await Promise.all([
      SequenceCounterModel.findById(SEQUENCE_ID).select('value').lean().exec(),
      BallModel.findOne({ matchId }).sort({ seq: -1 }).select('seq createdAt').lean().exec(),
    ]);
    const latestBallSequence = latestBall?.seq ?? 0;
    const stateUpdatedAt = state.updatedAt ?? latestBall?.createdAt ?? new Date();
    const dashboard = createMatchDashboard(
      state,
      Math.max(latestBallSequence, matchId === MATCH_ID ? counter?.value ?? 0 : 0),
      stateUpdatedAt,
    );

    return dashboard;
  }

  private async loadHistoricalScore(
    ball: Pick<StoredBall, 'matchId' | 'matchCycle' | 'innings' | 'seq' | 'runs' | 'isWicket'>,
  ): Promise<{ runs: number; wickets: number }> {
    const [score] = await BallModel.aggregate<{ runs: number; wickets: number }>([
      {
        $match: {
          matchId: ball.matchId,
          matchCycle: ball.matchCycle,
          innings: ball.innings,
          seq: { $lte: ball.seq },
        },
      },
      {
        $group: {
          _id: null,
          runs: { $sum: '$runs' },
          wickets: {
            $sum: { $cond: ['$isWicket', 1, 0] },
          },
        },
      },
    ]).exec();

    return score ?? { runs: ball.runs, wickets: Number(ball.isWicket) };
  }

  private async rebuildCachesBestEffort(matchId: string): Promise<void> {
    try {
      const recentBalls = await this.loadRecentBalls(matchId);
      await this.recentBallCache.rebuild(matchId, recentBalls);
    } catch (error: unknown) {
      console.warn(`Unable to rebuild recent-ball cache for match '${matchId}':`, error);
    }

    try {
      const dashboard = await this.loadDashboard(matchId);
      if (dashboard) {
        await this.dashboardCache.setIfNewer(dashboard);
      }
    } catch (error: unknown) {
      console.warn(`Unable to rebuild dashboard cache for match '${matchId}':`, error);
    }
  }
}
