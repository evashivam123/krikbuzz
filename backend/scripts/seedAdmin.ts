import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectToDatabase, disconnectFromDatabase } from '../config/database.js';
import { AuthRepository } from '../repository/auth/AuthRepository.js';

async function seedAdmin(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  const name = process.env.ADMIN_NAME?.trim() || 'Admin';
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!mongoUri) {
    throw new Error('MONGODB_URI must be set');
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('ADMIN_EMAIL must be a valid email address');
  }
  if (!password || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters and no more than 72 UTF-8 bytes');
  }

  await connectToDatabase(mongoUri);
  try {
    const repository = new AuthRepository();
    await repository.migrateMissingRoles();
    await repository.seedAdmin({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12),
    });
    console.info('Admin seed completed.');
  } finally {
    await disconnectFromDatabase();
  }
}

void seedAdmin().catch((error: unknown) => {
  console.error('Admin seed failed:', error);
  process.exitCode = 1;
});
