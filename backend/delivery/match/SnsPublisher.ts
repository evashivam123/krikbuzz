import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { AwsClientConfig } from '../../config/aws.js';
import type { MatchOutboxEvent } from '../../models/match/OutboxEvent.js';

export class SnsPublisher {
  private readonly client: SNSClient;

  constructor(
    config: AwsClientConfig,
    private readonly topicArn: string,
  ) {
    this.client = new SNSClient(config);
  }

  async publish(event: MatchOutboxEvent): Promise<void> {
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
