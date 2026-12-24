import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createCorsMiddleware } from './cors.js';

test('allows configured frontend preflight requests with authorization headers', async (context) => {
  const app = express();
  app.use(createCorsMiddleware('http://localhost:5173,https://krikbuzz-v5tl.vercel.app'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port');
  }

  const response = await fetch(`http://127.0.0.1:${address.port}/api/matches`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    },
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(
    response.headers.get('access-control-allow-headers'),
    'Authorization,Content-Type',
  );

  const vercelResponse = await fetch(`http://127.0.0.1:${address.port}/api/matches`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://krikbuzz-v5tl.vercel.app',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization',
    },
  });

  assert.equal(vercelResponse.status, 204);
  assert.equal(
    vercelResponse.headers.get('access-control-allow-origin'),
    'https://krikbuzz-v5tl.vercel.app',
  );
});

test('rejects preflight requests from origins outside the allowlist', async (context) => {
  const app = express();
  app.use(createCorsMiddleware('http://localhost:5173'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port');
  }

  const response = await fetch(`http://127.0.0.1:${address.port}/api/matches`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://untrusted.example',
      'Access-Control-Request-Method': 'GET',
    },
  });

  assert.equal(response.status, 403);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});
