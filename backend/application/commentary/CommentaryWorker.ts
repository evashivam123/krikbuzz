import {
  generateCommentary,
  type CommentaryBall,
} from './CommentaryGenerator.js';
import type { CommentaryRepository } from '../../repository/commentary/CommentaryRepository.js';

type CommentaryGeneratorFunction = (ball: CommentaryBall) => Promise<string>;

export class CommentaryWorker {
  constructor(
    private readonly repository: CommentaryRepository,
    private readonly commentaryGenerator: CommentaryGeneratorFunction = generateCommentary,
  ) {}

  async processBall(ballId: string): Promise<void> {
    const ball = await this.repository.findForCommentary(ballId);
    if (!ball) {
      throw new Error(`Ball '${ballId}' was not found`);
    }

    if (ball.commentaryStatus === 'completed') {
      return;
    }

    const commentary = await this.commentaryGenerator(ball);
    await this.repository.completeCommentary(ballId, commentary, new Date());
  }
}
