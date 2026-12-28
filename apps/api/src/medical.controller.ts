import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, HttpException, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post,
  Query, StreamableFile, UseGuards,
} from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject,
  IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireActivated, requireMfa, type Identity } from './auth.js';
import { Db } from './db.js';
import { Emergency } from './emergency.js';
import { availableOcrProviders, defaultOcrProvider, needsExternalConsent, selectOcrProvider } from './ocr-policy.js';
import { currentMonthWindow, resolveEffectivePlan } from './plans.js';
import {
  assertAiTierEligible,
  resolveEffectiveAiEntitlement,
  resolveTierServerModel,
  sanitizeDocumentForClient,
} from './membership-tier.js';
import { PatientData, type EntryInput } from './patient-data.js';
import type { DocumentKind, TaskKind } from './generated/prisma/client.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

class DocumentListQuery {
  @IsOptional() @IsUUID() providerId?:string;
  @IsOptional() @IsUUID() dependentId?:string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) limit?:number;
}
class EntryDto implements EntryInput {
  @IsIn(['ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT']) kind!: EntryInput['kind'];
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsOptional() @IsObject() details?: unknown;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) occurredOn?: string;
}

class VersionDto {
  @IsInt() @Min(0) version!: number;
}

class EditEntryDto extends EntryDto {
  @IsInt() @Min(0) version!: number;
}

class ArchiveEntryDto extends VersionDto {
  @IsBoolean() archived!: boolean;
}

class EntrySearch {
  @IsOptional() @IsUUID('4') after?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) q?: string;
}

class TimelineQuery extends EntrySearch {
  @IsOptional() @IsIn(['ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT']) kind?: EntryInput['kind'];
  @IsOptional() @IsIn(['1']) archived?: '1';
}

class TaskDto {
  @IsIn(['APPOINTMENT', 'FOLLOW_UP', 'DOCUMENT', 'OTHER']) kind!: TaskKind;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) title!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) @Matches(/T\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/) dueAt!: string;
}

class TaskStateDto {
  @IsBoolean() completed!: boolean;
}

class ApprovalDto extends VersionDto {
  @IsOptional()
  @IsIn(['PRESCRIPTION', 'LAB_REPORT', 'DISCHARGE_SUMMARY', 'IMAGING_REPORT', 'OTHER'])
  detectedType?: 'PRESCRIPTION' | 'LAB_REPORT' | 'DISCHARGE_SUMMARY' | 'IMAGING_REPORT' | 'OTHER';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(16) @ValidateNested({ each: true }) @Type(() => EntryDto)
  rows!: EntryDto[];
}

class DocumentUploadQuery {
  @IsOptional() @IsUUID() dependentId?: string;
  @IsIn(['PRESCRIPTION', 'LAB_REPORT']) kind!: DocumentKind;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() @Equals('1') consent?: '1';
}

class ReprocessDocumentDto {
  @IsOptional() @IsIn(['manual', 'local', 'openai', 'claude', 'gemini', 'ai']) provider?: 'manual' | 'local' | 'openai' | 'claude' | 'gemini' | 'ai';
  @IsOptional() @IsBoolean() consent?: boolean;
}

class ConfirmDocumentTypeDto extends VersionDto {
  @IsIn(['PRESCRIPTION', 'LAB_REPORT', 'DISCHARGE_SUMMARY', 'IMAGING_REPORT', 'OTHER'])
  detectedType!: 'PRESCRIPTION' | 'LAB_REPORT' | 'DISCHARGE_SUMMARY' | 'IMAGING_REPORT' | 'OTHER';
  @IsOptional() @IsBoolean() reprocess?: boolean;
}

class PublishDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsUUID('4', { each: true }) ids?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsInt({ each: true }) @Min(0, { each: true }) versions?: number[];
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) name?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(10) bloodType?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) emergencyContact?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(400) emergencyNotes?: string;
  @Equals(true) consent!: true;
  @IsOptional() @IsBoolean() rotate?: boolean;
}

class LookupDto {
  @IsString() @Matches(/^[\w-]{43}$/) token!: string;
}

class AiQuestionDto {
  @IsOptional() @IsUUID() dependentId?: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(1000) question!: string;
  @IsOptional() @IsUUID('4') documentId?: string;
  @IsOptional() @IsUUID('4') aiModelId?: string;
  @IsOptional() @IsBoolean() usePersonalKey?: boolean;
}

class UserAiConfigDto {
  @IsOptional() @IsUUID('4') selectedModelId?: string | null;
  @IsOptional() @IsIn(['gemini', 'openai', 'claude']) personalProvider?: 'gemini' | 'openai' | 'claude' | null;
  @IsOptional() @Transform(emptyToNull) @IsString() @MinLength(1) @MaxLength(200) personalModelId?: string | null;
  @IsOptional() @Transform(emptyToNull) @IsString() @MinLength(8, { message: 'API key must be at least 8 characters' }) @MaxLength(500) apiKey?: string | null;
  @IsOptional() @IsBoolean() clearApiKey?: boolean;
  @IsOptional() @IsBoolean() usePersonalKey?: boolean;
}

class UserSearchQuery {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) q!: string;
}

class ShareDocumentDto {
  @IsUUID('4') recipientUserId!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
}

@UseGuards(OidcGuard)
@Controller('me')
export class MedicalController {
  constructor(private readonly db: Db, private readonly accounts: Accounts, private readonly patients: PatientData, private readonly emergency: Emergency) {}

  @Get('medical-entries')
  async timeline(@CurrentIdentity() identity: Identity, @Query() query: TimelineQuery) {
    return this.patients.entries((await this.accounts.current(identity)).id, query.after, query.q, query.kind, query.archived === '1');
  }

  @Post('medical-entries/export')
  @Header('Content-Disposition', 'attachment; filename="medical-history.json"')
  async exportTimeline(@CurrentIdentity() identity: Identity) {
    requireMfa(identity, true);
    return this.patients.exportTimeline((await this.accounts.current(identity)).id);
  }

  @Get('overview')
  async overview(@CurrentIdentity() identity: Identity) {
    return this.patients.overview((await this.accounts.current(identity)).id);
  }

  @Get('activity')
  async activity(@CurrentIdentity() identity: Identity) {
    return this.patients.activity((await this.accounts.current(identity)).id);
  }

  @Get('tasks')
  async tasks(@CurrentIdentity() identity: Identity) {
    return this.patients.tasks((await this.accounts.current(identity)).id);
  }

  @Post('tasks')
  async addTask(@CurrentIdentity() identity: Identity, @Body() dto: TaskDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.addTask(user.id, dto);
  }

  @Post('tasks/:id/state')
  async setTask(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TaskStateDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.setTask(user.id, id, dto.completed);
  }

  @Post('medical-entries')
  async add(@CurrentIdentity() identity: Identity, @Body() dto: EntryDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.add(user.id, dto);
  }

  @Post('medical-entries/:id/edit')
  async edit(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditEntryDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.edit(user.id, id, dto.version, dto);
  }

  @Post('medical-entries/:id/archive')
  async archive(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ArchiveEntryDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.archive(user.id, id, dto.version, dto.archived);
  }

  @Get('documents')
  async documents(@CurrentIdentity() identity: Identity,@Query() query:DocumentListQuery={}) {
    const user = await this.accounts.current(identity);
    const rows = await this.patients.listDocuments(user.id,query);
    const isOperator = user.platformRole === 'OPERATOR';
    return rows.map((row) => sanitizeDocumentForClient(row, isOperator));
  }

  private async enabledServerModels() {
    const rows = await this.db.aiModel.findMany({
      where: { target: 'SERVER_OCR', enabled: true, provider: { not: null } },
      select: { id: true, name: true, provider: true, modelId: true, isDefault: true, apiKeyEncrypted: true, endpointUrl: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows
      .filter((row) => {
        if (row.provider === 'local') return Boolean(row.endpointUrl?.trim() || process.env.OLLAMA_OCR_URL?.trim());
        if (row.apiKeyEncrypted) return true;
        if (row.provider === 'openai') return Boolean(process.env.OPENAI_API_KEY?.trim());
        if (row.provider === 'claude') return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
        if (row.provider === 'gemini') return Boolean(process.env.GEMINI_API_KEY?.trim());
        return false;
      })
      .map(({ id, name, provider, modelId, isDefault }) => ({ id, name, provider, modelId, isDefault }));
  }

  @Get('documents/processing-options')
  async processingOptions(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const [models, quota] = await Promise.all([this.enabledServerModels(), this.patients.documentQuota(user.id)]);
    const isOperator = user.platformRole === 'OPERATOR';
    if (!isOperator) {
      const hasAiModel = models.length > 0 || availableOcrProviders().some((p) => p !== 'manual');
      const canUseAi = quota.aiEligible && hasAiModel;
      return {
        tier: quota.tier,
        aiEligible: quota.aiEligible,
        unlimited: quota.unlimited,
        providers: canUseAi ? ['ai'] : [],
        defaultProvider: canUseAi ? 'ai' : 'manual',
        models: [],
        quota,
      };
    }
    const providers = availableOcrProviders(models.map((item) => item.provider!).filter(Boolean));
    const eligibleModels = models.filter((item) => item.provider && (providers as readonly string[]).includes(item.provider));
    const defaultProvider = defaultOcrProvider(providers, eligibleModels.find((item) => item.isDefault)?.provider);
    return {
      tier: quota.tier,
      aiEligible: quota.aiEligible,
      unlimited: quota.unlimited,
      providers,
      defaultProvider,
      models: eligibleModels,
      quota,
    };
  }

  @Get('mobile-models')
  async mobileModels(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    if (user.platformRole !== 'OPERATOR') throw new ForbiddenException();
    const rows = await this.db.aiModel.findMany({
      where: { target: 'MOBILE_GGUF', enabled: true },
      select: { id: true, name: true, modelId: true, endpointUrl: true, fileSizeBytes: true, sha256: true, isDefault: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });
    return rows.map((row) => ({ ...row, fileSizeBytes: row.fileSizeBytes?.toString() ?? null }));
  }

  @Get('ai-config')
  async aiConfig(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    if (user.platformRole !== 'OPERATOR') throw new ForbiddenException();
    return this.patients.getAiConfig(user.id);
  }

  @Post('ai-config')
  async saveAiConfig(@CurrentIdentity() identity: Identity, @Body() dto: UserAiConfigDto) {
    const user = await this.accounts.current(identity);
    if (user.platformRole !== 'OPERATOR') throw new ForbiddenException();
    requireActivated(user);
    return this.patients.saveAiConfig(user.id, dto);
  }

  @Get('ai-questions')
  async aiQuestions(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const result = await this.patients.listAiQuestions(user.id);
    if (user.platformRole === 'OPERATOR') return result;
    return {
      ...result,
      items: result.items.map((row) => ({ ...row, model: null, usedPersonalKey: false })),
      availableModels: [],
      savedConfig: null,
    };
  }

  @Get('quota')
  async monthlyQuota(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const plan = await resolveEffectivePlan(this.db, user.id);
    const { start, end } = currentMonthWindow();
    const { docsUsed, aiUsed } = await this.patients.scoped(user.id, async (tx, patientId) => {
      const [docsUsed, aiUsed] = await Promise.all([
        tx.document.count({ where: { patientId, createdAt: { gte: start, lt: end } } }),
        tx.aiQuestion.count({ where: { patientId, createdAt: { gte: start, lt: end } } }),
      ]);
      return { docsUsed, aiUsed };
    });
    return {
      plan,
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      documents: {
        used: docsUsed,
        limit: plan.documentsPerMonth,
        remaining: plan.documentsPerMonth === null ? null : Math.max(0, plan.documentsPerMonth - docsUsed),
      },
      aiQuestions: {
        used: aiUsed,
        limit: plan.aiQuestionsPerMonth,
        remaining: plan.aiQuestionsPerMonth === null ? null : Math.max(0, plan.aiQuestionsPerMonth - aiUsed),
      },
      familyProfiles: { limit: plan.maxFamilyProfiles },
    };
  }

  @Post('ai-questions')
  async askAi(@CurrentIdentity() identity: Identity, @Body() dto: AiQuestionDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const entitlement = await resolveEffectiveAiEntitlement(this.db, user.id);
    assertAiTierEligible(entitlement);
    const isOperator = user.platformRole === 'OPERATOR';
    const answer = await this.patients.askAiAboutReports(
      user.id,
      dto.question,
      dto.documentId,
      isOperator ? dto.aiModelId : undefined,
      isOperator ? dto.usePersonalKey : false,
      dto.dependentId,
    );
    return isOperator
      ? answer
      : { ...answer, item: { ...answer.item, model: null, usedPersonalKey: false } };
  }

  @Post('documents')
  async upload(@CurrentIdentity() identity: Identity, @Headers('content-type') type: unknown,
    @Query() query: DocumentUploadQuery, @Body() body: unknown) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    if (typeof type !== 'string') throw new BadRequestException('Image type is unsupported');
    const isOperator = user.platformRole === 'OPERATOR';
    const entitlement = await resolveEffectiveAiEntitlement(this.db, user.id);
    if (!isOperator) {
      assertAiTierEligible(entitlement);
      const tierModel = await resolveTierServerModel(this.db, entitlement.effectiveTier, entitlement);
      if (!tierModel) {
        throw new BadRequestException('خدمة تحليل الذكاء الاصطناعي غير متاحة حالياً. يرجى المحاولة لاحقاً.');
      }
      const external = needsExternalConsent(tierModel.provider);
      if (external && query.consent !== '1') {
        throw new BadRequestException('يرجى الموافقة على المعالجة التلقائية للمستند قبل الرفع.');
      }
      const created = await this.patients.upload(
        user.id,
        query.kind,
        body,
        type.split(';', 1)[0],
        { provider: tierModel.provider, explicit: false, externalConsentAt: external ? new Date() : null },
        query.dependentId,
        { resolvedModelId: tierModel.id, aiTier: entitlement.effectiveTier },
      );
      return sanitizeDocumentForClient(created, false);
    }
    const models = await this.enabledServerModels();
    const providerArg = query.provider === 'ai' ? undefined : query.provider;
    if (!providerArg) {
      const tierModel = await resolveTierServerModel(this.db, entitlement.effectiveTier, entitlement);
      if (tierModel) {
        const external = needsExternalConsent(tierModel.provider);
        if (external && query.consent !== '1') {
          throw new BadRequestException('يرجى الموافقة على المعالجة التلقائية للمستند قبل الرفع.');
        }
        return this.patients.upload(
          user.id,
          query.kind,
          body,
          type.split(';', 1)[0],
          { provider: tierModel.provider, explicit: false, externalConsentAt: external ? new Date() : null },
          query.dependentId,
          { resolvedModelId: tierModel.id, aiTier: entitlement.effectiveTier },
        );
      }
    }
    return this.patients.upload(
      user.id,
      query.kind,
      body,
      type.split(';', 1)[0],
      selectOcrProvider(providerArg, query.consent, models.map((item) => item.provider!).filter(Boolean)),
      query.dependentId,
      { aiTier: entitlement.effectiveTier },
    );
  }

  @Get('documents/:id/image')
  async image(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const { bytes, mimeType } = await this.patients.image((await this.accounts.current(identity)).id, id);
    return new StreamableFile(bytes, { type: mimeType, length: bytes.length });
  }

  @Post('documents/:id/delete')
  async deleteDocument(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.deleteDocument(user.id, id);
  }

  @Post('documents/:id/reprocess')
  async reprocessDocument(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReprocessDocumentDto,
  ) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const isOperator = user.platformRole === 'OPERATOR';
    const entitlement = await resolveEffectiveAiEntitlement(this.db, user.id);
    if (!isOperator) {
      assertAiTierEligible(entitlement);
      const tierModel = await resolveTierServerModel(this.db, entitlement.effectiveTier, entitlement);
      if (!tierModel) {
        throw new BadRequestException('خدمة تحليل الذكاء الاصطناعي غير متاحة حالياً. يرجى المحاولة لاحقاً.');
      }
      const external = needsExternalConsent(tierModel.provider);
      if (external && dto.consent !== true) {
        throw new BadRequestException('يرجى الموافقة على المعالجة التلقائية للمستند قبل إعادة التحليل.');
      }
      const updated = await this.patients.reprocessDocument(
        user.id,
        id,
        { provider: tierModel.provider, explicit: false, externalConsentAt: external ? new Date() : null },
        { resolvedModelId: tierModel.id, aiTier: entitlement.effectiveTier },
      );
      return sanitizeDocumentForClient(updated, false);
    }
    const models = await this.enabledServerModels();
    const providerArg = !dto.provider || dto.provider === 'ai' ? undefined : dto.provider;
    if (!providerArg) {
      const tierModel = await resolveTierServerModel(this.db, entitlement.effectiveTier, entitlement);
      if (tierModel) {
        const external = needsExternalConsent(tierModel.provider);
        if (external && dto.consent !== true) {
          throw new BadRequestException('يرجى الموافقة على المعالجة التلقائية للمستند قبل إعادة التحليل.');
        }
        return this.patients.reprocessDocument(
          user.id,
          id,
          { provider: tierModel.provider, explicit: false, externalConsentAt: external ? new Date() : null },
          { resolvedModelId: tierModel.id, aiTier: entitlement.effectiveTier },
        );
      }
    }
    const selection = selectOcrProvider(
      providerArg,
      dto.consent ? '1' : undefined,
      models.map((item) => item.provider!).filter(Boolean),
    );
    return this.patients.reprocessDocument(user.id, id, selection, { aiTier: entitlement.effectiveTier });
  }

  @Post('documents/:id/confirm-type')
  async confirmDocumentType(
    @CurrentIdentity() identity: Identity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmDocumentTypeDto,
  ) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    const updated = await this.patients.confirmDocumentType(
      user.id,
      id,
      dto.version,
      dto.detectedType,
      dto.reprocess === true,
    );
    return sanitizeDocumentForClient(updated, user.platformRole === 'OPERATOR');
  }

  @Post('documents/:id/share')
  async shareDocument(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ShareDocumentDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.shareDocument(user.id, id, dto.recipientUserId, dto.note);
  }

  private readonly userSearchRate = new Map<string, { count: number; resetAt: number }>();

  private checkUserSearchRateLimit(userId: string) {
    const now = Date.now();
    const windowMs = 60_000;
    const maxPerWindow = 20;
    const existing = this.userSearchRate.get(userId);
    if (!existing || existing.resetAt <= now) {
      if (this.userSearchRate.size > 10_000) {
        const oldestKey = this.userSearchRate.keys().next().value;
        if (oldestKey) this.userSearchRate.delete(oldestKey);
      }
      this.userSearchRate.set(userId, { count: 1, resetAt: now + windowMs });
      return;
    }
    if (existing.count >= maxPerWindow) {
      throw new HttpException('تجاوزت الحد المسموح للبحث. يرجى المحاولة بعد دقيقة.', HttpStatus.TOO_MANY_REQUESTS);
    }
    existing.count += 1;
  }

  @Get('users/search')
  async searchUsers(@CurrentIdentity() identity: Identity, @Query() query: UserSearchQuery) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    this.checkUserSearchRateLimit(user.id);
    return this.patients.searchUsersByName(user.id, query.q);
  }

  @Get('shared-documents')
  async sharedDocuments(@CurrentIdentity() identity: Identity) {
    return this.patients.listSharedDocuments((await this.accounts.current(identity)).id);
  }

  @Get('shared-documents/:id/image')
  async sharedImage(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const { bytes, mimeType } = await this.patients.sharedDocumentImage((await this.accounts.current(identity)).id, id);
    return new StreamableFile(bytes, { type: mimeType, length: bytes.length });
  }

  @Post('shared-documents/:id/accept')
  async acceptShared(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.acceptSharedDocument(user.id, id);
  }

  @Post('shared-documents/:id/delete')
  async deleteShared(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.deleteSharedDocument(user.id, id);
  }

  @Post('extractions/:id/approve')
  async approve(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ApprovalDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.review(user.id, id, dto.version, dto.rows, dto.detectedType);
  }

  @Post('extractions/:id/reject')
  async reject(@CurrentIdentity() identity: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.patients.review(user.id, id, dto.version, null);
  }

  @Get('emergency')
  async current(@CurrentIdentity() identity: Identity) {
    return this.emergency.current((await this.accounts.current(identity)).id);
  }

  @Get('emergency/entries')
  async emergencyEntries(@CurrentIdentity() identity: Identity, @Query() query: EntrySearch) {
    return this.patients.entries((await this.accounts.current(identity)).id, query.after, query.q, undefined, false, true);
  }

  @Post('emergency')
  async publish(@CurrentIdentity() identity: Identity, @Body() dto: PublishDto) {
    requireMfa(identity, true);
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.emergency.publish(
      user.id,
      dto.ids ?? [],
      dto.name,
      dto.rotate ?? false,
      dto.versions,
      { bloodType: dto.bloodType, emergencyContact: dto.emergencyContact, emergencyNotes: dto.emergencyNotes },
    );
  }

  @Post('emergency/revoke')
  async revoke(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    requireActivated(user);
    return this.emergency.revoke(user.id);
  }
}

@Controller('emergency')
export class EmergencyController {
  constructor(private readonly emergency: Emergency) {}

  @Post('lookup')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Header('Referrer-Policy', 'no-referrer')
  lookup(@Body() dto: LookupDto) {
    return this.emergency.lookup(dto.token);
  }
}
