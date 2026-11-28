import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let cachedClient: SupabaseClient | null = null;

export class SupabaseNotConfiguredError extends Error {
  statusCode = 503;
  constructor() {
    super(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in MEDIQUEUE/server/.env and run MEDIQUEUE/server/supabase/schema.sql.'
    );
    this.name = 'SupabaseNotConfiguredError';
  }
}

export function getSupabaseClient(): SupabaseClient {
  if (!env.isSupabaseConfigured) {
    throw new SupabaseNotConfiguredError();
  }

  if (!cachedClient) {
    const key = env.SUPABASE_SERVICE_ROLE_KEY && !env.SUPABASE_SERVICE_ROLE_KEY.includes('your-supabase-')
      ? env.SUPABASE_SERVICE_ROLE_KEY
      : env.SUPABASE_ANON_KEY;

    cachedClient = createClient(env.SUPABASE_URL, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return cachedClient;
}
