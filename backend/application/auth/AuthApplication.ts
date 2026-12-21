import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { HttpError } from '../../errors/HttpError.js';
import type { UserRole } from '../../models/User.js';

interface AuthUser {
  _id: { toString(): string };
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}

interface AuthRepositoryPort {
  findByEmail(email: string): Promise<AuthUser | null>;
  createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<AuthUser>;
}

interface Credentials {
  email: string;
  password: string;
}

interface SignupInput extends Credentials {
  name: string;
}

export class AuthApplication {
  constructor(
    private readonly repository: AuthRepositoryPort,
    private readonly jwtSecret: string,
  ) {}

  async signup(input: unknown) {
    const { name, email, password } = validateSignupInput(input);
    const existingUser = await this.repository.findByEmail(email);

    if (existingUser) {
      throw new HttpError('An account with this email already exists', 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await this.repository.createUser({ name, email, passwordHash, role: 'fan' });

    return {
      user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role },
      token: this.createToken(user._id.toString(), user.email, user.role),
    };
  }

  async login(input: unknown) {
    const { email, password } = validateCredentials(input);
    const user = await this.repository.findByEmail(email);
    const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;

    if (!user || !passwordMatches) {
      throw new HttpError('Invalid email or password', 401);
    }

    return {
      user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role },
      token: this.createToken(user._id.toString(), user.email, user.role),
    };
  }

  private createToken(userId: string, email: string, role: 'fan' | 'admin'): string {
    return jwt.sign({ id: userId, email, role }, this.jwtSecret, {
      subject: userId,
      expiresIn: '1h',
    });
  }
}

function validateSignupInput(input: unknown): SignupInput {
  const body = asObject(input);
  const name = readString(body.name)?.trim();
  const { email, password } = validateCredentials(body);

  if (!name || name.length > 100) {
    throw new HttpError('Name is required and must be 100 characters or fewer', 400);
  }

  return { name, email, password };
}

function validateCredentials(input: unknown): Credentials {
  const body = asObject(input);
  const email = readString(body.email)?.trim().toLowerCase();
  const password = readString(body.password);

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError('A valid email is required', 400);
  }

  if (!password || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new HttpError('Password must be at least 8 characters and no more than 72 UTF-8 bytes', 400);
  }

  return { email, password };
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError('Request body must be an object', 400);
  }

  return value as Record<string, unknown>;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
