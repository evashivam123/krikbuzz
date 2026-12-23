import assert from 'node:assert/strict';
import test from 'node:test';
import { moderateMessage } from './MessageModeration.js';

test('rejects obvious abusive language and repeated spam', async () => {
  assert.equal((await moderateMessage('What a shit shot')).allowed, false);
  assert.equal((await moderateMessage('go go go go go go')).allowed, false);
  assert.equal((await moderateMessage('Great six!')).allowed, true);
});

test('supports additional blocked terms through environment configuration', async () => {
  const previous = process.env.CHAT_BLOCKED_TERMS;
  process.env.CHAT_BLOCKED_TERMS = 'sixteen';
  try {
    assert.equal((await moderateMessage('sixteen runs!')).allowed, false);
  } finally {
    if (previous === undefined) delete process.env.CHAT_BLOCKED_TERMS;
    else process.env.CHAT_BLOCKED_TERMS = previous;
  }
});
