import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatMessageModel } from './ChatMessage.js';

test('indexes chat history by match and descending cursor fields', () => {
  const indexes = ChatMessageModel.schema.indexes();
  assert.ok(indexes.some(([fields]) =>
    fields.matchId === 1 &&
    fields.matchCycle === 1 &&
    fields.createdAt === -1 &&
    fields._id === -1,
  ));
  assert.equal(ChatMessageModel.schema.path('text').options.maxlength, 500);
});
