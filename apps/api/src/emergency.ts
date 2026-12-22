import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Db, required } from './db.js';
import { lockEmergencyProfile, PatientData, patientAudit } from './patient-data.js';
import { sha256 } from './storage.js';

const anonymousActor = '00000000-0000-0000-0000-000000000000';

function key() {
  const value = process.env.EMERGENCY_KEY;
  if (!value || !/^[\da-f]{64}$/i.test(value)) throw new ServiceUnavailableException('Emergency sharing is not configured');
  return Buffer.from(value, 'hex');
}

function encode(token: string, patientId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(patientId));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

function decode(value: string, patientId: string) {
  const data = Buffer.from(value, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(patientId));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

function publicLink(token: string) {
  const url = new URL('/e', required('WEB_ORIGIN'));
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error('Emergency links require HTTPS');
  url.hash = token;
  return url.href;
}

@Injectable()
export class Emergency {
  constructor(private readonly db: Db, private readonly patients: PatientData) {}

  current(userId: string) {
    return this.patients.scoped(userId, async (tx, patientId) => {
      const [row, lastScan, openedCount] = await Promise.all([
        tx.emergencyProfile.findUnique({ where: { patientId } }),
        tx.auditEvent.findFirst({
          where: { resourceId: patientId, action: 'medical.emergency.scanned' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { createdAt: true },
        }),
        tx.auditEvent.count({
          where: { resourceId: patientId, action: 'medical.emergency.scanned' },
        }),
      ]);
      if (!row?.tokenEncrypted) {
        return { active: false, lastOpenedAt: lastScan?.createdAt ?? null, openedCount };
      }
      await patientAudit(tx, userId, patientId, 'medical.emergency.card.read');
      return {
        active: true,
        url: publicLink(decode(row.tokenEncrypted, patientId)),
        summary: row.summary,
        publishedAt: row.publishedAt,
        lastOpenedAt: lastScan?.createdAt ?? null,
        openedCount,
      };
    });
  }

  publish(
    userId: string,
    ids: string[],
    name: string | undefined,
    rotate: boolean,
    versions?: number[],
    extras?: { bloodType?: string; emergencyContact?: string; emergencyNotes?: string },
  ) {
    return this.patients.scoped(userId, async (tx, patientId) => {
      await lockEmergencyProfile(tx, patientId);
      const cleanName = name?.trim() || null;
      const cleanBloodType = extras?.bloodType?.trim() || null;
      const cleanContact = extras?.emergencyContact?.trim() || null;
      const cleanNotes = extras?.emergencyNotes?.trim() || null;
      const hasCardInfo = Boolean(cleanName || cleanBloodType || cleanContact || cleanNotes);

      let entries: Array<{
        id: string; version: number; kind: string; title: string; details: unknown;
        createdAt: Date; editedAt: Date | null; documentId: string | null;
      }> = [];

      if (ids.length > 0) {
        entries = await tx.medicalEntry.findMany({
          where: { patientId, dependentId:null, id: { in: ids }, archivedAt: null, kind: { in: ['ALLERGY', 'CONDITION', 'MEDICATION'] } },
          select: { id: true, version: true, kind: true, title: true, details: true, createdAt: true, editedAt: true, documentId: true },
        });
        if (!entries.length || entries.length !== ids.length) throw new BadRequestException('Select eligible entries from your timeline');
        if (versions && versions.length !== ids.length) throw new BadRequestException('Provide one version per selected entry');
        const expectedVersions = new Map(ids.map((id, index) => [id, versions?.[index] ?? 0]));
        if (entries.some((entry) => entry.version !== expectedVersions.get(entry.id))) {
          throw new ConflictException('The selected entries changed. Review them again before publishing.');
        }
      } else if (!hasCardInfo) {
        throw new BadRequestException('Select eligible entries or enter display name / emergency info');
      }

      const activeMembership = await tx.membership.findFirst({
        where: { userId, role: 'MEMBER', endedAt: null, company: { status: 'ACTIVE' } },
        select: { company: { select: { name: true, portalLabel: true } } },
      });
      const companyName = activeMembership?.company.portalLabel || activeMembership?.company.name || null;

      const [allergyTotal, conditionTotal, medTotal] = await Promise.all([
        tx.medicalEntry.count({ where: { patientId, dependentId:null, archivedAt: null, kind: 'ALLERGY' } }),
        tx.medicalEntry.count({ where: { patientId, dependentId:null, archivedAt: null, kind: 'CONDITION' } }),
        tx.medicalEntry.count({ where: { patientId, dependentId:null, archivedAt: null, kind: 'MEDICATION' } }),
      ]);
      const totalsByKind: Record<string, number> = {
        ALLERGY: allergyTotal,
        CONDITION: conditionTotal,
        MEDICATION: medTotal,
      };
      const sectionStates = Object.fromEntries(
        (['ALLERGY', 'CONDITION', 'MEDICATION'] as const).map((k) => {
          const sharedCount = entries.filter((e) => e.kind === k).length;
          if (sharedCount > 0) return [k, 'SHARED'];
          return [k, totalsByKind[k] > 0 ? 'WITHHELD' : 'NONE_RECORDED'];
        }),
      );

      const summary = {
        name: cleanName,
        ...(cleanBloodType ? { bloodType: cleanBloodType } : {}),
        ...(cleanContact ? { emergencyContact: cleanContact } : {}),
        ...(cleanNotes ? { emergencyNotes: cleanNotes } : {}),
        ...(companyName ? { companyName } : {}),
        sectionStates,
        entries: entries.map((entry) => {
          const details = entry.details as Record<string, unknown>;
          return {
            kind: entry.kind,
            title: entry.title,
            dose: entry.kind === 'MEDICATION' && typeof details.dose === 'string' ? details.dose : null,
            reviewedAt: (entry.editedAt ?? entry.createdAt).toISOString(),
            source: entry.documentId ? 'DOCUMENT_REVIEW' : 'SELF_REPORTED',
          };
        }),
      };
      const previous = await tx.emergencyProfile.findUnique({ where: { patientId } });
      const token = !rotate && previous?.tokenEncrypted ? decode(previous.tokenEncrypted, patientId) : randomBytes(32).toString('base64url');
      const url = publicLink(token);
      const publishedAt = new Date();
      const data = { summary, publishedAt, sourceEntryIds: ids, tokenHash: sha256(token), tokenEncrypted: encode(token, patientId) };
      await tx.emergencyProfile.upsert({ where: { patientId }, create: { patientId, ...data }, update: data });
      await patientAudit(tx, userId, patientId, rotate ? 'medical.emergency.rotated' : 'medical.emergency.published');
      return { active: true, url, summary, publishedAt };
    });
  }

  revoke(userId: string) {
    return this.patients.scoped(userId, async (tx, patientId) => {
      await lockEmergencyProfile(tx, patientId);
      await tx.emergencyProfile.updateMany({ where: { patientId }, data: { tokenHash: null, tokenEncrypted: null } });
      await patientAudit(tx, userId, patientId, 'medical.emergency.revoked');
      return { active: false };
    });
  }

  async lookup(token: string) {
    if (process.env.EMERGENCY_PUBLIC_ENABLED === 'false' ||
        (process.env.NODE_ENV === 'production' && process.env.EMERGENCY_PUBLIC_ENABLED !== 'true')) {
      throw new ServiceUnavailableException('Emergency card lookup is temporarily unavailable');
    }
    const [row] = await this.db.$queryRaw<{ patient_id: string; summary: unknown; published_at: Date }[]>`
      SELECT * FROM public.lookup_emergency(${sha256(token)})`;
    if (!row) throw new NotFoundException('Emergency card unavailable');
    await patientAudit(this.db, anonymousActor, row.patient_id, 'medical.emergency.scanned');
    return { summary: row.summary, publishedAt: row.published_at };
  }
}
