export function isValidMatchId(matchId: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(matchId);
}

export function parseNonNegativeSequence(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }

  const sequence = Number(value);
  return Number.isSafeInteger(sequence) ? sequence : null;
}
