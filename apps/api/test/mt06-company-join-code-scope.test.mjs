import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCompanyCode } from '../../../dist/companies.js';
import { AccountController } from '../../../dist/account.controller.js';

test('MT-06: validateCompanyCode rejects expired join codes and accepts unexpired ones', async () => {
  const expiredDb = {
    company: {
      findFirst: async () => ({
        id: 'c1',
        name: 'Acme',
        status: 'ACTIVE',
        joinCode: 'MT-AAAA-BBBB',
        joinCodeExpiresAt: new Date(Date.now() - 60_000),
      }),
    },
    invitation: { findUnique: async () => null },
  };
  assert.equal(await validateCompanyCode(expiredDb, 'MT-AAAA-BBBB'), null);

  const validDb = {
    company: {
      findFirst: async () => ({
        id: 'c1',
        name: 'Acme',
        status: 'ACTIVE',
        joinCode: 'MT-CCCC-DDDD',
        joinCodeExpiresAt: new Date(Date.now() + 86_400_000),
      }),
    },
    invitation: { findUnique: async () => null },
  };
  const ok = await validateCompanyCode(validDb, 'MT-CCCC-DDDD');
  assert.equal(ok?.kind, 'join_code');
  assert.equal(ok?.company.id, 'c1');
});

test('MT-06: platform operator without company ADMIN membership never receives joinCode in company list', async () => {
  const db = {
    company: {
      findMany: async () => [
        {
          id: 'c1',
          name: 'Co A',
          type: 'COMPANY',
          status: 'ACTIVE',
          joinCode: 'MT-SECRET-1',
          joinCodeExpiresAt: new Date(Date.now() + 86_400_000),
          portalLabel: null,
          supportEmail: null,
          accentColor: null,
          createdAt: new Date(),
          activatedAt: new Date(),
          requester: { email: 'req@a.com' },
          memberships: [],
        },
        {
          id: 'c2',
          name: 'Co B',
          type: 'COMPANY',
          status: 'ACTIVE',
          joinCode: 'MT-SECRET-2',
          joinCodeExpiresAt: new Date(Date.now() + 86_400_000),
          portalLabel: null,
          supportEmail: null,
          accentColor: null,
          createdAt: new Date(),
          activatedAt: new Date(),
          requester: { email: 'req@b.com' },
          memberships: [],
        },
      ],
    },
    membership: {
      findMany: async () => [{ companyId: 'c2' }],
    },
  };
  const accounts = { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) };
  const ctrl = new AccountController(db, accounts, {});
  const list = await ctrl.companies({ sub: 'op', mfa: true, mfaAt: Math.floor(Date.now() / 1000) });

  assert.equal('joinCode' in list[0], false, 'operator without ADMIN membership in Co A must not see its joinCode');
  assert.equal(list[1].joinCode, 'MT-SECRET-2', 'operator who IS ADMIN of Co B may see Co B joinCode');
});
