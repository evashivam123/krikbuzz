export function dashboardKey(matchId: string): string {
  return `match:${matchId}:dashboard`;
}

export function recentBallsKey(matchId: string): string {
  return `match:${matchId}:recent-balls`;
}

export function ballKey(matchId: string, seq: number): string {
  return `match:${matchId}:ball:${seq}`;
}

export function ballKeyPrefix(matchId: string): string {
  return `match:${matchId}:ball:`;
}
