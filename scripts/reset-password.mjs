// scripts/reset-password.mjs
// Usage: node scripts/reset-password.mjs <username> <new-password>
import { PrismaClient } from '@prisma/client';
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const prisma = new PrismaClient();

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 8) {
  console.error('Usage: node scripts/reset-password.mjs <username> <new-password> (8+ characters)');
  process.exit(1);
}

const salt = randomBytes(16);
const key = await scrypt(password, salt, 64);
const passwordHash = `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;

const user = await prisma.user.update({
  where: { username: username.trim().toLowerCase() },
  data: { passwordHash },
});
await prisma.authSession.deleteMany({ where: { userId: user.id } });
console.log(`Password updated for ${user.username}; existing sessions revoked.`);
await prisma.$disconnect();
