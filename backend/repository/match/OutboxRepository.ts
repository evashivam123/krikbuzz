import type { Types } from 'mongoose';
import { OutboxEventModel, type OutboxEventRecord } from '../../models/match/OutboxEvent.js';

const CLAIM_LEASE_MS = 60_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

export class OutboxRepository {
  async claimNext(): Promise<OutboxEventRecord | null> {
    const now = new Date();
    return OutboxEventModel.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', nextAttemptAt: { $lte: now } },
          { status: 'processing', leaseUntil: { $lte: now } },
        ],
      },
      {
        $set: { status: 'processing', leaseUntil: new Date(now.getTime() + CLAIM_LEASE_MS) },
        $inc: { attempts: 1 },
      },
      { returnDocument: 'after', sort: { createdAt: 1 } },
    ).exec();
  }

  async markPublished(id: Types.ObjectId): Promise<void> {
    await OutboxEventModel.updateOne(
      { _id: id, status: 'processing' },
      {
        $set: { status: 'published', publishedAt: new Date(), leaseUntil: null, lastError: null },
      },
    ).exec();
  }

  async scheduleRetry(id: Types.ObjectId, attempts: number, error: unknown): Promise<void> {
    const delay = Math.min(1000 * 2 ** Math.min(attempts, 12), MAX_RETRY_DELAY_MS);
    const message = error instanceof Error ? error.message : String(error);
    await OutboxEventModel.updateOne(
      { _id: id, status: 'processing' },
      {
        $set: {
          status: 'pending',
          nextAttemptAt: new Date(Date.now() + delay),
          leaseUntil: null,
          lastError: message.slice(0, 1000),
        },
      },
    ).exec();
  }
}
