import {
  createParamDecorator, ForbiddenException, Injectable, UnauthorizedException,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Db, required } from './db.js';
import type { User } from './generated/prisma/client.js';
import { webAccessToken, type WebRequest } from './web-auth.js';

export interface Identity {
  subject: string;
  email: string;
  emailVerified?: boolean;
  name: string | null;
  mfa: boolean;
  authTime: number | undefined;
  issuedAt: number;
}

interface AuthenticatedRequest extends WebRequest {
  identity: Identity;
}

@Injectable()
export class OidcGuard implements CanActivate {
  private readonly issuer = required('OIDC_ISSUER');
  private readonly audience = required('OIDC_AUDIENCE');
  private readonly jwks = createRemoteJWKSet(new URL(required('OIDC_JWKS_URL')), { timeoutDuration: 4000 });
  private readonly mfaAcr = required('OIDC_MFA_ACR');

  constructor() {
    if (process.env.NODE_ENV === 'production') {
      for (const url of [this.issuer, required('OIDC_JWKS_URL')]) {
        if (new URL(url).protocol !== 'https:') throw new Error('Production OIDC requires HTTPS');
      }
    }
  }

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token = header ? /^Bearer ([\w.-]+)$/i.exec(header)?.[1] : webAccessToken(request);
    if (!token) throw new UnauthorizedException();

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat', 'sub'],
        maxTokenAge: process.env.OIDC_MAX_TOKEN_AGE?.trim() || '24 hours',
        clockTolerance: 5,
      });
      const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
      const { iat, auth_time: authTime } = payload;
      if (typeof iat !== 'number' || !Number.isFinite(iat) || iat <= 0 ||
          (authTime !== undefined && (typeof authTime !== 'number' || !Number.isFinite(authTime) || authTime <= 0 || authTime > iat + 5)) ||
          typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 255 ||
          !email || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        throw new Error('Invalid identity');
      }
      request.identity = {
        subject: payload.sub,
        email,
        emailVerified: payload.email_verified === true,
        name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 160) || null : null,
        mfa: payload.acr === this.mfaAcr,
        authTime,
        issuedAt: iat,
      };
      return true;
    } catch {
      throw new UnauthorizedException('يرجى تسجيل الدخول باستخدام جلسة صالحة.');
    }
  }
}

export const CurrentIdentity = createParamDecorator(
  (_: unknown, context: ExecutionContext): Identity =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().identity,
);

export function requireMfa(identity: Identity, recent = false) {
  const now = Math.floor(Date.now() / 1000);
  const { authTime } = identity;
  const configuredWindow = Number(process.env.MFA_RECENT_SECONDS || 300);
  const recentWindow = Number.isFinite(configuredWindow) ? Math.max(300, Math.min(3600, configuredWindow)) : 300;
  if (!identity.mfa || (recent && (typeof authTime !== 'number' || !Number.isFinite(authTime) || authTime > now + 5 || now - authTime > recentWindow))) {
    throw new ForbiddenException(recent ? 'Recent MFA required' : 'MFA required');
  }
}

export function requireActivated(user: Pick<User, 'activatedAt'>) {
  if (!user.activatedAt) {
    throw new ForbiddenException({
      statusCode: 403,
      error: 'ACCOUNT_NOT_ACTIVATED',
      message: 'حسابك بانتظار التفعيل. لا يمكن رفع المستندات أو تعديل السجل الطبي قبل تفعيل الحساب.',
    });
  }
}

@Injectable()
export class Accounts {
  constructor(private readonly db: Db) {}

  async current(identity: Identity): Promise<User> {
    let user = await this.db.user.findUnique({ where: { subject: identity.subject } });
    if (!user) {
      const pending = await this.db.user.findUnique({ where: { email: identity.email } });
      if (pending && pending.subject.startsWith('pending:')) {
        // Pending accounts can already own medical records: prove control of the email before claiming.
        if (identity.emailVerified !== true) throw new UnauthorizedException('Verified email required');
        user = await this.db.$transaction(async (tx) => {
          const claimed = await tx.user.updateMany({
            where: { id: pending.id, subject: pending.subject, email: identity.email },
            data: { subject: identity.subject, ...(pending.displayName ? {} : identity.name ? { displayName: identity.name } : {}) },
          });
          if (!claimed.count) {
            const winner = await tx.user.findUnique({ where: { subject: identity.subject } });
            if (winner && winner.email === identity.email) {
              await tx.patientProfile.createMany({ data: [{ userId: winner.id }], skipDuplicates: true });
              return winner;
            }
            throw new ForbiddenException();
          }
          await tx.patientProfile.createMany({ data: [{ userId: pending.id }], skipDuplicates: true });
          return tx.user.findUniqueOrThrow({ where: { id: pending.id } });
        });
      } else if (!pending) {
        // D13: Create a pending guest account on first authenticated sign-in so operators can see & activate it.
        // M1: Handle concurrent first-login races (unique violation on subject/email) by re-reading the winner.
        try {
          user = await this.db.$transaction(async (tx) => {
            const created = await tx.user.create({
              data: {
                subject: identity.subject,
                email: identity.email,
                displayName: identity.name,
                activatedAt: null,
              },
            });
            await tx.patientProfile.createMany({ data: [{ userId: created.id }], skipDuplicates: true });
            await tx.auditEvent.create({ data: { actorId: created.id, resourceId: created.id, action: 'guest.registered' } });
            const operators = await tx.user.findMany({
              where: { platformRole: 'OPERATOR', disabledAt: null },
              select: { id: true },
              take: 20,
            });
            for (const op of operators) {
              await tx.notification.create({
                data: {
                  userId: op.id,
                  audience: 'OPERATOR',
                  kind: 'SYSTEM',
                  title: 'حساب ضيف جديد بانتظار التفعيل',
                  body: `سجّل المستخدم ${created.displayName || created.email} (${created.email}) وبانتظار التفعيل.`,
                },
              });
            }
            return created;
          });
        } catch (err) {
          const code = err && typeof err === 'object' ? (err as { code?: string; meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } }) : null;
          const isUniqueViolation = code?.code === 'P2002' || code?.meta?.driverAdapterError?.cause?.originalCode === '23505';
          if (!isUniqueViolation) throw err;
          user = await this.db.user.findUnique({ where: { subject: identity.subject } });
          if (user && user.email === identity.email) {
            await this.db.patientProfile.createMany({ data: [{ userId: user.id }], skipDuplicates: true });
          } else {
            throw err;
          }
        }
      }
    }
    if (!user || user.email !== identity.email) throw new ForbiddenException();
    this.requireActive(user, identity);
    return user;
  }

  requireActive(user: User, identity: Identity) {
    if (user.disabledAt || (user.sessionsValidAfter && (identity.authTime ?? identity.issuedAt) * 1000 <= user.sessionsValidAfter.getTime())) {
      throw new ForbiddenException();
    }
  }
}
