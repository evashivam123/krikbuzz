import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { UserModel } from './User.js';

test('user role defaults to fan and rejects unsupported values', async () => {
  const user = new UserModel({
    name: 'Fan',
    email: 'fan@example.com',
    passwordHash: 'stored-hash',
  });
  assert.equal(user.role, 'fan');

  user.set('role', 'moderator');
  await assert.rejects(
    user.validate(),
    (error: unknown) =>
      error instanceof mongoose.Error.ValidationError &&
      error.errors.role?.name === 'ValidatorError',
  );
});
