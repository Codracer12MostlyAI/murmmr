import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { signToken } from '../auth.js';
import { prisma } from '../db.js';
import { HttpError, badRequest, parse } from '../http.js';
import { selfUser } from '../serializers.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again in a few minutes' },
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'must be at least 2 characters')
  .max(32)
  .regex(/^[a-z0-9_.]+$/, 'may only contain letters, numbers, _ and .');

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(32).optional(),
  password: z.string().min(8, 'must be at least 8 characters').max(128),
});

authRouter.post('/register', authLimiter, async (req, res) => {
  const body = parse(registerSchema, req.body);
  const clash = await prisma.user.findFirst({ where: { OR: [{ email: body.email }, { username: body.username }] } });
  if (clash) throw badRequest(clash.email === body.email ? 'That email is already registered' : 'That username is taken', 'TAKEN');
  const user = await prisma.user.create({
    data: {
      email: body.email,
      username: body.username,
      displayName: body.displayName || body.username,
      passwordHash: await bcrypt.hash(body.password, 12),
    },
  });
  res.status(201).json({ token: signToken(user.id), user: selfUser(user) });
});

const loginSchema = z.object({
  login: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(128),
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const body = parse(loginSchema, req.body);
  const user = await prisma.user.findFirst({ where: { OR: [{ email: body.login }, { username: body.login }] } });
  // Compare against a dummy hash when the user doesn't exist to keep timing similar.
  const ok = await bcrypt.compare(body.password, user?.passwordHash ?? '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7Q1rQ0v7nXq1yGq9q0l3Yy1QF4m8q2a');
  if (!user || !ok) throw new HttpError(401, 'Wrong email/username or password', 'BAD_CREDENTIALS');
  res.json({ token: signToken(user.id), user: selfUser(user) });
});
