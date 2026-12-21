import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { AuthApplication } from './AuthApplication.js';

const secret = 'a-test-secret-that-is-long-enough-for-auth-tests';

test('signup always creates a fan and returns sanitized user data with role claims', async () => {
  const users: Array<{
    _id: { toString(): string };
    name: string;
    email: string;
    passwordHash: string;
    role: 'fan' | 'admin';
  }> = [];
  const repository = {
    findByEmail: async (email: string) => users.find((user) => user.email === email) ?? null,
    createUser: async (input: {
      name: string;
      email: string;
      passwordHash: string;
      role: 'fan' | 'admin';
    }) => {
      const user = { _id: { toString: () => 'user-1' }, ...input };
      users.push(user);
      return user;
    },
  };
  const application = new AuthApplication(repository, secret);

  const result = await application.signup({
    name: 'Sam',
    email: 'sam@example.com',
    password: 'a-secure-password',
    role: 'admin',
  });
  const payload = jwt.verify(result.token, secret) as JwtPayload;

  assert.equal(users[0]?.role, 'fan');
  assert.deepEqual(result.user, {
    id: 'user-1',
    name: 'Sam',
    email: 'sam@example.com',
    role: 'fan',
  });
  assert.equal('passwordHash' in result.user, false);
  assert.equal(payload.id, 'user-1');
  assert.equal(payload.sub, 'user-1');
  assert.equal(payload.role, 'fan');
});

test('login returns the persisted role in the response and token', async () => {
  const passwordHash = await bcrypt.hash('a-secure-password', 4);
  const repository = {
    findByEmail: async () => ({
      _id: { toString: () => 'admin-1' },
      name: 'Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin' as const,
    }),
    createUser: async () => {
      throw new Error('Signup is not expected in this test');
    },
  };
  const application = new AuthApplication(repository, secret);

  const result = await application.login({
    email: 'admin@example.com',
    password: 'a-secure-password',
  });
  const payload = jwt.verify(result.token, secret) as JwtPayload;

  assert.equal(result.user.role, 'admin');
  assert.equal(payload.id, 'admin-1');
  assert.equal(payload.role, 'admin');
  assert.equal('passwordHash' in result.user, false);
});
