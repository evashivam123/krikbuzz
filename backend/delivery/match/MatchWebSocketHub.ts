import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { BallGeneratedEvent } from '../../models/match/OutboxEvent.js';
import type { CachedBall } from '../../models/match/Ball.js';
import type { CommentaryBroadcast } from '../../application/commentary/CommentaryWorker.js';
import type { LeaderboardBroadcast } from '../../application/predictions/PredictionSettlementWorker.js';
import type { ChatBroadcast } from '../../application/chat/ChatApplication.js';
import type { InningsScorecard } from '../../application/match/CricketSimulator.js';
import { isValidMatchId, parseNonNegativeSequence } from '../../config/matchValidation.js';

export interface BallWebSocketEvent {
  type: 'ball';
  matchId: string;
  matchCycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballNumber: number;
  runs: number;
  extras: number;
  extraType: 'wide' | 'no-ball' | null;
  batsman: string | null;
  bowler: string | null;
  currentBatsmen?: string[];
  currentBowler?: string | null;
  scorecards?: [InningsScorecard, InningsScorecard];
  isWicket: boolean;
  isLegal: boolean;
  scoreAfter: { runs: number; wickets: number; legalBalls: number };
  commentary: null;
}

export interface CommentaryWebSocketEvent {
  type: 'commentary';
  matchId: string;
  ballSeq: number;
  text: string;
}

export interface LeaderboardWebSocketEvent extends LeaderboardBroadcast {
  type: 'leaderboard';
}

export type ChatWebSocketEvent = ChatBroadcast;

export interface MatchWebSocketClient {
  socket: WebSocket;
  matchId: string;
  since: number;
  mode: 'replay' | 'live';
  replayBoundary: number;
  lastDeliveredSeq: number;
  bufferedBalls: Map<number, BallWebSocketEvent>;
  bufferedCommentary: Map<number, CommentaryWebSocketEvent>;
  bufferedChats: Map<string, ChatWebSocketEvent>;
  deliveredCommentary: Set<number>;
  alive: boolean;
  closed: boolean;
}

type BallMessage = BallGeneratedEvent | CachedBall;
type ConnectionHandler = (client: MatchWebSocketClient) => Promise<void>;

const MAX_PENDING_EVENTS = 1000;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const HEARTBEAT_INTERVAL_MS = 30_000;

export class MatchWebSocketHub {
  private readonly webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
    perMessageDeflate: false,
  });
  private readonly rooms = new Map<string, Set<MatchWebSocketClient>>();
  private readonly clients = new WeakMap<WebSocket, MatchWebSocketClient>();
  private readonly heartbeat: NodeJS.Timeout;
  private httpServer: Server | undefined;
  private upgradeHandler: ((request: IncomingMessage, socket: Duplex, head: Buffer) => void) | undefined;

  constructor() {
    this.heartbeat = setInterval(() => this.checkHeartbeats(), HEARTBEAT_INTERVAL_MS);
    this.heartbeat.unref();
  }

  attach(server: Server, onConnection: ConnectionHandler): void {
    if (this.httpServer) {
      throw new Error('WebSocket hub is already attached to an HTTP server');
    }

    this.httpServer = server;
    this.upgradeHandler = (request, socket, head) => {
      const requestData = parseConnectionRequest(request);
      if (!requestData) {
        rejectUpgrade(socket, 400, 'Invalid WebSocket URL or query parameters');
        return;
      }

      if (requestData.path !== '/ws') {
        rejectUpgrade(socket, 404, 'WebSocket endpoint not found');
        return;
      }

      this.webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
        const client = this.joinRoom(webSocket, requestData.matchId, requestData.since);
        void onConnection(client).catch((error: unknown) => {
          console.error(`WebSocket replay failed for match '${client.matchId}':`, error);
          this.closeClient(client, 1011, 'Unable to replay match events');
        });
      });
    };

    server.on('upgrade', this.upgradeHandler);
  }

  joinRoom(socket: WebSocket, matchId: string, since: number): MatchWebSocketClient {
    const client: MatchWebSocketClient = {
      socket,
      matchId,
      since,
      mode: 'replay',
      replayBoundary: since,
      lastDeliveredSeq: since,
      bufferedBalls: new Map(),
      bufferedCommentary: new Map(),
      bufferedChats: new Map(),
      deliveredCommentary: new Set(),
      alive: true,
      closed: false,
    };
    const room = this.rooms.get(matchId) ?? new Set<MatchWebSocketClient>();
    room.add(client);
    this.rooms.set(matchId, room);
    this.clients.set(socket, client);

    socket.on('pong', () => {
      client.alive = true;
    });
    socket.on('close', () => this.leaveRoom(client));
    socket.on('error', (error) => {
      console.warn(`WebSocket error for match '${matchId}':`, error);
      this.leaveRoom(client);
      socket.terminate();
    });

    return client;
  }

  leaveRoom(client: MatchWebSocketClient): void {
    if (client.closed) {
      return;
    }
    client.closed = true;
    const room = this.rooms.get(client.matchId);
    room?.delete(client);
    if (room?.size === 0) {
      this.rooms.delete(client.matchId);
    }
    this.clients.delete(client.socket);
    client.bufferedBalls.clear();
    client.bufferedCommentary.clear();
    client.bufferedChats.clear();
  }

  setReplayBoundary(client: MatchWebSocketClient, boundary: number): void {
    client.replayBoundary = boundary;
  }

  sendReplayBall(client: MatchWebSocketClient, ball: CachedBall): void {
    if (
      client.closed ||
      ball.matchId !== client.matchId ||
      ball.seq <= client.since ||
      ball.seq > client.replayBoundary
    ) {
      return;
    }
    this.sendBall(client, toBallEvent(ball));
  }

  completeReplay(
    client: MatchWebSocketClient,
    commentaryRefresh: CommentaryWebSocketEvent[],
  ): void {
    if (client.closed) {
      return;
    }

    const bufferedBalls = [...client.bufferedBalls.values()].sort((a, b) => a.seq - b.seq);
    client.bufferedBalls.clear();
    for (const ball of bufferedBalls) {
      if (ball.seq > client.replayBoundary) {
        this.sendBall(client, ball);
      }
    }

    const commentary = [
      ...commentaryRefresh,
      ...client.bufferedCommentary.values(),
    ].sort((a, b) => a.ballSeq - b.ballSeq);
    client.bufferedCommentary.clear();
    for (const event of commentary) {
      this.sendCommentary(client, event);
    }

    const chats = [...client.bufferedChats.values()].sort((left, right) =>
      left.message.createdAt.localeCompare(right.message.createdAt),
    );
    client.bufferedChats.clear();
    for (const event of chats) {
      this.send(client, event);
    }

    client.mode = 'live';
  }

  broadcastBall(ball: BallMessage): void {
    const room = this.rooms.get(ball.matchId);
    if (!room) {
      return;
    }

    const event = toBallEvent(ball);
    for (const client of room) {
      if (client.mode === 'replay') {
        if (event.seq <= client.since) {
          continue;
        }
        client.bufferedBalls.set(event.seq, event);
        if (client.bufferedBalls.size > MAX_PENDING_EVENTS) {
          this.closeClient(client, 1013, 'Replay buffer exceeded');
        }
      } else {
        this.sendBall(client, event);
      }
    }
  }

  broadcastCommentary(commentary: CommentaryBroadcast): void {
    const room = this.rooms.get(commentary.matchId);
    if (!room) {
      return;
    }

    const event: CommentaryWebSocketEvent = {
      type: 'commentary',
      matchId: commentary.matchId,
      ballSeq: commentary.ballSeq,
      text: commentary.text,
    };
    for (const client of room) {
      if (client.mode === 'replay') {
        client.bufferedCommentary.set(event.ballSeq, event);
        if (client.bufferedCommentary.size > MAX_PENDING_EVENTS) {
          this.closeClient(client, 1013, 'Replay buffer exceeded');
        }
      } else {
        this.sendCommentary(client, event);
      }
    }
  }

  broadcastLeaderboard(event: LeaderboardBroadcast): void {
    const room = this.rooms.get(event.matchId);
    if (!room) {
      return;
    }

    const message: LeaderboardWebSocketEvent = {
      type: 'leaderboard',
      ...event,
    };
    for (const client of room) {
      this.send(client, message);
    }
  }

  broadcastChat(event: ChatBroadcast): void {
    const room = this.rooms.get(event.matchId);
    if (!room) {
      return;
    }

    for (const client of room) {
      if (client.mode === 'replay') {
        client.bufferedChats.set(event.message.id, event);
        if (client.bufferedChats.size > MAX_PENDING_EVENTS) {
          this.closeClient(client, 1013, 'Replay buffer exceeded');
        }
      } else {
        this.send(client, event);
      }
    }
  }

  closeClient(client: MatchWebSocketClient, code: number, reason: string): void {
    if (client.closed) {
      return;
    }
    this.leaveRoom(client);
    if (client.socket.readyState === WebSocket.OPEN) {
      client.socket.close(code, reason);
      setTimeout(() => {
        if (client.socket.readyState !== WebSocket.CLOSED) {
          client.socket.terminate();
        }
      }, 1000).unref();
    } else {
      client.socket.terminate();
    }
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeat);
    if (this.httpServer && this.upgradeHandler) {
      this.httpServer.off('upgrade', this.upgradeHandler);
    }

    const clients = [...this.rooms.values()].flatMap((room) => [...room]);
    for (const client of clients) {
      this.leaveRoom(client);
    }
    for (const socket of this.webSocketServer.clients) {
      socket.terminate();
    }

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        for (const socket of this.webSocketServer.clients) {
          socket.terminate();
        }
        resolve();
      }, 1000);
      this.webSocketServer.close(() => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }

  private sendBall(client: MatchWebSocketClient, event: BallWebSocketEvent): void {
    if (event.seq <= client.lastDeliveredSeq) {
      return;
    }
    if (this.send(client, event)) {
      client.lastDeliveredSeq = event.seq;
    }
  }

  private sendCommentary(client: MatchWebSocketClient, event: CommentaryWebSocketEvent): void {
    if (client.deliveredCommentary.has(event.ballSeq)) {
      return;
    }
    if (this.send(client, event)) {
      client.deliveredCommentary.add(event.ballSeq);
      if (client.deliveredCommentary.size > MAX_PENDING_EVENTS * 2) {
        const oldest = client.deliveredCommentary.values().next().value;
        if (oldest !== undefined) {
          client.deliveredCommentary.delete(oldest);
        }
      }
    }
  }

  private send(
    client: MatchWebSocketClient,
    event:
      | BallWebSocketEvent
      | CommentaryWebSocketEvent
      | LeaderboardWebSocketEvent
      | ChatWebSocketEvent,
  ): boolean {
    if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (client.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.closeClient(client, 1013, 'Client cannot keep up');
      return false;
    }

    try {
      client.socket.send(JSON.stringify(event), (error) => {
        if (error) {
          this.closeClient(client, 1011, 'WebSocket send failed');
        }
      });
      return true;
    } catch (error: unknown) {
      console.warn(`Unable to send WebSocket event for match '${client.matchId}':`, error);
      this.closeClient(client, 1011, 'WebSocket send failed');
      return false;
    }
  }

  private checkHeartbeats(): void {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        if (!client.alive) {
          this.closeClient(client, 1001, 'Heartbeat timeout');
          continue;
        }
        client.alive = false;
        if (client.socket.readyState === WebSocket.OPEN) {
          client.socket.ping();
        }
      }
    }
  }
}

function toBallEvent(ball: BallMessage): BallWebSocketEvent {
  return {
    type: 'ball',
    matchId: ball.matchId,
    matchCycle: ball.matchCycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballNumber: ball.ballNumber,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    ...('currentBatsmen' in ball
      ? {
          currentBatsmen: ball.currentBatsmen,
          currentBowler: ball.currentBowler,
          scorecards: ball.scorecards,
        }
      : {}),
    isWicket: ball.isWicket,
    isLegal: ball.isLegal,
    scoreAfter: ball.scoreAfterDelivery,
    commentary: null,
  };
}

function parseConnectionRequest(
  request: IncomingMessage,
): { path: string; matchId: string; since: number } | null {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    const matchIds = url.searchParams.getAll('matchId');
    const sinceValues = url.searchParams.getAll('since');
    const matchId = matchIds[0];
    if (
      matchIds.length !== 1 ||
      !matchId ||
      !isValidMatchId(matchId) ||
      sinceValues.length > 1
    ) {
      return null;
    }

    const sinceText = sinceValues[0];
    if (sinceText === undefined) {
      return { path: url.pathname, matchId, since: 0 };
    }
    const since = parseNonNegativeSequence(sinceText);
    if (since === null) {
      return null;
    }
    return { path: url.pathname, matchId, since };
  } catch {
    return null;
  }
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  socket.write(
    `HTTP/1.1 ${status} ${status === 404 ? 'Not Found' : 'Bad Request'}\r\n` +
      'Connection: close\r\n' +
      'Content-Type: text/plain\r\n' +
      `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`,
  );
  socket.destroy();
}
