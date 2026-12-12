import crypto from 'node:crypto';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function readEnv(name: string): string {
  const netlifyGlobal = (
    globalThis as {
      Netlify?: { env?: { get?: (key: string) => string | undefined } };
    }
  ).Netlify;
  const fromNetlify = netlifyGlobal?.env?.get?.(name);
  return (fromNetlify ?? process.env[name] ?? '').trim();
}

function getEnvAccessCode(): string {
  return readEnv('APP_ACCESS_CODE');
}

function getSigningKey(): string {
  const secret = readEnv('SESSION_SECRET');
  if (secret) return secret;
  return crypto.randomBytes(32).toString('hex');
}

const EPHEMERAL_FALLBACK_KEY = getSigningKey();

function constantTimeCompareStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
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
  const sig = crypto
    .createHmac('sha256', EPHEMERAL_FALLBACK_KEY)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAccessToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', EPHEMERAL_FALLBACK_KEY)
    .update(payload)
    .digest('base64url');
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

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const route = url.searchParams.get('route') || url.pathname.split('/').pop() || '';
  const envCode = getEnvAccessCode();

  if (req.method === 'GET' && route === 'status') {
    return jsonResponse({
      configured: envCode.length > 0,
      claimed: envCode.length > 0,
      platform: 'netlify',
    });
  }

  if (req.method === 'POST' && route === 'setup') {
    return jsonResponse(
      {
        error:
          'Configurez la variable d’environnement APP_ACCESS_CODE dans les paramètres du site Netlify.',
      },
      403
    );
  }

  if (req.method === 'POST' && route === 'verify') {
    if (!envCode) {
      return jsonResponse(
        {
          error:
            'Code d’accès non configuré. Ajoutez la variable APP_ACCESS_CODE dans Netlify.',
        },
        503
      );
    }

    let body: { passcode?: unknown } = {};
    try {
      body = (await req.json()) as { passcode?: unknown };
    } catch {
      return jsonResponse({ error: 'Requête JSON invalide.' }, 400);
    }

    if (typeof body?.passcode !== 'string') {
      return jsonResponse({ error: 'Veuillez saisir un code d’accès.' }, 400);
    }

    const candidate = body.passcode.trim();
    if (!candidate || candidate.length > 128) {
      return jsonResponse({ error: 'Code d’accès invalide.' }, 400);
    }

    if (!constantTimeCompareStrings(candidate, envCode)) {
      return jsonResponse({ error: 'Code d’accès incorrect.' }, 401);
    }

    return jsonResponse({ token: issueAccessToken() }, 200);
  }

  if (req.method === 'GET' && route === 'session') {
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return jsonResponse({ valid: false }, 401);
    }
    const token = authHeader.slice(7).trim();
    if (!verifyAccessToken(token)) {
      return jsonResponse({ valid: false }, 401);
    }
    return jsonResponse({ valid: true }, 200);
  }

  return jsonResponse({ error: 'Route introuvable.' }, 404);
}
