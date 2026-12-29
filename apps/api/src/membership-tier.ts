import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import type { MembershipTier, OcrProvider, PlatformRole, Prisma } from './generated/prisma/client.js';

export type EffectiveAiEntitlement = {
  platformRole: PlatformRole;
  storedTier: MembershipTier;
  effectiveTier: MembershipTier;
  hasActiveCompanySubscription: boolean;
  aiEligible: boolean;
  goldDailyDocumentLimit: number;
  goldDailyQuestionLimit: number;
  goldAiModelId: string | null;
  diamondAiModelId: string | null;
};

export type ResolvedTierModel = {
  id: string | null;
  provider: OcrProvider;
  modelId: string;
  apiKeyEncrypted: string | null;
  endpointUrl: string | null;
  fallbackUsed: boolean;
};

export function envKeyForProvider(provider: string | null | undefined): string | null {
  if (provider === 'openai') return process.env.OPENAI_API_KEY?.trim() || null;
  if (provider === 'claude') return process.env.ANTHROPIC_API_KEY?.trim() || null;
  if (provider === 'gemini') return process.env.GEMINI_API_KEY?.trim() || null;
  return null;
}

export async function resolveEffectiveAiEntitlement(
  tx: Pick<Prisma.TransactionClient, 'user' | 'membership' | 'platformPolicy'>,
  userId: string,
  now = new Date(),
): Promise<EffectiveAiEntitlement> {
  const [user, activeMembership, policy] = await Promise.all([
    tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { platformRole: true, membershipTier: true },
    }),
    tx.membership.findFirst({
      where: {
        userId,
        endedAt: null,
        company: {
          status: 'ACTIVE',
          OR: [{ billingPeriodEnd: null }, { billingPeriodEnd: { gt: now } }],
        },
      },
      select: { id: true },
    }),
    tx.platformPolicy?.findUnique?.({
      where: { id: 1 },
      select: {
        goldDailyDocumentLimit: true,
        goldDailyQuestionLimit: true,
        goldAiModelId: true,
        diamondAiModelId: true,
      },
    }),
  ]);

  const hasActiveCompanySubscription = Boolean(activeMembership);
  const storedTier: MembershipTier = user.membershipTier ?? 'NORMAL';
  let effectiveTier: MembershipTier;
  if (user.platformRole === 'OPERATOR') {
    effectiveTier = 'DIAMOND';
  } else if (storedTier === 'DIAMOND') {
    effectiveTier = 'DIAMOND';
  } else if (storedTier === 'GOLD' && hasActiveCompanySubscription) {
    effectiveTier = 'GOLD';
  } else {
    effectiveTier = 'NORMAL';
  }

  return {
    platformRole: user.platformRole,
    storedTier,
    effectiveTier,
    hasActiveCompanySubscription,
    aiEligible: effectiveTier !== 'NORMAL',
    goldDailyDocumentLimit: policy?.goldDailyDocumentLimit ?? 10,
    goldDailyQuestionLimit: policy?.goldDailyQuestionLimit ?? 10,
    goldAiModelId: policy?.goldAiModelId ?? null,
    diamondAiModelId: policy?.diamondAiModelId ?? null,
  };
}

export function assertAiTierEligible(entitlement: EffectiveAiEntitlement): void {
  if (!entitlement.aiEligible) {
    throw new ForbiddenException({
      statusCode: HttpStatus.FORBIDDEN,
      code: 'AI_TIER_REQUIRED',
      tier: entitlement.effectiveTier,
      message:
        entitlement.storedTier === 'GOLD' && !entitlement.hasActiveCompanySubscription
          ? 'عضوية Gold تتطلب اشتراك شركة نشط لاستخدام تحليل الذكاء الاصطناعي.'
          : 'تحليل التقارير بالذكاء الاصطناعي متاح لعضويات Gold و Diamond فقط. يمكنك الترقية أو الانضمام لشركة مفعّلة.',
    });
  }
}

export function throwGoldDailyQuotaExceeded(limit: number, usedToday: number, kind: 'document' | 'ai_question'): never {
  throw new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      code: 'GOLD_DAILY_QUOTA_EXCEEDED',
      tier: 'GOLD',
      limit,
      usedToday,
      remainingToday: 0,
      message:
        kind === 'document'
          ? `وصلت للحد اليومي لعضوية Gold (${limit} ملفات يومياً بتوقيت القاهرة). يتجدد رصيدك غداً أو يمكنك الترقية إلى Diamond.`
          : `وصلت للحد اليومي لأسئلة الذكاء الاصطناعي لعضوية Gold (${limit} أسئلة يومياً بتوقيت القاهرة).`,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function isModelUsable(row: {
  provider: OcrProvider | null;
  apiKeyEncrypted: string | null;
  endpointUrl: string | null;
}): boolean {
  if (!row.provider || row.provider === 'manual' || row.provider === 'mock') return false;
  if (row.provider === 'local') {
    return Boolean(row.endpointUrl?.trim() || process.env.OLLAMA_OCR_URL?.trim());
  }
  return Boolean(row.apiKeyEncrypted || envKeyForProvider(row.provider));
}

export async function resolveTierServerModel(
  tx: Pick<Prisma.TransactionClient, 'aiModel'>,
  tier: MembershipTier,
  entitlement: Pick<EffectiveAiEntitlement, 'goldAiModelId' | 'diamondAiModelId'>,
  overrideModelId?: string | null,
): Promise<ResolvedTierModel | null> {
  const rows = (await tx.aiModel?.findMany?.({
    where: { target: 'SERVER_OCR', enabled: true, provider: { not: null } },
    select: { id: true, provider: true, modelId: true, apiKeyEncrypted: true, endpointUrl: true, isDefault: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    take: 50,
  })) ?? [];

  const usable = rows.filter(isModelUsable);

  const preferredId =
    overrideModelId ||
    (tier === 'DIAMOND' ? entitlement.diamondAiModelId : tier === 'GOLD' ? entitlement.goldAiModelId : null);

  if (preferredId) {
    const exact = usable.find((m) => m.id === preferredId);
    if (exact && exact.provider) {
      return {
        id: exact.id,
        provider: exact.provider,
        modelId: exact.modelId,
        apiKeyEncrypted: exact.apiKeyEncrypted,
        endpointUrl: exact.endpointUrl,
        fallbackUsed: false,
      };
    }
  }

  if (usable.length > 0 && usable[0].provider) {
    const fallback = usable[0];
    const fallbackProvider = fallback.provider!;
    return {
      id: fallback.id,
      provider: fallbackProvider,
      modelId: fallback.modelId,
      apiKeyEncrypted: fallback.apiKeyEncrypted,
      endpointUrl: fallback.endpointUrl,
      fallbackUsed: Boolean(preferredId),
    };
  }

  // Env fallback if no AiModel rows exist yet
  if (process.env.GEMINI_API_KEY?.trim()) {
    return {
      id: null,
      provider: 'gemini',
      modelId: process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-3.5-flash',
      apiKeyEncrypted: null,
      endpointUrl: null,
      fallbackUsed: true,
    };
  }
  if (process.env.OPENAI_API_KEY?.trim() && process.env.OPENAI_OCR_MODEL?.trim()) {
    return {
      id: null,
      provider: 'openai',
      modelId: process.env.OPENAI_OCR_MODEL.trim(),
      apiKeyEncrypted: null,
      endpointUrl: null,
      fallbackUsed: true,
    };
  }
  if (process.env.ANTHROPIC_API_KEY?.trim() && process.env.CLAUDE_OCR_MODEL?.trim()) {
    return {
      id: null,
      provider: 'claude',
      modelId: process.env.CLAUDE_OCR_MODEL.trim(),
      apiKeyEncrypted: null,
      endpointUrl: null,
      fallbackUsed: true,
    };
  }
  return null;
}

export async function syncGoldTierOnMembershipChange(
  tx: Pick<Prisma.TransactionClient, 'user' | 'membership'>,
  userId: string,
  now = new Date(),
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { platformRole: true, membershipTier: true },
  });
  if (!user || user.platformRole === 'OPERATOR' || user.membershipTier === 'DIAMOND') return;

  const activeCompanyMembership = await tx.membership.findFirst({
    where: {
      userId,
      endedAt: null,
      company: {
        status: 'ACTIVE',
        OR: [{ billingPeriodEnd: null }, { billingPeriodEnd: { gt: now } }],
      },
    },
    select: { id: true },
  });
  const nextTier: MembershipTier = activeCompanyMembership ? 'GOLD' : 'NORMAL';
  if (nextTier !== user.membershipTier) {
    await tx.user.update({ where: { id: userId }, data: { membershipTier: nextTier } });
  }
}

export function sanitizeDocumentForClient<T extends Record<string, unknown>>(doc: T, isOperator: boolean): T {
  if (isOperator) return doc;
  const copy = { ...doc } as Record<string, unknown>;
  if ('provider' in copy) copy.provider = null;
  if ('requestedProvider' in copy) copy.requestedProvider = null;
  if ('resolvedModelId' in copy) delete copy.resolvedModelId;
  return copy as T;
}
