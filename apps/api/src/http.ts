import { Catch, HttpException, ValidationPipe, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.js';
import { maxDocumentBytes } from './storage.js';
import { csrfAllowed, type WebRequest } from './web-auth.js';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

@Catch()
class HttpErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    if (error instanceof HttpException) {
      const body = error.getResponse();
      const status = error.getStatus();
      return response.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
    }
    const code = error && typeof error === 'object' && 'status' in error && error.status;
    if (code === 413) {
      return response.status(413).json({
        statusCode: 413,
        message: 'حجم الملف أكبر من الحد المسموح به (10 ميجابايت لملفات PDF و6 ميجابايت للصور).',
      });
    }
    if (code === 400 || code === 415) {
      return response.status(code).json({ statusCode: code, message: 'Invalid request body' });
    }
    console.error('Unexpected API failure', error instanceof Error ? error.name : 'UnknownError');
    return response.status(500).json({ statusCode: 500, message: 'Internal server error' });
  }
}

type ErrorResponse = { status(code: number): { json(body: object): void } };
type RateLimitResponse = ErrorResponse & { setHeader(name: string, value: string): void };

export function limitPerAddress(limit: number, bucket = 'api') {
  const interval = 60_000;
  const requests = new Map<string, number>();
  let resetsAt = Date.now() + interval;
  return (request: { ip?: string; path?: string }, response: RateLimitResponse, next: () => void) => {
    const now = Date.now();
    if (now >= resetsAt) {
      requests.clear();
      resetsAt = now + interval;
    }
    const address = request.ip ?? 'local';
    const count = requests.get(address) ?? 0;
    if (count >= limit) {
      const ipHash = createHash('sha256').update(address).digest('hex').slice(0, 12);
      console.warn('Rate limit exceeded', { bucket, ipHash, limit });
      response.setHeader('Retry-After', String(Math.ceil((resetsAt - now) / 1000)));
      return response.status(429).json({ statusCode: 429, message: 'Too many requests' });
    }
    if (!count && requests.size >= 10_000) {
      const oldest = requests.keys().next().value;
      if (oldest !== undefined) requests.delete(oldest);
    }
    requests.set(address, count + 1);
    next();
  };
}

export async function createApp(quiet = false) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: quiet ? false : ['log', 'warn', 'error'], bodyParser: false, abortOnError: false,
  });
  if (process.env.TRUST_PROXY_HOPS === '1') app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        frameSrc: ["'self'", "blob:"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
      },
    },
    xFrameOptions: { action: 'deny' },
  }));
  app.use((request: { path?: string }, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    const reqPath = request.path ?? '';
    if (/^\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|svg|png|jpe?g|webp)$/.test(reqPath)) {
      response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      response.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  app.use((request: WebRequest & { path?: string }, response: ErrorResponse, next: () => void) => {
    if (!csrfAllowed(request)) {
      const origin = request.headers.origin;
      console.warn(JSON.stringify({
        event: 'csrf_origin_rejected',
        method: request.method,
        path: request.path ?? '',
        hasOrigin: Boolean(origin),
        hasPortalHeader: request.headers['x-portal-request'] === '1',
      }));
      return response.status(403).json({ statusCode: 403, message: 'Request origin is not allowed' });
    }
    next();
  });
  const webRoot = resolve('apps/web/dist');
  if (existsSync(resolve(webRoot, 'index.html'))) {
    app.useStaticAssets(webRoot);
    app.use((request: { method: string; path: string }, response: { status(code: number): void; sendFile(path: string): void; setHeader(name: string, value: string): void }, next: () => void) => {
      if (!['GET', 'HEAD'].includes(request.method) || /^\/(?:v1|assets)(?:\/|$)/.test(request.path)) return next();
      const path = request.path.replace(/\/$/, '') || '/';
      if (!['/', '/login', '/e', '/privacy', '/support', '/individual', '/organizations', '/emergency-card'].includes(path)) response.status(404);
      if (path === '/e' || path === '/login') response.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      response.sendFile(resolve(webRoot, 'index.html'));
    });
  }
  app.use('/v1', limitPerAddress(300, 'global'));
  app.use('/v1/emergency/lookup', limitPerAddress(45, 'emergency_lookup'));
  app.use('/v1/auth/verify-company-code', limitPerAddress(10, 'verify_company_code'));
  app.use('/v1/auth/password-login', limitPerAddress(20, 'login'));
  app.use('/v1/auth/refresh', limitPerAddress(30, 'auth_refresh'));
  app.use('/v1/individuals/register', limitPerAddress(20, 'register'));
  app.use('/v1/me/documents', limitPerAddress(30, 'upload'));
  app.use('/v1/me/extractions', limitPerAddress(30, 'extraction'));
  app.use('/v1/me/medical-entries', limitPerAddress(60, 'search'));
  app.use('/v1/me/ai-questions', limitPerAddress(20, 'ai_questions'));
  app.use('/v1/me/drug-interactions', limitPerAddress(15, 'drug_interactions'));
  app.use('/v1/me/clinic-qr', limitPerAddress(20, 'clinic_qr'));
  app.use('/v1/me/users/search', limitPerAddress(30));
  app.use('/v1/doctor', limitPerAddress(60));
  app.use('/v1/operations', limitPerAddress(120));
  const oidcRoutes = ['login', 'register', 'recover', 'google', 'password', 'sessions', 'callback'];
  app.use(oidcRoutes.map((route) => `/v1/auth/${route}`), limitPerAddress(90));
  app.useBodyParser('json', { limit: '16kb' });
  app.useBodyParser('raw', { type: ['image/jpeg', 'image/png', 'application/pdf'], limit: maxDocumentBytes });
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new HttpErrors());
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  }));
  return app;
}
