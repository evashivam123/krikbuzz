export interface AwsClientConfig {
  region: string;
  credentials: {
    accessKeyId: string;
    secretAccessKey: string;
  };
}

export function getAwsClientConfig(): AwsClientConfig {
  const region = process.env.AWS_REGION;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

  if (!region) {
    throw new Error('AWS_REGION must be set');
  }
  if (!accessKeyId) {
    throw new Error('AWS_ACCESS_KEY_ID must be set');
  }
  if (!secretAccessKey) {
    throw new Error('AWS_SECRET_ACCESS_KEY must be set');
  }

  return {
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  };
}
