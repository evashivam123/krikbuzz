import type { Server } from 'node:http';
import type { CommentaryWebSocketEvent, MatchWebSocketClient, MatchWebSocketHub } from './MatchWebSocketHub.js';
import type { MatchRepository } from '../../repository/match/MatchRepository.js';

export class MatchWebSocketGateway {
  constructor(
    private readonly hub: MatchWebSocketHub,
    private readonly repository: MatchRepository,
  ) {}

  attach(server: Server): void {
    this.hub.attach(server, (client) => this.replayMissedBalls(client));
  }

  private async replayMissedBalls(client: MatchWebSocketClient): Promise<void> {
    if (!(await this.repository.hasMatch(client.matchId))) {
      this.hub.closeClient(client, 1008, 'Unknown match ID');
      return;
    }

    const boundary = await this.repository.getLatestBallSequence(client.matchId);
    this.hub.setReplayBoundary(client, boundary);
    const commentaryBySequence = new Map<number, CommentaryWebSocketEvent>();

    for await (const ball of this.repository.iterateBallHistory(
      client.matchId,
      client.since,
      boundary,
    )) {
      this.hub.sendReplayBall(client, ball);
      if (ball.commentaryStatus === 'completed' && ball.commentary) {
        commentaryBySequence.set(ball.seq, {
          type: 'commentary',
          matchId: ball.matchId,
          ballSeq: ball.seq,
          text: ball.commentary,
        });
      }
      if (client.closed) {
        return;
      }
    }

    const currentView = await this.repository.getDashboardWithRecentBalls(client.matchId);
    for (const ball of currentView?.recentBalls ?? []) {
      if (ball.commentaryStatus === 'completed' && ball.commentary) {
        commentaryBySequence.set(ball.seq, {
          type: 'commentary',
          matchId: ball.matchId,
          ballSeq: ball.seq,
          text: ball.commentary,
        });
      }
    }

    this.hub.completeReplay(client, [...commentaryBySequence.values()]);
  }
}
