import type { MatchRepository } from '../../repository/match/MatchRepository.js';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import { HttpError } from '../../errors/HttpError.js';

export class BallScheduler {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<BallGeneratedEvent> | undefined;

  constructor(
    private readonly repository: Pick<MatchRepository, 'generateBall'>,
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

  async simulateOnce(): Promise<BallGeneratedEvent> {
    if (this.inFlight) {
      throw new HttpError('A ball simulation is already in progress', 409);
    }

    const generation = this.beginGeneration();
    try {
      return await generation;
    } finally {
      if (this.inFlight === generation) {
        this.inFlight = undefined;
      }
    }
  }

  private async runOnce(): Promise<void> {
    if (this.inFlight) {
      return;
    }

    const generation = this.beginGeneration();
    try {
      const event = await generation;
      console.info(`Generated ball seq=${event.seq} matchCycle=${event.matchCycle}`);
    } catch (error: unknown) {
      console.error('Failed to generate cricket ball:', error);
    } finally {
      if (this.inFlight === generation) {
        this.inFlight = undefined;
      }
    }
  }

  private beginGeneration(): Promise<BallGeneratedEvent> {
    const generation = this.repository.generateBall(this.onBallCommitted);
    this.inFlight = generation;
    return generation;
  }
}
