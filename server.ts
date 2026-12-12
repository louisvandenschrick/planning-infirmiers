import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral fallback signing key when SESSION_SECRET is not provided in environment
const SIGNING_KEY = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface ClaimedHash {
  salt: string;
  hash: string;
}

// In-memory claimed scrypt hash for local/preview first-run setup when APP_ACCESS_CODE is unset.
// Any configured process.env.APP_ACCESS_CODE always takes precedence and locks first-run setup.
let claimedCredential: ClaimedHash | null = null;

// Simple in-memory rate limiter for passcode verification attempts
const attemptMap = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 12;
const WINDOW_MS = 15 * 60 * 1000;

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = attemptMap.get(ip);
  if (!entry || now > entry.resetAt) {
    return true;
  }
  return entry.count < MAX_ATTEMPTS;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = attemptMap.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptMap.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearAttempts(ip: string): void {
  attemptMap.delete(ip);
}

function getEnvAccessCode(): string {
  return (process.env.APP_ACCESS_CODE || '').trim();
}

function constantTimeCompareStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function verifyClaimedPasscode(passcode: string, stored: ClaimedHash): boolean {
  const derived = crypto.scryptSync(passcode, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function issueAccessToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'cabinet_access',
      iat: Date.now(),
      exp: Date.now() + 12 * 60 * 60 * 1000,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAccessToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SIGNING_KEY).update(payload).digest('base64url');
  const bufA = Buffer.from(sig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    return parsed.scope === 'cabinet_access' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/access/status', (_req: Request, res: Response) => {
    const envConfigured = getEnvAccessCode().length > 0;
    res.json({
      configured: envConfigured,
      claimed: Boolean(claimedCredential),
    });
  });

  app.post('/api/access/setup', (req: Request, res: Response) => {
    if (getEnvAccessCode().length > 0 || claimedCredential !== null) {
      res.status(409).json({ error: 'Le code d’accès est déjà configuré.' });
      return;
    }

    const body = req.body as { passcode?: unknown };
    if (typeof body?.passcode !== 'string') {
      res.status(400).json({ error: 'Format de code invalide.' });
      return;
    }

    const code = body.passcode.trim();
    if (code.length < 4 || code.length > 64) {
      res.status(400).json({ error: 'Le code doit contenir entre 4 et 64 caractères.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(code, salt, 64).toString('hex');
    claimedCredential = { salt, hash };

    res.status(201).json({
      token: issueAccessToken(),
    });
  });

  app.post('/api/access/verify', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip)) {
      res.status(429).json({
        error: 'Trop de tentatives échouées. Veuillez patienter quelques minutes.',
      });
      return;
    }

    const body = req.body as { passcode?: unknown };
    if (typeof body?.passcode !== 'string') {
      res.status(400).json({ error: 'Veuillez saisir un code d’accès.' });
      return;
    }

    const candidate = body.passcode.trim();
    if (!candidate || candidate.length > 128) {
      res.status(400).json({ error: 'Code d’accès invalide.' });
      return;
    }

    const envCode = getEnvAccessCode();
    let valid = false;

    if (envCode.length > 0) {
      valid = constantTimeCompareStrings(candidate, envCode);
    } else if (claimedCredential !== null) {
      valid = verifyClaimedPasscode(candidate, claimedCredential);
    } else {
      res.status(503).json({
        error: 'Code d’accès non configuré sur le serveur.',
      });
      return;
    }

    if (!valid) {
      recordFailedAttempt(ip);
      res.status(401).json({ error: 'Code d’accès incorrect.' });
      return;
    }

    clearAttempts(ip);
    res.json({ token: issueAccessToken() });
  });

  app.get('/api/access/session', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ valid: false });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!verifyAccessToken(token)) {
      res.status(401).json({ valid: false });
      return;
    }
    res.json({ valid: true });
  });

  if (IS_PROD) {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
