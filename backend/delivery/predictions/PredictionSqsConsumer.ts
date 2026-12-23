import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  type Message,
  SQSClient,
} from '@aws-sdk/client-sqs';
import type { PredictionSettlementWorker } from '../../application/predictions/PredictionSettlementWorker.js';
import type { OverCompletedEvent } from '../../models/match/OutboxEvent.js';
import { isValidMatchId } from '../../config/matchValidation.js';

export interface PredictionSqsConsumerOptions {
  queueUrl: string;
  concurrency: number;
  visibilityTimeout: number;
}

export class PredictionSqsConsumer {
  private abortController: AbortController | undefined;
  private loopPromise: Promise<void> | undefined;

  constructor(
    private readonly client: SQSClient,
    private readonly worker: PredictionSettlementWorker,
    private readonly options: PredictionSqsConsumerOptions,
  ) {}

  start(): void {
    if (this.loopPromise) {
      return;
    }

    this.abortController = new AbortController();
    this.loopPromise = this.poll(this.abortController.signal).catch((error: unknown) => {
      console.error('Prediction SQS consumer stopped unexpectedly:', error);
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
          const batch = messages.slice(index, index + this.options.concurrency);
          await Promise.all(batch.map((message) => this.processMessage(message)));
        }
      } catch (error: unknown) {
        if (signal.aborted) {
          break;
        }
        console.error('Failed to poll prediction SQS queue:', error);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async processMessage(message: Message): Promise<void> {
    try {
      const event = parseOverCompletedEvent(message.Body);
      if (event) {
        await this.worker.process(event);
      }
      if (!message.ReceiptHandle) {
        throw new Error('Prediction SQS message has no receipt handle');
      }
      await this.client.send(
        new DeleteMessageCommand({
          QueueUrl: this.options.queueUrl,
          ReceiptHandle: message.ReceiptHandle,
        }),
      );
    } catch (error: unknown) {
      console.error(
        `Failed to process prediction SQS message${message.MessageId ? ` ${message.MessageId}` : ''}; leaving it for retry:`,
        error,
      );
    }
  }
}

export function parseOverCompletedEvent(body: string | undefined): OverCompletedEvent | null {
  if (!body) {
    throw new Error('Prediction SQS message has an empty body');
  }

  let payload: unknown = JSON.parse(body);
  if (isRecord(payload) && typeof payload.Message === 'string') {
    payload = JSON.parse(payload.Message);
  }

  if (!isRecord(payload)) {
    throw new Error('Prediction SQS message is not a valid OVER_COMPLETED event');
  }
  if (payload.eventType !== 'OVER_COMPLETED') {
    return null;
  }
  if (
    payload.eventType !== 'OVER_COMPLETED' ||
    typeof payload.matchId !== 'string' ||
    !isValidMatchId(payload.matchId) ||
    !Number.isSafeInteger(payload.matchCycle) ||
    typeof payload.matchCycle !== 'number' ||
    payload.matchCycle < 1 ||
    (payload.innings !== 1 && payload.innings !== 2) ||
    typeof payload.over !== 'number' ||
    !Number.isSafeInteger(payload.over) ||
    payload.over < 1 ||
    payload.over > 20 ||
    typeof payload.totalRuns !== 'number' ||
    !Number.isSafeInteger(payload.totalRuns) ||
    payload.totalRuns < 0 ||
    typeof payload.lastBallSeq !== 'number' ||
    !Number.isSafeInteger(payload.lastBallSeq) ||
    payload.lastBallSeq < 1
  ) {
    throw new Error('Prediction SQS message is not a valid OVER_COMPLETED event');
  }

  return {
    eventType: 'OVER_COMPLETED',
    matchId: payload.matchId,
    matchCycle: payload.matchCycle,
    innings: payload.innings,
    over: payload.over,
    totalRuns: payload.totalRuns,
    lastBallSeq: payload.lastBallSeq,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
