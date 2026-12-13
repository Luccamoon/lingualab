// Server-only Prisma singleton (avoids exhausting connections in dev HMR).
//
// Two persistence modes, chosen by DATABASE_URL:
//   file:...            -> built-in SQLite engine (local dev / Railway volume)
//   libsql://...        -> Turso (remote, serverless-safe) via driver adapter
//   file: via adapter   -> set DATABASE_ADAPTER=libsql to force the adapter
//                          even for file URLs (used for local adapter tests)
import { PrismaClient } from '@prisma/client';
import { PrismaLibSQL } from '@prisma/adapter-libsql';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function buildClient(): PrismaClient {
  const url = process.env.DATABASE_URL ?? 'file:./dev.db';
  const useAdapter = url.startsWith('libsql://') || process.env.DATABASE_ADAPTER === 'libsql';

  if (!useAdapter) {
    return new PrismaClient();
  }

  const adapter = new PrismaLibSQL({
    url,
    authToken: process.env.DATABASE_AUTH_TOKEN,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? buildClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;