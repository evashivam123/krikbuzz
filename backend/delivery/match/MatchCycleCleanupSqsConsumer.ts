import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  type Message,
  SQSClient,
} from '@aws-sdk/client-sqs';
import type { MatchCycleCleanupWorker } from '../../application/match/MatchCycleCleanupWorker.js';
import type { MatchCycleCompletedEvent } from '../../models/match/OutboxEvent.js';
import { isValidMatchId } from '../../config/matchValidation.js';

export interface MatchCycleCleanupConsumerOptions {
  queueUrl: string;
  concurrency: number;
  visibilityTimeout: number;
}

export class MatchCycleCleanupSqsConsumer {
  private abortController: AbortController | undefined;
  private loopPromise: Promise<void> | undefined;

  constructor(
    private readonly client: SQSClient,
    private readonly worker: MatchCycleCleanupWorker,
    private readonly options: MatchCycleCleanupConsumerOptions,
  ) {}

  start(): void {
    if (this.loopPromise) {
      return;
    }

    this.abortController = new AbortController();
    this.loopPromise = this.poll(this.abortController.signal).catch((error: unknown) => {
      console.error('Match-cycle cleanup SQS consumer stopped unexpectedly:', error);
    });
  }

  async stop(): Promise<void> {
    this.abortController?.abort();
    await this.loopPromise;
    this.loopPromise = undefined;
    this.abortController = undefined;
  }

  private async poll(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const response = await this.client.send(
          new ReceiveMessageCommand({
            QueueUrl: this.options.queueUrl,
            WaitTimeSeconds: 20,
            MaxNumberOfMessages: 5,
            VisibilityTimeout: this.options.visibilityTimeout,
          }),
          { abortSignal: signal },
        );

        const messages = response.Messages ?? [];
        for (let index = 0; index < messages.length; index += this.options.concurrency) {
          await Promise.all(
            messages
              .slice(index, index + this.options.concurrency)
              .map((message) => this.processMessage(message)),
          );
        }
      } catch (error: unknown) {
        if (signal.aborted) {
          break;
        }
        console.error('Failed to poll match-cycle cleanup SQS queue:', error);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async processMessage(message: Message): Promise<void> {
    try {
      if (!message.ReceiptHandle) {
        throw new Error('Match-cycle cleanup SQS message has no receipt handle');
      }

      const event = parseMatchCycleCompletedEvent(message.Body);
      if (event) {
        const completed = await this.worker.process(event);
        if (!completed) {
          return;
        }
      }

      await this.client.send(
        new DeleteMessageCommand({
          QueueUrl: this.options.queueUrl,
          ReceiptHandle: message.ReceiptHandle,
        }),
      );
    } catch (error: unknown) {
      console.error(
        `Failed to process match-cycle cleanup SQS message${message.MessageId ? ` ${message.MessageId}` : ''}; leaving it for retry:`,
        error,
      );
    }
  }
}

export function parseMatchCycleCompletedEvent(
  body: string | undefined,
): MatchCycleCompletedEvent | null {
  if (!body) {
    throw new Error('Match-cycle cleanup SQS message has an empty body');
  }

  let payload: unknown = JSON.parse(body);
  if (isRecord(payload) && typeof payload.Message === 'string') {
    payload = JSON.parse(payload.Message);
  }

  if (!isRecord(payload)) {
    throw new Error('Match-cycle cleanup message is not a valid match event');
  }
  if (payload.eventType !== 'MATCH_CYCLE_COMPLETED') {
    return null;
  }
  if (
    typeof payload.matchId !== 'string' ||
    !isValidMatchId(payload.matchId) ||
    typeof payload.matchCycle !== 'number' ||
    !Number.isSafeInteger(payload.matchCycle) ||
    payload.matchCycle < 1 ||
    typeof payload.nextMatchCycle !== 'number' ||
    !Number.isSafeInteger(payload.nextMatchCycle) ||
    payload.nextMatchCycle !== payload.matchCycle + 1 ||
    typeof payload.completedAt !== 'string' ||
    Number.isNaN(Date.parse(payload.completedAt))
  ) {
    throw new Error('Match-cycle cleanup message has invalid matchId, cycle or timestamp');
  }

  return {
    eventType: 'MATCH_CYCLE_COMPLETED',
    matchId: payload.matchId,
    matchCycle: payload.matchCycle,
    nextMatchCycle: payload.nextMatchCycle,
    completedAt: payload.completedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
