import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  type Message,
  SQSClient,
} from '@aws-sdk/client-sqs';
import type { CommentaryWorker } from '../../application/commentary/CommentaryWorker.js';

interface SqsConsumerOptions {
  queueUrl: string;
  concurrency: number;
  visibilityTimeout: number;
}

export class SqsConsumer {
  private abortController: AbortController | undefined;
  private loopPromise: Promise<void> | undefined;

  constructor(
    private readonly client: SQSClient,
    private readonly worker: CommentaryWorker,
    private readonly options: SqsConsumerOptions,
  ) {}

  start(): void {
    if (this.loopPromise) {
      return;
    }

    this.abortController = new AbortController();
    this.loopPromise = this.poll(this.abortController.signal).catch((error: unknown) => {
      console.error('SQS commentary consumer stopped unexpectedly:', error);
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

        console.error('Failed to poll commentary SQS queue:', error);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async processMessage(message: Message): Promise<void> {
    try {
      const ballId = parseBallId(message.Body);
      await this.worker.processBall(ballId);

      if (!message.ReceiptHandle) {
        throw new Error('SQS message has no receipt handle');
      }

      await this.client.send(
        new DeleteMessageCommand({
          QueueUrl: this.options.queueUrl,
          ReceiptHandle: message.ReceiptHandle,
        }),
      );
    } catch (error: unknown) {
      console.error(
        `Failed to process SQS message${message.MessageId ? ` ${message.MessageId}` : ''}; leaving it for retry:`,
        error,
      );
    }
  }
}

function parseBallId(body: string | undefined): string {
  if (!body) {
    throw new Error('SQS message has an empty body');
  }

  let payload: unknown = JSON.parse(body);
  if (isObject(payload) && typeof payload.Message === 'string') {
    payload = JSON.parse(payload.Message);
  }

  if (!isObject(payload) || payload.eventType !== 'BALL_GENERATED') {
    throw new Error('SQS message is not a BALL_GENERATED event');
  }

  if (typeof payload.ballId !== 'string' || !/^[\da-f]{24}$/i.test(payload.ballId)) {
    throw new Error('BALL_GENERATED event has an invalid ballId');
  }

  return payload.ballId;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
