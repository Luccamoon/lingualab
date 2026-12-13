// scripts/reset-password.mjs
// Usage: node scripts/reset-password.mjs <username> <new-password>
import { PrismaClient } from '@prisma/client';
import { MIN_PASSWORD_LEN, hashPassword } from '../src/lib/server/password-hash.mjs';

const prisma = new PrismaClient();

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < MIN_PASSWORD_LEN) {
  console.error(
    `Usage: node scripts/reset-password.mjs <username> <new-password> (${MIN_PASSWORD_LEN}+ characters)`,
  );
  process.exit(1);
}

const passwordHash = await hashPassword(password);

const user = await prisma.user.update({
  where: { username: username.trim().toLowerCase() },
  data: { passwordHash },
});
await prisma.authSession.deleteMany({ where: { userId: user.id } });
console.log(`Password updated for ${user.username}; existing sessions revoked.`);
await prisma.$disconnect();
