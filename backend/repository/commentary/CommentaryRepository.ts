import { BallModel } from '../../models/match/Ball.js';
import type { CommentaryBall } from '../../application/commentary/CommentaryGenerator.js';
import type { CachedBall, StoredBall } from '../../models/match/Ball.js';

export type BallForCommentary = CachedBall & CommentaryBall;

export interface PersistedCommentary {
  commentary: string;
  commentaryGeneratedAt: Date;
  updated: boolean;
}

export class CommentaryRepository {
  async findForCommentary(ballId: string): Promise<BallForCommentary | null> {
    const ball = await BallModel.findById(ballId).lean<StoredBall>().exec();
    return ball ? toBallForCommentary(ball) : null;
  }

  async completeCommentary(
    ballId: string,
    commentary: string,
    generatedAt: Date,
  ): Promise<PersistedCommentary> {
    const updatedBall = await BallModel.findOneAndUpdate(
      { _id: ballId, commentaryStatus: { $ne: 'completed' } },
      {
        $set: {
          commentary,
          commentaryStatus: 'completed',
          commentaryGeneratedAt: generatedAt,
        },
      },
      {
        returnDocument: 'after',
        projection: { _id: 1, commentary: 1, commentaryGeneratedAt: 1 },
      },
    ).exec();

    if (updatedBall) {
      return {
        commentary: updatedBall.commentary!,
        commentaryGeneratedAt: updatedBall.commentaryGeneratedAt ?? generatedAt,
        updated: true,
      };
    }

    const existingBall = await BallModel.findById(ballId)
      .select('commentaryStatus commentary commentaryGeneratedAt')
      .lean()
      .exec();
    if (!existingBall) {
      throw new Error(`Ball '${ballId}' was not found while saving commentary`);
    }

    if (existingBall.commentaryStatus === 'completed') {
      if (!existingBall.commentary) {
        throw new Error(`Ball '${ballId}' is marked complete but has no commentary`);
      }

      return {
        commentary: existingBall.commentary,
        commentaryGeneratedAt: existingBall.commentaryGeneratedAt ?? generatedAt,
        updated: false,
      };
    }

    throw new Error(`Commentary for ball '${ballId}' could not be updated`);
  }
}

function toBallForCommentary(document: StoredBall): BallForCommentary {
  return {
    ballId: document._id.toString(),
    matchId: document.matchId,
    matchCycle: document.matchCycle,
    seq: document.seq,
    innings: document.innings,
    over: document.over,
    ballNumber: document.ballNumber,
    runs: document.runs,
    extras: document.extras,
    extraType: document.extraType,
    batsman: document.batsman,
    bowler: document.bowler,
    scoreAfterDelivery: document.scoreAfterDelivery,
    isWicket: document.isWicket,
    isLegal: document.isLegal,
    commentary: document.commentary ?? null,
    commentaryStatus: document.commentaryStatus ?? 'pending',
    commentaryGeneratedAt: document.commentaryGeneratedAt?.toISOString() ?? null,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}
