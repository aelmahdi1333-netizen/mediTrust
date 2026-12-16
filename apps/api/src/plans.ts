import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import type { PlanTier, Prisma } from './generated/prisma/client.js';

export type PlanDefinition = {
  tier: PlanTier;
  nameAr: string;
  nameEn: string;
  seatsIncluded: number | string | null;
  documentsPerMonth: number | null;
  aiQuestionsPerMonth: number | null;
  maxFamilyProfiles: number | null;
  priceLabel: string;
  billingUnitAr: string;
  featuresAr: string[];
};

export function getPlanCatalog(): Record<PlanTier, PlanDefinition> {
  const companySeatsEnv = process.env.PLAN_COMPANY_SEATS?.trim();
  const companySeats = companySeatsEnv && /^\d+$/.test(companySeatsEnv) ? Number(companySeatsEnv) : '[N]';

  return {
    INDIVIDUAL: {
      tier: 'INDIVIDUAL',
      nameAr: 'الباقة الفردية',
      nameEn: 'Individual',
      seatsIncluded: 1,
      documentsPerMonth: 5,
      aiQuestionsPerMonth: 50,
      maxFamilyProfiles: 5,
      priceLabel: process.env.PLAN_INDIVIDUAL_PRICE?.trim() || '[PRICE]',
      billingUnitAr: 'شهرياً',
      featuresAr: [
        'مقعد واحد (1)',
        '5 مستندات طبية شهرياً',
        '50 سؤال ذكاء اصطناعي شهرياً',
        'حتى 5 ملفات عائلية',
      ],
    },
    COMPANY: {
      tier: 'COMPANY',
      nameAr: 'باقة الشركات',
      nameEn: 'Company',
      seatsIncluded: companySeats,
      documentsPerMonth: 20,
      aiQuestionsPerMonth: 200,
      maxFamilyProfiles: 5,
      priceLabel: process.env.PLAN_COMPANY_SEAT_PRICE?.trim() || '[PRICE]',
      billingUnitAr: 'لكل مقعد شهرياً',
      featuresAr: [
        `${companySeats} مقاعد مشمولة`,
        '20 مستنداً طبياً لكل عضو شهرياً',
        '200 سؤال ذكاء اصطناعي لكل عضو شهرياً',
        'لوحة تحكم إدارة الشركة وإدارة الأعضاء',
      ],
    },
    ENTERPRISE: {
      tier: 'ENTERPRISE',
      nameAr: 'باقة المؤسسات الكبرى',
      nameEn: 'Enterprise',
      seatsIncluded: null,
      documentsPerMonth: null,
      aiQuestionsPerMonth: null,
      maxFamilyProfiles: null,
      priceLabel: 'حسب الاتفاق',
      billingUnitAr: 'حسب الاتفاق',
      featuresAr: [
        'مقاعد غير محدودة',
        'حصص مخصصة حسب الاتفاق',
        'تسجيل دخول موحّد (SSO)',
        'دعم فني بأولوية قصوى',
      ],
    },
  };
}

export function currentMonthWindow(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

export async function resolveEffectivePlan(
  db: Pick<Prisma.TransactionClient, 'membership'>,
  userId: string,
): Promise<PlanDefinition> {
  const catalog = getPlanCatalog();
  const memberships = await db.membership.findMany({
    where: { userId, endedAt: null, company: { status: 'ACTIVE' } },
    select: { company: { select: { planTier: true } } },
    take: 20,
  });
  if (memberships.some((m) => m.company.planTier === 'ENTERPRISE')) return catalog.ENTERPRISE;
  if (memberships.some((m) => m.company.planTier === 'COMPANY')) return catalog.COMPANY;
  return catalog.INDIVIDUAL;
}

export async function enforceMonthlyQuota(
  kind: 'document' | 'ai_question',
  usedCount: number,
  plan: PlanDefinition,
) {
  const limit = kind === 'document' ? plan.documentsPerMonth : plan.aiQuestionsPerMonth;
  if (limit === null) return; // Enterprise / unlimited
  if (usedCount >= limit) {
    const message =
      kind === 'document'
        ? `لقد وصلت إلى الحد الشهري المسموح به لرفع المستندات (${limit} مستند شهرياً ضمن ${plan.nameAr}). يرجى الترقية أو الانتظار حتى بداية الشهر القادم.`
        : `لقد وصلت إلى الحد الشهري المسموح به لأسئلة الذكاء الاصطناعي (${limit} سؤال شهرياً ضمن ${plan.nameAr}). يرجى الترقية أو الانتظار حتى بداية الشهر القادم.`;
    throw new HttpException(
      { statusCode: HttpStatus.TOO_MANY_REQUESTS, code: 'MONTHLY_QUOTA_EXCEEDED', message, limit, used: usedCount, plan: plan.tier },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export async function enforceCompanySeatLimit(
  db: Pick<Prisma.TransactionClient, 'membership'>,
  company: { id: string; planTier: PlanTier; seatLimit: number | null },
) {
  if (company.planTier === 'ENTERPRISE' && company.seatLimit === null) return;
  const catalog = getPlanCatalog();
  const planSeats = catalog[company.planTier]?.seatsIncluded;
  const effectiveLimit = company.seatLimit ?? (typeof planSeats === 'number' ? planSeats : null);
  if (effectiveLimit === null) return;
  const activeSeats = await db.membership.count({
    where: { companyId: company.id, endedAt: null },
  });
  if (activeSeats >= effectiveLimit) {
    throw new ForbiddenException(`تم بلوغ الحد الأقصى لمقاعد الشركة (${effectiveLimit} مقعد). يرجى ترقية الباقة أو إنهاء عضوية غير نشطة.`);
  }
}
