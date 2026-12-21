import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from './generated/prisma/client.js';

export function selectedPatient(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException('Invalid patient profile');
  }
  return value.toLowerCase();
}

export async function resolvePatient(tx: Prisma.TransactionClient, userId: string, requested?: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${'clinic-owner:' + userId},0))) AS lock`;
  const user = await tx.user.findFirst({ where: { id: userId, disabledAt: null, OR: [
    { activatedAt: { not: null } }, { platformRole: 'OPERATOR' },
    { memberships: { some: { endedAt: null, company: { status: 'ACTIVE' } } } },
  ] }, select: { id: true } });
  if (!user) throw new ForbiddenException();
  const profile = await tx.patientProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) throw new NotFoundException();
  await tx.$queryRaw`SELECT set_config('medical.patient_id', ${profile.id}, true)`;
  const id = selectedPatient(requested);
  if (!id || id === profile.id) return { id: profile.id, dependentId: null };
  const dependent = await tx.familyDependent.findFirst({ where: { id, patientId: profile.id }, select: { id: true } });
  if (!dependent) throw new NotFoundException();
  return { id: profile.id, dependentId: dependent.id };
}
