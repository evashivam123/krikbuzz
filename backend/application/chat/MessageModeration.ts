export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

const DEFAULT_BLOCKED_TERMS = ['fuck', 'shit', 'bitch', 'asshole', 'idiot', 'moron'];

export async function moderateMessage(text: string): Promise<ModerationResult> {
  const normalized = text.normalize('NFKC').toLowerCase();
  const configuredTerms = process.env.CHAT_BLOCKED_TERMS
    ?.split(',')
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean) ?? [];
  const blockedTerms = [...new Set([...DEFAULT_BLOCKED_TERMS, ...configuredTerms])];

  if (blockedTerms.some((term) => containsTerm(normalized, term))) {
    return { allowed: false, reason: 'Message contains abusive language' };
  }

  if (/(.)\1{11,}/u.test(normalized) || /\b(\w+)(?:\s+\1){4,}\b/u.test(normalized)) {
    return { allowed: false, reason: 'Message appears to be spam' };
  }

  const links = normalized.match(/https?:\/\/\S+/gu) ?? [];
  if (links.length > 2) {
    return { allowed: false, reason: 'Message contains excessive links' };
  }

  return { allowed: true };
}

function containsTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(text);
}
