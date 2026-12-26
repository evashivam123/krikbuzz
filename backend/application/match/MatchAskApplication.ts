import { HttpError } from '../../errors/HttpError.js';
import type { DashboardApplication } from './DashboardApplication.js';

export class MatchAskApplication {
  constructor(
    private readonly dashboardApplication: Pick<DashboardApplication, 'getMatch'>,
  ) {}

  async answer(matchId: string, input: unknown): Promise<string> {
    const question = validateQuestion(input);
    const { dashboard } = await this.dashboardApplication.getMatch(matchId);
    const normalizedQuestion = question.toLowerCase();
    const battingInnings = dashboard.scorecards[dashboard.innings - 1];

    if (/required run rate|required rate/.test(normalizedQuestion)) {
      return dashboard.requiredRunRate === null
        ? 'A required run rate is not available right now.'
        : `The required run rate is ${dashboard.requiredRunRate.toFixed(2)} runs per over.`;
    }

    if (/run rate|scoring rate/.test(normalizedQuestion)) {
      return `The current run rate is ${dashboard.currentRunRate.toFixed(2)} runs per over.`;
    }

    if (/target|chase|runs? (?:are )?(?:needed|remaining)/.test(normalizedQuestion)) {
      if (dashboard.target === null) {
        return 'A chase target has not been set for the current innings.';
      }

      const runsRemaining = Math.max(0, dashboard.target - dashboard.runs);
      return `The target is ${dashboard.target}; ${runsRemaining} runs are still needed.`;
    }

    if (/who.*bat|batting team|at the crease|batsmen/.test(normalizedQuestion)) {
      const batters = dashboard.currentBatsmen?.join(' and ');
      return batters
        ? `${battingInnings.battingTeam} are batting, with ${batters} at the crease.`
        : `${battingInnings.battingTeam} are batting; batter details are not available right now.`;
    }

    if (/who.*bowl|bowling team|current bowler|bowler/.test(normalizedQuestion)) {
      return dashboard.currentBowler
        ? `${dashboard.currentBowler} is bowling for ${battingInnings.bowlingTeam}.`
        : `${battingInnings.bowlingTeam} are bowling; the current bowler is not available right now.`;
    }

    if (/score|runs|wicket|overs|innings/.test(normalizedQuestion)) {
      return `Innings ${dashboard.innings}: ${battingInnings.battingTeam} are ${dashboard.runs}/${dashboard.wickets} after ${dashboard.overs} overs.`;
    }

    return 'I can answer questions about the current score, batting or bowling team, target, and run rates.';
  }
}

function validateQuestion(input: unknown): string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new HttpError('Request body must be an object', 400);
  }

  const question = 'question' in input && typeof input.question === 'string'
    ? input.question.trim()
    : '';
  if (!question || question.length > 500) {
    throw new HttpError('Question is required and must be 500 characters or fewer', 400);
  }

  return question;
}
