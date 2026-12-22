import { SQSClient } from '@aws-sdk/client-sqs';
import type { AwsClientConfig } from '../../config/aws.js';

export function createSqsClient(config: AwsClientConfig): SQSClient {
  return new SQSClient(config);
}
