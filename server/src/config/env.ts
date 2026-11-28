import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

const candidateEnvPaths = [
  path.resolve(__dirname, '../../.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'server/.env'),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

const isPlaceholder = (value: string) =>
  !value ||
  value.includes('your-project-ref') ||
  value.includes('your-supabase-') ||
  value.includes('your-db-password');

export const env = {
  PORT: Number(process.env.PORT) || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  JWT_SECRET: process.env.JWT_SECRET || 'mediqueue_dev_jwt_secret_change_me',
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: supabaseAnonKey,
  SUPABASE_SECRET_KEY: supabaseSecretKey,
  DATABASE_URL: process.env.DATABASE_URL?.trim() || '',
  isSupabaseConfigured:
    !isPlaceholder(supabaseUrl) &&
    (!isPlaceholder(supabaseSecretKey) || !isPlaceholder(supabaseAnonKey)),
};
