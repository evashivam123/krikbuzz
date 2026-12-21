import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';

export class SnsPublisher {
  private readonly client: SNSClient;

  constructor(
    region: string,
    private readonly topicArn: string,
  ) {
    this.client = new SNSClient({ region });
  }

  async publish(event: BallGeneratedEvent): Promise<void> {
    await this.client.send(
      new PublishCommand({
        TopicArn: this.topicArn,
        Message: JSON.stringify(event),
        MessageAttributes: {
          eventType: {
            DataType: 'String',
            StringValue: event.eventType,
          },
        },
      }),
    );
  }

  close(): void {
    this.client.destroy();
  }
}
