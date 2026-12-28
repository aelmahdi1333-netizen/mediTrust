import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get,
  NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireMfa, type Identity } from './auth.js';
import { generateJoinCode, InvitationsMail } from './companies.js';
import { PatientData, lockBookingPatient } from './patient-data.js';
import { getPrivacyConfig } from './privacy-config.js';
import { Db } from './db.js';
import { encryptModelApiKey } from './model-secrets.js';
import { createUserNotification } from './v2-helpers.js';
import { syncGoldTierOnMembershipChange } from './membership-tier.js';
import { Prisma, type CompanyType, type MembershipRole, type MembershipTier, type ModelTarget, type OcrProvider, type PlatformRole, type SupportKind, type SupportStatus } from './generated/prisma/client.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};
const lowerEmail = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const accountSelect = {
  id: true, subject: true, email: true, displayName: true, platformRole: true, membershipTier: true, dailyDocumentLimit: true, dailyQuestionLimit: true, activatedAt: true, disabledAt: true, createdAt: true,
  memberships: {
    where: { endedAt: null },
    select: { id: true, role: true, companyId: true, company: { select: { name: true } } },
  },
} as const;
const requestFields = { id: true, kind: true, message: true, status: true, createdAt: true } as const;
const modelSelect = {
  id: true, name: true, target: true, provider: true, modelId: true, endpointUrl: true,
  apiKeyEncrypted: true, fileSizeBytes: true, sha256: true, enabled: true, isDefault: true, createdAt: true, updatedAt: true,
} as const;
const platformActions = [
  'company.requested', 'company.created', 'company.activated', 'company.settings.updated', 'company.join_code.rotated',
  'invitation.created', 'invitation.revoked', 'invitation.accepted', 'membership.created', 'membership.ended',
  'platform.account.created', 'platform.account.activated', 'platform.account.disabled', 'platform.account.enabled', 'platform.account.role_changed',
  'platform.account.limit_changed', 'platform.account.tier_changed', 'platform.policy.updated', 'guest.registered',
  'platform.model.created', 'platform.model.updated', 'platform.model.deleted', 'support.status.changed',
  'doctor.document.added', 'doctor.entry.added', 'doctor.clinic_qr.opened',
  'review.submitted', 'review.call_center.updated', 'review.doctor.responded',
  'medical.document.created', 'medical.document.approved', 'medical.document.reprocessed',
  'medical.appointment.created', 'medical.appointment.rescheduled', 'medical.appointment.cancelled',
  'medical.task.completed',
];

function serializeAccount(row: Prisma.UserGetPayload<{ select: typeof accountSelect }>) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    platformRole: row.platformRole,
    membershipTier: row.membershipTier,
    dailyDocumentLimit: row.dailyDocumentLimit,
    dailyQuestionLimit: row.dailyQuestionLimit,
    activatedAt: row.activatedAt,
    disabledAt: row.disabledAt,
    createdAt: row.createdAt,
    pending: row.subject.startsWith('pending:'),
    isGuest: !row.disabledAt && !row.activatedAt,
    memberships: row.memberships.map((m) => ({
      id: m.id, role: m.role, companyId: m.companyId, companyName: m.company.name,
    })),
  };
}

function serializeModel(row: Prisma.AiModelGetPayload<{ select: typeof modelSelect }>) {
  const { apiKeyEncrypted, ...rest } = row;
  return {
    ...rest,
    hasApiKey: Boolean(apiKeyEncrypted),
    fileSizeBytes: row.fileSizeBytes?.toString() ?? null,
  };
}

function validateModelEndpoint(target: ModelTarget, provider: OcrProvider | undefined, rawUrl: string | undefined) {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestException('Invalid endpoint URL');
  }
  if (parsed.username || parsed.password) throw new BadRequestException('Endpoint URL must not contain credentials');
  if (target === 'SERVER_OCR') {
    if (provider !== 'local') throw new BadRequestException('Custom endpoint URL is only supported for local Ollama models');
    const host = parsed.hostname;
    const ip = isIP(host.replace(/^\[|\]$/g, ''));
    const privateHost = ['localhost', 'ollama', 'host.docker.internal'].includes(host) ||
      (ip === 4 && /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) ||
      (ip === 6 && (host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/i.test(host)));
    if (!privateHost || !['http:', 'https:'].includes(parsed.protocol) || parsed.pathname !== '/api/chat' || parsed.search || parsed.hash) {
      throw new BadRequestException('Local Ollama URL must be a private host ending in /api/chat');
    }
    return parsed.toString();
  }
  if (parsed.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')) {
    throw new BadRequestException('Mobile model URL must use HTTPS');
  }
  return parsed.toString();
}

class ProfileDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) @Matches(/^[^\p{C}]+$/u) displayName!: string;
}

class AccountFilter {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) q?: string;
}

class ActivityFilter {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) action?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) actor?: string;
  @IsOptional() @Transform(trim) @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Transform(trim) @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}

class AccountStateDto {
  @IsBoolean() disabled!: boolean;
}

class AccountRoleDto {
  @IsIn(['USER', 'OPERATOR']) platformRole!: PlatformRole;
}

class AccountTierDto {
  @IsIn(['NORMAL', 'GOLD', 'DIAMOND']) membershipTier!: MembershipTier;
}

class AccountLimitDto {
  @IsOptional() @IsInt() @Min(0) @Max(1000) dailyDocumentLimit?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1000) dailyQuestionLimit?: number | null;
}

class ActivateGuestDto {
  @IsOptional() @IsUUID('4') companyId?: string;
  @IsOptional() @IsIn(['MEMBER', 'ADMIN', 'DOCTOR', 'CALL_CENTER']) role?: MembershipRole;
}

class PlatformPolicyDto {
  @IsOptional() @IsInt() @Min(0) @Max(1000) defaultDailyDocumentLimit?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) defaultDailyQuestionLimit?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) goldDailyDocumentLimit?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) goldDailyQuestionLimit?: number;
  @IsOptional() @IsUUID('4') goldAiModelId?: string | null;
  @IsOptional() @IsUUID('4') diamondAiModelId?: string | null;
}

class CreateAccountDto {
  @Transform(lowerEmail) @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) @Matches(/^[^\p{C}]+$/u) displayName?: string;
  @IsOptional() @IsIn(['USER', 'OPERATOR']) platformRole?: PlatformRole;
  @IsOptional() @IsInt() @Min(0) @Max(1000) dailyDocumentLimit?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(1000) dailyQuestionLimit?: number | null;
  @IsOptional() @IsUUID('4') companyId?: string;
  @IsOptional() @IsIn(['MEMBER', 'ADMIN', 'DOCTOR', 'CALL_CENTER']) companyRole?: MembershipRole;
}

class CreateCompanyDto {
  @Transform(trim) @IsString() @Length(2, 120) @Matches(/^[^\p{C}]+$/u) name!: string;
  @IsOptional() @IsIn(['COMPANY', 'HOSPITAL']) type?: CompanyType;
  @Transform(lowerEmail) @IsEmail() @MaxLength(254) adminEmail!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) @Matches(/^[^\p{C}]*$/u) portalLabel?: string;
  @IsOptional() @Transform(lowerEmail) @IsEmail() @MaxLength(254) supportEmail?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) accentColor?: string;
  @IsOptional() @IsIn(['direct', 'manual', 'email']) delivery?: 'direct' | 'manual' | 'email';
}

class CompanyMemberDto {
  @Transform(lowerEmail) @IsEmail() @MaxLength(254) email!: string;
  @IsIn(['MEMBER', 'ADMIN', 'DOCTOR', 'CALL_CENTER']) role!: MembershipRole;
  @IsOptional() @IsIn(['direct', 'manual', 'email']) delivery?: 'direct' | 'manual' | 'email';
}

class CreateModelDto {
  @Transform(trim) @IsString() @Length(1, 120) @Matches(/^[^\p{C}]+$/u) name!: string;
  @IsIn(['SERVER_OCR', 'MOBILE_GGUF']) target!: ModelTarget;
  @IsOptional() @Transform(emptyToUndefined) @IsIn(['local', 'openai', 'claude', 'gemini']) provider?: 'local' | 'openai' | 'claude' | 'gemini';
  @Transform(trim) @IsString() @Length(1, 200) @Matches(/^[^\p{C}\s]+$/u, { message: 'Model ID must not contain spaces' }) modelId!: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MaxLength(500) endpointUrl?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @MinLength(8, { message: 'API key must be at least 8 characters' }) @MaxLength(500) apiKey?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @Matches(/^[1-9][0-9]{0,14}$/) fileSizeBytes?: string;
  @IsOptional() @Transform(emptyToUndefined) @IsString() @Matches(/^[0-9a-f]{64}$/i) sha256?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class ModelStateDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class ModelKeyDto {
  @IsOptional() @Transform(({ value }) => {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  }) @IsString() @MinLength(8, { message: 'API key must be at least 8 characters' }) @MaxLength(500) apiKey?: string | null;
}

class SupportDto {
  @IsIn(['HELP', 'CORRECTION', 'DELETION', 'QUOTA_INCREASE']) kind!: SupportKind;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) message!: string;
}

class SupportStateDto {
  @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED']) status!: SupportStatus;
}

@Controller()
@UseGuards(OidcGuard)
export class AccountController {
  constructor(private readonly db: Db, private readonly accounts: Accounts, private readonly mail: InvitationsMail) {}

  private async operator(identity: Identity, recent = false) {
    const actor = await this.accounts.current(identity);
    if (actor.platformRole !== 'OPERATOR') throw new ForbiddenException();
    requireMfa(identity, recent);
    return actor;
  }

  private supportScope<T>(key: string, value: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config(${key}, ${value}, true)`;
      return run(tx);
    });
  }

  private async ensureUserByEmail(tx: Prisma.TransactionClient, email: string, displayName?: string) {
    const existing = await tx.user.findUnique({ where: { email } });
    if (existing) {
      await tx.patientProfile.createMany({ data: [{ userId: existing.id }], skipDuplicates: true });
      return existing;
    }
    const created = await tx.user.create({
      data: { subject: `pending:${randomUUID()}`, email, displayName: displayName ?? null },
    });
    await tx.patientProfile.create({ data: { userId: created.id } });
    return created;
  }

  @Post('me/account')
  async profile(@CurrentIdentity() identity: Identity, @Body() input: ProfileDto) {
    const user = await this.accounts.current(identity);
    return this.db.user.update({ where: { id: user.id }, data: input, select: { displayName: true } });
  }

  @Get('me/support')
  async requests(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    return this.supportScope('medical.support_user_id', user.id, (tx) => tx.supportRequest.findMany({
      where: { userId: user.id }, select: requestFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    }));
  }

  @Post('me/support')
  async create(@CurrentIdentity() identity: Identity, @Body() input: SupportDto) {
    const user = await this.accounts.current(identity);
    return this.supportScope('medical.support_user_id', user.id, (tx) => tx.supportRequest.create({
      data: { userId: user.id, kind: input.kind, message: input.message }, select: requestFields,
    }));
  }

  @Post('me/deletion-request')
  async requestDeletion(@CurrentIdentity() identity: Identity, @Body() body?: { reason?: string }) {
    const user = await this.accounts.current(identity);
    const privacy = getPrivacyConfig();
    const reason = typeof body?.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 900)
      : 'طلب حذف الحساب والبيانات الشخصية';
    const created = await this.supportScope('medical.support_user_id', user.id, async (tx) => {
      const req = await tx.supportRequest.create({
        data: { userId: user.id, kind: 'DELETION', message: reason },
        select: requestFields,
      });
      await tx.auditEvent.create({
        data: { actorId: user.id, resourceId: req.id, action: 'account.deletion.requested' },
      });
      await createUserNotification(
        tx,
        user.id,
        'SYSTEM',
        'تم استلام طلب حذف حسابك',
        `تم تسجيل طلب حذف حسابك. سيتم إتمام الحذف ومحو البيانات خلال ${privacy.deletionSlaDays} يوماً مع إرسال تأكيد عند الإتمام.`,
      );
      return req;
    });
    const contactFooter = [
      privacy.privacyContact ? `للتواصل بشأن الخصوصية: ${privacy.privacyContact}` : null,
      privacy.dataController || null,
    ].filter(Boolean).join('\n');
    await this.mail.sendTransactionalEmail(
      user.email,
      'mediTrust — تأكيد استلام طلب حذف الحساب',
      `مرحبًا،\n\nتم استلام طلبك وسيتم التنفيذ خلال ${privacy.deletionSlaDays} يومًا، وتُمحى النسخ الاحتياطية في دورة الـ 30 يومًا التالية.${contactFooter ? `\n${contactFooter}` : ''}`,
    );
    return {
      request: created,
      slaDays: privacy.deletionSlaDays,
      exportPath: '/v1/me/medical-entries/export',
      privacyContact: privacy.privacyContact,
    };
  }

  @Get('operations/notifications')
  async operatorNotifications(@CurrentIdentity() identity: Identity) {
    const actor = await this.operator(identity);
    const items = await this.db.notification.findMany({
      where: { userId: actor.id, audience: 'OPERATOR' },
      select: { id: true, kind: true, title: true, body: true, readAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const unreadCount = items.filter((n) => !n.readAt).length;
    return { unreadCount, items };
  }

  @Post('operations/notifications/:id/read')
  async markOperatorNotificationRead(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const actor = await this.operator(identity);
    await this.db.notification.updateMany({
      where: { id, userId: actor.id, audience: 'OPERATOR', readAt: null },
      data: { readAt: new Date() },
    });
    return { read: true };
  }

  @Post('operations/notifications/read-all')
  async markAllOperatorNotificationsRead(@CurrentIdentity() identity: Identity) {
    const actor = await this.operator(identity);
    await this.db.notification.updateMany({
      where: { userId: actor.id, audience: 'OPERATOR', readAt: null },
      data: { readAt: new Date() },
    });
    return { readAll: true };
  }

  @Get('operations/accounts')
  async list(@CurrentIdentity() identity: Identity, @Query() query: AccountFilter) {
    await this.operator(identity);
    const literal = query.q?.replace(/[\\%_]/g, '\\$&');
    const search = literal ? { contains: literal, mode: 'insensitive' as const } : undefined;
    const rows = await this.db.user.findMany({
      where: search ? { OR: [{ email: search }, { displayName: search }] } : {},
      select: accountSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    });
    return rows.map(serializeAccount);
  }

  @Post('operations/accounts')
  async createAccount(@CurrentIdentity() identity: Identity, @Body() input: CreateAccountDto) {
    const actor = await this.operator(identity, true);
    if (
      process.env.REQUIRE_GMAIL_ACCOUNTS === 'true' &&
      (input.platformRole ?? 'USER') === 'USER' &&
      !/@(?:gmail|googlemail)\.com$/i.test(input.email)
    ) {
      throw new BadRequestException('User account email must be a Google (Gmail) address');
    }
    const created = await this.db.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
        throw new ConflictException('يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.');
      }
      const user = await tx.user.create({
        data: {
          subject: `pending:${randomUUID()}`,
          email: input.email,
          displayName: input.displayName ?? null,
          platformRole: 'USER',
          dailyDocumentLimit: input.dailyDocumentLimit ?? null,
          dailyQuestionLimit: input.dailyQuestionLimit ?? null,
        },
      });
      if (input.platformRole === 'OPERATOR') {
        await tx.$queryRaw`SELECT public.medical_set_platform_role(${actor.id}::uuid, ${user.id}::uuid, 'OPERATOR'::public."PlatformRole")`;
        await tx.user.updateMany({where:{id:user.id,activatedAt:null},data:{activatedAt:new Date()}});
      }
      await tx.patientProfile.create({ data: { userId: user.id } });
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: user.id, action: 'platform.account.created' } });
      let invitation: null | { id: string; email: string; role: MembershipRole; token: string; expiresAt: Date; companyName: string } = null;
      if (input.companyId) {
        const company = await tx.company.findUnique({ where: { id: input.companyId }, select: { id: true, name: true, status: true } });
        if (!company || company.status !== 'ACTIVE') throw new NotFoundException('الشركة المحددة غير موجودة أو غير مفعّلة.');
        const token = randomBytes(32).toString('base64url');
        const invRole: MembershipRole = input.companyRole ?? 'MEMBER';
        const inv = await tx.invitation.create({
          data: {
            companyId: company.id,
            email: input.email,
            role: invRole,
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + 86_400_000),
          },
          select: { id: true, email: true, role: true, expiresAt: true },
        });
        await tx.auditEvent.create({
          data: { actorId: actor.id, companyId: company.id, resourceId: inv.id, action: 'invitation.created' },
        });
        invitation = { ...inv, token, companyName: company.name };
      }
      const account = serializeAccount(await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: accountSelect }));
      return { account, invitation };
    });

    if (created.invitation) {
      await this.mail.sendTransactionalEmail(
        created.invitation.email,
        `mediTrust — دعوة للانضمام إلى ${created.invitation.companyName}`,
        `مرحبًا،\n\nتمت دعوتك للانضمام إلى ${created.invitation.companyName} على بوابة mediTrust.\nبعد إنشاء حسابك أو تسجيل الدخول، أدخل كود الدعوة التالي (صالح لمدة 24 ساعة):\n${created.invitation.token}\n\nmediTrust`,
      );
      return { ...created.account, invitation: created.invitation };
    }
    return created.account;
  }

  @Post('operations/accounts/:id/activate')
  async activateGuest(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ActivateGuestDto,
  ) {
    const actor = await this.operator(identity, true);
    const role: MembershipRole = input.role ?? 'MEMBER';
    const companyId = input.companyId?.trim() || null;
    const result = await this.db.$transaction(async (tx) => {
      const targetUser = await tx.user.findUnique({ where: { id }, select: { id: true, email: true, disabledAt: true } });
      if (!targetUser) throw new NotFoundException('الحساب غير موجود.');

      let company: { id: string; name: string; status: string } | null = null;
      if (companyId) {
        company = await tx.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, status: true } });
        if (!company || company.status !== 'ACTIVE') throw new NotFoundException('الشركة المحددة غير موجودة أو غير مفعّلة.');

        const duplicate = await tx.membership.findFirst({
          where: role === 'MEMBER'
            ? { userId: targetUser.id, role: 'MEMBER', endedAt: null }
            : { companyId: company.id, userId: targetUser.id, role, endedAt: null },
          select: { id: true, companyId: true },
        });
        if (duplicate) {
          throw new ConflictException(
            role === 'MEMBER' && duplicate.companyId !== company.id
              ? 'المستخدم لديه عضوية نشطة بالفعل في شركة أخرى.'
              : 'المستخدم لديه عضوية نشطة بالفعل بهذا الدور.',
          );
        }
      }

      await tx.user.update({
        where: { id: targetUser.id },
        data: { disabledAt: null, activatedAt: new Date() },
      });
      await tx.patientProfile.createMany({ data: [{ userId: targetUser.id }], skipDuplicates: true });

      if (company) {
        const membership = await tx.membership.create({
          data: { companyId: company.id, userId: targetUser.id, role },
          select: { id: true },
        });
        await syncGoldTierOnMembershipChange(tx, targetUser.id);
        await tx.auditEvent.create({ data: { actorId: actor.id, companyId: company.id, resourceId: membership.id, action: 'membership.created' } });
        await tx.auditEvent.create({ data: { actorId: actor.id, companyId: company.id, resourceId: targetUser.id, action: 'platform.account.activated' } });
      } else {
        await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: targetUser.id, action: 'platform.account.activated' } });
      }

      const roleAr = role === 'ADMIN' ? 'مسؤول شركة' : role === 'CALL_CENTER' ? 'موظف كول سنتر' : role === 'DOCTOR' ? 'طبيب' : 'عضو مشترك';
      await tx.notification.updateMany({
        where: {
          audience: 'OPERATOR',
          readAt: null,
          body: { contains: targetUser.email },
        },
        data: { readAt: new Date() },
      });
      await createUserNotification(
        tx,
        targetUser.id,
        'SYSTEM',
        company ? `تم تفعيل حسابك في ${company.name}` : 'تم تفعيل حسابك الفردي',
        company
          ? `تمت ترقية حسابك من ضيف إلى ${roleAr} في ${company.name}. يمكنك الآن استخدام كامل مزايا المنصة.`
          : 'تم تفعيل حسابك كفرد مستقل في بوابة mediTrust. يمكنك الآن تسجيل الدخول واستخدام كامل مزايا ملفك الصحي.',
      );
      const updated = await tx.user.findUniqueOrThrow({ where: { id: targetUser.id }, select: accountSelect });
      return { account: serializeAccount(updated), email: targetUser.email, companyName: company?.name ?? null, roleAr };
    });

    if (result.companyName) {
      await this.mail.sendActivationEmail(result.email, result.companyName, result.roleAr);
    } else {
      await this.mail.sendTransactionalEmail(
        result.email,
        'mediTrust — تم تفعيل حسابك بنجاح',
        'مرحبًا،\n\nتم تفعيل حسابك الفردي في بوابة mediTrust بنجاح. يمكنك الآن تسجيل الدخول واستخدام ملفك الصحي.\n\nmediTrust',
      );
    }
    return result.account;
  }

  @Post('operations/accounts/:id/state')
  async state(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() input: AccountStateDto) {
    const actor = await this.operator(identity, true);
    if (id === actor.id && input.disabled) throw new ConflictException('Cannot suspend your own account');
    return this.db.$transaction(async (tx) => {
      const now = new Date();
      const changed = await tx.user.updateMany({
        where: { id, disabledAt: input.disabled ? null : { not: null } },
        data: { disabledAt: input.disabled ? now : null, ...(input.disabled ? { sessionsValidAfter: now } : {}) },
      });
      const account = await tx.user.findUnique({ where: { id }, select: accountSelect });
      if (!account) throw new NotFoundException();
      if (changed.count) {
        await tx.auditEvent.create({
          data: { actorId: actor.id, resourceId: id, action: input.disabled ? 'platform.account.disabled' : 'platform.account.enabled' },
        });
      }
      return serializeAccount(account);
    });
  }

  @Post('operations/accounts/:id/role')
  async role(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() input: AccountRoleDto) {
    const actor = await this.operator(identity, true);
    if (id === actor.id) throw new ConflictException('Cannot change your own platform role');
    return this.db.$transaction(async (tx) => {
      const [result] = await tx.$queryRaw<{ changed: boolean }[]>`SELECT public.medical_set_platform_role(${actor.id}::uuid, ${id}::uuid, ${input.platformRole}::public."PlatformRole") AS changed`;
      if (input.platformRole === 'OPERATOR') await tx.user.updateMany({where:{id,activatedAt:null},data:{activatedAt:new Date()}});
      const account = await tx.user.findUnique({ where: { id }, select: accountSelect });
      if (!account) throw new NotFoundException();
      if (result?.changed) {
        await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.account.role_changed' } });
      }
      return serializeAccount(account);
    });
  }

  @Post('operations/accounts/:id/limit')
  async limit(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() input: AccountLimitDto) {
    const actor = await this.operator(identity, true);
    const data: { dailyDocumentLimit?: number | null; dailyQuestionLimit?: number | null } = {};
    if (input.dailyDocumentLimit !== undefined) data.dailyDocumentLimit = input.dailyDocumentLimit ?? null;
    if (input.dailyQuestionLimit !== undefined) data.dailyQuestionLimit = input.dailyQuestionLimit ?? null;
    return this.db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!existing) throw new NotFoundException();
      const account = Object.keys(data).length
        ? await tx.user.update({ where: { id }, data, select: accountSelect })
        : await tx.user.findUniqueOrThrow({ where: { id }, select: accountSelect });
      if (Object.keys(data).length) {
        await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.account.limit_changed' } });
        const parts: string[] = [];
        if (input.dailyDocumentLimit !== undefined) parts.push(`الحد اليومي للمستندات: ${input.dailyDocumentLimit ?? 'الافتراضي'}`);
        if (input.dailyQuestionLimit !== undefined) parts.push(`الحد اليومي لأسئلة الذكاء الاصطناعي: ${input.dailyQuestionLimit ?? 'الافتراضي'}`);
        await createUserNotification(
          tx,
          id,
          'QUOTA_UPDATE',
          'تم تحديث حصتك اليومية',
          parts.join(' · ') || 'تم تحديث حدود الاستخدام لحسابك من قِبل الإدارة.',
        );
      }
      return serializeAccount(account);
    });
  }

  @Post('operations/accounts/:id/tier')
  async setTier(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() input: AccountTierDto) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id }, select: { id: true, membershipTier: true } });
      if (!existing) throw new NotFoundException();
      const account = await tx.user.update({
        where: { id },
        data: { membershipTier: input.membershipTier },
        select: accountSelect,
      });
      if (existing.membershipTier !== input.membershipTier) {
        await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.account.tier_changed' } });
        const tierLabel = input.membershipTier === 'DIAMOND' ? 'Diamond' : input.membershipTier === 'GOLD' ? 'Gold' : 'Normal';
        await createUserNotification(
          tx,
          id,
          'QUOTA_UPDATE',
          `تم تحديث مستوى العضوية إلى ${tierLabel}`,
          input.membershipTier === 'DIAMOND'
            ? 'تمت ترقية حسابك إلى عضوية Diamond: تحليل ذكاء اصطناعي غير محدود بأعلى دقة.'
            : input.membershipTier === 'GOLD'
              ? 'تم تعيين حسابك على عضوية Gold: تحليل حتى 10 ملفات يومياً بالذكاء الاصطناعي.'
              : 'تم تعيين حسابك على العضوية الأساسية Normal.',
        );
      }
      return serializeAccount(account);
    });
  }

  @Get('operations/policy')
  async getPolicy(@CurrentIdentity() identity: Identity) {
    await this.operator(identity);
    const policy = await this.db.platformPolicy.findUnique({
      where: { id: 1 },
      select: {
        defaultDailyDocumentLimit: true,
        defaultDailyQuestionLimit: true,
        goldDailyDocumentLimit: true,
        goldDailyQuestionLimit: true,
        goldAiModelId: true,
        diamondAiModelId: true,
      },
    });
    return {
      defaultDailyDocumentLimit: policy?.defaultDailyDocumentLimit ?? 5,
      defaultDailyQuestionLimit: policy?.defaultDailyQuestionLimit ?? 5,
      goldDailyDocumentLimit: policy?.goldDailyDocumentLimit ?? 10,
      goldDailyQuestionLimit: policy?.goldDailyQuestionLimit ?? 10,
      goldAiModelId: policy?.goldAiModelId ?? null,
      diamondAiModelId: policy?.diamondAiModelId ?? null,
    };
  }

  @Post('operations/policy')
  async updatePolicy(@CurrentIdentity() identity: Identity, @Body() input: PlatformPolicyDto) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      for (const modelId of [input.goldAiModelId, input.diamondAiModelId]) {
        if (modelId) {
          const found = await tx.aiModel.findFirst({ where: { id: modelId, target: 'SERVER_OCR' }, select: { id: true } });
          if (!found) throw new BadRequestException('Selected tier AI model was not found');
        }
      }
      const updated = await tx.platformPolicy.upsert({
        where: { id: 1 },
        create: {
          id: 1,
          defaultDailyDocumentLimit: input.defaultDailyDocumentLimit ?? 5,
          defaultDailyQuestionLimit: input.defaultDailyQuestionLimit ?? 5,
          goldDailyDocumentLimit: input.goldDailyDocumentLimit ?? 10,
          goldDailyQuestionLimit: input.goldDailyQuestionLimit ?? 10,
          goldAiModelId: input.goldAiModelId ?? null,
          diamondAiModelId: input.diamondAiModelId ?? null,
        },
        update: {
          ...(input.defaultDailyDocumentLimit !== undefined ? { defaultDailyDocumentLimit: input.defaultDailyDocumentLimit } : {}),
          ...(input.defaultDailyQuestionLimit !== undefined ? { defaultDailyQuestionLimit: input.defaultDailyQuestionLimit } : {}),
          ...(input.goldDailyDocumentLimit !== undefined ? { goldDailyDocumentLimit: input.goldDailyDocumentLimit } : {}),
          ...(input.goldDailyQuestionLimit !== undefined ? { goldDailyQuestionLimit: input.goldDailyQuestionLimit } : {}),
          ...(input.goldAiModelId !== undefined ? { goldAiModelId: input.goldAiModelId } : {}),
          ...(input.diamondAiModelId !== undefined ? { diamondAiModelId: input.diamondAiModelId } : {}),
        },
        select: {
          defaultDailyDocumentLimit: true,
          defaultDailyQuestionLimit: true,
          goldDailyDocumentLimit: true,
          goldDailyQuestionLimit: true,
          goldAiModelId: true,
          diamondAiModelId: true,
        },
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: actor.id, action: 'platform.policy.updated' } });
      return updated;
    });
  }

  @Get('operations/companies')
  async companies(@CurrentIdentity() identity: Identity) {
    const actor = await this.operator(identity);
    const [rows, adminMemberships] = await Promise.all([
      this.db.company.findMany({
        select: {
          id: true, name: true, type: true, status: true, joinCode: true, joinCodeExpiresAt: true, portalLabel: true, supportEmail: true, accentColor: true,
          createdAt: true, activatedAt: true,
          requester: { select: { email: true } },
          memberships: { where: { endedAt: null }, select: { role: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      }),
      this.db.membership.findMany({
        where: { userId: actor.id, role: 'ADMIN', endedAt: null },
        select: { companyId: true },
      }),
    ]);
    const adminCompanyIds = new Set(adminMemberships.map((m) => m.companyId));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      status: row.status,
      ...(adminCompanyIds.has(row.id) ? { joinCode: row.joinCode, joinCodeExpiresAt: row.joinCodeExpiresAt } : {}),
      portalLabel: row.portalLabel,
      supportEmail: row.supportEmail,
      accentColor: row.accentColor,
      createdAt: row.createdAt,
      activatedAt: row.activatedAt,
      requesterEmail: row.requester.email,
      adminCount: row.memberships.filter((m) => m.role === 'ADMIN').length,
      doctorCount: row.memberships.filter((m) => m.role === 'DOCTOR').length,
      callCenterCount: row.memberships.filter((m) => m.role === 'CALL_CENTER').length,
      memberCount: row.memberships.filter((m) => m.role === 'MEMBER').length,
    }));
  }

  @Post('operations/companies')
  async createCompany(@CurrentIdentity() identity: Identity, @Body() input: CreateCompanyDto) {
    const actor = await this.operator(identity, true);
    const delivery = input.delivery ?? 'direct';
    if (delivery === 'email') this.mail.configuration();
    let result: {
      company: {
        id: string; name: string; type: CompanyType; status: string; joinCode: string | null;
        createdAt: Date; activatedAt: Date | null; portalLabel: string | null; supportEmail: string | null; accentColor: string | null;
      };
      invitation: null | { id: string; email: string; token: string; role: MembershipRole; expiresAt: Date };
    };
    try {
      result = await this.db.$transaction(async (tx) => {
        const now = new Date();
        const company = await tx.company.create({
          data: {
            name: input.name,
            type: input.type ?? 'COMPANY',
            status: 'ACTIVE',
            activatedAt: now,
            joinCode: generateJoinCode(),
            joinCodeExpiresAt: new Date(now.getTime() + 30 * 86_400_000),
            requesterId: actor.id,
            portalLabel: input.portalLabel || null,
            supportEmail: input.supportEmail || null,
            accentColor: input.accentColor || null,
          },
          select: { id: true, name: true, type: true, status: true, joinCode: true, createdAt: true, activatedAt: true, portalLabel: true, supportEmail: true, accentColor: true },
        });
        await tx.auditEvent.create({ data: { actorId: actor.id, companyId: company.id, resourceId: company.id, action: 'company.created' } });
        await tx.auditEvent.create({ data: { actorId: actor.id, companyId: company.id, resourceId: company.id, action: 'company.activated' } });

        if (delivery === 'direct') {
          const adminUser = await this.ensureUserByEmail(tx, input.adminEmail);
          await tx.user.updateMany({where:{id:adminUser.id,activatedAt:null},data:{activatedAt:now}});
          const membership = await tx.membership.create({
            data: { companyId: company.id, userId: adminUser.id, role: 'ADMIN' },
            select: { id: true, role: true },
          });
          await tx.auditEvent.create({
            data: { actorId: actor.id, companyId: company.id, resourceId: membership.id, action: 'membership.created' },
          });
          return { company, invitation: null as null | { id: string; email: string; token: string; role: MembershipRole; expiresAt: Date } };
        }

        const token = randomBytes(32).toString('base64url');
        const invitation = await tx.invitation.create({
          data: { companyId: company.id, email: input.adminEmail, role: 'ADMIN', tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86_400_000) },
          select: { id: true, email: true, role: true, expiresAt: true },
        });
        await tx.auditEvent.create({ data: { actorId: actor.id, companyId: company.id, resourceId: invitation.id, action: 'invitation.created' } });
        return { company, invitation: { ...invitation, token } };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictException('يوجد سجل مطابق بالفعل (اسم الجهة أو البريد أو الكود مستخدم مسبقًا).');
        }
        if (error.code === 'P2003' || error.code === 'P2011' || error.code === 'P2025') {
          throw new BadRequestException('بيانات إنشاء الشركة غير مكتملة أو تشير إلى سجل غير موجود.');
        }
      }
      throw error;
    }

    if (delivery === 'email' && result.invitation) {
      await this.mail.send(result.invitation.email, result.invitation.token);
      return { company: result.company, invitation: { id: result.invitation.id, email: result.invitation.email, role: result.invitation.role, expiresAt: result.invitation.expiresAt } };
    }
    return result;
  }

  @Get('operations/companies/:companyId')
  async companyDetails(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    const actor = await this.operator(identity);
    const [company, isCompanyAdmin] = await Promise.all([
      this.db.company.findUnique({
        where: { id: companyId },
        select: { id: true, name: true, type: true, status: true, joinCode: true, joinCodeExpiresAt: true, portalLabel: true, supportEmail: true, accentColor: true, createdAt: true, activatedAt: true },
      }),
      this.db.membership.findFirst({
        where: { userId: actor.id, companyId, role: 'ADMIN', endedAt: null },
        select: { id: true },
      }),
    ]);
    if (!company) throw new NotFoundException();
    const safeCompany = isCompanyAdmin
      ? company
      : (({ joinCode: _jc, joinCodeExpiresAt: _exp, ...rest }) => rest)(company);
    const memberships = await this.db.membership.findMany({
      where: { companyId },
      select: { id: true, role: true, joinedAt: true, endedAt: true, user: { select: { id: true, email: true, displayName: true, disabledAt: true } } },
      orderBy: [{ endedAt: 'asc' }, { joinedAt: 'desc' }],
      take: 200,
    });
    const invitations = await this.db.invitation.findMany({
      where: { companyId, consumedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { company: safeCompany, memberships, invitations };
  }

  @Post('operations/companies/:companyId/members')
  async addCompanyMember(
    @CurrentIdentity() identity: Identity,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() input: CompanyMemberDto,
  ) {
    const actor = await this.operator(identity, true);
    const delivery = input.delivery ?? 'direct';
    if (delivery === 'email') this.mail.configuration();

    const result = await this.db.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId }, select: { id: true, status: true } });
      if (!company || company.status !== 'ACTIVE') throw new NotFoundException('Active company not found');

      if (delivery === 'direct') {
        const user = await this.ensureUserByEmail(tx, input.email);
        const duplicateSameRole = await tx.membership.findFirst({
          where: input.role === 'MEMBER'
            ? { userId: user.id, role: 'MEMBER', endedAt: null }
            : { companyId, userId: user.id, role: input.role, endedAt: null },
          select: { id: true, companyId: true },
        });
        if (duplicateSameRole) {
          throw new ConflictException(
            input.role === 'MEMBER' && duplicateSameRole.companyId !== companyId
              ? 'User already has an active member membership in another company'
              : 'User already has an active membership with this role',
          );
        }
        try {
          const membership = await tx.membership.create({
            data: { companyId, userId: user.id, role: input.role },
            select: { id: true, role: true, joinedAt: true, endedAt: true, user: { select: { id: true, email: true, displayName: true } } },
          });
          await tx.user.updateMany({where:{id:user.id,activatedAt:null},data:{activatedAt:new Date()}});
          await syncGoldTierOnMembershipChange(tx, user.id);
          await tx.auditEvent.create({ data: { actorId: actor.id, companyId, resourceId: membership.id, action: 'membership.created' } });
          return { membership, invitation: null as null | { id: string; email: string; token: string; role: MembershipRole; expiresAt: Date } };
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException('An active membership already exists');
          }
          throw error;
        }
      }

      const token = randomBytes(32).toString('base64url');
      await tx.invitation.updateMany({
        where: { companyId, email: input.email, role: input.role, consumedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const invitation = await tx.invitation.create({
        data: { companyId, email: input.email, role: input.role, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86_400_000) },
        select: { id: true, email: true, role: true, expiresAt: true },
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, companyId, resourceId: invitation.id, action: 'invitation.created' } });
      return { membership: null, invitation: { ...invitation, token } };
    });

    if (delivery === 'email' && result.invitation) {
      await this.mail.send(result.invitation.email, result.invitation.token);
      return { membership: null, invitation: { id: result.invitation.id, email: result.invitation.email, role: result.invitation.role, expiresAt: result.invitation.expiresAt } };
    }
    return result;
  }

  @Post('operations/companies/:companyId/memberships/:membershipId/end')
  async endCompanyMember(
    @CurrentIdentity() identity: Identity,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const current = await tx.membership.findFirst({ where: { id: membershipId, companyId } });
      if (!current) throw new NotFoundException();
      if (current.endedAt) return current;
      const ended = await tx.membership.update({ where: { id: membershipId }, data: { endedAt: new Date() } });
      await syncGoldTierOnMembershipChange(tx, current.userId);
      await tx.auditEvent.create({ data: { actorId: actor.id, companyId, resourceId: membershipId, action: 'membership.ended' } });
      return ended;
    });
  }

  @Post('operations/companies/:companyId/join-code/rotate')
  async rotateCompanyJoinCode(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.company.findUnique({ where: { id: companyId }, select: { id: true } });
      if (!existing) throw new NotFoundException();
      const updated = await tx.company.update({
        where: { id: companyId },
        data: { joinCode: generateJoinCode(), joinCodeExpiresAt: new Date(Date.now() + 30 * 86_400_000), joinCodeRotatedAt: new Date() },
        select: { id: true, joinCode: true, joinCodeExpiresAt: true },
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, companyId, resourceId: companyId, action: 'company.join_code.rotated' } });
      return updated;
    });
  }

  @Get('operations/models')
  async listModels(@CurrentIdentity() identity: Identity) {
    await this.operator(identity);
    const rows = await this.db.aiModel.findMany({
      select: modelSelect,
      orderBy: [{ target: 'asc' }, { isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map(serializeModel);
  }

  @Post('operations/models')
  async createModel(@CurrentIdentity() identity: Identity, @Body() input: CreateModelDto) {
    const actor = await this.operator(identity, true);
    if (input.target === 'SERVER_OCR' && !input.provider) {
      throw new BadRequestException('Provider is required for server OCR models');
    }
    const provider = input.target === 'SERVER_OCR' ? input.provider! : null;
    let normalizedModelId = input.modelId.trim();
    if (input.target === 'MOBILE_GGUF') {
      if (!normalizedModelId.toLowerCase().endsWith('.gguf')) {
        normalizedModelId = `${normalizedModelId}.gguf`;
      }
      if (!/^[A-Za-z0-9._-]+\.gguf$/i.test(normalizedModelId)) {
        throw new BadRequestException('Mobile GGUF modelId must be a valid .gguf filename');
      }
    }
    const rawEndpoint =
      input.target === 'MOBILE_GGUF' || provider === 'local' ? input.endpointUrl : undefined;
    const endpointUrl = validateModelEndpoint(input.target, provider ?? undefined, rawEndpoint);
    const rawApiKey =
      input.target === 'SERVER_OCR' && provider !== 'local' ? input.apiKey : undefined;
    const isDefault = input.isDefault ?? false;

    return this.db.$transaction(async (tx) => {
      if (isDefault) {
        await tx.aiModel.updateMany({
          where: { target: input.target, isDefault: true },
          data: { isDefault: false },
        });
      }
      const created = await tx.aiModel.create({
        data: {
          name: input.name,
          target: input.target,
          provider,
          modelId: normalizedModelId,
          endpointUrl,
          apiKeyEncrypted: rawApiKey ? encryptModelApiKey(rawApiKey) : null,
          fileSizeBytes: input.target === 'MOBILE_GGUF' && input.fileSizeBytes ? BigInt(input.fileSizeBytes) : null,
          sha256: input.target === 'MOBILE_GGUF' ? (input.sha256?.toLowerCase() ?? null) : null,
          enabled: input.enabled ?? true,
          isDefault,
        },
        select: modelSelect,
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: created.id, action: 'platform.model.created' } });
      return serializeModel(created);
    });
  }

  @Post('operations/models/:id/state')
  async updateModelState(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ModelStateDto,
  ) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.aiModel.findUnique({ where: { id }, select: modelSelect });
      if (!existing) throw new NotFoundException();
      if (input.isDefault === true) {
        await tx.aiModel.updateMany({
          where: { target: existing.target, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }
      const updated = await tx.aiModel.update({
        where: { id },
        data: {
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
        select: modelSelect,
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.model.updated' } });
      return serializeModel(updated);
    });
  }

  @Post('operations/models/:id/key')
  async updateModelKey(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ModelKeyDto,
  ) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.aiModel.findUnique({ where: { id }, select: { id: true, target: true } });
      if (!existing) throw new NotFoundException();
      if (existing.target !== 'SERVER_OCR') throw new BadRequestException('API keys apply to server models only');
      const updated = await tx.aiModel.update({
        where: { id },
        data: { apiKeyEncrypted: input.apiKey ? encryptModelApiKey(input.apiKey) : null },
        select: modelSelect,
      });
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.model.updated' } });
      return serializeModel(updated);
    });
  }

  @Post('operations/models/:id/delete')
  async deleteModel(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const actor = await this.operator(identity, true);
    return this.db.$transaction(async (tx) => {
      const deleted = await tx.aiModel.deleteMany({ where: { id } });
      if (!deleted.count) throw new NotFoundException();
      await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'platform.model.deleted' } });
      return { deleted: true };
    });
  }

  @Get('operations/support')
  async queue(@CurrentIdentity() identity: Identity) {
    await this.operator(identity);
    return this.supportScope('medical.support_operator', 'yes', (tx) => tx.supportRequest.findMany({
      select: {
        ...requestFields,
        user: { select: { id: true, email: true, displayName: true, dailyQuestionLimit: true, dailyDocumentLimit: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 100,
    }));
  }

  @Post('operations/support/:id/state')
  async handle(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() input: SupportStateDto) {
    const actor = await this.operator(identity, true);
    return this.supportScope('medical.support_operator', 'yes', async (tx) => {
      const changed = await tx.supportRequest.updateMany({ where: { id, status: { not: input.status } }, data: { status: input.status } });
      const request = await tx.supportRequest.findUnique({
        where: { id },
        select: { ...requestFields, userId: true, user: { select: { email: true } } },
      });
      if (!request) throw new NotFoundException();
      if (changed.count) {
        await tx.auditEvent.create({ data: { actorId: actor.id, resourceId: id, action: 'support.status.changed' } });
        const statusAr = input.status === 'RESOLVED' ? 'تم الحل' : input.status === 'IN_PROGRESS' ? 'قيد المعالجة' : 'مفتوح';
        await createUserNotification(
          tx,
          request.userId,
          'SYSTEM',
          `تحديث حالة طلب الدعم: ${statusAr}`,
          `تم تحديث حالة طلب الدعم الخاص بك إلى (${statusAr}).`,
        );
      }
      const { userId: _uid, user: _u, ...safeRequest } = request;
      return safeRequest;
    });
  }

  @Post('operations/deletion-requests/:id/execute')
  async executeDeletionPurge(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const actor = await this.operator(identity, true);
    const purged = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('medical.support_operator', 'yes', true)`;
      const req = await tx.supportRequest.findUnique({
        where: { id },
        select: {
          id: true,
          kind: true,
          userId: true,
          user: { select: { id: true, email: true, patientProfile: { select: { id: true } } } },
        },
      });
      if (!req || req.kind !== 'DELETION') throw new NotFoundException('Deletion request not found');

      const patientId = req.user.patientProfile?.id ?? null;
      let deletedDocuments = 0;
      let deletedEntries = 0;

      if (patientId) {
        await PatientData.scopedTransaction(tx,req.userId,async(tx,patientId)=>{
        await lockBookingPatient(tx,patientId);
        await tx.availabilitySlot.updateMany({where:{appointments:{some:{patientId,status:'CONFIRMED'}},status:'BOOKED'},data:{status:'OPEN'}});
        await tx.appointment.deleteMany({where:{patientId}});
        await tx.emergencyProfile.deleteMany({ where: { patientId } });
        await tx.personalTask.deleteMany({ where: { patientId } });
        await tx.aiQuestion.deleteMany({ where: { patientId } });
        await tx.userAiConfig.deleteMany({ where: { patientId } });
        await tx.clinicAccessPass.deleteMany({ where: { patientId } });
        const entriesRes = await tx.medicalEntry.deleteMany({ where: { patientId } });
        deletedEntries = entriesRes.count;
        const docsRes = await tx.document.deleteMany({ where: { patientId } });
        deletedDocuments = docsRes.count;
        await tx.familyDependent.deleteMany({where:{patientId}});
        });
      }

      const pushRes = await tx.pushSubscription.deleteMany({ where: { userId: req.userId } });
      const notifRes = await tx.notification.deleteMany({ where: { userId: req.userId } });

      const now = new Date();
      await tx.user.update({
        where: { id: req.userId },
        data: { disabledAt: now, displayName: null, sessionsValidAfter: now },
      });

      await tx.supportRequest.update({
        where: { id: req.id },
        data: { status: 'RESOLVED' },
      });

      await tx.auditEvent.create({
        data: { actorId: actor.id, resourceId: req.id, action: 'account.deletion.purged' },
      });

      return {
        requestId: req.id,
        userId: req.userId,
        email: req.user.email,
        purged: {
          documents: deletedDocuments,
          entries: deletedEntries,
          pushSubscriptions: pushRes.count,
          notifications: notifRes.count,
        },
      };
    });

    if (purged.email) {
      const privacy = getPrivacyConfig();
      const contactFooter = [
        privacy.privacyContact ? `للتواصل بشأن الخصوصية: ${privacy.privacyContact}` : null,
        privacy.dataController || null,
      ].filter(Boolean).join('\n');
      await this.mail.sendTransactionalEmail(
        purged.email,
        'mediTrust — تأكيد إتمام حذف الحساب',
        `مرحبًا،\n\nتم إتمام طلب حذف حسابك ومحو بياناتك النشطة (المستندات والسجل الطبي وبطاقة الطوارئ والإشعارات). سيتم محو النسخ الاحتياطية تلقائيًا في دورة الـ 30 يومًا التالية.${contactFooter ? `\n${contactFooter}` : ''}`,
      );
    }

    return {
      requestId: purged.requestId,
      status: 'RESOLVED',
      purged: purged.purged,
    };
  }

  @Get('operations/activity')
  async activity(@CurrentIdentity() identity: Identity, @Query() filter: ActivityFilter) {
    await this.operator(identity);
    const where: Prisma.AuditEventWhereInput = {
      action: filter.action && platformActions.includes(filter.action)
        ? filter.action
        : { in: platformActions },
    };
    if (filter.from || filter.to) {
      where.createdAt = {
        ...(filter.from ? { gte: new Date(`${filter.from}T00:00:00.000Z`) } : {}),
        ...(filter.to ? { lte: new Date(`${filter.to}T23:59:59.999Z`) } : {}),
      };
    }
    if (filter.actor) {
      const matchedActors = await this.db.user.findMany({
        where: {
          OR: [
            { email: { contains: filter.actor, mode: 'insensitive' } },
            { displayName: { contains: filter.actor, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
        take: 100,
      });
      if (!matchedActors.length) return [];
      where.actorId = { in: matchedActors.map((u) => u.id) };
    }
    const rows = await this.db.auditEvent.findMany({
      where,
      select: { id: true, action: true, actorId: true, resourceId: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    const actorIds = [...new Set(rows.map((r) => r.actorId))];
    const actors = actorIds.length
      ? await this.db.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, displayName: true, email: true },
        })
      : [];
    const actorMap = new Map(actors.map((a) => [a.id, a]));
    return rows.map((row) => {
      const actor = actorMap.get(row.actorId);
      return {
        id: row.id,
        action: row.action,
        actorId: row.actorId,
        actorName: actor?.displayName ?? null,
        actorEmail: actor?.email ?? null,
        resourceId: row.resourceId,
        createdAt: row.createdAt,
      };
    });
  }
}
