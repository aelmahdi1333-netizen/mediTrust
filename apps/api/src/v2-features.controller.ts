import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, NotFoundException, Optional,
  Param, ParseUUIDPipe, Post, ServiceUnavailableException, StreamableFile, UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireActivated, requireMfa, type Identity } from './auth.js';
import { InvitationsMail } from './companies.js';
import { Db, required } from './db.js';
import { ReminderDispatcher } from './reminders.js';
import type { DependentRelation, EntryKind, NotificationKind, Prisma, ReviewRequestStatus, ReviewTarget } from './generated/prisma/client.js';
import { decryptModelApiKey, encryptModelApiKey } from './model-secrets.js';
import { geminiDrugInteractionCheck } from './ocr-adapters.js';
import { PatientData, patientAudit, lockBookingPatient, maskEmail } from './patient-data.js';
import { PrivateImages, sha256 } from './storage.js';
import { buildLabTrends, createUserNotification, deterministicDrugWarnings } from './v2-helpers.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

function emergencyKey() {
  const value = process.env.EMERGENCY_KEY;
  if (!value || !/^[\da-f]{64}$/i.test(value)) throw new ServiceUnavailableException('Emergency sharing is not configured');
  return Buffer.from(value, 'hex');
}

function encodeDependentToken(token: string, dependentId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', emergencyKey(), iv);
  cipher.setAAD(Buffer.from(dependentId));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

function decodeDependentToken(value: string, dependentId: string) {
  const data = Buffer.from(value, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', emergencyKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(dependentId));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

function emergencyPublicUrl(token: string) {
  const url = new URL('/e', required('WEB_ORIGIN'));
  url.hash = token;
  return url.href;
}

class DrugInteractionDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(180) candidateDrug?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(180) candidateDose?: string;
}

class CreateClinicQrDto {
  @IsOptional() @IsBoolean() rotate?: boolean;
}

class OpenClinicQrDto {
  @Transform(trim) @IsString() @Length(20, 120) token!: string;
}

class CreateReviewRequestDto {
  @IsOptional() @IsIn(['CALL_CENTER', 'DOCTOR']) target?: ReviewTarget;
  @Transform(trim) @IsString() @Length(2, 180) title!: string;
  @IsOptional() @IsUUID('4') documentId?: string;
  @IsOptional() @IsUUID('4') hospitalCompanyId?: string;
  @IsOptional() @IsUUID('4') doctorUserId?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(800) patientNotes?: string;
}

class CallCenterReviewDecisionDto {
  @IsIn(['IN_REVIEW', 'VERIFIED', 'NEEDS_CLARIFICATION', 'REFERRED_TO_DOCTOR', 'CLOSED']) status!: ReviewRequestStatus;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) reviewerNote?: string;
  @IsOptional() @IsUUID('4') referToHospitalId?: string;
  @IsOptional() @IsUUID('4') referToDoctorId?: string;
}

class DoctorReviewResponseDto {
  @IsIn(['IN_REVIEW', 'VERIFIED', 'NEEDS_CLARIFICATION', 'CLOSED']) status!: ReviewRequestStatus;
  @Transform(trim) @IsString() @Length(2, 1000) reviewerNote!: string;
}

class DependentDto {
  @Transform(trim) @IsString() @Length(2, 120) fullName!: string;
  @IsIn(['SPOUSE', 'CHILD', 'PARENT', 'OTHER']) relation!: DependentRelation;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) birthDate?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(10) bloodType?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(400) allergies?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(400) conditions?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(400) medications?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) emergencyNotes?: string;
}

class DependentEmergencyDto {
  @IsIn(['publish', 'rotate', 'revoke']) action!: 'publish' | 'rotate' | 'revoke';
}

class MedicationReminderDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) medicationName!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) dose?: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/) startAt!: string;
  @IsOptional() @IsIn([0, 6, 8, 12, 24]) intervalHours?: number;
  @IsOptional() @IsInt() @Min(1) @Max(14) days?: number;
}

function notificationTargetPage(kind: string, title: string, body: string): string {
  switch (kind) {
    case 'DOCTOR_REPORT':
    case 'SHARED_DOCUMENT':
      return 'documents';
    case 'REVIEW_UPDATE':
      return 'reviews';
    case 'QUOTA_UPDATE':
      return 'support';
    case 'TASK_REMINDER':
      return 'tasks';
    case 'SYSTEM':
      return /شركة|عضوية|تفعيل|دعوة/.test(`${title} ${body}`) ? 'membership' : 'overview';
    default:
      return 'overview';
  }
}

class PushSubscriptionDto {
  @Transform(trim) @IsString() @Length(10, 1000) endpoint!: string;
  @Transform(trim) @IsString() @Length(10, 400) p256dh!: string;
  @Transform(trim) @IsString() @Length(6, 200) auth!: string;
}

class PushUnsubscribeDto {
  @Transform(trim) @IsString() @Length(10, 1000) endpoint!: string;
}

@UseGuards(OidcGuard)
@Controller()
export class V2FeaturesController {
  private readonly images = new PrivateImages();
  constructor(
    private readonly db: Db,
    private readonly accounts: Accounts,
    private readonly patients: PatientData,
    @Optional() private readonly mail?: InvitationsMail,
    @Optional() private readonly reminders?: ReminderDispatcher,
  ) {}

  private async resolveGeminiKeyAndModel() {
    const row = await this.db.aiModel.findFirst({
      where: { target: 'SERVER_OCR', provider: 'gemini', enabled: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select: { modelId: true, apiKeyEncrypted: true },
    });
    const apiKey = row?.apiKeyEncrypted ? decryptModelApiKey(row.apiKeyEncrypted) : process.env.GEMINI_API_KEY?.trim() || null;
    const modelId = row?.modelId || process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-3.5-flash';
    return { modelId, apiKey };
  }

  // ==================== 1. LAB TRENDS ====================
  @Get('me/lab-trends')
  async labTrends(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const entries = await tx.medicalEntry.findMany({
        where: { patientId, dependentId:null, kind: 'LAB_RESULT', archivedAt: null },
        select: { id: true, title: true, details: true, occurredOn: true, createdAt: true },
        orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }],
        take: 250,
      });
      return { series: buildLabTrends(entries) };
    });
  }

  // ==================== 2. DRUG & ALLERGY INTERACTION CHECK ====================
  private async runInteractionCheck(patientUserId: string, candidateDrug?: string, candidateDose?: string) {
    const clinical = await this.patients.scoped(patientUserId, async (tx, patientId) => {
      const entries = await tx.medicalEntry.findMany({
        where: { patientId, dependentId:null, archivedAt: null, kind: { in: ['ALLERGY', 'MEDICATION', 'CONDITION'] } },
        select: { kind: true, title: true, details: true },
        orderBy: { createdAt: 'desc' },
        take: 80,
      });
      return {
        allergies: entries.filter((e) => e.kind === 'ALLERGY').map((e) => e.title),
        medications: entries.filter((e) => e.kind === 'MEDICATION').map((e) => e.title),
        conditions: entries.filter((e) => e.kind === 'CONDITION').map((e) => e.title),
        detailedMeds: entries
          .filter((e) => e.kind === 'MEDICATION')
          .map((e) => `${e.title} (${JSON.stringify(e.details)})`),
      };
    });

    const deterministic = deterministicDrugWarnings(clinical.allergies, clinical.medications, candidateDrug);
    if (!clinical.medications.length && !candidateDrug?.trim()) {
      return {
        warnings: deterministic,
        summary: 'لا توجد أدوية مسجّلة حاليًا في السجل للفحص. أضف أدويتك أو اكتب اسم دواء جديد للفحص.',
        aiUsed: false,
        disclaimer: 'هذا الفحص استرشادي فقط ولا يغني عن استشارة الطبيب أو الصيدلي.',
      };
    }

    const { modelId, apiKey } = await this.resolveGeminiKeyAndModel();
    if (apiKey) {
      const prompt = [
        `Allergies: ${clinical.allergies.length ? clinical.allergies.join(', ') : 'None recorded'}`,
        `Conditions: ${clinical.conditions.length ? clinical.conditions.join(', ') : 'None recorded'}`,
        `Current Medications: ${clinical.detailedMeds.length ? clinical.detailedMeds.join('; ') : 'None recorded'}`,
        ...(candidateDrug?.trim() ? [`Candidate New Drug: ${candidateDrug.trim()}${candidateDose?.trim() ? ` (${candidateDose.trim()})` : ''}`] : []),
      ].join('\n');
      try {
        const ai = await geminiDrugInteractionCheck(modelId, apiKey, prompt);
        const merged = [...deterministic];
        for (const w of ai.warnings) {
          if (!merged.some((m) => m.title.toLowerCase() === w.title.toLowerCase())) merged.push(w);
        }
        return {
          warnings: merged,
          summary: ai.summary || (merged.length ? 'تم رصد ملاحظات تحتاج مراجعة الطبيب.' : 'لم يتم رصد تعارضات دوائية واضحة.'),
          aiUsed: true,
          disclaimer: 'هذا الفحص استرشادي بالذكاء الاصطناعي ولا يغني عن استشارة الطبيب أو الصيدلي.',
        };
      } catch {
        // Gracefully fall back to deterministic warnings
      }
    }

    return {
      warnings: deterministic,
      summary: deterministic.length
        ? 'تم رصد تعارضات أو تكرارات محتملة بناءً على سجل الحساسية والأدوية.'
        : 'لم يتم رصد تعارض مباشر في سجل الحساسية والأدوية.',
      aiUsed: false,
      disclaimer: 'هذا الفحص استرشادي فقط ولا يغني عن استشارة الطبيب أو الصيدلي.',
    };
  }

  @Post('me/drug-interactions')
  async myDrugInteractions(@CurrentIdentity() identity: Identity, @Body() dto: DrugInteractionDto) {
    const user = await this.accounts.current(identity);
    return this.runInteractionCheck(user.id, dto.candidateDrug, dto.candidateDose);
  }

  @Post('doctor/patients/:patientUserId/drug-interactions')
  async doctorDrugInteractions(
    @CurrentIdentity() identity: Identity,
    @Param('patientUserId', ParseUUIDPipe) patientUserId: string,
    @Body() dto: DrugInteractionDto,
  ) {
    const doctor = await this.accounts.current(identity);
    requireActivated(doctor);
    const companyIds = await this.resolveDoctorCompanyIds(doctor.id);
    const patient = await this.db.user.findUnique({
      where: { id: patientUserId },
      select: { id: true, disabledAt: true, patientProfile: { select: { id: true } } },
    });
    if (!patient || patient.disabledAt || !patient.patientProfile?.id) {
      throw new ForbiddenException('Patient is not associated with this hospital');
    }
    const patientId = patient.patientProfile.id;
    const allowed = await this.db.$transaction(async (tx) => {
      await lockBookingPatient(tx, patientId);
      await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
      for (const companyId of companyIds) {
        const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
          SELECT public.medical_lock_doctor_patient_access(${doctor.id}::uuid, ${patientUserId}::uuid, ${companyId}::uuid) AS allowed
        `;
        if (access?.allowed) return true;
      }
      return false;
    });
    if (!allowed) {
      throw new ForbiddenException('Patient is not associated with this hospital');
    }
    return this.runInteractionCheck(patientUserId, dto.candidateDrug, dto.candidateDose);
  }

  // ==================== 3. PERMANENT PRINTABLE PATIENT CLINIC QR ====================
  @Get('me/clinic-qr')
  async currentClinicQr(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const now = new Date();
      const pass = await tx.clinicAccessPass.findFirst({
        where: {
          patientId,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        select: { id: true, tokenEncrypted: true, expiresAt: true, usedAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      if (!pass) return { active: false, permanent: false, pass: null };
      let token: string | null = null;
      if (pass.tokenEncrypted) {
        try {
          token = decryptModelApiKey(pass.tokenEncrypted);
        } catch {
          token = null;
        }
      }
      return {
        active: true,
        permanent: pass.expiresAt === null,
        pass: {
          id: pass.id,
          ...(token ? { token, qrPayload: `meditrust-clinic:${token}` } : {}),
          expiresAt: pass.expiresAt,
          permanent: pass.expiresAt === null,
          usedAt: pass.usedAt,
          createdAt: pass.createdAt,
        },
      };
    });
  }

  @Post('me/clinic-qr')
  async createClinicQr(
    @CurrentIdentity() identity: Identity,
    @Body() dto?: CreateClinicQrDto,
  ) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const rotate = dto?.rotate === true;
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const now = new Date();
      if (!rotate) {
        const existing = await tx.clinicAccessPass.findFirst({
          where: {
            patientId,
            revokedAt: null,
            expiresAt: null,
            tokenEncrypted: { not: null },
          },
          select: { id: true, tokenEncrypted: true, expiresAt: true, usedAt: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        });
        if (existing?.tokenEncrypted) {
          try {
            const token = decryptModelApiKey(existing.tokenEncrypted);
            return {
              id: existing.id,
              token,
              qrPayload: `meditrust-clinic:${token}`,
              expiresAt: null,
              permanent: true,
              usedAt: existing.usedAt,
              createdAt: existing.createdAt,
            };
          } catch {
            // Fall through to issue a clean permanent pass if decryption fails
          }
        }
      }
      await tx.clinicAccessPass.updateMany({
        where: { patientId, revokedAt: null },
        data: { revokedAt: now },
      });
      const token = randomBytes(24).toString('base64url');
      const pass = await tx.clinicAccessPass.create({
        data: {
          id: randomUUID(),
          patientId,
          tokenHash: sha256(token),
          tokenEncrypted: encryptModelApiKey(token),
          expiresAt: null,
        },
        select: { id: true, expiresAt: true, createdAt: true },
      });
      await patientAudit(tx, user.id, pass.id, rotate ? 'medical.clinic_qr.rotated' : 'medical.clinic_qr.created');
      return {
        id: pass.id,
        token,
        qrPayload: `meditrust-clinic:${token}`,
        expiresAt: null,
        permanent: true,
        createdAt: pass.createdAt,
      };
    });
  }

  @Post('me/clinic-qr/revoke')
  async revokeClinicQr(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const now = new Date();
      await tx.clinicAccessPass.updateMany({
        where: { patientId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { revoked: true };
    });
  }

  @Post('doctor/clinic-qr/open')
  async openClinicQr(@CurrentIdentity() identity: Identity, @Body() dto: OpenClinicQrDto) {
    const doctor = await this.accounts.current(identity);
    const membership = await this.db.membership.findFirst({
      where: { userId: doctor.id, role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' } },
      select: { companyId: true, company: { select: { name: true } } },
    });
    if (!membership) throw new ForbiddenException('Doctor access requires an active hospital doctor role');

    const cleanToken = dto.token.replace(/^meditrust-clinic:/i, '').trim();
    const pass = await this.db.clinicAccessPass.findUnique({
      where: { tokenHash: sha256(cleanToken) },
      include: { patient: { include: { user: { select: { id: true, displayName: true, email: true, disabledAt: true } } } } },
    });
    const now = new Date();
    if (!pass || pass.revokedAt || (pass.expiresAt && pass.expiresAt <= now) || pass.patient.user.disabledAt) {
      throw new NotFoundException('Clinic QR code is invalid or revoked');
    }

    const patientId = pass.patientId;
    const patientUser = pass.patient.user;
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
      await tx.clinicAccessPass.update({
        where: { id: pass.id },
        data: { usedAt: now, usedByDoctorId: doctor.id },
      });
      const entries = await tx.medicalEntry.findMany({
        where: { patientId, dependentId:null, archivedAt: null },
        select: { id: true, kind: true, title: true, details: true, occurredOn: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }],
        take: 60,
      });
      await tx.auditEvent.create({
        data: { actorId: doctor.id, companyId: membership.companyId, resourceId: pass.id, action: 'doctor.clinic_qr.opened' },
      });
      await createUserNotification(
        tx,
        patientUser.id,
        'SYSTEM',
        'تم فتح ملفك عبر بطاقة QR العيادة',
        `قام د. ${doctor.displayName || doctor.email} (${membership.company.name}) بالاطلاع على ملفك الطبي عبر بطاقة QR الخاصة بك.`,
      );
      return {
        patient: { id: patientUser.id, displayName: patientUser.displayName, email: patientUser.email },
        expiresAt: pass.expiresAt,
        permanent: pass.expiresAt === null,
        summary: {
          allergies: entries.filter((e) => e.kind === 'ALLERGY'),
          conditions: entries.filter((e) => e.kind === 'CONDITION'),
          medications: entries.filter((e) => e.kind === 'MEDICATION'),
          recentLabs: entries.filter((e) => e.kind === 'LAB_RESULT').slice(0, 15),
        },
      };
    });
  }

  // ==================== 4. NOTIFICATIONS & TASK REMINDERS ====================
  @Get('me/notifications')
  async notifications(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const now = Date.now();
    const [rawItems, upcomingTasks] = await Promise.all([
      this.db.notification.findMany({
        where: { userId: user.id, audience: 'USER' },
        select: { id: true, audience: true, kind: true, title: true, body: true, readAt: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 40,
      }),
      this.patients.scoped(user.id, (tx, patientId) =>
        tx.personalTask.findMany({
          where: {
            patientId,
            completedAt: null,
            dueAt: { lte: new Date(now + 48 * 3_600_000) },
          },
          select: { id: true, kind: true, title: true, dueAt: true },
          orderBy: { dueAt: 'asc' },
          take: 20,
        }),
      ),
    ]);
    const items = rawItems.map((n) => ({
      ...n,
      targetPage: notificationTargetPage(n.kind, n.title, n.body),
    }));
    const dueNowTasks = upcomingTasks.filter((t) => t.dueAt.getTime() <= now + 5 * 60_000);
    const unreadCount = items.filter((n) => !n.readAt).length;
    return { items, unreadCount, upcomingTasks, dueNowTasks };
  }

  @Post('me/medication-reminders')
  async createMedicationReminders(@CurrentIdentity() identity: Identity, @Body() dto: MedicationReminderDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const start = new Date(dto.startAt);
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException('Invalid reminder start time');
    }
    const interval = dto.intervalHours ?? 0;
    const days = dto.days ?? 1;
    const title = dto.dose
      ? `💊 دواء: ${dto.medicationName} (${dto.dose})`
      : `💊 دواء: ${dto.medicationName}`;
    const dueDates: Date[] = [];
    if (interval === 0) {
      dueDates.push(start);
    } else {
      const endMs = start.getTime() + days * 24 * 3_600_000;
      for (let t = start.getTime(); t < endMs && dueDates.length < 30; t += interval * 3_600_000) {
        dueDates.push(new Date(t));
      }
      if (!dueDates.length) dueDates.push(start);
    }
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const created = [];
      for (const dueAt of dueDates) {
        const row = await tx.personalTask.create({
          data: { patientId, kind: 'FOLLOW_UP', title, dueAt },
          select: { id: true, kind: true, title: true, dueAt: true, completedAt: true },
        });
        created.push(row);
      }
      await createUserNotification(
        this.db,
        user.id,
        'TASK_REMINDER',
        `تمت جدولة تنبيه الدواء: ${dto.medicationName}`,
        dueDates.length === 1
          ? `تم ضبط تنبيه جرعة واحدة في الموعد المحدد.`
          : `تم ضبط ${dueDates.length} تنبيهات للجرعات على مدار ${days} يوم.`,
      );
      return { createdCount: created.length, items: created };
    });
  }

  @Post('me/notifications/:id/read')
  async markNotificationRead(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    await this.db.notification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { read: true };
  }

  @Post('me/notifications/read-all')
  async markAllNotificationsRead(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    await this.db.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { readAll: true };
  }

  @Get('me/push/vapid-public-key')
  async pushVapidPublicKey(@CurrentIdentity() identity: Identity) {
    await this.accounts.current(identity);
    return { publicKey: this.reminders?.vapidPublicKey() ?? null };
  }

  @Post('me/push/subscribe')
  async pushSubscribe(@CurrentIdentity() identity: Identity, @Body() dto: PushSubscriptionDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    let parsed: URL;
    try {
      parsed = new URL(dto.endpoint);
    } catch {
      throw new BadRequestException('رابط إشعارات الدفع غير صالح.');
    }
    if (parsed.protocol !== 'https:') {
      throw new BadRequestException('يجب أن يستخدم رابط إشعارات الدفع بروتوكول HTTPS.');
    }
    const saved = await this.db.pushSubscription.upsert({
      where: { userId_endpoint: { userId: user.id, endpoint: dto.endpoint } },
      update: { p256dh: dto.p256dh, auth: dto.auth },
      create: { userId: user.id, endpoint: dto.endpoint, p256dh: dto.p256dh, auth: dto.auth },
      select: { id: true, endpoint: true, createdAt: true },
    });
    return { subscribed: true, id: saved.id };
  }

  @Post('me/push/unsubscribe')
  async pushUnsubscribe(@CurrentIdentity() identity: Identity, @Body() dto: PushUnsubscribeDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    await this.db.pushSubscription.deleteMany({ where: { userId: user.id, endpoint: dto.endpoint } });
    return { unsubscribed: true };
  }

  // ==================== 5. COMPANY CALL CENTER & OPTIONAL DOCTOR REVIEW ====================
  private async attachDocumentsToReviews<T extends { patientId: string; documentId: string | null }>(rows: T[]) {
    const withDocs = rows.filter((r) => Boolean(r.documentId));
    if (!withDocs.length) return rows.map((r) => ({ ...r, document: null }));

    const docMap = new Map<string, {
      id: string; kind: string; mimeType: string; status: string; provider: string | null; draft: unknown; createdAt: Date;
    }>();
    const byPatient = new Map<string, string[]>();
    for (const r of withDocs) {
      const list = byPatient.get(r.patientId) ?? [];
      list.push(r.documentId!);
      byPatient.set(r.patientId, list);
    }

    await this.db.$transaction(async (tx) => {
      for (const [patientId, docIds] of byPatient.entries()) {
        await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
        const docs = await tx.document.findMany({
          where: { patientId, id: { in: docIds } },
          select: { id: true, kind: true, mimeType: true, status: true, provider: true, draft: true, createdAt: true },
        });
        for (const d of docs) docMap.set(d.id, d);
      }
    });

    return rows.map((r) => ({
      ...r,
      document: r.documentId ? (docMap.get(r.documentId) ?? null) : null,
    }));
  }

  private async streamReviewDocument(
    patientId: string,
    documentId: string,
    actorId: string,
    accessPath: 'call_center' | 'doctor',
    companyId?: string | null,
  ) {
    const doc = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
      const found = await tx.document.findFirst({
        where: { id: documentId, patientId },
        select: { objectKey: true, sha256: true, mimeType: true },
      });
      if (found) {
        await tx.auditEvent.create({
          data: {
            actorId,
            ...(companyId ? { companyId } : {}),
            resourceId: documentId,
            action: accessPath === 'doctor' ? 'medical.document.read.doctor' : 'medical.document.read.call_center',
          },
        });
      }
      return found;
    });
    if (!doc) throw new NotFoundException('Attached document not found');
    const bytes = await this.images.read(doc.objectKey, doc.sha256);
    return new StreamableFile(bytes, { type: doc.mimeType || 'image/jpeg' });
  }

  @Get('me/doctors-directory')
  async doctorsDirectory(@CurrentIdentity() identity: Identity) {
    await this.accounts.current(identity);
    const [hospitals, doctors] = await Promise.all([
      this.db.company.findMany({
        where: { status: 'ACTIVE', type: 'HOSPITAL' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
        take: 100,
      }),
      this.db.membership.findMany({
        where: { role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' }, user: { disabledAt: null } },
        select: {
          companyId: true,
          company: { select: { name: true, type: true } },
          user: { select: { id: true, displayName: true, email: true } },
        },
        orderBy: { joinedAt: 'desc' },
        take: 100,
      }),
    ]);
    return {
      hospitals,
      doctors: doctors.map((m) => ({
        userId: m.user.id,
        name: m.user.displayName || m.user.email.split('@')[0],
        companyId: m.companyId,
        hospitalName: m.company.name,
      })),
    };
  }

  @Get('me/review-requests')
  async myReviewRequests(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const rows = await this.patients.scoped(user.id, (tx, patientId) =>
      tx.prescriptionReviewRequest.findMany({
        where: { patientId },
        select: {
          id: true, patientId: true, documentId: true, target: true, title: true, patientNotes: true,
          status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true, createdAt: true,
          company: { select: { id: true, name: true, type: true } },
          assignedDoctor: { select: { id: true, displayName: true } },
          reviewer: { select: { id: true, displayName: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    );
    return this.attachDocumentsToReviews(rows);
  }

  @Post('me/review-requests')
  async createReviewRequest(@CurrentIdentity() identity: Identity, @Body() dto: CreateReviewRequestDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const target: ReviewTarget = dto.target ?? 'CALL_CENTER';

    let companyId: string | null = null;
    let assignedDoctorId: string | null = null;

    if (target === 'CALL_CENTER') {
      const membership = await this.db.membership.findFirst({
        where: { userId: user.id, role: 'MEMBER', endedAt: null, company: { status: 'ACTIVE' } },
        select: { companyId: true },
      });
      if (!membership && user.platformRole !== 'OPERATOR') {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'GUEST_PENDING_ACTIVATION',
          message: 'Your account is currently a guest awaiting activation under a company by an administrator',
        });
      }
      companyId = membership?.companyId ?? null;
    } else {
      if (dto.doctorUserId) {
        const docMem = await this.db.membership.findFirst({
          where: {
            userId: dto.doctorUserId,
            role: 'DOCTOR',
            endedAt: null,
            company: { status: 'ACTIVE' },
            ...(dto.hospitalCompanyId ? { companyId: dto.hospitalCompanyId } : {}),
          },
          select: { companyId: true, userId: true },
        });
        if (!docMem) throw new NotFoundException('Selected doctor is not active');
        assignedDoctorId = docMem.userId;
        companyId = docMem.companyId;
      } else if (dto.hospitalCompanyId) {
        const hosp = await this.db.company.findFirst({
          where: { id: dto.hospitalCompanyId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!hosp) throw new NotFoundException('Selected hospital is not active');
        companyId = hosp.id;
      } else {
        throw new BadRequestException('يرجى تحديد الطبيب أو المستشفى المطلوب للمراجعة.');
      }
    }

    let assignedAgentUserId: string | null = null;
    if (target === 'CALL_CENTER') {
      if (!companyId) {
        throw new BadRequestException('لا توجد شركة مفعّلة مرتبطة بحسابك لمراجعة الكول سنتر؛ يمكنك اختيار مراجعة الطبيب.');
      }
      const activeAgents = await this.db.membership.findMany({
        where: { companyId, role: 'CALL_CENTER', endedAt: null, user: { disabledAt: null } },
        select: { userId: true },
        orderBy: { joinedAt: 'asc' },
        take: 50,
      });
      if (!activeAgents.length) {
        throw new BadRequestException('لا يوجد موظفو كول سنتر نشطون في هذه الشركة حالياً؛ يمكنك اختيار مراجعة الطبيب بدلاً من ذلك.');
      }
      const existingCount = await this.db.prescriptionReviewRequest.count({ where: { companyId, target: 'CALL_CENTER' } });
      assignedAgentUserId = activeAgents[existingCount % activeAgents.length].userId;
    }

    const created = await this.patients.scoped(user.id, async (tx, patientId) => {
      if (dto.documentId) {
        const doc = await tx.document.findFirst({ where: { id: dto.documentId, patientId }, select: { id: true } });
        if (!doc) throw new NotFoundException('Attached document not found');
      }
      const req = await tx.prescriptionReviewRequest.create({
        data: {
          id: randomUUID(),
          patientId,
          companyId,
          documentId: dto.documentId ?? null,
          target,
          assignedDoctorId,
          title: dto.title,
          patientNotes: dto.patientNotes || null,
        },
        select: {
          id: true, patientId: true, documentId: true, target: true, title: true, patientNotes: true,
          status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true, createdAt: true,
          company: { select: { id: true, name: true, type: true } },
          assignedDoctor: { select: { id: true, displayName: true } },
        },
      });
      await tx.auditEvent.create({
        data: { actorId: user.id, companyId, resourceId: req.id, action: 'review.submitted' },
      });
      return req;
    });

    // Notify assigned Call Center agent (round-robin) or chosen Doctor
    if (target === 'CALL_CENTER' && assignedAgentUserId && assignedAgentUserId !== user.id) {
      await createUserNotification(
        this.db,
        assignedAgentUserId,
        'REVIEW_UPDATE',
        'طلب مراجعة جديد مُسند إليك في الكول سنتر',
        `أرسل ${user.displayName || user.email} طلب مراجعة: ${dto.title}`,
      );
    } else if (target === 'DOCTOR' && assignedDoctorId && assignedDoctorId !== user.id) {
      await createUserNotification(
        this.db,
        assignedDoctorId,
        'REVIEW_UPDATE',
        'طلب مراجعة اختيارية من عميل',
        `طلب ${user.displayName || user.email} رأيك الطبي في: ${dto.title}`,
      );
    }

    const [enriched] = await this.attachDocumentsToReviews([created]);
    return enriched;
  }

  private async resolveCallCenterScope(userId: string) {
    const memberships = await this.db.membership.findMany({
      where: { userId, role: { in: ['CALL_CENTER', 'ADMIN'] }, endedAt: null, company: { status: 'ACTIVE' } },
      select: { id: true, role: true, companyId: true, company: { select: { id: true, name: true, type: true } } },
      take: 30,
    });
    if (!memberships.length) {
      throw new ForbiddenException('يتطلب دخول بوابة الكول سنتر عضوية نشطة بدور كول سنتر أو مسؤول شركة.');
    }
    return { isOperator: false, memberships, companyIds: memberships.map((m) => m.companyId) };
  }

  @Get('call-center/workspace')
  async callCenterWorkspace(@CurrentIdentity() identity: Identity) {
    const actor = await this.accounts.current(identity);
    const scope = await this.resolveCallCenterScope(actor.id);

    const where: Prisma.PrescriptionReviewRequestWhereInput = { companyId: { in: scope.companyIds } };

    const [rows, hospitals, doctors] = await Promise.all([
      this.db.prescriptionReviewRequest.findMany({
        where,
        select: {
          id: true, patientId: true, companyId: true, documentId: true, target: true, title: true, patientNotes: true,
          status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true, createdAt: true,
          company: { select: { id: true, name: true } },
          patient: { select: { user: { select: { id: true, displayName: true, email: true } } } },
          assignedDoctor: { select: { id: true, displayName: true } },
          reviewer: { select: { id: true, displayName: true } },
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      }),
      this.db.company.findMany({
        where: { status: 'ACTIVE', type: 'HOSPITAL' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
        take: 50,
      }),
      this.db.membership.findMany({
        where: { role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' }, user: { disabledAt: null } },
        select: { companyId: true, company: { select: { name: true } }, user: { select: { id: true, displayName: true, email: true } } },
        take: 50,
      }),
    ]);

    const items = await this.attachDocumentsToReviews(rows);
    return {
      isOperator: scope.isOperator,
      memberships: scope.memberships.map((m) => ({
        companyId: m.company.id,
        companyName: m.company.name,
        role: m.role,
      })),
      counts: {
        submitted: items.filter((i) => i.status === 'SUBMITTED').length,
        inReview: items.filter((i) => i.status === 'IN_REVIEW').length,
        verified: items.filter((i) => (i.document ? i.document.status === 'APPROVED' : i.status === 'VERIFIED')).length,
        referredToDoctor: items.filter((i) => i.status === 'REFERRED_TO_DOCTOR').length,
      },
      items,
      hospitals,
      doctors: doctors.map((d) => ({
        userId: d.user.id,
        name: d.user.displayName || d.user.email.split('@')[0],
        companyId: d.companyId,
        hospitalName: d.company.name,
      })),
    };
  }

  @Get('call-center/reviews/:id/document')
  @Header('Cache-Control', 'no-store')
  async callCenterReviewDocument(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const actor = await this.accounts.current(identity);
    const scope = await this.resolveCallCenterScope(actor.id);
    const req = await this.db.prescriptionReviewRequest.findFirst({
      where: { id, companyId: { in: scope.companyIds } },
      select: { patientId: true, documentId: true },
    });
    if (!req || !req.documentId) throw new NotFoundException('Document not available for this review');
    return this.streamReviewDocument(req.patientId, req.documentId, actor.id, 'call_center');
  }

  private async syncDocumentStatusFromReview(
    tx: Prisma.TransactionClient,
    existing: { patientId: string; documentId: string | null; companyId?: string | null },
    reviewStatus: ReviewRequestStatus,
    actorId: string,
  ): Promise<'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | null> {
    if (!existing.documentId) return null;
    const targetStatus: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | null =
      reviewStatus === 'VERIFIED'
        ? 'APPROVED'
        : reviewStatus === 'NEEDS_CLARIFICATION'
          ? 'NEEDS_INFO'
          : reviewStatus === 'CLOSED'
            ? 'REJECTED'
            : null;
    if (!targetStatus) return null;

    await tx.$queryRaw`SELECT set_config('medical.patient_id', ${existing.patientId}, true)`;
    const doc = await tx.document.findFirst({
      where: { id: existing.documentId, patientId: existing.patientId },
      select: { id: true, status: true, version: true, kind: true, draft: true, dependentId:true },
    });
    if (!doc) return null;
    if (targetStatus === 'REJECTED' && doc.status === 'APPROVED') return doc.status as 'APPROVED';

    const updatedDoc = await tx.document.updateMany({
      where: {
        id: doc.id,
        patientId: existing.patientId,
        version: doc.version,
        ...(targetStatus === 'REJECTED' ? { status: { not: 'APPROVED' } } : {}),
      },
      data: { status: targetStatus, version: { increment: 1 } },
    });
    if (updatedDoc.count === 0) {
      throw new ConflictException('Document was modified concurrently; reload and retry');
    }

    if (targetStatus === 'APPROVED' && doc.status !== 'APPROVED') {
      const draftObj = doc.draft && typeof doc.draft === 'object' ? (doc.draft as Record<string, unknown>) : null;
      const rawItems = Array.isArray(draftObj?.items)
        ? draftObj.items
        : Array.isArray(draftObj?.entries)
          ? draftObj.entries
          : [];
      const fallbackKind: EntryKind =
        doc.kind === 'LAB_REPORT' ? 'LAB_RESULT' : doc.kind === 'PRESCRIPTION' ? 'MEDICATION' : 'CONDITION';
      const allowedKinds = new Set<EntryKind>(['ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT']);
      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const title = typeof item.title === 'string' ? item.title.trim().slice(0, 180) : '';
        if (!title) continue;
        const kind = typeof item.kind === 'string' && allowedKinds.has(item.kind as EntryKind)
          ? (item.kind as EntryKind)
          : fallbackKind;
        const details = item.details && typeof item.details === 'object' && !Array.isArray(item.details)
          ? (item.details as Prisma.InputJsonValue)
          : {};
        await tx.medicalEntry.create({
          data: {
            patientId: existing.patientId,
            dependentId:doc.dependentId??null,
            documentId: doc.id,
            kind,
            title,
            details,
            reviewedBy: actorId,
          },
          select: { id: true },
        });
      }
    }

    const action =
      targetStatus === 'APPROVED'
        ? 'medical.document.approved'
        : targetStatus === 'REJECTED'
          ? 'medical.document.rejected'
          : 'medical.document.needs_info';
    await tx.auditEvent.create({
      data: {
        actorId,
        ...(existing.companyId ? { companyId: existing.companyId } : {}),
        resourceId: existing.documentId,
        action,
      },
    });
    return targetStatus;
  }

  @Post('call-center/reviews/:id/decide')
  async callCenterDecide(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CallCenterReviewDecisionDto,
  ) {
    const actor = await this.accounts.current(identity);
    requireActivated(actor);
    const scope = await this.resolveCallCenterScope(actor.id);

    const result = await this.db.$transaction(async (tx) => {
      const existing = await tx.prescriptionReviewRequest.findFirst({
        where: { id, companyId: { in: scope.companyIds } },
        include: { patient: { select: { userId: true, user: { select: { email: true } } } } },
      });
      if (!existing) throw new NotFoundException();

      const actorRole = scope.memberships.find((m) => m.companyId === existing.companyId)?.role ?? 'CALL_CENTER';

      const updated = await tx.prescriptionReviewRequest.update({
        where: { id: existing.id },
        data: {
          status: dto.status,
          reviewerNote: dto.reviewerNote?.trim() || null,
          reviewedBy: actor.id,
          reviewedByRole: actorRole,
          reviewedAt: new Date(),
          ...(dto.status === 'REFERRED_TO_DOCTOR' ? {
            target: 'DOCTOR',
            ...(dto.referToHospitalId ? { companyId: dto.referToHospitalId } : {}),
            ...(dto.referToDoctorId ? { assignedDoctorId: dto.referToDoctorId } : {}),
          } : {}),
        },
        select: { id: true, status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true },
      });

      const documentStatus = await this.syncDocumentStatusFromReview(tx, existing, dto.status, actor.id);

      await tx.auditEvent.create({
        data: { actorId: actor.id, companyId: existing.companyId, resourceId: existing.id, action: 'review.call_center.updated' },
      });

      const arStatus: Record<ReviewRequestStatus, string> = {
        SUBMITTED: 'تم الاستلام',
        IN_REVIEW: 'قيد المراجعة في الكول سنتر',
        VERIFIED: 'تمت المراجعة والاعتماد من الكول سنتر',
        NEEDS_CLARIFICATION: 'يحتاج توضيح أو صورة أوضح',
        REFERRED_TO_DOCTOR: 'تم تحويله لمراجعة طبيب اختياري',
        CLOSED: 'مغلق',
      };
      await createUserNotification(
        tx,
        existing.patient.userId,
        'REVIEW_UPDATE',
        `تحديث مراجعة الكول سنتر: ${arStatus[dto.status]}`,
        `${existing.title}${dto.reviewerNote?.trim() ? ` — ${dto.reviewerNote.trim()}` : ''}`,
      );
      if (dto.status === 'REFERRED_TO_DOCTOR' && dto.referToDoctorId) {
        await createUserNotification(
          tx,
          dto.referToDoctorId,
          'REVIEW_UPDATE',
          'تحويل روشتة من الكول سنتر لمراجعتك',
          `${existing.title}${dto.reviewerNote?.trim() ? ` — ${dto.reviewerNote.trim()}` : ''}`,
        );
      }
      return {
        response: { ...updated, ...(documentStatus ? { documentStatus } : {}) },
        patientEmail: existing.patient.user?.email ?? null,
        title: existing.title,
        statusLabel: arStatus[dto.status],
        documentStatus,
      };
    });

    if (result.documentStatus && result.patientEmail && this.mail) {
      void this.mail
        .sendTransactionalEmail(
          result.patientEmail,
          `mediTrust — تحديث حالة المستند: ${result.statusLabel}`,
          `تم تحديث حالة المستند "${result.title}" إلى: ${result.statusLabel}.${dto.reviewerNote?.trim() ? `\n\nملاحظة المراجع: ${dto.reviewerNote.trim()}` : ''}\n\nmediTrust`,
        )
        .catch(() => {});
    }

    return result.response;
  }

  private async resolveDoctorCompanyIds(doctorUserId: string) {
    const memberships = await this.db.membership.findMany({
      where: { userId: doctorUserId, role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' } },
      select: { companyId: true },
      take: 20,
    });
    if (!memberships.length) throw new ForbiddenException('Doctor role required');
    return memberships.map((m) => m.companyId);
  }

  @Get('doctor/review-requests')
  async doctorReviewRequests(@CurrentIdentity() identity: Identity) {
    const doctor = await this.accounts.current(identity);
    const companyIds = await this.resolveDoctorCompanyIds(doctor.id);
    const rows = await this.db.prescriptionReviewRequest.findMany({
      where: {
        OR: [
          { assignedDoctorId: doctor.id },
          { target: 'DOCTOR', assignedDoctorId: null, companyId: { in: companyIds } },
        ],
      },
      select: {
        id: true, patientId: true, companyId: true, documentId: true, target: true, title: true, patientNotes: true,
        status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true, createdAt: true,
        company: { select: { id: true, name: true } },
        patient: { select: { user: { select: { id: true, displayName: true, email: true } } } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 60,
    });
    const maskedRows = rows.map((r) => ({
      ...r,
      patient: {
        ...r.patient,
        user: {
          ...r.patient.user,
          displayName: r.patient.user.displayName || maskEmail(r.patient.user.email),
          email: maskEmail(r.patient.user.email),
        },
      },
    }));
    return this.attachDocumentsToReviews(maskedRows);
  }

  @Get('doctor/review-requests/:id/document')
  @Header('Cache-Control', 'no-store')
  async doctorReviewDocument(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const doctor = await this.accounts.current(identity);
    const companyIds = await this.resolveDoctorCompanyIds(doctor.id);
    const req = await this.db.prescriptionReviewRequest.findFirst({
      where: {
        id,
        OR: [
          { assignedDoctorId: doctor.id },
          { target: 'DOCTOR', assignedDoctorId: null, companyId: { in: companyIds } },
        ],
      },
      select: { patientId: true, documentId: true },
    });
    if (!req || !req.documentId) throw new NotFoundException('Document not available');
    return this.streamReviewDocument(req.patientId, req.documentId, doctor.id, 'doctor');
  }

  @Post('doctor/review-requests/:id/respond')
  async doctorRespondReview(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DoctorReviewResponseDto,
  ) {
    const doctor = await this.accounts.current(identity);
    requireActivated(doctor);
    const companyIds = await this.resolveDoctorCompanyIds(doctor.id);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.prescriptionReviewRequest.findFirst({
        where: {
          id,
          OR: [
            { assignedDoctorId: doctor.id },
            { target: 'DOCTOR', assignedDoctorId: null, companyId: { in: companyIds } },
          ],
        },
        include: { patient: { select: { userId: true } } },
      });
      if (!existing) throw new NotFoundException();
      const updated = await tx.prescriptionReviewRequest.update({
        where: { id: existing.id },
        data: {
          status: dto.status,
          reviewerNote: dto.reviewerNote,
          reviewedBy: doctor.id,
          reviewedByRole: 'DOCTOR',
          assignedDoctorId: doctor.id,
          reviewedAt: new Date(),
        },
        select: { id: true, status: true, reviewerNote: true, reviewedByRole: true, reviewedAt: true },
      });
      const documentStatus = await this.syncDocumentStatusFromReview(tx, existing, dto.status, doctor.id);
      await tx.auditEvent.create({
        data: { actorId: doctor.id, companyId: existing.companyId ?? companyIds[0], resourceId: existing.id, action: 'review.doctor.responded' },
      });
      await createUserNotification(
        tx,
        existing.patient.userId,
        'REVIEW_UPDATE',
        `رد الطبيب على طلب المراجعة: ${existing.title}`,
        `د. ${doctor.displayName || doctor.email}: ${dto.reviewerNote}`,
      );
      return { ...updated, ...(documentStatus ? { documentStatus } : {}) };
    });
  }

  // ==================== 6. FAMILY DEPENDENTS + INDEPENDENT EMERGENCY QR ====================
  private serializeDependent(d: {
    id: string; fullName: string; relation: DependentRelation; birthDate: Date | null; bloodType: string | null;
    allergies: string | null; conditions: string | null; medications: string | null; emergencyNotes: string | null;
    tokenEncrypted: string | null; publishedAt: Date | null; createdAt: Date;
  }) {
    let emergencyUrl: string | null = null;
    if (d.tokenEncrypted) {
      try {
        emergencyUrl = emergencyPublicUrl(decodeDependentToken(d.tokenEncrypted, d.id));
      } catch {
        emergencyUrl = null;
      }
    }
    return {
      id: d.id,
      fullName: d.fullName,
      relation: d.relation,
      birthDate: d.birthDate ? d.birthDate.toISOString().slice(0, 10) : null,
      bloodType: d.bloodType,
      allergies: d.allergies,
      conditions: d.conditions,
      medications: d.medications,
      emergencyNotes: d.emergencyNotes,
      emergencyActive: Boolean(emergencyUrl),
      emergencyUrl,
      publishedAt: d.publishedAt,
      createdAt: d.createdAt,
    };
  }

  @Get('me/dependents')
  async listDependents(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const rows = await tx.familyDependent.findMany({
        where: { patientId },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      return rows.map((r) => this.serializeDependent(r));
    });
  }

  @Post('me/dependents')
  async createDependent(@CurrentIdentity() identity: Identity, @Body() dto: DependentDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const count = await tx.familyDependent.count({ where: { patientId } });
      if (count >= 15) throw new BadRequestException('Maximum of 15 family dependents reached');
      const created = await tx.familyDependent.create({
        data: {
          id: randomUUID(),
          patientId,
          fullName: dto.fullName,
          relation: dto.relation,
          birthDate: dto.birthDate ? new Date(`${dto.birthDate}T00:00:00.000Z`) : null,
          bloodType: dto.bloodType || null,
          allergies: dto.allergies || null,
          conditions: dto.conditions || null,
          medications: dto.medications || null,
          emergencyNotes: dto.emergencyNotes || null,
        },
      });
      return this.serializeDependent(created);
    });
  }

  @Post('me/dependents/:id/edit')
  async editDependent(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DependentDto,
  ) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const existing = await tx.familyDependent.findFirst({ where: { id, patientId } });
      if (!existing) throw new NotFoundException();
      const updated = await tx.familyDependent.update({
        where: { id },
        data: {
          fullName: dto.fullName,
          relation: dto.relation,
          birthDate: dto.birthDate ? new Date(`${dto.birthDate}T00:00:00.000Z`) : null,
          bloodType: dto.bloodType || null,
          allergies: dto.allergies || null,
          conditions: dto.conditions || null,
          medications: dto.medications || null,
          emergencyNotes: dto.emergencyNotes || null,
        },
      });
      return this.serializeDependent(updated);
    });
  }

  @Post('me/dependents/:id/delete')
  async deleteDependent(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      await lockBookingPatient(tx,patientId,user.id);
      const linked=await tx.familyDependent.findFirst({where:{id,patientId},select:{_count:{select:{documents:true,appointments:true,entries:true}}}});
      if(linked&&(linked._count.documents||linked._count.appointments||linked._count.entries))throw new ConflictException('Dependent has linked medical records or appointments');
      const deleted = await tx.familyDependent.deleteMany({ where: { id, patientId } });
      if (!deleted.count) throw new NotFoundException();
      return { deleted: true };
    });
  }

  @Post('me/dependents/:id/emergency')
  async dependentEmergency(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DependentEmergencyDto,
  ) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const existing = await tx.familyDependent.findFirst({ where: { id, patientId } });
      if (!existing) throw new NotFoundException();
      if (dto.action === 'revoke') {
        const updated = await tx.familyDependent.update({
          where: { id },
          data: { tokenHash: null, tokenEncrypted: null, publishedAt: null },
        });
        return this.serializeDependent(updated);
      }
      const token = dto.action === 'publish' && existing.tokenEncrypted
        ? decodeDependentToken(existing.tokenEncrypted, id)
        : randomBytes(32).toString('base64url');
      const updated = await tx.familyDependent.update({
        where: { id },
        data: {
          tokenHash: sha256(token),
          tokenEncrypted: encodeDependentToken(token, id),
          publishedAt: new Date(),
        },
      });
      return this.serializeDependent(updated);
    });
  }

  // ==================== 7. FORMATTED MEDICAL SUMMARY REPORT (PRINT / PDF) ====================
  @Get('me/medical-summary-report')
  async medicalSummaryReport(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    return this.patients.scoped(user.id, async (tx, patientId) => {
      const [entries, dependents, docCount] = await Promise.all([
        tx.medicalEntry.findMany({
          where: { patientId, dependentId:null, archivedAt: null },
          select: { id: true, kind: true, title: true, details: true, occurredOn: true, createdAt: true },
          orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
          take: 200,
        }),
        tx.familyDependent.findMany({ where: { patientId }, orderBy: { createdAt: 'asc' }, take: 20 }),
        tx.document.count({ where: { patientId } }),
      ]);
      const labEntries = entries.filter((e) => e.kind === 'LAB_RESULT');
      return {
        generatedAt: new Date().toISOString(),
        patient: { name: user.displayName || user.email, email: user.email },
        counts: { totalEntries: entries.length, totalDocuments: docCount, dependents: dependents.length },
        allergies: entries.filter((e) => e.kind === 'ALLERGY'),
        conditions: entries.filter((e) => e.kind === 'CONDITION'),
        medications: entries.filter((e) => e.kind === 'MEDICATION'),
        labResults: labEntries,
        labTrends: buildLabTrends(labEntries),
        dependents: dependents.map((d) => ({
          fullName: d.fullName,
          relation: d.relation,
          bloodType: d.bloodType,
          allergies: d.allergies,
          conditions: d.conditions,
          medications: d.medications,
        })),
      };
    });
  }

  // ==================== 8. ADMIN ANALYTICS DASHBOARD ====================
  @Get('operations/analytics')
  async analytics(@CurrentIdentity() identity: Identity) {
    const actor = await this.accounts.current(identity);
    if (actor.platformRole !== 'OPERATOR') throw new ForbiddenException();
    requireMfa(identity);

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 86_400_000);

    // Demo markers are intentionally ignored by Prisma; keep all analytics filters in SQL.
    const [{ users, activeCompanies, hospitals, doctors, callCenterAgents },
      { reviewsPendingRequests, reviewsCompletedToday }, openSupport,
      { totalDocuments, failedDocuments, aiQuestionsTotal, aiQuestionsToday, docsByStatus, aiByModel, recentDocs, recentAi },
    ] = await Promise.all([
      this.db.$queryRaw<Array<{ users:number; activeCompanies:number; hospitals:number; doctors:number; callCenterAgents:number }>>`
        SELECT
          (SELECT count(*)::int FROM "User" WHERE NOT is_demo) AS users,
          (SELECT count(*)::int FROM "Company" WHERE NOT is_demo AND status='ACTIVE' AND type='COMPANY') AS "activeCompanies",
          (SELECT count(*)::int FROM "Company" WHERE NOT is_demo AND status='ACTIVE' AND type='HOSPITAL') AS hospitals,
          (SELECT count(*)::int FROM "Membership" m JOIN "User" u ON u.id=m."userId" JOIN "Company" c ON c.id=m."companyId"
           WHERE NOT m.is_demo AND NOT u.is_demo AND NOT c.is_demo AND m.role='DOCTOR' AND m."endedAt" IS NULL) AS doctors,
          (SELECT count(*)::int FROM "Membership" m JOIN "User" u ON u.id=m."userId" JOIN "Company" c ON c.id=m."companyId"
           WHERE NOT m.is_demo AND NOT u.is_demo AND NOT c.is_demo AND m.role='CALL_CENTER' AND m."endedAt" IS NULL) AS "callCenterAgents"`.then(rows=>rows[0]),
      this.db.$queryRaw<Array<{ reviewsPendingRequests:number; reviewsCompletedToday:number }>>`
        SELECT count(*) FILTER(WHERE r.status IN ('SUBMITTED','IN_REVIEW','REFERRED_TO_DOCTOR'))::int AS "reviewsPendingRequests",
               count(*) FILTER(WHERE r.status='VERIFIED' AND r."reviewedAt">=${startOfToday})::int AS "reviewsCompletedToday"
        FROM "PrescriptionReviewRequest" r JOIN "PatientProfile" p ON p.id=r."patientId"
        JOIN "User" u ON u.id=p."userId" LEFT JOIN "Company" c ON c.id=r."companyId"
        WHERE NOT p.is_demo AND NOT u.is_demo AND NOT coalesce(c.is_demo,false)`.then(rows=>rows[0]),
      this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('medical.support_operator', 'yes', true)`;
        const [count] = await tx.$queryRaw<Array<{ count:number }>>`
          SELECT count(*)::int AS count FROM "SupportRequest" r JOIN "User" u ON u.id=r."userId"
          WHERE NOT u.is_demo AND r.status IN ('OPEN','IN_PROGRESS')`;
        return count.count;
      }),
      this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('medical.analytics_operator', 'yes', true)`;
        const [[docs], [ai], dbs, abm, rdocs, rai] = await Promise.all([
          tx.$queryRaw<Array<{ totalDocuments:number; failedDocuments:number }>>`
            SELECT count(*)::int AS "totalDocuments",count(*) FILTER(WHERE d.status='FAILED')::int AS "failedDocuments"
            FROM "Document" d JOIN "PatientProfile" p ON p.id=d."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo`,
          tx.$queryRaw<Array<{ aiQuestionsTotal:number; aiQuestionsToday:number }>>`
            SELECT count(*)::int AS "aiQuestionsTotal",count(*) FILTER(WHERE q."createdAt">=${startOfToday})::int AS "aiQuestionsToday"
            FROM "AiQuestion" q JOIN "PatientProfile" p ON p.id=q."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo`,
          tx.$queryRaw<Array<{ status:string; _count:number }>>`
            SELECT d.status::text AS status,count(*)::int AS "_count" FROM "Document" d
            JOIN "PatientProfile" p ON p.id=d."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo GROUP BY d.status`,
          tx.$queryRaw<Array<{ model:string; _count:number }>>`
            SELECT q.model,count(*)::int AS "_count" FROM "AiQuestion" q
            JOIN "PatientProfile" p ON p.id=q."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo GROUP BY q.model`,
          tx.$queryRaw<Array<{ createdAt:Date }>>`
            SELECT d."createdAt" FROM "Document" d JOIN "PatientProfile" p ON p.id=d."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo AND d."createdAt">=${sevenDaysAgo} LIMIT 2000`,
          tx.$queryRaw<Array<{ createdAt:Date }>>`
            SELECT q."createdAt" FROM "AiQuestion" q JOIN "PatientProfile" p ON p.id=q."patientId" JOIN "User" u ON u.id=p."userId"
            WHERE NOT p.is_demo AND NOT u.is_demo AND q."createdAt">=${sevenDaysAgo} LIMIT 2000`,
        ]);
        return { ...docs, ...ai, docsByStatus: dbs, aiByModel: abm, recentDocs: rdocs, recentAi: rai };
      }),
    ]);

    const days: Array<{ day: string; documents: number; aiQuestions: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(startOfToday.getTime() - i * 86_400_000).toISOString().slice(0, 10);
      days.push({ day: d, documents: 0, aiQuestions: 0 });
    }
    const dayMap = new Map(days.map((d) => [d.day, d]));
    for (const r of recentDocs) {
      const slot = dayMap.get(r.createdAt.toISOString().slice(0, 10));
      if (slot) slot.documents += 1;
    }
    for (const r of recentAi) {
      const slot = dayMap.get(r.createdAt.toISOString().slice(0, 10));
      if (slot) slot.aiQuestions += 1;
    }

    const documentsByStatus = Object.fromEntries(docsByStatus.map((r) => [r.status, r._count]));
    const documentsAwaitingReview =
      (documentsByStatus.REVIEW ?? 0) +
      (documentsByStatus.NEEDS_TYPE_CONFIRMATION ?? 0) +
      (documentsByStatus.NEEDS_INFO ?? 0);

    return {
      totals: {
        users, activeCompanies, hospitals, doctors, callCenterAgents, totalDocuments, failedDocuments,
        aiQuestionsTotal, aiQuestionsToday,
        documentsAwaitingReview,
        reviewsPending: documentsAwaitingReview,
        reviewRequestsPending: reviewsPendingRequests,
        reviewsVerified: documentsByStatus.APPROVED ?? 0,
        reviewsCompletedToday,
        openSupport,
      },
      documentsByStatus,
      aiByModel: aiByModel
        .map((r) => ({ model: r.model, count: r._count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      last7Days: days,
    };
  }
}
