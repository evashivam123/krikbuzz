import { BallModel } from '../../models/match/Ball.js';
import type { CommentaryBall } from '../../application/commentary/CommentaryGenerator.js';

export interface BallForCommentary extends CommentaryBall {
  commentaryStatus?: 'pending' | 'completed';
}

export class CommentaryRepository {
  async findForCommentary(ballId: string): Promise<BallForCommentary | null> {
    return BallModel.findById(ballId)
      .select('runs extras extraType isWicket isLegal commentaryStatus')
      .lean<BallForCommentary>()
      .exec();
  }

  async completeCommentary(
    ballId: string,
    commentary: string,
    generatedAt: Date,
  ): Promise<void> {
    const updatedBall = await BallModel.findOneAndUpdate(
      { _id: ballId, commentaryStatus: { $ne: 'completed' } },
      {
        $set: {
          commentary,
          commentaryStatus: 'completed',
          commentaryGeneratedAt: generatedAt,
        },
      },
      { new: true, projection: { _id: 1 } },
    ).exec();

    if (updatedBall) {
      return;
    }

    const existingBall = await BallModel.findById(ballId)
      .select('commentaryStatus')
      .lean()
      .exec();
    if (!existingBall) {
      throw new Error(`Ball '${ballId}' was not found while saving commentary`);
    }

    if (existingBall.commentaryStatus === 'completed') {
      return;
    }

    throw new Error(`Commentary for ball '${ballId}' could not be updated`);
  }
}
