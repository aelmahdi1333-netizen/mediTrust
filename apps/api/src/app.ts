import { randomUUID } from 'node:crypto';
import {
  Body, ConflictException, Controller, ForbiddenException, Get, Header, Module, Param,
  ParseUUIDPipe, Post, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireMfa, type Identity } from './auth.js';
import { Companies, InvitationsMail, validateCompanyCode } from './companies.js';
import { Db } from './db.js';
import { AppointmentController, AppointmentService } from './appointments.js';
import { ClinicDirectory, ClinicDirectoryController, DirectoryOperationsController } from './clinic-directory.js';
import { DoctorController } from './doctor.controller.js';
import { Emergency } from './emergency.js';
import { EmergencyController, MedicalController } from './medical.controller.js';
import { PatientData } from './patient-data.js';
import { BrowserAuth } from './web-auth.js';
import { openApi } from './openapi.js';
import { getPlanCatalog } from './plans.js';
import { getPrivacyConfig } from './privacy-config.js';
import { ReminderDispatcher } from './reminders.js';
import { AccountController } from './account.controller.js';
import { V2FeaturesController } from './v2-features.controller.js';
import { createUserNotification } from './v2-helpers.js';
import { resolveEffectiveAiEntitlement, syncGoldTierOnMembershipChange } from './membership-tier.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export const isGoogleEmail = (email: string) => /@(?:gmail|googlemail)\.com$/i.test(email.trim());

class RegisterIndividualDto {
  @IsOptional() @Transform(trim) @IsString() @Length(4, 80) companyCode?: string;
}

class CompanyRequest {
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  @Matches(/^[^\p{C}]+$/u)
  name!: string;
}

class InviteDelivery {
  @IsOptional() @IsIn(['email', 'manual']) delivery?: 'email' | 'manual';
}

class InviteMember extends InviteDelivery {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional() @IsIn(['MEMBER', 'DOCTOR', 'CALL_CENTER']) role?: 'MEMBER' | 'DOCTOR' | 'CALL_CENTER';
}

class AcceptInvitation {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;
}

class CompanySettings {
  @Transform(trim) @IsOptional() @IsString() @MaxLength(100) @Matches(/^[^\p{C}]*$/u) portalLabel?: string;
  @Transform(trim) @IsOptional() @IsEmail() @MaxLength(254) supportEmail?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) accentColor?: string;
}

@Controller()
export class PublicController {
  constructor(private readonly db: Db) {}

  @Get('health')
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return {
      status: 'ok',
      commitSha: process.env.COMMIT_SHA || process.env.GIT_SHA || 'dev',
    };
  }

  @Get('openapi.json')
  @Header('Content-Type', 'application/json')
  contract() {
    return openApi;
  }

  @Get('privacy-config')
  privacyConfig() {
    return getPrivacyConfig();
  }

  @Get('plans')
  plans() {
    return Object.values(getPlanCatalog());
  }
}

@UseGuards(OidcGuard)
@Controller()
export class PortalController {
  constructor(private readonly db: Db, private readonly accounts: Accounts, private readonly companies: Companies) {}

  @Post('individuals/register')
  async register(@CurrentIdentity() identity: Identity, @Body() body?: RegisterIndividualDto) {
    if (identity.emailVerified !== true) throw new UnauthorizedException('Verified email required');
    return this.db.$transaction(async (tx) => {
      const existingBySubject = await tx.user.findUnique({ where: { subject: identity.subject } });
      if (existingBySubject) {
        if (existingBySubject.email !== identity.email) throw new ConflictException('Identity requires verification by support');
        this.accounts.requireActive(existingBySubject, identity);
        await tx.patientProfile.createMany({ data: [{ userId: existingBySubject.id }], skipDuplicates: true });
        const profile = await tx.patientProfile.findUniqueOrThrow({ where: { userId: existingBySubject.id }, select: { id: true } });
        return {
          id: existingBySubject.id,
          email: existingBySubject.email,
          name: existingBySubject.displayName ?? identity.name,
          platformRole: existingBySubject.platformRole,
          patientId: profile.id,
        };
      }

      const pending = await tx.user.findUnique({ where: { email: identity.email } });
      if (pending) {
        if (!pending.subject.startsWith('pending:')) {
          throw new ConflictException('Identity requires verification by support');
        }
        const claim = await tx.user.updateMany({
          where: { id: pending.id, subject: pending.subject, email: identity.email },
          data: { subject: identity.subject, ...(pending.displayName ? {} : identity.name ? { displayName: identity.name } : {}) },
        });
        if (claim.count !== 1) throw new ConflictException('Account was claimed by another identity');
        const claimed = await tx.user.findUniqueOrThrow({ where: { id: pending.id } });
        this.accounts.requireActive(claimed, identity);
        await tx.patientProfile.createMany({ data: [{ userId: claimed.id }], skipDuplicates: true });
        const profile = await tx.patientProfile.findUniqueOrThrow({ where: { userId: claimed.id }, select: { id: true } });
        return {
          id: claimed.id,
          email: claimed.email,
          name: claimed.displayName ?? identity.name,
          platformRole: claimed.platformRole,
          patientId: profile.id,
        };
      }

      // Brand-new self-registration: enforce Gmail when REQUIRE_GMAIL_ACCOUNTS=true,
      // and allow registering as a Guest (awaiting Admin activation) when no companyCode is supplied.
      if (process.env.REQUIRE_GMAIL_ACCOUNTS === 'true' && !isGoogleEmail(identity.email)) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'GMAIL_REQUIRED',
          message: 'Registration requires a Google (Gmail) email address',
        });
      }

      const rawCode = body?.companyCode?.trim();
      const matched = rawCode ? await validateCompanyCode(tx, rawCode, identity.email) : null;
      if (rawCode && !matched) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'INVALID_COMPANY_CODE',
          message: 'Company code is invalid or expired',
        });
      }
      if (matched?.kind === 'invitation' && matched.invitation.role === 'ADMIN') {
        requireMfa(identity, true);
      }

      const userId = randomUUID();
      await tx.$executeRaw`INSERT INTO "User" (id, subject, email, "displayName")
        VALUES (${userId}::uuid, ${identity.subject}, ${identity.email}, ${identity.name}) ON CONFLICT DO NOTHING`;
      const user = await tx.user.findUnique({ where: { subject: identity.subject } });
      if (!user || user.email !== identity.email) throw new ConflictException('Identity requires verification by support');
      this.accounts.requireActive(user, identity);
      await tx.patientProfile.createMany({ data: [{ userId: user.id }], skipDuplicates: true });

      if (matched) {
        const role = matched.kind === 'invitation' ? matched.invitation.role : 'MEMBER';
        const membership = await tx.membership.create({
          data: { companyId: matched.company.id, userId: user.id, role },
          select: { id: true },
        });
        await tx.user.update({
          where: { id: user.id },
          data: { activatedAt: user.activatedAt ?? new Date() },
        });
        await syncGoldTierOnMembershipChange(tx, user.id);
        if (matched.kind === 'invitation') {
          await tx.invitation.update({ where: { id: matched.invitation.id }, data: { consumedAt: new Date() } });
          await tx.auditEvent.create({ data: { actorId: user.id, companyId: matched.company.id, resourceId: matched.invitation.id, action: 'invitation.accepted' } });
        } else {
          await tx.auditEvent.create({ data: { actorId: user.id, companyId: matched.company.id, resourceId: membership.id, action: 'membership.created' } });
        }
      } else {
        await tx.auditEvent.create({ data: { actorId: user.id, resourceId: user.id, action: 'guest.registered' } });
        const operators = await tx.user.findMany({
          where: { platformRole: 'OPERATOR', disabledAt: null },
          select: { id: true },
          take: 15,
        });
        for (const op of operators) {
          await createUserNotification(
            tx,
            op.id,
            'SYSTEM',
            'مستخدم ضيف جديد بانتظار التفعيل',
            `سجّل ${user.displayName || user.email} (${user.email}) كضيف عبر Gmail بانتظار ربطه بشركة وتفعيله.`,
            'OPERATOR',
          );
        }
      }

      const profile = await tx.patientProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
      return {
        id: user.id,
        email: user.email,
        name: user.displayName ?? identity.name,
        platformRole: user.platformRole,
        patientId: profile.id,
        isGuest: !matched && user.platformRole !== 'OPERATOR',
      };
    });
  }

  @Post('me/join-company')
  async joinCompany(@CurrentIdentity() identity: Identity, @Body() body: RegisterIndividualDto) {
    const user = await this.accounts.current(identity);
    const rawCode = body?.companyCode?.trim();
    if (!rawCode) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'COMPANY_CODE_REQUIRED',
        message: 'A valid company code is required',
      });
    }
    return this.db.$transaction(async (tx) => {
      const matched = await validateCompanyCode(tx, rawCode, user.email);
      if (!matched) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'INVALID_COMPANY_CODE',
          message: 'Company code is invalid or expired',
        });
      }
      if (matched.kind === 'invitation' && matched.invitation.role === 'ADMIN') {
        requireMfa(identity, true);
      }
      const role = matched.kind === 'invitation' ? matched.invitation.role : 'MEMBER';
      const existing = await tx.membership.findFirst({
        where: role === 'MEMBER'
          ? { userId: user.id, role: 'MEMBER', endedAt: null }
          : { companyId: matched.company.id, userId: user.id, role, endedAt: null },
        select: { id: true, companyId: true },
      });
      if (existing) {
        throw new ConflictException(
          existing.companyId === matched.company.id
            ? 'You already have an active membership in this company'
            : 'You already have an active membership in another company',
        );
      }
      const membership = await tx.membership.create({
        data: { companyId: matched.company.id, userId: user.id, role },
        select: { id: true, companyId: true, role: true, joinedAt: true },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { activatedAt: user.activatedAt ?? new Date() },
      });
      await syncGoldTierOnMembershipChange(tx, user.id);
      if (matched.kind === 'invitation') {
        await tx.invitation.update({ where: { id: matched.invitation.id }, data: { consumedAt: new Date() } });
        await tx.auditEvent.create({ data: { actorId: user.id, companyId: matched.company.id, resourceId: matched.invitation.id, action: 'invitation.accepted' } });
      } else {
        await tx.auditEvent.create({ data: { actorId: user.id, companyId: matched.company.id, resourceId: membership.id, action: 'membership.created' } });
      }
      return { joined: true, companyName: matched.company.name, membership };
    });
  }

  @Get('me')
  async me(@CurrentIdentity() identity: Identity) {
    const user = await this.accounts.current(identity);
    const profile = await this.db.patientProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { id: true } });
    const [entitlement, membership, doctorMemberships, callCenterMemberships] = await Promise.all([
      resolveEffectiveAiEntitlement(this.db, user.id),
      this.db.membership.findFirst({
        where: { userId: user.id, role: 'MEMBER', endedAt: null, company: { status: 'ACTIVE' } },
        select: { id: true, companyId: true, joinedAt: true, company: { select: { name: true, type: true, portalLabel: true, supportEmail: true, accentColor: true } } },
      }),
      this.db.membership.findMany({
        where: { userId: user.id, role: 'DOCTOR', endedAt: null, company: { status: 'ACTIVE' } },
        select: { id: true, companyId: true, company: { select: { id: true, name: true, type: true } } },
        take: 20,
      }),
      this.db.membership.findMany({
        where: { userId: user.id, role: { in: ['CALL_CENTER', 'ADMIN'] }, endedAt: null, company: { status: 'ACTIVE' } },
        select: { id: true, role: true, companyId: true, company: { select: { id: true, name: true, type: true } } },
        take: 20,
      }),
    ]);
    const isGuest = !user.activatedAt;
    return {
      id: user.id,
      email: user.email,
      name: user.displayName ?? identity.name,
      platformRole: user.platformRole,
      membershipTier: entitlement.storedTier,
      effectiveTier: entitlement.effectiveTier,
      aiEligible: entitlement.aiEligible,
      mfa: identity.mfa,
      patientId: profile.id,
      activatedAt: user.activatedAt,
      isGuest,
      membership,
      doctorMemberships: doctorMemberships.map((m) => ({
        id: m.id,
        companyId: m.company.id,
        companyName: m.company.name,
        companyType: m.company.type,
      })),
      callCenterMemberships: callCenterMemberships.map((m) => ({
        id: m.id,
        role: m.role,
        companyId: m.company.id,
        companyName: m.company.name,
        companyType: m.company.type,
      })),
    };
  }

  @Post('company-requests')
  async request(@CurrentIdentity() identity: Identity, @Body() body: CompanyRequest) {
    return this.companies.register(await this.accounts.current(identity), body.name);
  }

  @Get('company-requests')
  async requests(@CurrentIdentity() identity: Identity) {
    return this.companies.requests(await this.accounts.current(identity));
  }

  @Get('operations/company-requests')
  async queue(@CurrentIdentity() identity: Identity) {
    return this.companies.queue(await this.accounts.current(identity), identity);
  }

  @Post('operations/companies/:companyId/activate')
  async activate(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string, @Body() body?: InviteDelivery) {
    return this.companies.activate(await this.accounts.current(identity), identity, companyId, body?.delivery === 'manual');
  }

  @Get('company-workspace')
  async workspace(@CurrentIdentity() identity: Identity) {
    return this.companies.workspace(await this.accounts.current(identity), identity);
  }

  @Get('companies/:companyId/overview')
  async companyOverview(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.companies.overview(await this.accounts.current(identity), identity, companyId);
  }

  @Post('companies/:companyId/settings')
  async companySettings(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string, @Body() dto: CompanySettings) {
    return this.companies.settings(await this.accounts.current(identity), identity, companyId, {
      portalLabel: dto.portalLabel || null, supportEmail: dto.supportEmail || null, accentColor: dto.accentColor || null,
    });
  }

  @Post('companies/:companyId/join-code/rotate')
  async rotateJoinCode(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.companies.rotateJoinCode(await this.accounts.current(identity), identity, companyId);
  }

  @Get('companies/:companyId/memberships')
  async members(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.companies.members(await this.accounts.current(identity), identity, companyId);
  }

  @Get('companies/:companyId/invitations')
  async invitations(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.companies.invitations(await this.accounts.current(identity), identity, companyId);
  }

  @Post('companies/:companyId/invitations')
  async invite(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string, @Body() body: InviteMember) {
    return this.companies.invite(await this.accounts.current(identity), identity, companyId, body.email, body.delivery === 'manual', body.role ?? 'MEMBER');
  }

  @Post('companies/:companyId/invitations/:invitationId/revoke')
  async revokeInvitation(@CurrentIdentity() identity: Identity, @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.companies.revokeInvitation(await this.accounts.current(identity), identity, companyId, invitationId);
  }

  @Post('invitations/accept')
  async accept(@CurrentIdentity() identity: Identity, @Body() body: AcceptInvitation) {
    return this.companies.accept(await this.accounts.current(identity), identity, body.token);
  }

  @Post('companies/:companyId/memberships/:membershipId/end')
  async end(
    @CurrentIdentity() identity: Identity,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    return this.companies.endMembership(await this.accounts.current(identity), identity, companyId, membershipId);
  }
}

@Module({ controllers: [PublicController, PortalController, MedicalController, EmergencyController, BrowserAuth, AccountController, DoctorController, V2FeaturesController, ClinicDirectoryController, DirectoryOperationsController, AppointmentController],
  providers: [Db, Accounts, OidcGuard, Companies, InvitationsMail, PatientData, Emergency, ReminderDispatcher, ClinicDirectory, AppointmentService] })
export class AppModule {}
