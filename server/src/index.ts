import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { requireAuth } from './auth.js';
import { prisma } from './db.js';
import { SERVER_ROOT, env } from './env.js';
import { errorHandler, notFound } from './http.js';
import { initRealtime } from './realtime.js';
import { authRouter } from './routes/auth.js';
import { billingRouter, stripeWebhook } from './routes/billing.js';
import { messagesRouter } from './routes/messages.js';
import { serversRouter } from './routes/servers.js';
import { socialRouter } from './routes/social.js';
import { usersRouter } from './routes/users.js';

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'img-src': ["'self'", 'data:', 'blob:', 'https:', 'http:'],
        'media-src': ["'self'", 'blob:', 'data:'],
        'connect-src': ["'self'", 'ws:', 'wss:'],
        'script-src': ["'self'"],
        'frame-src': ["'self'", 'https://checkout.stripe.com', 'https://billing.stripe.com'],
        // Render terminates TLS for us; upgrading would break plain-http local runs.
        'upgrade-insecure-requests': null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  }),
);
if (!env.isProd) app.use(cors({ origin: env.corsOrigin, credentials: true }));

// Stripe needs the raw body to verify webhook signatures, so this goes before express.json().
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), stripeWebhook);

app.use(express.json({ limit: '256kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'You are doing that too fast' },
});
app.use('/api', apiLimiter);

// Custom emoji are referenced by id in messages (<:name:id>); this resolves the
// id to the stored image without needing an auth header on <img> requests.
app.get('/api/emojis/:id', async (req, res) => {
  const emoji = await prisma.emoji.findUnique({ where: { id: req.params.id }, select: { url: true } });
  if (!emoji) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.redirect(302, emoji.url);
});

app.use('/api/auth', authRouter);
app.use('/api/users', requireAuth, usersRouter);
app.use('/api/billing', requireAuth, billingRouter);
app.use('/api', requireAuth, serversRouter);
app.use('/api', requireAuth, messagesRouter);
app.use('/api', requireAuth, socialRouter);
app.use('/api', (_req, _res, next) => next(notFound('Unknown API route')));

// Uploaded files. Anything that isn't an image, video or audio file is served
// as a download so user-uploaded HTML/SVG can never run on our origin.
fs.mkdirSync(env.uploadDir, { recursive: true });
app.use(
  '/uploads',
  express.static(env.uploadDir, {
    maxAge: '30d',
    dotfiles: 'deny',
    setHeaders(res, filePath) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = path.extname(filePath).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.webm', '.mov', '.mp3', '.ogg', '.wav'].includes(ext)) {
        res.setHeader('Content-Disposition', 'attachment');
      }
    },
  }),
);

// In production the API also serves the built client.
const clientDist = path.resolve(SERVER_ROOT, '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/uploads/') || req.path.startsWith('/socket.io/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(errorHandler);

const server = http.createServer(app);
initRealtime(server);

async function maybeSeed() {
  if (!env.seedDemo) return;
  if ((await prisma.user.count()) > 0) return;
  console.log('[seed] SEED_DEMO=true and the database is empty, seeding demo data…');
  const { seed } = await import('../prisma/seed.js');
  await seed();
}

maybeSeed()
  .catch((err) => console.error('[seed] failed', err))
  .finally(() => {
    server.listen(env.port, () => {
      console.log(`Murmur API listening on http://localhost:${env.port}`);
      if (env.simulatedBilling) console.log('[billing] No STRIPE_SECRET_KEY set: running in simulated billing mode');
    });
  });
