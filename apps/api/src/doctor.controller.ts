import { randomUUID } from 'node:crypto';
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers,
  NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  Equals, IsIn, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength,
} from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireActivated, type Identity } from './auth.js';
import { Db } from './db.js';
import type { Prisma, DocumentKind, EntryKind } from './generated/prisma/client.js';
import { availableOcrProviders, defaultOcrProvider, selectOcrProvider } from './ocr-policy.js';
import { validatedDetails, lockBookingPatient, maskEmail } from './patient-data.js';
import { PrivateImages, safeDocument, sha256 } from './storage.js';
import { createUserNotification } from './v2-helpers.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

class PatientSearchQuery {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) q!: string;
}

class DoctorUploadQuery {
  @IsOptional() @IsUUID('4') companyId?: string;
  @IsIn(['PRESCRIPTION', 'LAB_REPORT']) kind!: DocumentKind;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() @Equals('1') consent?: '1';
  @IsOptional() @Transform(trim) @IsString() @MaxLength(180) title?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
}

class DoctorEntryDto {
  @IsOptional() @IsUUID('4') companyId?: string;
  @IsIn(['ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT']) kind!: EntryKind;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsOptional() @IsObject() details?: unknown;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) occurredOn?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
}

function dateOrNull(value?: string) {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Invalid date');
  }
  return parsed;
}

@UseGuards(OidcGuard)
@Controller('doctor')
export class DoctorController {
  private readonly storage = new PrivateImages();

  constructor(private readonly db: Db, private readonly accounts: Accounts) {}

  private async doctorContext(identity: Identity, requestedCompanyId?: string) {
    const doctor = await this.accounts.current(identity);
    const memberships = await this.db.membership.findMany({
      where: { userId: doctor.id, role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' } },
      select: {
        id: true,
        companyId: true,
        company: { select: { id: true, name: true, type: true } },
      },
      orderBy: { joinedAt: 'desc' },
      take: 50,
    });
    if (!memberships.length) throw new ForbiddenException('Doctor access requires an active hospital or clinic doctor role');
    const selected = requestedCompanyId
      ? memberships.find((m) => m.companyId === requestedCompanyId)
      : memberships[0];
    if (!selected) throw new ForbiddenException('Not authorized as a doctor for this hospital');
    return { doctor, memberships, hospital: selected.company };
  }

  private async requirePatientRelationship(tx:Prisma.TransactionClient, patientId:string, patientUserId:string, doctorUserId:string, companyId:string) {
    await lockBookingPatient(tx,patientId);
    await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
    const [access]=await tx.$queryRaw<{allowed:boolean}[]>`SELECT public.medical_lock_doctor_patient_access(${doctorUserId}::uuid,${patientUserId}::uuid,${companyId}::uuid) AS allowed`;
    if(!access?.allowed) throw new ForbiddenException('Patient is not associated with this hospital');
  }

  private async enabledServerProviders() {
    const rows = await this.db.aiModel.findMany({
      where: { target: 'SERVER_OCR', enabled: true, provider: { not: null } },
      select: { provider: true, isDefault: true, apiKeyEncrypted: true, endpointUrl: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const eligible = rows.filter((row) => {
      if (row.provider === 'local') return Boolean(row.endpointUrl?.trim() || process.env.OLLAMA_OCR_URL?.trim());
      if (row.apiKeyEncrypted) return true;
      if (row.provider === 'openai') return Boolean(process.env.OPENAI_API_KEY?.trim());
      if (row.provider === 'claude') return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
      if (row.provider === 'gemini') return Boolean(process.env.GEMINI_API_KEY?.trim());
      return false;
    });
    const providers = availableOcrProviders(eligible.map((r) => r.provider!).filter(Boolean));
    const defaultProvider = defaultOcrProvider(providers, eligible.find((r) => r.isDefault)?.provider);
    return { providers, defaultProvider };
  }

  @Get('workspace')
  async workspace(@CurrentIdentity() identity: Identity) {
    const { doctor, memberships } = await this.doctorContext(identity);
    const [submissions, providerInfo] = await Promise.all([
      this.db.doctorSubmission.findMany({
        where: { doctorUserId: doctor.id },
        select: {
          id: true, kind: true, title: true, note: true, documentId: true, entryId: true, createdAt: true,
          company: { select: { id: true, name: true, type: true } },
          patient: { select: { id: true, displayName: true, email: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
      this.enabledServerProviders(),
    ]);
    return {
      memberships: memberships.map((m) => ({
        id: m.id,
        companyId: m.company.id,
        companyName: m.company.name,
        companyType: m.company.type,
      })),
      submissions,
      providers: providerInfo.providers,
      defaultProvider: providerInfo.defaultProvider,
    };
  }

  @Get('patients/search')
  async searchPatients(@CurrentIdentity() identity: Identity, @Query() query: PatientSearchQuery) {
    const { doctor, memberships } = await this.doctorContext(identity);
    requireActivated(doctor);
    const companyIds = memberships.map((m) => m.companyId);
    const literal = query.q.replace(/[\\%_]/g, '\\$&');
    const search = { contains: literal, mode: 'insensitive' as const };
    const rows = await this.db.user.findMany({
      where: {
        disabledAt: null,
        AND: [
          {
            OR: [
              { memberships: { some: { companyId: { in: companyIds }, role: 'MEMBER', endedAt: null } } },
              {
                patientProfile: {
                  is: {
                    appointments: {
                      some: {
                        doctorProfile: { userId: doctor.id },
                        provider: { companyId: { in: companyIds } },
                      },
                    },
                  },
                },
              },
              { receivedDoctorSubmissions: { some: { doctorUserId: doctor.id, companyId: { in: companyIds } } } },
            ],
          },
          { OR: [{ displayName: search }, { email: search }] },
        ],
      },
      select: { id: true, displayName: true, email: true },
      orderBy: [{ displayName: 'asc' }, { email: 'asc' }],
      take: 15,
    });
    return rows.map((u) => ({
      id: u.id,
      displayName: u.displayName || maskEmail(u.email),
      email: maskEmail(u.email),
    }));
  }

  @Post('patients/:patientUserId/documents')
  async addPatientDocument(
    @CurrentIdentity() identity: Identity,
    @Param('patientUserId', ParseUUIDPipe) patientUserId: string,
    @Headers('content-type') type: unknown,
    @Query() query: DoctorUploadQuery,
    @Body() body: unknown,
  ) {
    if (typeof type !== 'string') throw new BadRequestException('Image type is unsupported');
    const { doctor, hospital } = await this.doctorContext(identity, query.companyId);
    requireActivated(doctor);
    const { providers } = await this.enabledServerProviders();
    const selection = selectOcrProvider(query.provider, query.consent, providers);
    const { bytes: normalized, mimeType, ext } = await safeDocument(body, type.split(';', 1)[0]);
    const digest = sha256(normalized);

    const patient = await this.db.user.findUnique({
      where: { id: patientUserId },
      select: { id: true, disabledAt: true, displayName: true, email: true, patientProfile: { select: { id: true } } },
    });
    if (!patient || patient.disabledAt) throw new NotFoundException('Patient account not found');
    const patientId = patient.patientProfile?.id;
    if (!patientId) throw new NotFoundException('Patient profile not found');

    const objectKey = `${patientId}/${query.kind}/${digest}.${ext}`;

    const doctorLabel = `د. ${doctor.displayName || doctor.email} (${hospital.name})`;
    const title = query.title || (query.kind === 'PRESCRIPTION' ? 'روشتة من الطبيب' : 'تقرير طبي من المستشفى');
    const noteText = query.note ? `${query.note} — ${doctorLabel}` : `أُضيف بواسطة ${doctorLabel}`;

    return this.db.$transaction(async (tx) => {
      await this.requirePatientRelationship(tx,patientId,patient.id,doctor.id,hospital.id);
      const directoryProvider=await tx.provider.findFirst({where:{companyId:hospital.id,active:true},select:{id:true}});
      const existing = await tx.document.findUnique({
        where: { patientId_kind_sha256: { patientId, kind: query.kind, sha256: digest } },
        select: { id: true, status: true, dependentId: true },
      });
      if (existing?.dependentId) throw new ConflictException('This image is already registered for a different patient profile');
      if (existing && existing.status !== 'FAILED' && existing.status !== 'REJECTED') {
        throw new ConflictException('This exact image already exists in the patient record');
      }

      await this.storage.save(objectKey, normalized);
      const isManual = selection.provider === 'manual';
      let docId: string;
      if (existing) {
        docId = existing.id;
        await tx.document.update({
          where: { id: existing.id },
          data: {
            providerId:directoryProvider?.id??null,
            status: isManual ? 'REVIEW' : 'QUEUED',
            mimeType,
            attempts: 0,
            availableAt: new Date(),
            requestedProvider: selection.provider,
            externalConsentAt: selection.externalConsentAt,
            provider: isManual ? doctorLabel : null,
            draft: isManual ? { rows: [], notes: ['ADDED_BY_DOCTOR', noteText] } : undefined,
            version: { increment: 1 },
          },
        });
      } else {
        docId = randomUUID();
        if (isManual) {
          await tx.document.create({
            data: {
              id: docId,
              patientId,
              providerId:directoryProvider?.id??null,
              kind: query.kind,
              mimeType,
              status: 'REVIEW',
              objectKey,
              sha256: digest,
              requestedProvider: 'manual',
              provider: doctorLabel,
              draft: { rows: [], notes: ['ADDED_BY_DOCTOR', noteText] },
            },
          });
        } else {
          await tx.$executeRaw`INSERT INTO "Document"
            (id, "patientId", kind, "mimeType", "objectKey", sha256, "requestedProvider", "externalConsentAt", "providerId")
            VALUES (${docId}::uuid, ${patientId}::uuid, ${query.kind}::"DocumentKind", ${mimeType}, ${objectKey}, ${digest},
              ${selection.provider}::"OcrProvider", ${selection.externalConsentAt}, ${directoryProvider?.id??null}::uuid)`;
        }
      }

      const submission = await tx.doctorSubmission.create({
        data: {
          id: randomUUID(),
          doctorUserId: doctor.id,
          companyId: hospital.id,
          patientUserId: patient.id,
          kind: query.kind,
          title,
          documentId: docId,
          note: query.note || null,
        },
        select: {
          id: true, kind: true, title: true, note: true, documentId: true, entryId: true, createdAt: true,
          company: { select: { id: true, name: true, type: true } },
          patient: { select: { id: true, displayName: true, email: true } },
        },
      });
      await tx.auditEvent.create({
        data: { actorId: doctor.id, companyId: hospital.id, resourceId: docId, action: 'doctor.document.added' },
      });
      await createUserNotification(
        tx,
        patient.id,
        'DOCTOR_REPORT',
        `تقرير جديد من ${doctorLabel}`,
        `أضاف ${doctorLabel} ${title} إلى حسابك.`,
      );
      return { documentId: docId, submission };
    });
  }

  @Post('patients/:patientUserId/entries')
  async addPatientEntry(
    @CurrentIdentity() identity: Identity,
    @Param('patientUserId', ParseUUIDPipe) patientUserId: string,
    @Body() dto: DoctorEntryDto,
  ) {
    const { doctor, hospital } = await this.doctorContext(identity, dto.companyId);
    requireActivated(doctor);
    const patient = await this.db.user.findUnique({
      where: { id: patientUserId },
      select: { id: true, disabledAt: true, displayName: true, email: true, patientProfile: { select: { id: true } } },
    });
    if (!patient || patient.disabledAt) throw new NotFoundException('Patient account not found');
    const patientId = patient.patientProfile?.id;
    if (!patientId) throw new NotFoundException('Patient profile not found');

    const details = validatedDetails(dto.details);
    const attribution = `أُضيف بواسطة د. ${doctor.displayName || doctor.email} (${hospital.name})`;
    const combinedNote = [details.note, dto.note, attribution].filter(Boolean).join(' · ').slice(0, 500);
    const finalDetails = { ...details, note: combinedNote };
    const occurredOn = dateOrNull(dto.occurredOn);

    return this.db.$transaction(async (tx) => {
      await this.requirePatientRelationship(tx,patientId,patient.id,doctor.id,hospital.id);
      const entry = await tx.medicalEntry.create({
        data: {
          patientId,
          reviewedBy: doctor.id,
          kind: dto.kind,
          title: dto.title,
          details: finalDetails,
          occurredOn,
        },
        select: { id: true, kind: true, title: true, details: true, occurredOn: true, createdAt: true },
      });
      const submission = await tx.doctorSubmission.create({
        data: {
          id: randomUUID(),
          doctorUserId: doctor.id,
          companyId: hospital.id,
          patientUserId: patient.id,
          kind: dto.kind,
          title: dto.title,
          entryId: entry.id,
          note: dto.note || null,
        },
        select: {
          id: true, kind: true, title: true, note: true, documentId: true, entryId: true, createdAt: true,
          company: { select: { id: true, name: true, type: true } },
          patient: { select: { id: true, displayName: true, email: true } },
        },
      });
      await tx.auditEvent.create({
        data: { actorId: doctor.id, companyId: hospital.id, resourceId: entry.id, action: 'doctor.entry.added' },
      });
      await createUserNotification(
        tx,
        patient.id,
        'DOCTOR_REPORT',
        `بند طبي جديد من د. ${doctor.displayName || doctor.email}`,
        `أضافت ${hospital.name}: ${dto.title}`,
      );
      return { entry, submission };
    });
  }
}
