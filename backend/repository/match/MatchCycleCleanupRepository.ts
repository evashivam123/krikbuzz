import mongoose from 'mongoose';
import { BallModel } from '../../models/match/Ball.js';
import { ChatMessageModel } from '../../models/chat/ChatMessage.js';
import { OutboxEventModel } from '../../models/match/OutboxEvent.js';
import { MatchStateModel } from '../../models/match/MatchState.js';
import { OverSettlementModel } from '../../models/prediction/OverSettlement.js';
import { PredictionModel } from '../../models/prediction/Prediction.js';
import type { MatchCycleCompletedEvent } from '../../models/match/OutboxEvent.js';

export class MatchCycleCleanupRepository {
  async cleanupCycle(event: MatchCycleCompletedEvent): Promise<boolean> {
    const session = await mongoose.startSession();
    let cleaned = false;

    try {
      await session.withTransaction(async () => {
        const state = await MatchStateModel.findById(event.matchId)
          .select('matchCycle')
          .session(session)
          .lean()
          .exec();
        if (
          !state ||
          state.matchCycle < event.nextMatchCycle
        ) {
          return;
        }

        const cycleLock = await MatchStateModel.updateOne(
          { _id: event.matchId, matchCycle: { $gte: event.nextMatchCycle } },
          { $inc: { chatRevision: 1 } },
          { session, timestamps: false },
        ).exec();
        if (cycleLock.modifiedCount !== 1) {
          return;
        }

        const incompleteCommentary = await BallModel.countDocuments({
          matchId: event.matchId,
          matchCycle: event.matchCycle,
          commentaryStatus: { $ne: 'completed' },
        })
          .session(session)
          .exec();
        const unsettledPredictions = await PredictionModel.countDocuments({
          matchId: event.matchId,
          matchCycle: event.matchCycle,
          status: { $in: ['pending', 'locked'] },
        })
          .session(session)
          .exec();
        const unpublishedEvents = await OutboxEventModel.countDocuments({
          'event.matchId': event.matchId,
          'event.matchCycle': event.matchCycle,
          'event.eventType': { $in: ['BALL_GENERATED', 'OVER_COMPLETED'] },
          status: { $ne: 'published' },
        })
          .session(session)
          .exec();

        if (incompleteCommentary || unsettledPredictions || unpublishedEvents) {
          return;
        }

        const cycle = { matchId: event.matchId, matchCycle: event.matchCycle };
        await ChatMessageModel.deleteMany(cycle, { session }).exec();
        await BallModel.deleteMany(cycle, { session }).exec();
        await PredictionModel.deleteMany(cycle, { session }).exec();
        await OverSettlementModel.deleteMany(cycle, { session }).exec();
        await OutboxEventModel.deleteMany(
          {
            'event.matchId': event.matchId,
            'event.matchCycle': event.matchCycle,
          },
          { session },
        ).exec();
        cleaned = true;
      });
    } finally {
      await session.endSession();
    }

    return cleaned;
  }
}
