import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const SERVER_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Load server/.env no matter which directory the process was started from.
dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const isProd = process.env.NODE_ENV === 'production';

function required(name: string, devFallback: string) {
  const value = process.env[name];
  if (value) return value;
  if (isProd) throw new Error(`Missing required environment variable ${name}`);
  return devFallback;
}

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: required('DATABASE_URL', 'file:./dev.db'),
  jwtSecret: required('JWT_SECRET', 'dev-only-insecure-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  /** Public URL of the app, used for Stripe redirects and invite links. */
  appUrl: (process.env.APP_URL ?? (process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173')).replace(/\/$/, ''),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  storageDriver: process.env.STORAGE_DRIVER ?? 'local',
  uploadDir: path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR ?? 'uploads'),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? '',
  /** Optional pre-created Stripe price ids; inline prices are used when unset. */
  stripePrices: {
    basic_monthly: process.env.STRIPE_PRICE_BASIC_MONTHLY,
    basic_yearly: process.env.STRIPE_PRICE_BASIC_YEARLY,
    premium_monthly: process.env.STRIPE_PRICE_PREMIUM_MONTHLY,
    premium_yearly: process.env.STRIPE_PRICE_PREMIUM_YEARLY,
    boost_monthly: process.env.STRIPE_PRICE_BOOST_MONTHLY,
  } as Record<string, string | undefined>,
  /**
   * Without Stripe keys, billing runs in "simulated" mode so the premium flow
   * can be tried locally. Never enabled in production unless explicitly set.
   */
  simulatedBilling: !process.env.STRIPE_SECRET_KEY && (!isProd || process.env.ALLOW_SIMULATED_BILLING === 'true'),
  seedDemo: process.env.SEED_DEMO === 'true',
  iceServers: process.env.ICE_SERVERS_JSON ? JSON.parse(process.env.ICE_SERVERS_JSON) : [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const isPostgres = /^postgres(ql)?:\/\//.test(env.databaseUrl);
