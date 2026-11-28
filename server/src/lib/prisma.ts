import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

function databaseUrlWithPoolSettings(): string {
  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl) {
    throw new Error('DATABASE_URL is not configured');
  }

  const url = new URL(configuredUrl);
  if (url.hostname.endsWith('.supabase.co') && !url.hostname.endsWith('.pooler.supabase.com')) {
    throw new Error('Use the Supabase shared session-pooler URL in DATABASE_URL');
  }
  if (url.hostname.endsWith('.pooler.supabase.com') && url.port !== '5432') {
    throw new Error('Supabase session-pooler DATABASE_URL must use port 5432');
  }

  url.searchParams.set('connection_limit', '5');
  url.searchParams.set('pool_timeout', '30');
  url.searchParams.set('connect_timeout', '30');
  return url.toString();
}

const globalForPrisma = globalThis as typeof globalThis & {
  mediqueuePrisma?: PrismaClient;
};

export const prisma = globalForPrisma.mediqueuePrisma ?? new PrismaClient({
  datasources: {
    db: { url: databaseUrlWithPoolSettings() }
  }
});

globalForPrisma.mediqueuePrisma = prisma;
