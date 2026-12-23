import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { BallModel } from '../../models/match/Ball.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import {
  OutboxEventModel,
  type BallGeneratedEvent,
  type MatchOutboxEvent,
  type MatchCycleCompletedEvent,
  type OverCompletedEvent,
} from '../../models/match/OutboxEvent.js';
import { SequenceCounterModel } from '../../models/match/SequenceCounter.js';
import type { CachedBall, StoredBall } from '../../models/match/Ball.js';
import { PredictionModel } from '../../models/prediction/Prediction.js';
import {
  createInitialMatchState,
  createScorecards,
  MATCH_ID,
  normalizeScorecards,
  simulateNextBall,
  TEAM_ONE,
  TEAM_TWO,
  type MatchSnapshot,
} from '../../application/match/CricketSimulator.js';
import {
  DashboardCacheService,
  createMatchDashboard,
  type MatchDashboard,
} from '../../application/match/DashboardCacheService.js';
import { RecentBallCacheService } from '../../application/match/RecentBallCacheService.js';

const SEQUENCE_ID = 'ball-sequence';

export interface MatchDashboardView {
  dashboard: MatchDashboard;
  recentBalls: CachedBall[];
}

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
      PredictionModel.init(),
    ]);

    await MatchStateModel.findOneAndUpdate(
      { _id: MATCH_ID },
      { $setOnInsert: createInitialMatchState() },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();

    const savedState = await MatchStateModel.findById(MATCH_ID).lean<MatchSnapshot>().exec();
    if (savedState) {
      const scorecards = normalizeScorecards(savedState.scorecards, TEAM_ONE, TEAM_TWO);
      if (!savedState.scorecards) {
        const inningsTotals = await BallModel.aggregate<{
          _id: 1 | 2;
          runs: number;
          wickets: number;
          legalDeliveries: number;
          extras: number;
        }>([
          { $match: { matchId: MATCH_ID, matchCycle: savedState.matchCycle } },
          {
            $group: {
              _id: '$innings',
              runs: { $sum: '$runs' },
              wickets: { $sum: { $cond: ['$isWicket', 1, 0] } },
              legalDeliveries: { $sum: { $cond: ['$isLegal', 1, 0] } },
              extras: { $sum: '$extras' },
            },
          },
        ]).exec();
        for (const totals of inningsTotals) {
          const scorecard = scorecards[totals._id - 1];
          scorecard.runs = totals.runs;
          scorecard.wickets = totals.wickets;
          scorecard.legalDeliveries = totals.legalDeliveries;
          scorecard.extras = totals.extras;
          for (const batter of scorecard.batting.slice(0, totals.wickets)) {
            batter.isOut = true;
            batter.dismissal = 'out';
          }
        }
      }
      const activeBatters = scorecards[savedState.innings - 1].batting.filter(
        (player) => !player.isOut,
      );
      await MatchStateModel.updateOne(
        { _id: MATCH_ID },
        {
          $set: {
            team1: TEAM_ONE,
            team2: TEAM_TWO,
            scorecards,
            striker: savedState.striker ?? activeBatters[0]?.name ?? null,
            nonStriker: savedState.nonStriker ?? activeBatters[1]?.name ?? null,
            nextBatterIndex: savedState.nextBatterIndex ?? Math.min(11, savedState.wickets + 2),
            currentBowler: savedState.currentBowler ?? null,
          },
        },
      ).exec();
    }

    await SequenceCounterModel.updateOne(
      { _id: SEQUENCE_ID },
      { $setOnInsert: { value: 0 } },
      { upsert: true },
    ).exec();

    await this.restoreCurrentOverState();
    await this.rebuildCachesBestEffort(MATCH_ID);
  }

  async getDashboard(matchId: string): Promise<MatchDashboard | null> {
    return this.dashboardCache.getOrLoad(matchId, () => this.loadDashboard(matchId));
  }

  async getCachedDashboard(matchId: string): Promise<MatchDashboard | null> {
    return this.dashboardCache.getCached(matchId);
  }

  async getDashboardWithRecentBalls(matchId: string): Promise<MatchDashboardView | null> {
    const [dashboard, cachedBalls] = await Promise.all([
      this.getDashboard(matchId),
      this.readRecentBallsCache(matchId),
    ]);

    if (!dashboard) {
      return null;
    }

    if (this.isRecentBallCacheComplete(dashboard, cachedBalls)) {
      return { dashboard, recentBalls: cachedBalls };
    }

    return this.loadConsistentDashboardView(matchId);
  }

  async listMatchIds(): Promise<string[]> {
    const matches = await MatchStateModel.find().select('_id').lean().exec();
    return matches.map((match) => match._id);
  }

  async hasMatch(matchId: string): Promise<boolean> {
    return (await MatchStateModel.exists({ _id: matchId }).exec()) !== null;
  }

  async getLatestBallSequence(matchId: string): Promise<number> {
    const latestBall = await BallModel.findOne({ matchId })
      .sort({ seq: -1 })
      .select('seq')
      .lean()
      .exec();
    return latestBall?.seq ?? 0;
  }

  async getBallHistory(matchId: string, since: number, limit?: number): Promise<CachedBall[]> {
    if (limit !== undefined) {
      const filter = since === 0
        ? { matchId }
        : { matchId, seq: { $gt: since } };
      const query = BallModel.find(filter)
        .sort({ seq: since === 0 ? -1 : 1 })
        .limit(limit)
        .lean<StoredBall[]>();
      const balls = await query.exec();
      return Promise.all(balls.map((ball) => this.toCachedBall(ball)));
    }

    const through = await this.getLatestBallSequence(matchId);
    const cached = await this.getCompleteCachedRange(matchId, since, through);
    if (cached) {
      return cached;
    }

    const balls = await BallModel.find({ matchId, seq: { $gt: since } })
      .sort({ seq: 1 })
      .lean<StoredBall[]>()
      .exec();
    return Promise.all(balls.map((ball) => this.toCachedBall(ball)));
  }

  async *iterateBallHistory(
    matchId: string,
    since: number,
    through: number,
    batchSize = 250,
  ): AsyncGenerator<CachedBall> {
    if (through <= since) {
      return;
    }

    const cached = await this.getCompleteCachedRange(matchId, since, through);
    if (cached) {
      for (const ball of cached) {
        yield ball;
      }
      return;
    }

    const cursor = BallModel.find({
      matchId,
      seq: { $gt: since, $lte: through },
    })
      .sort({ seq: 1 })
      .lean<StoredBall[]>()
      .cursor({ batchSize });

    try {
      for await (const ball of cursor) {
        yield await this.toCachedBall(ball);
      }
    } finally {
      await cursor.close();
    }
  }

  async loadRecentBalls(matchId: string): Promise<CachedBall[]> {
    const balls = await BallModel.find({ matchId })
      .sort({ seq: -1 })
      .limit(this.recentBallsLimit)
      .lean<StoredBall[]>()
      .exec();

    return Promise.all(balls.map((ball) => this.toCachedBall(ball)));
  }

  private async toCachedBall(ball: StoredBall, session?: ClientSession): Promise<CachedBall> {
    return {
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
      scoreAfterDelivery: ball.scoreAfterDelivery ?? await this.loadHistoricalScore(ball, session),
      isWicket: ball.isWicket,
      isLegal: ball.isLegal,
      commentary: ball.commentary ?? null,
      commentaryStatus: ball.commentaryStatus ?? 'pending',
      commentaryGeneratedAt: ball.commentaryGeneratedAt?.toISOString() ?? null,
      createdAt: ball.createdAt.toISOString(),
      updatedAt: ball.updatedAt.toISOString(),
    };
  }

  async generateBall(
    onCommitted?: (event: BallGeneratedEvent) => void,
  ): Promise<BallGeneratedEvent> {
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
          { returnDocument: 'after', session },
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
          currentOverStarted: state.currentOverStarted,
          currentOverRuns: state.currentOverRuns,
          predictionRevision: state.predictionRevision,
          scorecards: state.scorecards ?? createScorecards(state.team1, state.team2),
          striker: state.striker ?? null,
          nonStriker: state.nonStriker ?? null,
          nextBatterIndex: state.nextBatterIndex ?? 2,
          currentBowler: state.currentBowler ?? null,
        };
        const simulation = simulateNextBall(snapshot, counter.value);
        const createdAt = new Date();
        const firstDeliveryOfOver = state.currentOverStarted !== true;
        const overCompleted =
          simulation.ball.isLegal &&
          simulation.ball.scoreAfterDelivery.legalBalls % 6 === 0;
        const inningsEnded =
          simulation.nextState.innings !== state.innings ||
          simulation.nextState.matchCycle !== state.matchCycle;
        const ball = new BallModel({ ...simulation.ball, createdAt });
        await ball.save({ session });

        if (firstDeliveryOfOver) {
          await PredictionModel.updateMany(
            {
              matchId: MATCH_ID,
              matchCycle: state.matchCycle,
              innings: state.innings,
              over: simulation.ball.over,
              status: 'pending',
            },
            { $set: { status: 'locked', lockedAt: createdAt } },
            { session },
          ).exec();
        }

        if (inningsEnded && !overCompleted) {
          await PredictionModel.updateMany(
            {
              matchId: MATCH_ID,
              matchCycle: state.matchCycle,
              innings: state.innings,
              over: simulation.ball.over,
              status: { $in: ['pending', 'locked'] },
            },
            { $set: { status: 'cancelled', points: 0 } },
            { session },
          ).exec();
        }

        const event: BallGeneratedEvent = {
          eventType: 'BALL_GENERATED',
          ballId: ball._id.toString(),
          ...simulation.ball,
          currentBatsmen: [simulation.nextState.striker, simulation.nextState.nonStriker]
            .filter((player): player is string => player !== null),
          currentBowler: simulation.nextState.currentBowler,
          scorecards: simulation.nextState.scorecards,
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
        const outboxEvents: MatchOutboxEvent[] = [event];
        if (overCompleted) {
          const overEvent: OverCompletedEvent = {
            eventType: 'OVER_COMPLETED',
            matchId: MATCH_ID,
            matchCycle: state.matchCycle,
            innings: state.innings,
            over: simulation.ball.over,
            totalRuns: (state.currentOverRuns ?? 0) + simulation.ball.runs,
            lastBallSeq: event.seq,
          };
          outboxEvents.push(overEvent);
        }
        if (simulation.nextState.matchCycle > state.matchCycle) {
          const cycleCompletedEvent: MatchCycleCompletedEvent = {
            eventType: 'MATCH_CYCLE_COMPLETED',
            matchId: MATCH_ID,
            matchCycle: state.matchCycle,
            nextMatchCycle: simulation.nextState.matchCycle,
            completedAt: createdAt.toISOString(),
          };
          outboxEvents.push(cycleCompletedEvent);
        }
        await OutboxEventModel.create(
          outboxEvents.map((outboxEvent) => ({
            event: outboxEvent,
            status: 'pending' as const,
            attempts: 0,
            nextAttemptAt: new Date(),
          })),
          { session, ordered: true },
        );

        committedEvent = event;
      });
    } finally {
      await session.endSession();
    }

    if (!committedEvent) {
      throw new Error('Ball transaction completed without producing an event');
    }

    try {
      onCommitted?.(committedEvent);
    } catch (error: unknown) {
      console.error(`Unable to broadcast committed ball seq=${committedEvent.seq}:`, error);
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

  private async restoreCurrentOverState(): Promise<void> {
    const state = await MatchStateModel.findById(MATCH_ID).lean<MatchSnapshot>().exec();
    if (!state) {
      return;
    }

    const currentOver = Math.floor(state.legalDeliveries / 6) + 1;
    const [currentOverData] = await BallModel.aggregate<{
      totalRuns: number;
      deliveries: number;
    }>([
      {
        $match: {
          matchId: MATCH_ID,
          matchCycle: state.matchCycle,
          innings: state.innings,
          over: currentOver,
        },
      },
      {
        $group: {
          _id: null,
          totalRuns: { $sum: '$runs' },
          deliveries: { $sum: 1 },
        },
      },
    ]).exec();

    await MatchStateModel.updateOne(
      { _id: MATCH_ID },
      {
        $set: {
          currentOverStarted: (currentOverData?.deliveries ?? 0) > 0,
          currentOverRuns: currentOverData?.totalRuns ?? 0,
          predictionRevision: state.predictionRevision ?? 0,
        },
      },
    ).exec();
  }

  private async loadConsistentDashboardView(
    matchId: string,
  ): Promise<MatchDashboardView | null> {
    const session = await mongoose.startSession();
    const viewRef: { current: MatchDashboardView | null } = { current: null };

    try {
      await session.withTransaction(async () => {
        const state = await MatchStateModel.findById(matchId)
          .session(session)
          .lean<MatchSnapshot & { updatedAt?: Date }>()
          .exec();
        if (!state) {
          viewRef.current = null;
          return;
        }

        const latestBall = await BallModel.findOne({ matchId })
          .sort({ seq: -1 })
          .select('seq')
          .session(session)
          .lean<{ seq: number }>()
          .exec();
        const recentDocuments = await BallModel.find({ matchId })
          .sort({ seq: -1 })
          .limit(this.recentBallsLimit)
          .session(session)
          .lean<StoredBall[]>()
          .exec();
        const recentBalls = await Promise.all(
          recentDocuments.map((ball) => this.toCachedBall(ball, session)),
        );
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
          scorecards: state.scorecards ?? createScorecards(state.team1, state.team2),
          striker: state.striker ?? null,
          nonStriker: state.nonStriker ?? null,
          nextBatterIndex: state.nextBatterIndex ?? 2,
          currentBowler: state.currentBowler ?? null,
        };
        viewRef.current = {
          dashboard: createMatchDashboard(
            snapshot,
            latestBall?.seq ?? 0,
            state.updatedAt ?? new Date(),
          ),
          recentBalls,
        };
      });
    } finally {
      await session.endSession();
    }

    const view = viewRef.current;
    if (view) {
      try {
        await this.recentBallCache.rebuild(matchId, view.recentBalls);
      } catch (error: unknown) {
        console.warn(`Unable to rebuild recent-ball cache for match '${matchId}':`, error);
      }
      await this.dashboardCache.setIfNewer(view.dashboard);
    }

    return view;
  }

  private async readRecentBallsCache(matchId: string): Promise<CachedBall[]> {
    try {
      return await this.recentBallCache.getRecentBalls(matchId);
    } catch (error: unknown) {
      console.warn(`Unable to read recent-ball cache for match '${matchId}':`, error);
      return [];
    }
  }

  private isRecentBallCacheComplete(
    dashboard: MatchDashboard,
    balls: CachedBall[],
  ): boolean {
    const expectedCount = Math.min(this.recentBallsLimit, dashboard.latestBallSequence);
    if (balls.length !== expectedCount) {
      return false;
    }

    return balls.every(
      (ball, index) =>
        ball.matchId === dashboard.matchId &&
        ball.seq === dashboard.latestBallSequence - index,
    );
  }

  private async getCompleteCachedRange(
    matchId: string,
    since: number,
    through: number,
  ): Promise<CachedBall[] | null> {
    const expectedCount = through - since;
    if (expectedCount <= 0) {
      return [];
    }
    if (expectedCount > this.recentBallsLimit) {
      return null;
    }

    try {
      const recentBalls = await this.recentBallCache.getRecentBalls(matchId);
      const requested = recentBalls
        .filter((ball) => ball.seq > since && ball.seq <= through)
        .sort((left, right) => left.seq - right.seq);
      if (
        requested.length !== expectedCount ||
        requested.some((ball, index) => ball.seq !== since + index + 1)
      ) {
        return null;
      }

      return requested;
    } catch (error: unknown) {
      console.warn(`Unable to read ball history cache for match '${matchId}':`, error);
      return null;
    }
  }

  private async loadHistoricalScore(
    ball: Pick<
      StoredBall,
      'matchId' | 'matchCycle' | 'innings' | 'seq' | 'runs' | 'isWicket' | 'isLegal'
    >,
    session?: ClientSession,
  ): Promise<{ runs: number; wickets: number; legalBalls: number }> {
    let aggregate = BallModel.aggregate<{
      runs: number;
      wickets: number;
      legalBalls: number;
    }>([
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
          legalBalls: {
            $sum: { $cond: ['$isLegal', 1, 0] },
          },
        },
      },
    ]);
    if (session) {
      aggregate = aggregate.session(session);
    }
    const [score] = await aggregate.exec();

    return (
      score ?? {
        runs: ball.runs,
        wickets: Number(ball.isWicket),
        legalBalls: Number(ball.isLegal),
      }
    );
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
