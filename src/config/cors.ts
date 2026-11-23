import cors, { CorsOptions } from 'cors';
import { env } from './env';

const origins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);

/**
 * An origin is allowed when it EXACTLY matches a configured origin, or matches a wildcard
 * entry of the form "https://*.example.com" (subdomains of example.com only).
 *
 * The previous `origin.endsWith(host)` check let look-alike domains through, e.g. with
 * CORS_ORIGIN=https://billpro.vercel.app, "https://evil-billpro.vercel.app" was accepted.
 */
export const isOriginAllowed = (origin: string): boolean => {
  if (origins.includes('*') || origins.includes(origin)) return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  return origins.some((entry) => {
    const match = entry.match(/^(https?):\/\/\*\.(.+)$/);
    if (!match) return false;
    const [, protocol, baseHost] = match;
    return (
      parsed.protocol === `${protocol}:` &&
      parsed.hostname.endsWith(`.${baseHost}`) // dot boundary: "evil-billpro.vercel.app" ≠ "*.billpro.vercel.app"
    );
  });
};

export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    if (env.NODE_ENV === 'development' || isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Blocked by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Shop-Id', 'X-Device-Id', 'X-Idempotency-Key'],
};

export const corsMiddleware = cors(corsOptions);
