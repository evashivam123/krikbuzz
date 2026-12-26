import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import express, { type Request, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { authorizeRoles, authenticate } from './authentication.js';
import { MatchRouter } from '../router/match/MatchRouter.js';

const secret = 'a-test-secret-that-is-long-enough-for-auth-tests';

function token(role: 'fan' | 'admin'): string {
  return jwt.sign(
    { id: `${role}-1`, email: `${role}@example.com`, role },
    secret,
    { subject: `${role}-1`, expiresIn: '1h' },
  );
}

test('simulation route is admin-only while match reads remain public', async () => {
  let simulationCalls = 0;
  const sendOk: RequestHandler = (_request, response) => {
    response.status(200).json({ ok: true });
  };
  const handlers = {
    getMatches: sendOk,
    getBallHistory: sendOk,
    getDashboard: sendOk,
    getMatch: sendOk,
    getLeaderboard: sendOk,
    getMine: sendOk,
    submit: sendOk,
    simulate: (_request: Request, response: Response) => {
      simulationCalls += 1;
      response.status(200).json({ ok: true });
    },
  };
  const app = express();
  const askHandlers = { ask: sendOk };
  const chatHandlers = { getHistory: sendOk, send: sendOk };
  app.use(
    '/api/matches',
    new MatchRouter(
      handlers,
      handlers,
      authenticate(secret),
      authorizeRoles('admin'),
      askHandlers,
      chatHandlers,
    ).router,
  );
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}/api/matches`;

  try {
    const unauthenticated = await fetch(`${baseUrl}/demo/simulate`, { method: 'POST' });
    const fan = await fetch(`${baseUrl}/demo/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token('fan')}` },
    });
    const admin = await fetch(`${baseUrl}/demo/simulate`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token('admin')}` },
    });
    const publicDashboard = await fetch(`${baseUrl}/demo`);
    const publicHistory = await fetch(`${baseUrl}/demo/balls`);
    const publicLeaderboard = await fetch(`${baseUrl}/demo/leaderboard`);
    const publicChatHistory = await fetch(`${baseUrl}/demo/chat`);
    const unauthenticatedMatchAsk = await fetch(`${baseUrl}/demo/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'What is the score?' }),
    });
    const authenticatedMatchAsk = await fetch(`${baseUrl}/demo/ask`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token('fan')}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ question: 'What is the score?' }),
    });
    const unauthenticatedChat = await fetch(`${baseUrl}/demo/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Hello' }),
    });
    const privatePredictions = await fetch(`${baseUrl}/demo/predictions/me`);
    const unauthenticatedPrediction = await fetch(`${baseUrl}/demo/predictions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });

    assert.equal(unauthenticated.status, 401);
    assert.equal(fan.status, 403);
    assert.equal(admin.status, 200);
    assert.equal(publicDashboard.status, 200);
    assert.equal(publicHistory.status, 200);
    assert.equal(publicLeaderboard.status, 200);
    assert.equal(publicChatHistory.status, 200);
    assert.equal(unauthenticatedMatchAsk.status, 401);
    assert.equal(authenticatedMatchAsk.status, 200);
    assert.equal(unauthenticatedChat.status, 401);
    assert.equal(privatePredictions.status, 401);
    assert.equal(unauthenticatedPrediction.status, 401);
    assert.equal(simulationCalls, 1);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('authentication rejects malformed and invalid bearer tokens with 401', async () => {
  const app = express();
  app.get('/private', authenticate(secret), (_request, response) => {
    response.status(200).end();
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    const malformed = await fetch(`http://127.0.0.1:${address.port}/private`, {
      headers: { authorization: 'Bearer not-a-token' },
    });
    assert.equal(malformed.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
