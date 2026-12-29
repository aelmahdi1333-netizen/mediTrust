import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { requireMfa, type Identity } from './auth.js';
import { Db } from './db.js';
import { enforceCompanySeatLimit } from './plans.js';
import { Prisma, type MembershipRole, type User } from './generated/prisma/client.js';

const companySummary = { id: true, name: true, type: true, status: true, joinCode: true, createdAt: true, activatedAt: true } as const;
const membershipSummary = { id: true, companyId: true, role: true, joinedAt: true, endedAt: true } as const;
const inviteSummary = { id: true, role: true, expiresAt: true, consumedAt: true, revokedAt: true } as const;
type IssuedInvitation = { summary: Prisma.InvitationGetPayload<{ select: typeof inviteSummary }>; email: string; token: string };
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJoinCode(): string {
  const bytes = randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i += 1) raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `MT-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

const JOIN_CODE_TTL_MS = 30 * 86_400_000;
const nextJoinCodeExpiry = () => new Date(Date.now() + JOIN_CODE_TTL_MS);

export async function validateCompanyCode(
  db: Pick<Prisma.TransactionClient, 'company' | 'invitation'>,
  rawCode: string | undefined,
  email?: string,
) {
  const trimmed = typeof rawCode === 'string' ? rawCode.trim() : '';
  if (trimmed.length < 4 || trimmed.length > 80) return null;
  const upper = trimmed.toUpperCase();
  const byJoinCode = await db.company.findFirst({
    where: { joinCode: upper, status: 'ACTIVE' },
    select: { id: true, name: true, status: true, joinCode: true, joinCodeExpiresAt: true },
  });
  if (byJoinCode) {
    if (byJoinCode.joinCodeExpiresAt && byJoinCode.joinCodeExpiresAt <= new Date()) {
      return null;
    }
    return { kind: 'join_code' as const, company: byJoinCode };
  }
  if (/^[A-Za-z0-9_-]{43}$/.test(trimmed)) {
    const invitation = await db.invitation.findUnique({
      where: { tokenHash: hash(trimmed) },
      include: { company: { select: { id: true, name: true, status: true, joinCode: true } } },
    });
    const now = new Date();
    if (
      invitation &&
      !invitation.consumedAt &&
      !invitation.revokedAt &&
      invitation.expiresAt > now &&
      invitation.company.status === 'ACTIVE' &&
      (!email || invitation.email === email)
    ) {
      return { kind: 'invitation' as const, company: invitation.company, invitation };
    }
  }
  return null;
}

async function audit(tx: Prisma.TransactionClient, actorId: string, companyId: string, resourceId: string, action: string) {
  await tx.auditEvent.create({ data: { actorId, companyId, resourceId, action } });
}

async function lockCompany(tx: Prisma.TransactionClient, companyId: string) {
  const result = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Company" WHERE id = ${companyId}::uuid FOR UPDATE`;
  if (!result.length) throw new NotFoundException();
}

async function requireAdmin(tx: Prisma.TransactionClient, user: User, companyId: string) {
  const active = await tx.membership.findFirst({
    where: { userId: user.id, companyId, role: 'ADMIN', endedAt: null, company: { status: 'ACTIVE' } },
    select: { id: true },
  });
  if (!active) throw new NotFoundException();
}

@Injectable()
export class InvitationsMail {
  private readonly from = process.env.SMTP_FROM;
  private readonly mailer?: Transporter;

  constructor() {
    const configuredUrl = process.env.SMTP_URL;
    if (!configuredUrl && !this.from) return;
    if (!configuredUrl || !this.from) throw new Error('Set both SMTP_URL and SMTP_FROM to enable invitation emails');
    const url = new URL(configuredUrl);
    const secure = url.protocol === 'smtps:';
    if (!secure && url.protocol !== 'smtp:') throw new Error('Invalid SMTP protocol');
    this.mailer = nodemailer.createTransport({
      host: url.hostname,
      port: Number(url.port || (secure ? 465 : 587)),
      secure,
      requireTLS: !secure && process.env.NODE_ENV === 'production',
      auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  configuration() {
    if (!this.mailer || !this.from) throw new ServiceUnavailableException('Use a manual invitation code until email is configured');
    return { mailer: this.mailer, from: this.from };
  }

  async send(email: string, token: string) {
    const { mailer, from } = this.configuration();
    try {
      await mailer.sendMail({
        from,
        to: { name: '', address: email },
        subject: 'Medical portal invitation',
        text: `Sign in using this email address and enter this invitation code:\n${token}\nThis code expires in 24 hours.`,
      });
    } catch {
      throw new ServiceUnavailableException('Invitation delivery failed. Request a replacement invitation.');
    }
  }

  async sendActivationEmail(email: string, companyName: string, roleLabel: string) {
    if (!this.mailer || !this.from) return;
    await this.mailer.sendMail({
      from: this.from,
      to: { name: '', address: email },
      subject: `mediTrust — تم تفعيل حسابك وربطه بشركة ${companyName}`,
      text: `مرحبًا،\n\nتم تفعيل حسابك في بوابة mediTrust وربطه بـ ${companyName} بصلاحية (${roleLabel}).\nيمكنك الآن تسجيل الدخول بحساب Google (Gmail) الخاص بك واستخدام كامل مزايا البوابة.\n\nmediTrust Portal`,
    }).catch(() => undefined);
  }

  async sendTransactionalEmail(email: string, subject: string, text: string): Promise<boolean> {
    if (!this.mailer || !this.from) return false;
    try {
      await this.mailer.sendMail({
        from: this.from,
        to: { name: '', address: email },
        subject,
        text,
      });
      return true;
    } catch {
      return false;
    }
  }
}

@Injectable()
export class Companies {
  constructor(private readonly db: Db, private readonly mail: InvitationsMail) {}

  async register(user: User, name: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        const company = await tx.company.create({ data: { requesterId: user.id, name }, select: companySummary });
        await audit(tx, user.id, company.id, company.id, 'company.requested');
        return company;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictException('يوجد طلب تسجيل شركة مطابق بالفعل.');
        }
        if (error.code === 'P2003' || error.code === 'P2011' || error.code === 'P2025') {
          throw new BadRequestException('تعذر إرسال طلب تسجيل الشركة؛ تأكد من صحة البيانات.');
        }
      }
      throw error;
    }
  }

  requests(user: User) {
    return this.db.company.findMany({ where: { requesterId: user.id }, select: companySummary, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  queue(user: User, identity: Identity) {
    this.requireOperator(user, identity);
    return this.db.company.findMany({
      where: { OR: [{ status: 'PENDING' }, { status: 'ACTIVE', memberships: { none: { role: 'ADMIN', endedAt: null } } }] },
      orderBy: { createdAt: 'asc' }, take: 100, select: companySummary,
    });
  }

  private requireOperator(user: User, identity: Identity, recent = false) {
    if (user.platformRole !== 'OPERATOR') throw new ForbiddenException();
    requireMfa(identity, recent);
  }

  async activate(user: User, identity: Identity, companyId: string, manual = false) {
    this.requireOperator(user, identity, true);
    if (!manual) this.mail.configuration();
    const delivery = await this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, include: { requester: true } });
      if (company.requester.disabledAt) throw new ConflictException('Requester is disabled');
      if (await tx.membership.findFirst({ where: { companyId, role: 'ADMIN', endedAt: null } })) {
        throw new ConflictException('Company already has an active administrator');
      }
      if (company.status === 'PENDING') {
        await tx.company.update({
          where: { id: companyId },
          data: {
            status: 'ACTIVE',
            activatedAt: new Date(),
            joinCode: company.joinCode ?? generateJoinCode(),
            joinCodeExpiresAt: nextJoinCodeExpiry(),
          },
        });
        await audit(tx, user.id, companyId, companyId, 'company.activated');
      }
      return this.createInvitation(tx, user, companyId, company.requester.email, 'ADMIN');
    });
    return this.deliver(delivery, manual);
  }

  async workspace(user: User, identity: Identity) {
    requireMfa(identity);
    return this.db.membership.findMany({
      where: { userId: user.id, role: 'ADMIN', endedAt: null, company: { status: 'ACTIVE' } },
      select: { ...membershipSummary, company: { select: companySummary } },
      take: 100,
    });
  }

  async overview(user: User, identity: Identity, companyId: string) {
    requireMfa(identity);
    return this.db.$transaction(async (tx) => {
      await requireAdmin(tx, user, companyId);
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: {
        id: true, name: true, type: true, joinCode: true, portalLabel: true, supportEmail: true, accentColor: true,
      } });
      const active = await tx.membership.count({ where: { companyId, endedAt: null } });
      const ended = await tx.membership.count({ where: { companyId, endedAt: { not: null } } });
      const pending = await tx.invitation.count({ where: { companyId, consumedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
      const activity = await tx.auditEvent.findMany({ where: { companyId, action: { in: ['company.activated', 'company.settings.updated', 'company.join_code.rotated', 'invitation.created', 'invitation.accepted', 'invitation.revoked', 'membership.ended'] } },
        select: { id: true, action: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30 });
      return { company, active, ended, pending, activity };
    });
  }

  async rotateJoinCode(user: User, identity: Identity, companyId: string) {
    requireMfa(identity, true);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      const updated = await tx.company.update({
        where: { id: companyId },
        data: { joinCode: generateJoinCode(), joinCodeExpiresAt: nextJoinCodeExpiry(), joinCodeRotatedAt: new Date() },
        select: { id: true, joinCode: true, joinCodeExpiresAt: true, joinCodeRotatedAt: true },
      });
      await audit(tx, user.id, companyId, companyId, 'company.join_code.rotated');
      return updated;
    });
  }

  async settings(user: User, identity: Identity, companyId: string, settings: {
    portalLabel: string | null; supportEmail: string | null; accentColor: string | null;
  }) {
    requireMfa(identity, true);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      const updated = await tx.company.update({ where: { id: companyId }, data: settings,
        select: { id: true, name: true, portalLabel: true, supportEmail: true, accentColor: true } });
      await audit(tx, user.id, companyId, companyId, 'company.settings.updated');
      return updated;
    });
  }

  async members(user: User, identity: Identity, companyId: string) {
    requireMfa(identity);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      return tx.membership.findMany({
        where: { companyId },
        select: { ...membershipSummary, user: { select: { email: true, displayName: true } } },
        orderBy: [{ endedAt: 'asc' }, { joinedAt: 'desc' }], take: 200,
      });
    });
  }

  async invitations(user: User, identity: Identity, companyId: string) {
    requireMfa(identity);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      return tx.invitation.findMany({
        where: { companyId, role: { in: ['MEMBER', 'DOCTOR', 'CALL_CENTER'] } }, select: { ...inviteSummary, email: true },
        orderBy: { createdAt: 'desc' }, take: 100,
      });
    });
  }

  async invite(user: User, identity: Identity, companyId: string, email: string, manual = false, role: MembershipRole = 'MEMBER') {
    requireMfa(identity, manual);
    const delivery = await this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      if (!manual) this.mail.configuration();
      const inviteRole: MembershipRole = role === 'DOCTOR' || role === 'CALL_CENTER' ? role : 'MEMBER';
      return this.createInvitation(tx, user, companyId, email, inviteRole);
    });
    return this.deliver(delivery, manual);
  }

  private async deliver(delivery: IssuedInvitation, manual: boolean) {
    if (manual) return { ...delivery.summary, email: delivery.email, token: delivery.token };
    await this.mail.send(delivery.email, delivery.token);
    return delivery.summary;
  }

  revokeInvitation(user: User, identity: Identity, companyId: string, invitationId: string) {
    requireMfa(identity);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      const where = { id: invitationId, companyId, role: { in: ['MEMBER', 'DOCTOR', 'CALL_CENTER'] as MembershipRole[] } };
      const invitation = await tx.invitation.findFirst({ where, select: inviteSummary });
      if (!invitation) throw new NotFoundException('الدعوة غير موجودة ضمن هذه الشركة.');
      if (invitation.revokedAt) return invitation;
      const now = new Date();
      if (invitation.consumedAt || invitation.expiresAt <= now) throw new ConflictException('يمكن إلغاء الدعوات المعلّقة فقط.');
      const revoked = await tx.invitation.update({ where: { id: invitationId }, data: { revokedAt: now }, select: inviteSummary });
      await audit(tx, user.id, companyId, invitationId, 'invitation.revoked');
      return revoked;
    });
  }

  private async createInvitation(tx: Prisma.TransactionClient, user: User, companyId: string, email: string, role: MembershipRole): Promise<IssuedInvitation> {
    const token = randomBytes(32).toString('base64url');
    await tx.invitation.updateMany({ where: { companyId, email, role, consumedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    const summary = await tx.invitation.create({
      data: { companyId, email, role, tokenHash: hash(token), expiresAt: new Date(Date.now() + 86_400_000) },
      select: inviteSummary,
    });
    await audit(tx, user.id, companyId, summary.id, 'invitation.created');
    return { summary, email, token };
  }

  async accept(user: User, identity: Identity, token: string) {
    const tokenHash = hash(token);
    const match = await this.db.invitation.findUnique({ where: { tokenHash }, select: { companyId: true } });
    if (!match) throw new NotFoundException('Valid invitation required');
    try {
      return await this.db.$transaction(async (tx) => {
        await lockCompany(tx, match.companyId);
        const invitation = await tx.invitation.findUnique({ where: { tokenHash }, include: { company: true } });
        const now = new Date();
        if (!invitation || invitation.email !== user.email || invitation.consumedAt || invitation.revokedAt ||
            invitation.expiresAt <= now || invitation.company.status !== 'ACTIVE') {
          throw new NotFoundException('Valid invitation required');
        }
        if (invitation.role === 'ADMIN') requireMfa(identity, true);
        await enforceCompanySeatLimit(tx, invitation.company);
        const membership = await tx.membership.create({
          data: { companyId: invitation.companyId, userId: user.id, role: invitation.role }, select: membershipSummary,
        });
        await tx.user.update({
          where: { id: user.id },
          data: { activatedAt: user.activatedAt ?? now },
        });
        await tx.invitation.update({ where: { id: invitation.id }, data: { consumedAt: now } });
        await audit(tx, user.id, invitation.companyId, membership.id, 'invitation.accepted');
        return membership;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An active membership already exists');
      }
      throw error;
    }
  }

  async endMembership(user: User, identity: Identity, companyId: string, membershipId: string) {
    requireMfa(identity);
    return this.db.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      await requireAdmin(tx, user, companyId);
      const current = await tx.membership.findFirst({ where: { id: membershipId, companyId } });
      if (!current) throw new NotFoundException('العضوية غير موجودة ضمن هذه الشركة.');
      if (current.role === 'ADMIN') throw new ForbiddenException('لا يمكن إنهاء عضوية مسؤول الشركة من هنا.');
      if (current.endedAt) return tx.membership.findUniqueOrThrow({ where: { id: membershipId }, select: membershipSummary });
      const ended = await tx.membership.update({ where: { id: membershipId }, data: { endedAt: new Date() }, select: membershipSummary });
      await audit(tx, user.id, companyId, membershipId, 'membership.ended');
      return ended;
    });
  }
}
