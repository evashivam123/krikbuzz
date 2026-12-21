import type { MatchRepository } from '../../repository/match/MatchRepository.js';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';

export class BallScheduler {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    private readonly repository: MatchRepository,
    private readonly intervalMs: number,
    private readonly onBallCommitted: (event: BallGeneratedEvent) => void = () => {},
  ) {}

  start(): void {
    if (this.timer) {
      return;
    }

    this.timer = setInterval(() => {
      void this.runOnce();
    }, this.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    await this.inFlight;
  }

  private async runOnce(): Promise<void> {
    if (this.inFlight) {
      return;
    }

    this.inFlight = this.repository.generateBall(this.onBallCommitted)
      .then((event) => {
        console.info(`Generated ball seq=${event.seq} matchCycle=${event.matchCycle}`);
      })
      .catch((error: unknown) => {
        console.error('Failed to generate cricket ball:', error);
      })
      .finally(() => {
        this.inFlight = undefined;
      });

    await this.inFlight;
  }
}
