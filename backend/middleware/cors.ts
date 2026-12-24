import type { RequestHandler } from 'express';

const defaultOrigins =
  'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,https://krikbuzz-v5tl.vercel.app';

export function createCorsMiddleware(
  origins = process.env.CORS_ORIGINS ?? defaultOrigins,
): RequestHandler {
  const allowedOrigins = new Set(
    origins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

  return (request, response, next) => {
    const origin = request.get('origin');
    const isAllowedOrigin = origin !== undefined && allowedOrigins.has(origin);

    if (isAllowedOrigin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
      response.vary('Origin');
    }

    if (request.method === 'OPTIONS') {
      response.sendStatus(isAllowedOrigin ? 204 : 403);
      return;
    }

    next();
  };
}
