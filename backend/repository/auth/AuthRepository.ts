import { UserModel, type UserRecord } from '../../models/User.js';
import { HttpError } from '../../errors/HttpError.js';

export class AuthRepository {
  async findByEmail(email: string): Promise<(UserRecord & { _id: { toString(): string } }) | null> {
    return UserModel.findOne({ email }).select('+passwordHash').exec();
  }

  async createUser(input: Pick<UserRecord, 'name' | 'email' | 'passwordHash' | 'role'>) {
    try {
      return await UserModel.create(input);
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new HttpError('An account with this email already exists', 409);
      }

      throw error;
    }
  }

  async migrateMissingRoles(): Promise<void> {
    await UserModel.updateMany(
      { $or: [{ role: { $exists: false } }, { role: null }] },
      { $set: { role: 'fan' } },
    ).exec();
  }

  async seedAdmin(input: Pick<UserRecord, 'name' | 'email' | 'passwordHash'>): Promise<void> {
    await UserModel.updateOne(
      { email: input.email },
      { $set: { ...input, role: 'admin' } },
      { upsert: true },
    ).exec();
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}
