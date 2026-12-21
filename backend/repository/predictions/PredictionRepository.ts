import mongoose from 'mongoose';
import { HttpError } from '../../errors/HttpError.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import { OverSettlementModel } from '../../models/prediction/OverSettlement.js';
import {
  PredictionModel,
  type PredictionBucket,
} from '../../models/prediction/Prediction.js';
import { UserModel } from '../../models/User.js';
import type { OverCompletedEvent } from '../../models/match/OutboxEvent.js';
import { bucketForRuns, pointsForPrediction } from '../../application/predictions/PredictionRules.js';

export interface PredictionSubmission {
  userId: string;
  matchId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  cachedMatchCycle?: number;
  cachedDuplicateHint?: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  totalPredictions: number;
  correctPredictions: number;
}

interface LeaderboardRow {
  userId: string;
  name: string;
  points: number;
  totalPredictions: number;
  correctPredictions: number;
}

export class PredictionRepository {
  async initialize(): Promise<void> {
    await Promise.all([PredictionModel.init(), OverSettlementModel.init()]);
  }

  async createPrediction(input: PredictionSubmission) {
    const session = await mongoose.startSession();
    let created:
      | {
          id: string;
          matchId: string;
          matchCycle: number;
          innings: 1 | 2;
          over: number;
          bucket: PredictionBucket;
          status: 'pending';
          createdAt: Date;
        }
      | undefined;

    try {
      await session.withTransaction(async () => {
        const state = await MatchStateModel.findById(input.matchId).session(session).exec();
        if (!state) {
          throw new HttpError('Match not found', 404);
        }

        if (
          input.cachedDuplicateHint &&
          input.cachedMatchCycle === state.matchCycle &&
          (await PredictionModel.exists({
            userId: input.userId,
            matchId: input.matchId,
            matchCycle: state.matchCycle,
            innings: input.innings,
            over: input.over,
          })
            .session(session)
            .exec())
        ) {
          throw duplicatePredictionError();
        }

        const nextOver = Math.floor(state.legalDeliveries / 6) + 1;
        if (state.legalDeliveries >= 20 * 6 || state.innings > 2) {
          throw new HttpError('The match has no available overs', 409);
        }
        if (input.innings !== state.innings) {
          throw new HttpError('Predictions are only accepted for the current innings', 409);
        }
        if (state.currentOverStarted) {
          throw new HttpError('Predictions are locked because this over has started', 409);
        }
        if (input.over !== nextOver) {
          throw new HttpError('Prediction must target the next available over', 409);
        }

        const coordinationUpdate = await MatchStateModel.updateOne(
          { _id: input.matchId },
          { $inc: { predictionRevision: 1 } },
          { session, timestamps: false },
        ).exec();
        if (coordinationUpdate.modifiedCount !== 1) {
          throw new Error('Unable to acquire the match prediction coordination write');
        }

        const prediction = new PredictionModel({
          userId: input.userId,
          matchId: input.matchId,
          matchCycle: state.matchCycle,
          innings: input.innings,
          over: input.over,
          bucket: input.bucket,
          status: 'pending',
        });
        await prediction.save({ session });

        created = {
          id: prediction._id.toString(),
          matchId: prediction.matchId,
          matchCycle: prediction.matchCycle,
          innings: prediction.innings,
          over: prediction.over,
          bucket: prediction.bucket,
          status: 'pending',
          createdAt: prediction.createdAt,
        };
      });
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw duplicatePredictionError();
      }
      throw error;
    } finally {
      await session.endSession();
    }

    if (!created) {
      throw new Error('Prediction transaction completed without creating a prediction');
    }
    return created;
  }

  async getCurrentMatchCycle(matchId: string): Promise<number> {
    const state = await MatchStateModel.findById(matchId).select('matchCycle').lean().exec();
    if (!state) {
      throw new HttpError('Match not found', 404);
    }
    return state.matchCycle;
  }

  async getMyPredictions(
    userId: string,
    matchId: string,
    matchCycle: number,
  ): Promise<Array<{
    id: string;
    matchId: string;
    matchCycle: number;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
    actualRuns: number | null;
    actualBucket: PredictionBucket | null;
    points: number;
    status: 'pending' | 'locked' | 'settled' | 'cancelled';
    createdAt: Date;
    lockedAt: Date | null;
    settledAt: Date | null;
  }>> {
    const predictions = await PredictionModel.find({ userId, matchId, matchCycle })
      .sort({ innings: 1, over: 1 })
      .lean()
      .exec();
    return predictions.map((prediction) => ({
      id: prediction._id.toString(),
      matchId: prediction.matchId,
      matchCycle: prediction.matchCycle,
      innings: prediction.innings,
      over: prediction.over,
      bucket: prediction.bucket,
      actualRuns: prediction.actualRuns,
      actualBucket: prediction.actualBucket,
      points: prediction.points,
      status: prediction.status,
      createdAt: prediction.createdAt,
      lockedAt: prediction.lockedAt,
      settledAt: prediction.settledAt,
    }));
  }

  async settleOver(event: OverCompletedEvent): Promise<boolean> {
    const key = {
      matchId: event.matchId,
      matchCycle: event.matchCycle,
      innings: event.innings,
      over: event.over,
    };
    const actualBucket = bucketForRuns(event.totalRuns);
    const settledAt = new Date();
    const session = await mongoose.startSession();
    let newlySettled = false;

    try {
      await session.withTransaction(async () => {
        if (await OverSettlementModel.exists(key).session(session).exec()) {
          return;
        }

        await OverSettlementModel.create(
          [
            {
              ...key,
              totalRuns: event.totalRuns,
              actualBucket,
              lastBallSeq: event.lastBallSeq,
              settledAt,
            },
          ],
          { session },
        );

        const predictions = await PredictionModel.find({
          ...key,
          status: 'locked',
        })
          .session(session)
          .lean()
          .exec();
        if (predictions.length > 0) {
          await PredictionModel.bulkWrite(
            predictions.map((prediction) => ({
              updateOne: {
                filter: { _id: prediction._id, status: 'locked' },
                update: {
                  $set: {
                    status: 'settled',
                    actualRuns: event.totalRuns,
                    actualBucket,
                    points: pointsForPrediction(prediction.bucket, actualBucket),
                    settledAt,
                  },
                },
              },
            })),
            { session },
          );
        }

        newlySettled = true;
      });
    } catch (error: unknown) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      const existing = await OverSettlementModel.exists(key).exec();
      if (!existing) {
        throw error;
      }
      return false;
    } finally {
      await session.endSession();
    }

    return newlySettled;
  }

  async getLeaderboard(matchId: string, matchCycle: number): Promise<LeaderboardEntry[]> {
    const rows = await PredictionModel.aggregate<LeaderboardRow>([
      {
        $match: { matchId, matchCycle, status: 'settled' },
      },
      {
        $group: {
          _id: '$userId',
          points: { $sum: '$points' },
          totalPredictions: { $sum: 1 },
          correctPredictions: {
            $sum: { $cond: [{ $eq: ['$bucket', '$actualBucket'] }, 1, 0] },
          },
        },
      },
      {
        $lookup: {
          from: UserModel.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: '$user' },
      {
        $project: {
          _id: 0,
          userId: { $toString: '$_id' },
          name: '$user.name',
          points: 1,
          totalPredictions: 1,
          correctPredictions: 1,
        },
      },
    ]).exec();

    return rows
      .sort((left, right) => {
        const pointsDifference = right.points - left.points;
        const correctDifference = right.correctPredictions - left.correctPredictions;
        if (pointsDifference !== 0) {
          return pointsDifference;
        }
        if (correctDifference !== 0) {
          return correctDifference;
        }
        return left.userId < right.userId ? -1 : left.userId > right.userId ? 1 : 0;
      })
      .map((row, index) => ({ rank: index + 1, ...row }));
  }
}

function duplicatePredictionError(): HttpError {
  return new HttpError('A prediction already exists for this over', 409);
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}
