import { randomUUID } from 'node:crypto';
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Db } from './db.js';
import { cairoDayWindow } from './cairo-time.js';
import { Prisma, type DocumentKind, type EntryKind, type MembershipTier, type OcrProvider, type TaskKind } from './generated/prisma/client.js';
import {
  assertAiTierEligible,
  resolveEffectiveAiEntitlement,
  resolveTierServerModel,
  throwGoldDailyQuotaExceeded,
} from './membership-tier.js';
import { claudeReportQa, geminiReportQa, openAiReportQa } from './ocr-adapters.js';
import { decryptModelApiKey, encryptModelApiKey } from './model-secrets.js';
import type { OcrSelection } from './ocr-policy.js';
import { PrivateImages, safeDocument, sha256 } from './storage.js';
import { createUserNotification } from './v2-helpers.js';

export const detailKeys = [
  'strength', 'form', 'dose', 'frequency', 'duration', 'quantity', 'prescriber',
  'value', 'unit', 'range', 'flag',
  'admissionDate', 'dischargeDate', 'procedures', 'dischargeMedications',
  'modality', 'bodyPart', 'impression',
  'note',
] as const;
type DetailKey = typeof detailKeys[number];
export type Details = Partial<Record<DetailKey, string | null>>;
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ExtractedRow = {
  title: string | null;
  details: Details;
  fieldConfidence?: Partial<Record<string, ConfidenceLevel>>;
};
export type EntryInput = { kind: EntryKind; title: string; details?: unknown; occurredOn?: string };

const entrySelect = { id: true, kind: true, title: true, details: true, occurredOn: true, createdAt: true,
  documentId: true, editedAt: true, archivedAt: true, version: true } as const;
const docSelect = { id: true, kind: true, status: true, mimeType: true, createdAt: true, version: true, draft: true, provider: true,
  requestedProvider: true, dependentId: true, aiTier: true, failureReason: true } as const;
const taskSelect = { id: true, kind: true, title: true, dueAt: true, completedAt: true } as const;
const activityActions = ['medical.entry.created', 'medical.entry.edited', 'medical.entry.archived', 'medical.entry.restored',
  'medical.timeline.exported', 'medical.document.created', 'medical.document.read',
  'medical.document.read.call_center', 'medical.document.read.doctor', 'medical.document.read.share',
  'medical.document.reprocessed', 'medical.document.approved',
  'medical.document.rejected', 'medical.document.deleted', 'medical.document.shared',
  'medical.document.shared_accepted', 'medical.emergency.published', 'medical.emergency.rotated', 'medical.emergency.revoked',
  'medical.emergency.scanned', 'medical.clinic_qr.created', 'medical.clinic_qr.rotated', 'medical.task.created', 'medical.task.completed', 'medical.task.reopened',
  'medical.ai.question', 'doctor.document.added', 'doctor.entry.added',
  'medical.appointment.created', 'medical.appointment.rescheduled', 'medical.appointment.cancelled'];

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function validatedDetails(value: unknown): Details {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid details');
  const pairs = Object.entries(value);
  if (pairs.some(([key, field]) => !detailKeys.includes(key as DetailKey) ||
      (field !== null && (typeof field !== 'string' || field.length > 500)))) {
    throw new BadRequestException('Invalid details');
  }
  return Object.fromEntries(pairs.map(([key, field]) => [key, typeof field === 'string' ? field.trim() || null : null]));
}

function dateOrNull(value?: string) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Use a valid date in YYYY-MM-DD format');
  }
  return date;
}

export async function patientAudit(tx: Prisma.TransactionClient, userId: string, resourceId: string, action: string) {
  await tx.auditEvent.create({ data: { actorId: userId, resourceId, action }, select: { id: true } });
}

export async function lockBookingPatient(tx: Prisma.TransactionClient, patientId: string, userId?: string) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${patientId}, 74))) AS lock`;
  if (userId) {
    const user = await tx.user.findUnique({where:{id:userId},select:{disabledAt:true}});
    if (!user || user.disabledAt) throw new ForbiddenException('Account disabled');
  }
}

export async function lockEmergencyProfile(tx: Prisma.TransactionClient, patientId: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${patientId}, 0))) AS lock`;
}

@Injectable()
export class PatientData {
  private readonly storage = new PrivateImages();

  constructor(private readonly db: Db) {}

  static async scopedTransaction<T>(tx: Prisma.TransactionClient,userId: string, action: (tx: Prisma.TransactionClient, patientId: string) => Promise<T>) {
    const profile = await tx.patientProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!profile) throw new NotFoundException();
    await tx.$queryRaw`SELECT set_config('medical.patient_id', ${profile.id}, true)`;
    return action(tx, profile.id);
  }
  scoped<T>(userId: string, action: (tx: Prisma.TransactionClient, patientId: string) => Promise<T>) {
    return this.db.$transaction(tx=>PatientData.scopedTransaction(tx,userId,action));
  }

  entries(userId: string, after?: string, query?: string, kind?: EntryKind, archived = false, emergencyOnly = false) {
    return this.scoped(userId, async (tx, patientId) => {
      const anchor = after && await tx.medicalEntry.findFirst({ where: { id: after, patientId, dependentId:null }, select: { id: true, createdAt: true } });
      if (after && !anchor) throw new NotFoundException();
      const needle = query?.trim() ?? '';
      let rows: Prisma.MedicalEntryGetPayload<{ select: typeof entrySelect }>[];
      if (needle) {
        const escaped = needle.replace(/[\\%_]/g, '\\$&');
        const pattern = `%${escaped}%`;
        const archivedClause = archived
          ? Prisma.sql`"archivedAt" IS NOT NULL`
          : Prisma.sql`"archivedAt" IS NULL`;
        const kindClause = emergencyOnly
          ? Prisma.sql`AND "kind" <> 'LAB_RESULT'::"EntryKind"`
          : kind
            ? Prisma.sql`AND "kind" = ${kind}::"EntryKind"`
            : Prisma.empty;
        const anchorClause = anchor
          ? Prisma.sql`AND ("createdAt" < ${anchor.createdAt} OR ("createdAt" = ${anchor.createdAt} AND "id" < ${anchor.id}::uuid))`
          : Prisma.empty;
        rows = await tx.$queryRaw<Prisma.MedicalEntryGetPayload<{ select: typeof entrySelect }>[]>`
          SELECT "id", "kind", "title", "details", "occurredOn", "createdAt", "documentId", "editedAt", "archivedAt", "version"
          FROM "MedicalEntry"
          WHERE "patientId" = ${patientId}::uuid AND "dependentId" IS NULL
            AND ${archivedClause}
            ${kindClause}
            ${anchorClause}
            AND ("title" ILIKE ${pattern} ESCAPE '\\' OR "details"::text ILIKE ${pattern} ESCAPE '\\')
          ORDER BY "createdAt" DESC, "id" DESC
          LIMIT 51
        `;
      } else {
        rows = await tx.medicalEntry.findMany({
          where: {
            patientId, dependentId:null,
            kind: emergencyOnly ? { not: 'LAB_RESULT' } : kind,
            archivedAt: archived ? { not: null } : null,
            ...(anchor ? { OR: [
              { createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } },
            ] } : {}),
          },
          select: entrySelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 51,
        });
      }
      await patientAudit(tx, userId, patientId, 'medical.timeline.read');
      return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
    });
  }

  exportTimeline(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const entries = await tx.medicalEntry.findMany({ where: { patientId, dependentId:null }, select: entrySelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5001 });
      if (entries.length > 5000) throw new PayloadTooLargeException('Medical history exceeds the download limit');
      await patientAudit(tx, userId, patientId, 'medical.timeline.exported');
      return { exportedAt: new Date().toISOString(), entries };
    });
  }

  overview(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const entries = await tx.medicalEntry.groupBy({ by: ['kind'], where: { patientId, dependentId:null, archivedAt: null }, _count: true });
      const documents = await tx.document.groupBy({ by: ['status'], where: { patientId }, _count: true });
      const openTasks = await tx.personalTask.count({ where: { patientId, completedAt: null } });
      return {
        entries: Object.fromEntries(entries.map((row) => [row.kind, row._count])),
        documents: Object.fromEntries(documents.map((row) => [row.status, row._count])),
        openTasks,
      };
    });
  }

  activity(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const submissions = await tx.doctorSubmission?.findMany?.({
        where: { patientUserId: userId },
        select: {
          id: true,
          documentId: true,
          entryId: true,
          doctor: { select: { displayName: true, email: true } },
          company: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }) ?? [];
      const subByResource = new Map<string, { actorName: string; companyName: string }>();
      for (const s of submissions) {
        const meta = {
          actorName: s.doctor?.displayName || s.doctor?.email || 'طبيب',
          companyName: s.company?.name || '',
        };
        if (s.documentId) subByResource.set(s.documentId, meta);
        if (s.entryId) subByResource.set(s.entryId, meta);
        subByResource.set(s.id, meta);
      }
      const docResourceIds = [...subByResource.keys()];
      const events = await tx.auditEvent.findMany({
        where: {
          OR: [
            { actorId: userId, action: { in: activityActions } },
            { resourceId: patientId, action: 'medical.emergency.scanned' },
            ...(docResourceIds.length
              ? [{ resourceId: { in: docResourceIds }, action: { in: ['doctor.document.added', 'doctor.entry.added'] } }]
              : []),
          ],
        },
        select: { id: true, action: true, resourceId: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      });
      return events.map((ev) => {
        const meta = ev.resourceId ? subByResource.get(ev.resourceId) : undefined;
        return {
          id: ev.id,
          action: ev.action,
          createdAt: ev.createdAt,
          ...(meta ? { actorName: meta.actorName, companyName: meta.companyName } : {}),
        };
      });
    });
  }

  tasks(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const open = await tx.personalTask.findMany({ where: { patientId, completedAt: null }, select: taskSelect,
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: 100 });
      const completed = await tx.personalTask.findMany({ where: { patientId, completedAt: { not: null } }, select: taskSelect,
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }], take: 50 });
      return { open, completed };
    });
  }

  addTask(userId: string, data: { kind: TaskKind; title: string; dueAt: string }) {
    return this.scoped(userId, async (tx, patientId) => {
      const task = await tx.personalTask.create({ data: { ...data, dueAt: new Date(data.dueAt), patientId }, select: taskSelect });
      await patientAudit(tx, userId, task.id, 'medical.task.created');
      return task;
    });
  }

  setTask(userId: string, id: string, completed: boolean) {
    return this.scoped(userId, async (tx, patientId) => {
      const updated = await tx.personalTask.updateMany({ where: { id, patientId, completedAt: completed ? null : { not: null } },
        data: { completedAt: completed ? new Date() : null } });
      const task = await tx.personalTask.findFirst({ where: { id, patientId }, select: taskSelect });
      if (!task) throw new NotFoundException();
      if (updated.count) await patientAudit(tx, userId, task.id, completed ? 'medical.task.completed' : 'medical.task.reopened');
      return task;
    });
  }

  add(userId: string, input: EntryInput) {
    return this.scoped(userId, async (tx, patientId) => {
      const row = await tx.medicalEntry.create({ data: { patientId, kind: input.kind, title: input.title,
        details: validatedDetails(input.details), occurredOn: dateOrNull(input.occurredOn), reviewedBy: userId }, select: entrySelect });
      await patientAudit(tx, userId, row.id, 'medical.entry.created');
      return row;
    });
  }

  edit(userId: string, id: string, version: number, input: EntryInput) {
    return this.changeEntry(userId, id, version, 'medical.entry.edited', (current) => {
      if (current.archivedAt) throw new ConflictException('Restore the entry before editing it');
      if (current.kind !== input.kind) throw new BadRequestException('The entry kind must stay the same');
      return { title: input.title, details: validatedDetails(input.details), occurredOn: dateOrNull(input.occurredOn), editedAt: new Date() };
    });
  }

  archive(userId: string, id: string, version: number, archived: boolean) {
    return this.changeEntry(userId, id, version, archived ? 'medical.entry.archived' : 'medical.entry.restored',
      (current) => !!current.archivedAt === archived ? null : { archivedAt: archived ? new Date() : null });
  }

  private changeEntry(userId: string, id: string, version: number, action: string,
    change: (current: Prisma.MedicalEntryGetPayload<{ select: typeof entrySelect }>) => Prisma.MedicalEntryUpdateInput | null) {
    return this.scoped(userId, async (tx, patientId) => {
      await lockEmergencyProfile(tx, patientId);
      const current = await tx.medicalEntry.findFirst({ where: { id, patientId, dependentId:null }, select: entrySelect });
      if (!current) throw new NotFoundException();
      if (current.version !== version) throw new ConflictException('The entry changed. Reload and try again.');
      const data = change(current);
      if (!data) return current;
      const updated = await tx.medicalEntry.update({ where: { id, patientId, dependentId:null }, data: { ...data, version: { increment: 1 } }, select: entrySelect });
      await patientAudit(tx, userId, id, action);
      if (!current.archivedAt) {
        // A published snapshot needs new consent when one of its entries changes. Old snapshots lack source IDs.
        const revoked = await tx.emergencyProfile.updateMany({ where: { patientId, tokenHash: { not: null },
          OR: [{ sourceEntryIds: { has: id } }, { sourceEntryIds: { isEmpty: true } }] },
          data: { tokenHash: null, tokenEncrypted: null } });
        if (revoked.count) await patientAudit(tx, userId, patientId, 'medical.emergency.revoked');
      }
      return updated;
    });
  }

  private async quotaFor(tx: Prisma.TransactionClient, userId: string, patientId: string) {
    const { start, end, dateKey } = cairoDayWindow();
    const [entitlement, user, usedToday] = await Promise.all([
      resolveEffectiveAiEntitlement(tx, userId),
      tx.user.findUnique({ where: { id: userId }, select: { dailyDocumentLimit: true } }),
      tx.document.count({
        where: {
          patientId,
          createdAt: { gte: start, lt: end },
          status: { not: 'FAILED' },
          requestedProvider: { not: 'manual' },
        },
      }),
    ]);

    if (entitlement.effectiveTier === 'NORMAL') {
      return {
        tier: entitlement.effectiveTier,
        storedTier: entitlement.storedTier,
        aiEligible: false,
        unlimited: false,
        dailyLimit: 0,
        usedToday: 0,
        remainingToday: 0,
        dateKey,
      };
    }
    if (entitlement.effectiveTier === 'DIAMOND') {
      return {
        tier: entitlement.effectiveTier,
        storedTier: entitlement.storedTier,
        aiEligible: true,
        unlimited: true,
        dailyLimit: null as number | null,
        usedToday,
        remainingToday: null as number | null,
        dateKey,
      };
    }
    const dailyLimit = user?.dailyDocumentLimit ?? entitlement.goldDailyDocumentLimit;
    return {
      tier: entitlement.effectiveTier,
      storedTier: entitlement.storedTier,
      aiEligible: true,
      unlimited: false,
      dailyLimit,
      usedToday,
      remainingToday: Math.max(0, dailyLimit - usedToday),
      dateKey,
    };
  }

  documentQuota(userId: string) {
    return this.scoped(userId, (tx, patientId) => this.quotaFor(tx, userId, patientId));
  }

  listDocuments(userId: string, filters: {providerId?:string;dependentId?:string;limit?:number} = {}) {
    return this.scoped(userId, async(tx, patientId) => {
      if(filters.dependentId && !await tx.familyDependent.findFirst({where:{id:filters.dependentId,patientId},select:{id:true}}))throw new ForbiddenException('DEPENDENT_NOT_OWNED');
      return tx.document.findMany({ where: { patientId,providerId:filters.providerId,dependentId:filters.dependentId }, select: docSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: filters.limit??50 });
    });
  }

  async upload(
    userId: string,
    kind: DocumentKind,
    bytes: unknown,
    contentType: string,
    selection: OcrSelection,
    dependentId?: string | null,
    tierMeta?: { resolvedModelId?: string | null; aiTier?: MembershipTier | null },
  ) {
    const targetDependentId = dependentId?.toLowerCase() ?? null;
    const isAiRequest = selection.provider !== 'manual';
    const { bytes: normalized, mimeType, ext } = await safeDocument(bytes, contentType);
    const digest = sha256(normalized);
    const precheck = await this.scoped(userId, async (tx, patientId) => {
      if (targetDependentId && !await tx.familyDependent.findFirst({ where: { id: targetDependentId, patientId }, select: { id: true } })) throw new NotFoundException();
      const existing = await tx.document.findUnique({
        where: { patientId_kind_sha256: { patientId, kind, sha256: digest } },
        select: { ...docSelect, dependentId: true },
      });
      if (isAiRequest) {
        const entitlement = await resolveEffectiveAiEntitlement(tx, userId);
        assertAiTierEligible(entitlement);
        if (!existing || existing.status === 'FAILED') {
          const quota = await this.quotaFor(tx, userId, patientId);
          if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
            throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'document');
          }
        }
      }
      if (existing && (existing.dependentId ?? null) !== targetDependentId) throw new ConflictException('This image is already registered for a different patient profile');
      return { objectKey: `${patientId}/${kind}/${digest}.${ext}`, existing };
    });
    if (precheck.existing) {
      if (precheck.existing.status === 'FAILED' || precheck.existing.status === 'REJECTED') {
        await this.storage.save(precheck.objectKey, normalized);
        return this.scoped(userId, async (tx, patientId) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${patientId}))`;
          if (isAiRequest) {
            const entitlement = await resolveEffectiveAiEntitlement(tx, userId);
            assertAiTierEligible(entitlement);
            if (precheck.existing!.status === 'FAILED') {
              const quota = await this.quotaFor(tx, userId, patientId);
              if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
                throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'document');
              }
            }
          }
          const reset = await tx.document.update({
            where: { id: precheck.existing!.id },
            data: {
              status: 'QUEUED',
              failureReason: null,
              mimeType,
              attempts: 0,
              availableAt: new Date(),
              requestedProvider: selection.provider,
              resolvedModelId: tierMeta?.resolvedModelId ?? null,
              aiTier: tierMeta?.aiTier ?? null,
              externalConsentAt: selection.externalConsentAt,
              version: { increment: 1 },
            },
            select: docSelect,
          });
          await patientAudit(tx, userId, reset.id, 'medical.document.created');
          return reset;
        });
      }
      if (selection.explicit && (precheck.existing.requestedProvider ?? 'manual') !== selection.provider) {
        throw new ConflictException('This image is already registered with a different processing provider');
      }
      const { dependentId: _dependentId, ...document } = precheck.existing;
      return document;
    }
    await this.storage.save(precheck.objectKey, normalized);
    return this.scoped(userId, async (tx, patientId) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${patientId}))`;
      if (targetDependentId) {
        const owned = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "FamilyDependent" WHERE id=${targetDependentId}::uuid AND "patientId"=${patientId}::uuid FOR KEY SHARE`;
        if (!owned.length) throw new NotFoundException();
      }
      const existing = await tx.document.findUnique({
        where: { patientId_kind_sha256: { patientId, kind, sha256: digest } },
        select: { ...docSelect, dependentId: true },
      });
      if (!existing && isAiRequest) {
        const entitlement = await resolveEffectiveAiEntitlement(tx, userId);
        assertAiTierEligible(entitlement);
        const quota = await this.quotaFor(tx, userId, patientId);
        if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
          throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'document');
        }
      }
      const resolvedModelId = tierMeta?.resolvedModelId ?? null;
      const aiTier = tierMeta?.aiTier ?? null;
      const inserted = await tx.$executeRaw`INSERT INTO "Document"
        (id, "patientId", "dependentId", kind, "mimeType", "objectKey", sha256, "requestedProvider", "resolvedModelId", "aiTier", "externalConsentAt")
        VALUES (${randomUUID()}::uuid, ${patientId}::uuid, ${targetDependentId}::uuid, ${kind}::"DocumentKind", ${mimeType}, ${precheck.objectKey}, ${digest},
          ${selection.provider}::"OcrProvider", ${resolvedModelId}::uuid, ${aiTier}::"MembershipTier", ${selection.externalConsentAt}) ON CONFLICT DO NOTHING`;
      const doc = await tx.document.findUniqueOrThrow({ where: { patientId_kind_sha256: { patientId, kind, sha256: digest } }, select: { ...docSelect, dependentId: true } });
      if (doc.dependentId !== targetDependentId) throw new ConflictException('This image is already registered for a different patient profile');
      if (!inserted && selection.explicit && (doc.requestedProvider ?? 'manual') !== selection.provider) {
        throw new ConflictException('This image is already registered with a different processing provider');
      }
      if (inserted) await patientAudit(tx, userId, doc.id, 'medical.document.created');
      const { dependentId: _dependentId, ...document } = doc;
      return document;
    });
  }

  async image(userId: string, id: string) {
    const file = await this.scoped(userId, async (tx, patientId) => {
      const document = await tx.document.findFirst({ where: { id, patientId }, select: { objectKey: true, sha256: true, mimeType: true } });
      if (!document) throw new NotFoundException();
      await patientAudit(tx, userId, id, 'medical.document.read');
      return document;
    });
    const bytes = await this.storage.read(file.objectKey, file.sha256);
    return { bytes, mimeType: file.mimeType || (file.objectKey.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg') };
  }

  review(
    userId: string,
    id: string,
    version: number,
    rows: EntryInput[] | null,
    detectedType?: 'PRESCRIPTION' | 'LAB_REPORT' | 'DISCHARGE_SUMMARY' | 'IMAGING_REPORT' | 'OTHER',
  ) {
    return this.scoped(userId, async (tx, patientId) => {
      const doc = await tx.document.findFirst({ where: { id, patientId }, select: {...docSelect,dependentId:true} });
      if (!doc) throw new NotFoundException();
      if (rows && doc.status === 'NEEDS_TYPE_CONFIRMATION') {
        throw new ConflictException('Document type must be confirmed before approval');
      }
      const effectiveType = detectedType ?? doc.kind;
      const kind: EntryKind =
        effectiveType === 'PRESCRIPTION'
          ? 'MEDICATION'
          : effectiveType === 'LAB_REPORT'
            ? 'LAB_RESULT'
            : 'CONDITION';
      if (rows?.some((row) => row.kind !== kind)) throw new BadRequestException('Entry kind must match the document');
      const target = rows ? 'APPROVED' : 'REJECTED';
      const existingDraft = doc.draft && typeof doc.draft === 'object' && !Array.isArray(doc.draft)
        ? (doc.draft as Record<string, unknown>)
        : {};
      const nextDraft = detectedType
        ? { ...existingDraft, detectedType, schemaVersion: String(existingDraft.schemaVersion || '2.0') }
        : undefined;
      const updated = await tx.document.updateMany({ where: { id, patientId, status: { in: ['REVIEW', 'FAILED'] }, version }, data: {
        status: target,
        version: { increment: 1 },
        ...(nextDraft ? { draft: nextDraft as Prisma.InputJsonValue } : {}),
      } });
      if (!updated.count) {
        throw new ConflictException('Review no longer matches the current document');
      }
      if (rows) await tx.medicalEntry.createMany({ data: rows.map((row) => ({
        patientId, dependentId:doc.dependentId??null, reviewedBy: userId, documentId: id, kind, title: row.title, details: validatedDetails(row.details),
        occurredOn: dateOrNull(row.occurredOn),
      })) });
      await patientAudit(tx, userId, id, rows ? 'medical.document.approved' : 'medical.document.rejected');
      return tx.document.findUniqueOrThrow({ where: { id }, select: docSelect });
    });
  }

  reprocessDocument(
    userId: string,
    id: string,
    selection: OcrSelection,
    tierMeta?: { resolvedModelId?: string | null; aiTier?: MembershipTier | null },
  ) {
    return this.scoped(userId, async (tx, patientId) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${patientId}))`;
      const doc = await tx.document.findFirst({ where: { id, patientId }, select: docSelect });
      if (!doc) throw new NotFoundException();
      if (doc.status === 'PROCESSING') {
        throw new ConflictException('Document is currently being processed. Please try again in a few seconds.');
      }
      if (doc.status === 'APPROVED') {
        throw new ConflictException('Approved documents cannot be reprocessed. Edit entries in your timeline or request a Call Center or Doctor review.');
      }
      const isManual = selection.provider === 'manual';
      if (!isManual) {
        const entitlement = await resolveEffectiveAiEntitlement(tx, userId);
        assertAiTierEligible(entitlement);
        // Only check quota if this document is not already counted in today's non-failed AI quota
        const { start, end } = cairoDayWindow();
        const alreadyCountedToday =
          doc.createdAt >= start &&
          doc.createdAt < end &&
          doc.status !== 'FAILED' &&
          doc.requestedProvider !== 'manual';
        if (!alreadyCountedToday) {
          const quota = await this.quotaFor(tx, userId, patientId);
          if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
            throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'document');
          }
        }
      }
      const existingDraft =
        doc.draft && typeof doc.draft === 'object'
          ? doc.draft
          : { rows: [], notes: ['MANUAL_REVIEW_REQUIRED'] };
      const updated = await tx.document.updateMany({
        where: {
          id,
          patientId,
          version: doc.version,
          status: { in: ['QUEUED', 'REVIEW', 'NEEDS_TYPE_CONFIRMATION', 'FAILED', 'REJECTED'] },
        },
        data: isManual
          ? {
              status: 'REVIEW',
              failureReason: null,
              forcedDocumentType: null,
              requestedProvider: 'manual',
              resolvedModelId: null,
              externalConsentAt: null,
              provider: 'manual',
              attempts: 0,
              availableAt: new Date(),
              draft: existingDraft as Prisma.InputJsonValue,
              version: { increment: 1 },
            }
          : {
              status: 'QUEUED',
              failureReason: null,
              requestedProvider: selection.provider,
              resolvedModelId: tierMeta?.resolvedModelId ?? null,
              aiTier: tierMeta?.aiTier ?? null,
              externalConsentAt: selection.externalConsentAt,
              provider: null,
              attempts: 0,
              availableAt: new Date(),
              draft: Prisma.JsonNull,
              forcedDocumentType: null,
              version: { increment: 1 },
            },
      });
      if (!updated.count) {
        throw new ConflictException('Document status changed. Reload and try again.');
      }
      await patientAudit(tx, userId, id, 'medical.document.reprocessed');
      return tx.document.findUniqueOrThrow({ where: { id }, select: docSelect });
    });
  }

  confirmDocumentType(
    userId: string,
    id: string,
    version: number,
    confirmedType: 'PRESCRIPTION' | 'LAB_REPORT' | 'DISCHARGE_SUMMARY' | 'IMAGING_REPORT' | 'OTHER',
    reprocess = false,
  ) {
    return this.scoped(userId, async (tx, patientId) => {
      const doc = await tx.document.findFirst({ where: { id, patientId }, select: docSelect });
      if (!doc) throw new NotFoundException();
      if (doc.status === 'APPROVED') {
        throw new ConflictException('Approved documents cannot change type');
      }
      const existingDraft = doc.draft && typeof doc.draft === 'object' && !Array.isArray(doc.draft)
        ? (doc.draft as Record<string, unknown>)
        : {};
      const nextKind = confirmedType === 'PRESCRIPTION' || confirmedType === 'LAB_REPORT' ? confirmedType : doc.kind;
      const updated = await tx.document.updateMany({
        where: {
          id,
          patientId,
          version,
          status: { in: ['NEEDS_TYPE_CONFIRMATION', 'REVIEW', 'FAILED'] },
        },
        data: reprocess
          ? {
              kind: nextKind,
              status: 'QUEUED',
              attempts: 0,
              availableAt: new Date(),
              forcedDocumentType: confirmedType,
              draft: { requestedType: confirmedType, previousDetectedType: existingDraft.detectedType ?? null } as Prisma.InputJsonValue,
              version: { increment: 1 },
            }
          : {
              kind: nextKind,
              status: 'REVIEW',
              forcedDocumentType: null,
              draft: { ...existingDraft, detectedType: confirmedType, typeConfirmed: true } as Prisma.InputJsonValue,
              version: { increment: 1 },
            },
      });
      if (!updated.count) {
        throw new ConflictException('Document version has changed');
      }
      await patientAudit(tx, userId, id, reprocess ? 'medical.document.reprocessed' : 'medical.document.type_confirmed');
      return tx.document.findUniqueOrThrow({ where: { id }, select: docSelect });
    });
  }

  async deleteDocument(userId: string, id: string) {
    const removed = await this.scoped(userId, async (tx, patientId) => {
      const doc = await tx.document.findFirst({
        where: { id, patientId },
        select: { id: true, objectKey: true, sha256: true, kind: true },
      });
      if (!doc) throw new NotFoundException();
      const shares = await tx.documentShare.findMany({
        where: { senderUserId: userId, sha256: doc.sha256, kind: doc.kind },
        select: { id: true, objectKey: true },
      });
      const shareKeys = shares.map((s) => s.objectKey).filter(Boolean);
      if (shares.length > 0) {
        await tx.documentShare.deleteMany({ where: { id: { in: shares.map((s) => s.id) } } });
      }
      await tx.prescriptionReviewRequest.deleteMany({ where: { patientId, documentId: id } });
      await tx.aiQuestion.deleteMany({ where: { patientId, documentId: id } });
      await tx.medicalEntry.deleteMany({ where: { patientId, documentId: id } });
      await tx.document.delete({ where: { id } });
      await patientAudit(tx, userId, id, 'medical.document.deleted');
      return { id: doc.id, objectKey: doc.objectKey, shareKeys };
    });
    const keysToRemove = [...new Set([removed.objectKey, ...removed.shareKeys])];
    await Promise.all(keysToRemove.map((key) => this.storage.remove(key)));
    return { deleted: true, id: removed.id };
  }

  async searchUsersByName(currentUserId: string, query: string) {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    const exactEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isExactEmail = exactEmailPattern.test(trimmed);
    const literal = trimmed.replace(/[\\%_]/g, '\\$&');
    const search = { contains: literal, mode: 'insensitive' as const };

    const myMemberships = await this.db.membership.findMany({
      where: { userId: currentUserId, endedAt: null, company: { status: 'ACTIVE' } },
      select: { companyId: true },
      take: 50,
    });
    const companyIds = myMemberships.map((m) => m.companyId);

    const orClauses: Prisma.UserWhereInput[] = [];
    if (isExactEmail) {
      orClauses.push({ email: { equals: trimmed, mode: 'insensitive' as const } });
    }
    if (companyIds.length > 0) {
      orClauses.push({
        AND: [
          {
            memberships: {
              some: {
                companyId: { in: companyIds },
                endedAt: null,
                company: { status: 'ACTIVE' },
              },
            },
          },
          { OR: [{ displayName: search }, { email: search }] },
        ],
      });
    }
    if (!orClauses.length) return [];

    const rows = await this.db.user.findMany({
      where: {
        id: { not: currentUserId },
        disabledAt: null,
        OR: orClauses,
      },
      select: {
        id: true,
        displayName: true,
        email: true,
        memberships: {
          where: { role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' } },
          select: { company: { select: { name: true } } },
          take: 1,
        },
      },
      orderBy: [{ displayName: 'asc' }, { email: 'asc' }],
      take: 10,
    });
    return rows.map((u) => ({
      id: u.id,
      displayName: u.displayName || maskEmail(u.email),
      emailHint: maskEmail(u.email),
      isDoctor: u.memberships.length > 0,
      hospitalName: u.memberships[0]?.company.name ?? null,
    }));
  }

  async shareDocument(userId: string, documentId: string, recipientUserId: string, note?: string) {
    if (recipientUserId === userId) throw new BadRequestException('Cannot send a document to yourself');
    const source = await this.scoped(userId, async (tx, patientId) => {
      const doc = await tx.document.findFirst({
        where: { id: documentId, patientId },
        select: { id: true, kind: true, mimeType: true, objectKey: true, sha256: true, draft: true },
      });
      if (!doc) throw new NotFoundException('Document not found');
      return doc;
    });
    const [sender, recipient] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId }, select: { displayName: true, email: true } }),
      this.db.user.findUnique({
        where: { id: recipientUserId },
        select: { id: true, disabledAt: true, displayName: true, email: true },
      }),
    ]);
    if (!recipient || recipient.disabledAt) throw new NotFoundException('Recipient user not found');

    const bytes = await this.storage.read(source.objectKey, source.sha256);
    const shareId = randomUUID();
    const ext = source.mimeType === 'application/pdf' || source.objectKey.endsWith('.pdf') ? 'pdf' : 'jpg';
    const copyKey = `${shareId}/${source.kind}/${source.sha256}.${ext}`;
    await this.storage.save(copyKey, bytes);

    const title = source.kind === 'PRESCRIPTION' ? 'روشتة مشارَكة' : 'تقرير تحليل مشارَك';
    return this.db.$transaction(async (tx) => {
      const share = await tx.documentShare.create({
        data: {
          id: shareId,
          senderUserId: userId,
          recipientUserId: recipient.id,
          kind: source.kind,
          mimeType: source.mimeType || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg'),
          title,
          objectKey: copyKey,
          sha256: source.sha256,
          draft: source.draft ?? undefined,
          note: note?.trim() || null,
        },
        select: {
          id: true, kind: true, mimeType: true, title: true, note: true, createdAt: true, acceptedAt: true,
          recipient: { select: { id: true, displayName: true, email: true } },
        },
      });
      await patientAudit(tx, userId, share.id, 'medical.document.shared');
      await createUserNotification(
        tx,
        recipient.id,
        'SHARED_DOCUMENT',
        `مستند مشترك جديد (${title})`,
        `أرسل لك ${sender?.displayName || maskEmail(sender?.email ?? '')} مستندًا${note?.trim() ? `: ${note.trim()}` : '.'}`,
      );
      return {
        id: share.id,
        kind: share.kind,
        mimeType: share.mimeType,
        title: share.title,
        note: share.note,
        createdAt: share.createdAt,
        acceptedAt: share.acceptedAt,
        recipientName: share.recipient.displayName || maskEmail(share.recipient.email),
        recipientHint: maskEmail(share.recipient.email),
      };
    });
  }

  async listSharedDocuments(userId: string) {
    const [received, sent] = await Promise.all([
      this.db.documentShare.findMany({
        where: { recipientUserId: userId },
        select: {
          id: true, kind: true, mimeType: true, title: true, note: true, createdAt: true, acceptedAt: true,
          sender: { select: { id: true, displayName: true, email: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 30,
      }),
      this.db.documentShare.findMany({
        where: { senderUserId: userId },
        select: {
          id: true, kind: true, mimeType: true, title: true, note: true, createdAt: true, acceptedAt: true,
          recipient: { select: { id: true, displayName: true, email: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 30,
      }),
    ]);
    return {
      received: received.map((r) => ({
        id: r.id, kind: r.kind, mimeType: r.mimeType, title: r.title, note: r.note, createdAt: r.createdAt, acceptedAt: r.acceptedAt,
        senderName: r.sender.displayName || maskEmail(r.sender.email),
        senderHint: maskEmail(r.sender.email),
      })),
      sent: sent.map((s) => ({
        id: s.id, kind: s.kind, mimeType: s.mimeType, title: s.title, note: s.note, createdAt: s.createdAt, acceptedAt: s.acceptedAt,
        recipientName: s.recipient.displayName || maskEmail(s.recipient.email),
        recipientHint: maskEmail(s.recipient.email),
      })),
    };
  }

  async sharedDocumentImage(userId: string, shareId: string) {
    const share = await this.db.documentShare.findUnique({
      where: { id: shareId },
      select: { senderUserId: true, recipientUserId: true, objectKey: true, sha256: true, mimeType: true },
    });
    if (!share || (share.senderUserId !== userId && share.recipientUserId !== userId)) {
      throw new NotFoundException();
    }
    const bytes = await this.storage.read(share.objectKey, share.sha256);
    return { bytes, mimeType: share.mimeType || (share.objectKey.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg') };
  }

  async acceptSharedDocument(userId: string, shareId: string) {
    const share = await this.db.documentShare.findUnique({
      where: { id: shareId },
      select: {
        id: true, recipientUserId: true, kind: true, mimeType: true, objectKey: true, sha256: true, draft: true, note: true,
        sender: { select: { displayName: true, email: true } },
      },
    });
    if (!share || share.recipientUserId !== userId) throw new NotFoundException();
    const bytes = await this.storage.read(share.objectKey, share.sha256);
    const senderLabel = `مشارَك من ${share.sender.displayName || maskEmail(share.sender.email)}`;

    const profile = await this.db.patientProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!profile) throw new NotFoundException();
    const ext = share.mimeType === 'application/pdf' || share.objectKey.endsWith('.pdf') ? 'pdf' : 'jpg';
    const destKey = `${profile.id}/${share.kind}/${share.sha256}.${ext}`;
    await this.storage.save(destKey, bytes);

    return this.scoped(userId, async (tx, patientId) => {
      const existing = await tx.document.findUnique({
        where: { patientId_kind_sha256: { patientId, kind: share.kind, sha256: share.sha256 } },
        select: { ...docSelect, dependentId: true },
      });
      if (existing?.dependentId) throw new ConflictException('This image is already registered for a different patient profile');
      const doc = existing ?? await tx.document.create({
        data: {
          patientId,
          kind: share.kind,
          mimeType: share.mimeType || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg'),
          status: 'REVIEW',
          objectKey: destKey,
          sha256: share.sha256,
          requestedProvider: 'manual',
          provider: senderLabel,
          draft: share.draft ?? { rows: [], notes: ['SHARED_DOCUMENT', ...(share.note ? [share.note] : [])] },
        },
        select: { ...docSelect, dependentId: true },
      });
      await tx.documentShare.update({ where: { id: share.id }, data: { acceptedAt: new Date() } });
      await patientAudit(tx, userId, doc.id, 'medical.document.shared_accepted');
      const { dependentId: _dependentId, ...document } = doc;
      return document;
    });
  }

  async deleteSharedDocument(userId: string, shareId: string) {
    const share = await this.db.documentShare.findUnique({
      where: { id: shareId },
      select: { id: true, senderUserId: true, recipientUserId: true, objectKey: true },
    });
    if (!share || (share.senderUserId !== userId && share.recipientUserId !== userId)) {
      throw new NotFoundException();
    }
    await this.db.documentShare.delete({ where: { id: share.id } });
    await this.storage.remove(share.objectKey);
    return { deleted: true, id: share.id };
  }

  private static readonly PERSONAL_DAILY_CAP = 100;

  private static defaultModelIdFor(provider: 'gemini' | 'openai' | 'claude') {
    if (provider === 'openai') return 'gpt-4o-mini';
    if (provider === 'claude') return 'claude-sonnet-4-5';
    return 'gemini-3.5-flash';
  }

  private serializeUserAiConfig(row: {
    selectedModelId: string | null;
    personalProvider: OcrProvider | null;
    personalModelId: string | null;
    apiKeyEncrypted: string | null;
    usePersonalKey: boolean;
    updatedAt: Date;
  } | null) {
    return {
      selectedModelId: row?.selectedModelId ?? null,
      personalProvider: row?.personalProvider ?? null,
      personalModelId: row?.personalModelId ?? null,
      hasPersonalKey: Boolean(row?.apiKeyEncrypted),
      usePersonalKey: Boolean(row?.usePersonalKey && row?.apiKeyEncrypted && row?.personalProvider),
      updatedAt: row?.updatedAt ?? null,
    };
  }

  private async questionQuotaFor(tx: Prisma.TransactionClient, userId: string, patientId: string) {
    const { start, end, dateKey } = cairoDayWindow();
    const [entitlement, user, usedToday, personalUsedToday] = await Promise.all([
      resolveEffectiveAiEntitlement(tx, userId),
      tx.user.findUnique({ where: { id: userId }, select: { dailyQuestionLimit: true } }),
      tx.aiQuestion.count({ where: { patientId, usedPersonalKey: false, createdAt: { gte: start, lt: end } } }),
      tx.aiQuestion.count({ where: { patientId, usedPersonalKey: true, createdAt: { gte: start, lt: end } } }),
    ]);

    if (entitlement.effectiveTier === 'NORMAL') {
      return {
        tier: entitlement.effectiveTier,
        aiEligible: false,
        unlimited: false,
        dailyLimit: 0,
        usedToday: 0,
        remainingToday: 0,
        personalUsedToday: 0,
        personalDailyCap: 0,
        dateKey,
      };
    }
    if (entitlement.effectiveTier === 'DIAMOND') {
      return {
        tier: entitlement.effectiveTier,
        aiEligible: true,
        unlimited: true,
        dailyLimit: null as number | null,
        usedToday,
        remainingToday: null as number | null,
        personalUsedToday,
        personalDailyCap: PatientData.PERSONAL_DAILY_CAP,
        dateKey,
      };
    }
    const dailyLimit = user?.dailyQuestionLimit ?? entitlement.goldDailyQuestionLimit;
    return {
      tier: entitlement.effectiveTier,
      aiEligible: true,
      unlimited: false,
      dailyLimit,
      usedToday,
      remainingToday: Math.max(0, dailyLimit - usedToday),
      personalUsedToday,
      personalDailyCap: PatientData.PERSONAL_DAILY_CAP,
      dateKey,
    };
  }

  getAiConfig(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const row = await tx.userAiConfig.findUnique({ where: { patientId } });
      return this.serializeUserAiConfig(row);
    });
  }

  saveAiConfig(
    userId: string,
    input: {
      selectedModelId?: string | null;
      personalProvider?: 'gemini' | 'openai' | 'claude' | null;
      personalModelId?: string | null;
      apiKey?: string | null;
      clearApiKey?: boolean;
      usePersonalKey?: boolean;
    },
  ) {
    return this.scoped(userId, async (tx, patientId) => {
      const existing = await tx.userAiConfig.findUnique({ where: { patientId } });
      if (input.selectedModelId) {
        const found = await tx.aiModel.findFirst({
          where: { id: input.selectedModelId, target: 'SERVER_OCR', enabled: true },
          select: { id: true },
        });
        if (!found) throw new BadRequestException('Selected platform model is unavailable');
      }

      const nextProvider = input.personalProvider !== undefined ? input.personalProvider : (existing?.personalProvider ?? null);
      const nextModelId = input.personalModelId !== undefined
        ? (input.personalModelId || (nextProvider && (nextProvider === 'gemini' || nextProvider === 'openai' || nextProvider === 'claude')
          ? PatientData.defaultModelIdFor(nextProvider) : null))
        : (existing?.personalModelId ?? (nextProvider && (nextProvider === 'gemini' || nextProvider === 'openai' || nextProvider === 'claude')
          ? PatientData.defaultModelIdFor(nextProvider) : null));
      const nextKeyEncrypted = input.clearApiKey
        ? null
        : input.apiKey
          ? encryptModelApiKey(input.apiKey)
          : (existing?.apiKeyEncrypted ?? null);
      const nextSelectedModelId = input.selectedModelId !== undefined ? input.selectedModelId : (existing?.selectedModelId ?? null);
      const requestedUsePersonal = input.clearApiKey
        ? false
        : input.usePersonalKey !== undefined
          ? input.usePersonalKey
          : (existing?.usePersonalKey ?? false);
      if (requestedUsePersonal && (!nextProvider || !nextKeyEncrypted)) {
        throw new BadRequestException('Choose a provider and save your API key before enabling personal model mode');
      }

      const saved = await tx.userAiConfig.upsert({
        where: { patientId },
        create: {
          patientId,
          selectedModelId: nextSelectedModelId,
          personalProvider: nextProvider,
          personalModelId: nextModelId,
          apiKeyEncrypted: nextKeyEncrypted,
          usePersonalKey: requestedUsePersonal,
        },
        update: {
          selectedModelId: nextSelectedModelId,
          personalProvider: nextProvider,
          personalModelId: nextModelId,
          apiKeyEncrypted: nextKeyEncrypted,
          usePersonalKey: requestedUsePersonal,
        },
      });
      return this.serializeUserAiConfig(saved);
    });
  }

  private envKeyFor(provider: string | null) {
    if (provider === 'openai') return process.env.OPENAI_API_KEY?.trim() || null;
    if (provider === 'claude') return process.env.ANTHROPIC_API_KEY?.trim() || null;
    if (provider === 'gemini') return process.env.GEMINI_API_KEY?.trim() || null;
    return null;
  }

  private async usableQaModels(tx: Prisma.TransactionClient) {
    const rows = await tx.aiModel?.findMany?.({
      where: { target: 'SERVER_OCR', enabled: true, provider: { in: ['openai', 'claude', 'gemini'] } },
      select: { id: true, name: true, provider: true, modelId: true, apiKeyEncrypted: true, isDefault: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    }) ?? [];
    return rows.filter((r) => Boolean(r.apiKeyEncrypted || this.envKeyFor(r.provider)));
  }

  listAiQuestions(userId: string) {
    return this.scoped(userId, async (tx, patientId) => {
      const [items, quota, models, configRow] = await Promise.all([
        tx.aiQuestion.findMany({
          where: { patientId },
          select: { id: true, documentId: true, question: true, answer: true, model: true, usedPersonalKey: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 25,
        }),
        this.questionQuotaFor(tx, userId, patientId),
        this.usableQaModels(tx),
        tx.userAiConfig.findUnique({ where: { patientId } }),
      ]);
      const availableModels = models.map((m) => ({
        id: m.id, name: m.name, provider: m.provider, modelId: m.modelId, isDefault: m.isDefault,
      }));
      return { items, quota, availableModels, savedConfig: this.serializeUserAiConfig(configRow) };
    });
  }

  async askAiAboutReports(userId: string, question: string, documentId?: string, aiModelId?: string, usePersonalKey?: boolean, dependentId?:string) {
    const prepared = await this.scoped(userId, async (tx, patientId) => {
      const [entitlement, quota, configRow] = await Promise.all([
        resolveEffectiveAiEntitlement(tx, userId),
        this.questionQuotaFor(tx, userId, patientId),
        tx.userAiConfig.findUnique({ where: { patientId } }),
      ]);
      assertAiTierEligible(entitlement);
      const isOperator = entitlement.platformRole === 'OPERATOR';
      const usingPersonal = isOperator && (usePersonalKey === true ||
        (usePersonalKey === undefined && Boolean(configRow?.usePersonalKey && configRow?.apiKeyEncrypted && configRow?.personalProvider)));

      if (usingPersonal) {
        if (!configRow?.apiKeyEncrypted || !configRow?.personalProvider ||
            !['gemini', 'openai', 'claude'].includes(configRow.personalProvider)) {
          throw new BadRequestException('Save your personal model and API key first');
        }
        if (quota.personalUsedToday >= quota.personalDailyCap) {
          throw new HttpException('Daily personal AI question limit reached', HttpStatus.TOO_MANY_REQUESTS);
        }
      } else if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
        throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'ai_question');
      }

      if (dependentId && !await tx.familyDependent.findFirst({where:{id:dependentId,patientId},select:{id:true}})) throw new NotFoundException();
      // A selected document explicitly selects its subject. Without it, default to the holder.
      const docs = await tx.document.findMany({
        where: { patientId, ...(documentId ? { id: documentId, ...(dependentId ? {dependentId} : {}) } : {dependentId:dependentId??null}) },
        select: { id: true, kind: true, status: true, draft: true, createdAt: true, dependentId:true },
        orderBy: [{ createdAt: 'desc' }],
        take: 15,
      });
      if (documentId && !docs.length) throw new NotFoundException('Document not found');
      if (!docs.length) throw new BadRequestException('Upload at least one report before asking questions');

      const entries = await tx.medicalEntry.findMany({
        where: { patientId, dependentId:documentId?(docs[0].dependentId??null):(dependentId??null), archivedAt: null, ...(documentId ? { documentId } : {}) },
        select: { kind: true, title: true, details: true, occurredOn: true },
        orderBy: [{ createdAt: 'desc' }],
        take: 40,
      });
      const hasContent = docs.some((d) => d.draft !== null) || entries.length > 0;
      if (!hasContent) {
        throw new BadRequestException('Wait until your report finishes processing or add medical entries before asking AI');
      }

      if (usingPersonal && configRow?.apiKeyEncrypted && configRow?.personalProvider) {
        const provider = configRow.personalProvider as 'gemini' | 'openai' | 'claude';
        const modelId = configRow.personalModelId || PatientData.defaultModelIdFor(provider);
        const apiKey = decryptModelApiKey(configRow.apiKeyEncrypted);
        return { docs, entries, provider, modelId, apiKey, usedPersonalKey: true };
      }

      const tierModel = await resolveTierServerModel(
        tx,
        entitlement.effectiveTier,
        entitlement,
        isOperator ? (aiModelId || configRow?.selectedModelId || null) : null,
      );
      if (isOperator && aiModelId && tierModel?.id && configRow?.selectedModelId !== tierModel.id) {
        await tx.userAiConfig.upsert({
          where: { patientId },
          create: { patientId, selectedModelId: tierModel.id },
          update: { selectedModelId: tierModel.id },
        });
      }
      const provider = tierModel?.provider ?? null;
      const modelId = tierModel?.modelId || process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-3.5-flash';
      const apiKey = tierModel?.apiKeyEncrypted ? decryptModelApiKey(tierModel.apiKeyEncrypted) : this.envKeyFor(provider);
      if (!provider || !apiKey || provider === 'local' || provider === 'manual' || provider === 'mock') {
        throw new ServiceUnavailableException('No AI model with an API key is configured on the server');
      }
      return { docs, entries, provider, modelId, apiKey, usedPersonalKey: false };
    });

    const contextLines: string[] = [
      'Uploaded Documents:',
      ...prepared.docs.map((d) =>
        `- [${d.kind}] (${d.status}, ${d.createdAt.toISOString().slice(0, 10)}): ${d.draft ? JSON.stringify(d.draft) : 'No extracted text yet'}`,
      ),
    ];
    if (prepared.entries.length) {
      contextLines.push('', 'Saved Medical Entries:');
      for (const e of prepared.entries) {
        contextLines.push(`- [${e.kind}] ${e.title}: ${JSON.stringify(e.details)}`);
      }
    }

    const contextText = contextLines.join('\n').slice(0, 14000);
    let answer: string;
    try {
      if (prepared.provider === 'openai') answer = await openAiReportQa(prepared.modelId, prepared.apiKey, question, contextText);
      else if (prepared.provider === 'claude') answer = await claudeReportQa(prepared.modelId, prepared.apiKey, question, contextText);
      else answer = await geminiReportQa(prepared.modelId, prepared.apiKey, question, contextText);
    } catch {
      throw new ServiceUnavailableException('AI model could not answer right now. Please try again.');
    }

    return this.scoped(userId, async (tx, patientId) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${patientId}))`;
      const quota = await this.questionQuotaFor(tx, userId, patientId);
      if (prepared.usedPersonalKey) {
        if (quota.personalUsedToday >= quota.personalDailyCap) {
          throw new HttpException('Daily personal AI question limit reached', HttpStatus.TOO_MANY_REQUESTS);
        }
      } else if (!quota.unlimited && quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
        throwGoldDailyQuotaExceeded(quota.dailyLimit, quota.usedToday, 'ai_question');
      }
      const modelLabel = `${prepared.usedPersonalKey ? 'personal:' : ''}${prepared.provider}:${prepared.modelId}`;
      const item = await tx.aiQuestion.create({
        data: {
          patientId,
          documentId: documentId ?? null,
          question,
          answer,
          model: modelLabel,
          usedPersonalKey: prepared.usedPersonalKey,
        },
        select: { id: true, documentId: true, question: true, answer: true, model: true, usedPersonalKey: true, createdAt: true },
      });
      await patientAudit(tx, userId, item.id, 'medical.ai.question');
      const nextQuota = await this.questionQuotaFor(tx, userId, patientId);
      return { item, quota: nextQuota };
    });
  }
}
