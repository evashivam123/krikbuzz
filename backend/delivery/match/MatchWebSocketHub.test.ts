import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { WebSocket, type RawData } from 'ws';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import { createScorecards } from '../../application/match/CricketSimulator.js';
import { MatchWebSocketHub } from './MatchWebSocketHub.js';

function makeBall(seq: number): BallGeneratedEvent {
  return {
    eventType: 'BALL_GENERATED',
    ballId: `507f1f77bcf86cd7994390${String(seq).padStart(2, '0')}`,
    matchId: 'demo',
    matchCycle: 1,
    seq,
    innings: 1,
    over: 1,
    ballNumber: seq,
    runs: 1,
    extras: 0,
    extraType: null,
    batsman: null,
    bowler: null,
    currentBatsmen: ['Rohit Sharma', 'Yashasvi Jaiswal'],
    currentBowler: 'Mitchell Marsh',
    scorecards: createScorecards(),
    scoreAfterDelivery: { runs: seq, wickets: 0, legalBalls: seq },
    isWicket: false,
    isLegal: true,
    createdAt: new Date().toISOString(),
  };
}

async function setupHub(
  onConnection: Parameters<MatchWebSocketHub['attach']>[1],
): Promise<{ hub: MatchWebSocketHub; url: string; close: () => Promise<void> }> {
  const server = createServer();
  const hub = new MatchWebSocketHub();
  hub.attach(server, onConnection);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  return {
    hub,
    url: `ws://127.0.0.1:${address.port}/ws`,
    close: async () => {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function waitForMessages(socket: WebSocket, count: number): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const messages: Record<string, unknown>[] = [];
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for WebSocket messages')), 2000);

    socket.on('message', (data: RawData) => {
      messages.push(JSON.parse(data.toString()) as Record<string, unknown>);
      if (messages.length === count) {
        clearTimeout(timeout);
        resolve(messages);
      }
    });
  });
}

function waitForOpen(socket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

async function closeSocket(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.CLOSED) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      socket.terminate();
      resolve();
    }, 1000);
    socket.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.close();
  });
}

test('broadcasts each live ball to multiple clients in its match room', async () => {
  let connectionCount = 0;
  let readyResolve!: () => void;
  const ready = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });
  const { hub, url, close } = await setupHub((client) => {
    hub.setReplayBoundary(client, 0);
    hub.completeReplay(client, []);
    connectionCount += 1;
    if (connectionCount === 2) {
      readyResolve();
    }
    return Promise.resolve();
  });

  const first = new WebSocket(`${url}?matchId=demo&since=0`);
  const second = new WebSocket(`${url}?matchId=demo&since=0`);
  try {
    await Promise.all([waitForOpen(first), waitForOpen(second), ready]);
    const firstMessages = waitForMessages(first, 1);
    const secondMessages = waitForMessages(second, 1);
    hub.broadcastBall(makeBall(1));

    const [firstResult, secondResult] = await Promise.all([firstMessages, secondMessages]);
    assert.deepEqual(firstResult[0], secondResult[0]);
    assert.equal(firstResult[0].type, 'ball');
    assert.equal(firstResult[0].seq, 1);
    assert.deepEqual(firstResult[0].scoreAfter, { runs: 1, wickets: 0, legalBalls: 1 });
    assert.deepEqual(firstResult[0].currentBatsmen, ['Rohit Sharma', 'Yashasvi Jaiswal']);
    assert.equal(
      (firstResult[0].scorecards as Array<{ batting: unknown[] }>)[0].batting.length,
      11,
    );
  } finally {
    await Promise.all([closeSocket(first), closeSocket(second)]);
    await close();
  }
});

test('broadcasts chat to subscribed clients without using ball sequence numbers', async () => {
  let hub!: MatchWebSocketHub;
  const setup = await setupHub((client) => {
    hub.setReplayBoundary(client, 0);
    hub.completeReplay(client, []);
    return Promise.resolve();
  });
  hub = setup.hub;
  const first = new WebSocket(`${setup.url}?matchId=demo&since=0`);
  const second = new WebSocket(`${setup.url}?matchId=demo&since=0`);
  const otherMatch = new WebSocket(`${setup.url}?matchId=other&since=0`);
  let otherMatchMessages = 0;
  otherMatch.on('message', () => {
    otherMatchMessages += 1;
  });

  try {
    await Promise.all([waitForOpen(first), waitForOpen(second), waitForOpen(otherMatch)]);
    const firstMessages = waitForMessages(first, 1);
    const secondMessages = waitForMessages(second, 1);
    hub.broadcastChat({
      type: 'chat',
      matchId: 'demo',
      message: {
        id: 'chat-1',
        userId: 'user-1',
        userName: 'Test User',
        text: 'What a six!',
        createdAt: new Date().toISOString(),
      },
    });

    const [[event], [otherRoomEvent]] = await Promise.all([firstMessages, secondMessages]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(event, otherRoomEvent);
    assert.equal(event.type, 'chat');
    assert.equal(event.matchId, 'demo');
    assert.deepEqual(
      Object.keys(event.message as Record<string, unknown>).sort(),
      ['createdAt', 'id', 'text', 'userId', 'userName'],
    );
    assert.equal((event.message as Record<string, unknown>).id, 'chat-1');
    assert.equal((event.message as Record<string, unknown>).text, 'What a six!');
    assert.equal(
      Number.isNaN(Date.parse((event.message as { createdAt: string }).createdAt)),
      false,
    );
    assert.equal('seq' in event, false);
    assert.equal('ballSeq' in event, false);
    assert.equal(otherMatchMessages, 0);
  } finally {
    await Promise.all([closeSocket(first), closeSocket(second), closeSocket(otherMatch)]);
    await setup.close();
  }
});

test('buffers live balls during replay and flushes them in sequence without duplicates', async () => {
  let startedResolve!: () => void;
  let finishReplay!: () => void;
  const started = new Promise<void>((resolve) => {
    startedResolve = resolve;
  });
  const replayGate = new Promise<void>((resolve) => {
    finishReplay = resolve;
  });
  let hub!: MatchWebSocketHub;
  const setup = await setupHub(async (client) => {
    hub.setReplayBoundary(client, 1);
    startedResolve();
    await replayGate;
    hub.sendReplayBall(client, {
      ...makeBall(1),
      commentary: null,
      commentaryStatus: 'pending',
      commentaryGeneratedAt: null,
    });
    hub.completeReplay(client, []);
  });
  hub = setup.hub;
  const socket = new WebSocket(`${setup.url}?matchId=demo&since=0`);
  const received = waitForMessages(socket, 2);
  try {
    await Promise.all([waitForOpen(socket), started]);
    hub.broadcastBall(makeBall(2));
    hub.broadcastBall(makeBall(2));
    hub.broadcastBall(makeBall(1));
    finishReplay();
    const events = await received;
    assert.deepEqual(events.map((event) => event.seq), [1, 2]);
  } finally {
    await closeSocket(socket);
    await setup.close();
  }
});

test('rejects malformed sequence values in the WebSocket URL', async () => {
  const { url, close } = await setupHub(async () => {});
  const socket = new WebSocket(`${url}?matchId=demo&since=12oops`);
  try {
    const error = await new Promise<Error>((resolve) => socket.once('error', resolve));
    assert.match(error.message, /400/);
  } finally {
    await closeSocket(socket);
    await close();
  }
});
