export interface CommentaryBall {
  runs: number;
  extras: number;
  extraType?: 'wide' | 'no-ball' | null;
  isWicket: boolean;
  isLegal: boolean;
}

export async function generateCommentary(ball: CommentaryBall): Promise<string> {
  const commentary: string[] = [];
  const batterRuns = Math.max(0, ball.runs - ball.extras);

  if (ball.isWicket) {
    commentary.push('WICKET! The batting side loses a wicket.');
  }

  if (!ball.isLegal || ball.extras > 0) {
    commentary.push(describeExtras(ball));
  }

  const scoringCommentary = describeBattingRuns(batterRuns);
  if (scoringCommentary) {
    commentary.push(scoringCommentary);
  }

  return commentary.length > 0 ? commentary.join(' ') : 'A dot ball. No runs scored.';
}

function describeExtras(ball: CommentaryBall): string {
  const label =
    ball.extraType === 'wide'
      ? 'Wide ball.'
      : ball.extraType === 'no-ball'
        ? 'No-ball!'
        : 'An extra delivery.';
  const extraRuns = ball.extras;
  const award =
    extraRuns === 1
      ? 'An extra run is awarded.'
      : `${extraRuns} extra runs are awarded.`;

  return `${label} ${award}`;
}

function describeBattingRuns(runs: number): string {
  switch (runs) {
    case 0:
      return '';
    case 1:
      return 'The batter takes a single.';
    case 2:
      return 'Two runs added to the scoreboard.';
    case 3:
      return 'Three runs scored.';
    case 4:
      return 'FOUR! The ball reaches the boundary.';
    case 6:
      return 'SIX! A maximum for the batting side.';
    default:
      return `${runs} runs scored from the bat.`;
  }
}
