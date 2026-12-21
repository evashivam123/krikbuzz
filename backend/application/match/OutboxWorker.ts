import type { OutboxRepository } from '../../repository/match/OutboxRepository.js';
import type { SnsPublisher } from '../../delivery/match/SnsPublisher.js';

export class OutboxWorker {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    private readonly repository: OutboxRepository,
    private readonly publisher: SnsPublisher,
    private readonly pollIntervalMs = 1000,
  ) {}

  start(): void {
    if (this.timer) {
      return;
    }

    void this.processNext();
    this.timer = setInterval(() => {
      void this.processNext();
    }, this.pollIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    await this.inFlight;
  }

  private async processNext(): Promise<void> {
    if (this.inFlight) {
      return;
    }

    this.inFlight = this.publishClaimedEvent().finally(() => {
      this.inFlight = undefined;
    });
    await this.inFlight;
  }

  private async publishClaimedEvent(): Promise<void> {
    let record;
    try {
      record = await this.repository.claimNext();
      if (!record) {
        return;
      }

      await this.publisher.publish(record.event);
      await this.repository.markPublished(record._id);
      console.info(`Published ${record.event.eventType} from outbox ${record._id}`);
    } catch (error: unknown) {
      if (record) {
        try {
          await this.repository.scheduleRetry(record._id, record.attempts, error);
        } catch (retryError: unknown) {
          console.error(`Failed to schedule SNS retry for outbox ${record._id}:`, retryError);
        }
      }

      console.error('Failed to publish pending SNS event:', error);
    }
  }
}
