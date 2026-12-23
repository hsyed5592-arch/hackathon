import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Exact allowlist matching the attached OpenAPI 3.1.0 specification.
// Prevents open-proxy SSRF while guaranteeing zero invented endpoints.
const ALLOWED_ROUTES: Record<string, Set<string>> = {
  '/health': new Set(['GET']),
  '/store/catalog': new Set(['GET']),
  '/store/orders': new Set(['GET']),
  '/approvals': new Set(['GET']),
  '/audit': new Set(['GET']),
  '/chat': new Set(['POST']),
  '/webhook/payment-failed': new Set(['POST']),
  '/refund/claim': new Set(['POST']),
  '/refund/approve': new Set(['POST']),
};

function getConfiguredBackendUrl(): { url: string | null; error?: string } {
  const raw = (process.env.CARTPILOT_API_URL || '').trim().replace(/\/+$/, '');
  if (!raw || raw === 'MY_CARTPILOT_API_URL') {
    return {
      url: null,
      error:
        'CARTPILOT_API_URL is not configured. Set it in Settings → Secrets to your FastAPI backend base URL (no trailing slash).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      url: null,
      error: 'CARTPILOT_API_URL is not a valid URL. Use an https:// or http:// base URL without a trailing slash.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      url: null,
      error: 'CARTPILOT_API_URL must start with https:// or http://.',
    };
  }

  // Block metadata service addresses
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return {
      url: null,
      error: 'CARTPILOT_API_URL cannot point to a cloud metadata endpoint.',
    };
  }

  return { url: raw };
}

function getTimeoutForPath(upstreamPath: string): number {
  if (upstreamPath === '/refund/claim' || upstreamPath === '/chat' || upstreamPath === '/refund/approve') {
    return 75_000;
  }
  if (upstreamPath === '/webhook/payment-failed') {
    return 65_000;
  }
  // Render free tier can take ~50s to wake on first hit
  return 60_000;
}

function readRawRequestBody(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request payload exceeds maximum allowed size (12 MB).'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Strict server-side proxy under /api/* forwarding to process.env.CARTPILOT_API_URL.
  // Do NOT parse multipart/form-data or JSON before proxying so bytes, boundaries,
  // filenames, and field names reach FastAPI completely untouched.
  app.all('/api/*', async (req: Request, res: Response) => {
    const subPath = '/' + req.path.replace(/^\/api\/?/, '');
    const method = req.method.toUpperCase();

    // Handle CORS preflight safely for same-origin
    if (method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    const allowedMethods = ALLOWED_ROUTES[subPath];
    if (!allowedMethods) {
      res.status(404).json({
        error: 'ENDPOINT_NOT_IN_SPEC',
        message: `Path ${subPath} is not defined in the CartPilot OpenAPI 3.1.0 specification.`,
      });
      return;
    }

    if (!allowedMethods.has(method)) {
      res.status(405).json({
        error: 'METHOD_NOT_ALLOWED',
        message: `Method ${method} is not allowed on ${subPath}.`,
      });
      return;
    }

    const backend = getConfiguredBackendUrl();
    if (!backend.url) {
      res.status(503).json({
        error: 'CARTPILOT_API_URL_NOT_CONFIGURED',
        message: backend.error,
      });
      return;
    }

    // Preserve query string if any
    const queryIdx = req.originalUrl.indexOf('?');
    const queryString = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : '';
    const targetUrl = `${backend.url}${subPath}${queryString}`;

    const forwardHeaders: Record<string, string> = {
      Accept: req.get('accept') || 'application/json',
    };

    const contentType = req.get('content-type');
    if (contentType) {
      forwardHeaders['Content-Type'] = contentType;
    }

    const userAgent = req.get('user-agent');
    if (userAgent) {
      forwardHeaders['X-Forwarded-User-Agent'] = userAgent;
    }

    let body: BodyInit | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      try {
        const rawBody = await readRawRequestBody(req, 12 * 1024 * 1024);
        if (rawBody.length > 0) {
          body = new Uint8Array(rawBody);
          forwardHeaders['Content-Length'] = String(rawBody.length);
        }
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode || 400;
        res.status(status).json({
          error: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_BODY',
          message: err instanceof Error ? err.message : 'Failed to read request body.',
        });
        return;
      }
    }

    const timeoutMs = getTimeoutForPath(subPath);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const upstream = await fetch(targetUrl, {
        method,
        headers: forwardHeaders,
        body,
        signal: controller.signal,
        redirect: 'manual',
      });

      clearTimeout(timer);

      const upstreamContentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      const upstreamBuffer = Buffer.from(await upstream.arrayBuffer());

      // Never allow upstream responses to execute HTML inside our origin
      const safeContentType =
        upstreamContentType.toLowerCase().includes('text/html')
          ? 'text/plain; charset=utf-8'
          : upstreamContentType;

      res.status(upstream.status);
      res.setHeader('Content-Type', safeContentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(upstreamBuffer);
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const status = isAbort ? 504 : 502;
      res.status(status).json({
        error: isAbort ? 'BACKEND_TIMEOUT' : 'BACKEND_UNREACHABLE',
        message: isAbort
          ? 'The live backend took too long to respond. On Render free tier it may still be waking up (~50s) — please retry.'
          : 'Could not reach the live CartPilot FastAPI backend. It may be waking up or temporarily unavailable.',
        detail: err instanceof Error ? err.message : 'Unknown upstream error',
      });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '..');
    const staticRoot = fs.existsSync(path.join(distDir, 'dist', 'index.html'))
      ? path.join(distDir, 'dist')
      : path.resolve(__dirname, 'dist');

    app.use(express.static(staticRoot));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const backend = getConfiguredBackendUrl();
    console.log(`CartPilot Ops server running on http://localhost:${PORT}`);
    if (backend.url) {
      console.log(`Proxy configured -> ${backend.url}`);
    } else {
      console.log('Proxy awaiting CARTPILOT_API_URL in environment.');
    }
  });
}

createApp().catch((err) => {
  console.error('Failed to start CartPilot Ops server:', err);
  process.exit(1);
});
