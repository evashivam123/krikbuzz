import { Redis } from 'ioredis';

export function createRedisClient(redisUrl: string): Redis {
  const client = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: 1000,
    retryStrategy: (attempt: number) => Math.min(attempt * 500, 5000),
  });

  client.on('ready', () => console.info('Redis connection ready'));
  client.on('reconnecting', (delay: number) => console.warn(`Redis reconnecting in ${delay}ms`));
  client.on('error', (error: Error) => console.error('Redis connection error:', error));

  return client;
}

export async function connectToRedis(client: Redis): Promise<void> {
  try {
    await client.connect();
  } catch (error: unknown) {
    console.error('Redis unavailable; continuing without cache:', error);
  }
}
