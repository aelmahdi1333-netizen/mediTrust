import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  Body, Controller, ForbiddenException, Get, GoneException, NotFoundException, Optional, Post, Req, Res,
  ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { validateCompanyCode } from './companies.js';
import { Db, required } from './db.js';

class VerifyCompanyCodeDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(4, 80)
  code!: string;
}

class PasswordLoginDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(254)
  username!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;

  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(16)
  totp?: string;
}

export type WebRequest = {
  headers: { accept?: string; cookie?: string; origin?: string; authorization?: string; 'x-portal-request'?: string };
  query: Record<string, unknown>;
  method: string;
};
type WebResponse = { setHeader(name: string, value: string | string[]): void; redirect(url: string): void };
const session = 'medical_session';
const refreshCookie = 'medical_refresh';
const transaction = 'medical_login';
const loginLifetime = 300;
const registrationLifetime = 900;
const refreshLifetime = 604800;
type AuthIntent = 'login' | 'register' | 'google' | 'recover' | 'password';

function key() {
  const value = process.env.WEB_SESSION_KEY;
  if (!value || !/^[a-f\d]{64}$/i.test(value)) throw new ServiceUnavailableException('Web sign-in is not configured');
  return Buffer.from(value, 'hex');
}

function seal(value: string, purpose: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), nonce);
  cipher.setAAD(Buffer.from(purpose));
  return Buffer.concat([nonce, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

function open(value: string, purpose: string) {
  const data = Buffer.from(value, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('utf8');
}

function webOrigin() {
  const url = new URL(required('WEB_ORIGIN'));
  if (url.protocol !== 'https:' && (url.protocol !== 'http:' || process.env.NODE_ENV === 'production')) {
    throw new Error('WEB_ORIGIN must use HTTPS in production or HTTP in development');
  }
  return url.origin;
}

function cookies(request: WebRequest, name: string) {
  if (!request.headers.cookie) return [];
  const prefix = `${webOrigin().startsWith('https:') ? '__Host-' : ''}${name}=`;
  return request.headers.cookie.split(';').map((item) => item.trim()).filter((item) => item.startsWith(prefix))
    .map((item) => item.slice(prefix.length));
}

function cookie(request: WebRequest, name: string) {
  const values = cookies(request, name);
  return values.length === 1 ? values[0] : undefined;
}

function cookieHeader(name: string, value: string, age: number) {
  const secure = webOrigin().startsWith('https:');
  return `${secure ? '__Host-' : ''}${name}=${value}; Path=${secure ? '/' : '/v1'}; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function csrfAllowed(req: WebRequest) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
      (!cookies(req, session).length && !cookies(req, transaction).length)) return true;
  return req.headers.origin === webOrigin() && req.headers['x-portal-request'] === '1';
}

export function webAccessToken(req: WebRequest) {
  const value = cookie(req, session);
  if (!value) return undefined;
  try { return open(value, session); } catch { return undefined; }
}

async function metadata() {
  const issuer = required('OIDC_ISSUER');
  const origin = process.env.NODE_ENV === 'development' ? process.env.OIDC_DISCOVERY_ISSUER || issuer : issuer;
  const result = await fetch(`${origin.replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!result.ok) throw new ServiceUnavailableException('Identity provider unavailable');
  const data = await result.json() as { issuer?: unknown; authorization_endpoint?: unknown; token_endpoint?: unknown;
    authorization_response_iss_parameter_supported?: unknown };
  if (data.issuer !== issuer || typeof data.authorization_endpoint !== 'string' || typeof data.token_endpoint !== 'string') {
    throw new ServiceUnavailableException('Invalid identity provider');
  }
  for (const endpoint of [data.authorization_endpoint, data.token_endpoint]) {
    const url = new URL(endpoint);
    if (url.username || url.password || url.hash ||
        (url.protocol !== 'https:' && (url.protocol !== 'http:' || process.env.NODE_ENV === 'production'))) {
      throw new ServiceUnavailableException('Invalid identity endpoint');
    }
  }
  return { authorization: data.authorization_endpoint, token: data.token_endpoint,
    requireIssuer: data.authorization_response_iss_parameter_supported === true };
}

function acceptsSignInPage(request: WebRequest) {
  return request.headers.accept?.split(',').some((type) => type.split(';')[0].trim() === 'text/html');
}

export function assertPasswordFlowIdentity(accessToken: string, idToken?: unknown) {
  const tokens = [accessToken, ...(typeof idToken === 'string' ? [idToken] : [])];
  for (const token of tokens) {
    const parts = token.split('.');
    if (parts.length < 2) continue;
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
      const idp = typeof payload.identity_provider === 'string'
        ? payload.identity_provider.trim().toLowerCase()
        : typeof payload.idp === 'string'
          ? payload.idp.trim().toLowerCase()
          : '';
      if (idp && idp !== 'password' && idp !== 'local') {
        throw new ForbiddenException('Social identity providers are disabled; sign in with email and password');
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
    }
  }
}

@Controller('auth')
export class BrowserAuth {
  constructor(@Optional() private readonly db?: Db) {}

  @Get('options')
  options() {
    const selfService = process.env.IDENTITY_SMTP_PROVIDER !== 'disabled';
    return { google: selfService && process.env.WEB_OIDC_GOOGLE_ENABLED === 'true', selfService };
  }

  @Post('verify-company-code')
  async verifyCompanyCode(@Body() dto: VerifyCompanyCodeDto) {
    if (!this.db) throw new ServiceUnavailableException('Database unavailable');
    const matched = await validateCompanyCode(this.db, dto.code);
    if (!matched) throw new NotFoundException('Invalid or expired company code');
    return { valid: true, companyName: matched.company.name };
  }

  @Post('password-login')
  async passwordLogin(@Body() dto: PasswordLoginDto, @Res({ passthrough: true }) response: WebResponse) {
    let provider: Awaited<ReturnType<typeof metadata>>;
    try {
      provider = await metadata();
    } catch {
      throw new ServiceUnavailableException('Identity provider unavailable');
    }
    const body = new URLSearchParams({
      grant_type: 'password',
      client_id: required('WEB_OIDC_CLIENT_ID'),
      scope: 'openid email profile',
      username: dto.username,
      password: dto.password,
    });
    if (process.env.WEB_OIDC_CLIENT_SECRET) body.set('client_secret', process.env.WEB_OIDC_CLIENT_SECRET);
    if (dto.totp) body.set('totp', dto.totp);

    let exchange: Response;
    try {
      exchange = await fetch(provider.token, { method: 'POST', body, signal: AbortSignal.timeout(7000), redirect: 'error' });
    } catch {
      throw new ServiceUnavailableException('Identity provider unavailable');
    }

    let result: {
      access_token?: unknown;
      refresh_token?: unknown;
      token_type?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    } = {};
    try {
      result = await exchange.json() as typeof result;
    } catch {
      result = {};
    }

    if (!exchange.ok) {
      const errCode = String(result.error || '').toLowerCase();
      const errDesc = String(result.error_description || '').toLowerCase();
      if (
        errCode === 'unauthorized_client' ||
        errCode === 'unsupported_grant_type' ||
        errDesc.includes('not allowed for direct access') ||
        errDesc.includes('not fully set up')
      ) {
        return {
          signedIn: false,
          fallbackUrl: `/v1/auth/login?login_hint=${encodeURIComponent(dto.username)}`,
        };
      }
      if (errDesc.includes('disabled')) {
        throw new ForbiddenException('Account is disabled');
      }
      throw new UnauthorizedException('Invalid username or password');
    }

    if (result.token_type?.toLowerCase() !== 'bearer' || typeof result.access_token !== 'string' || result.access_token.length > 2700) {
      throw new ServiceUnavailableException('Invalid identity token response');
    }
    const maxSessionSeconds = Math.max(600, Number(process.env.SESSION_MAX_AGE_SECONDS || 86400));
    const expires = typeof result.expires_in === 'number' && result.expires_in > 0 ? Math.min(maxSessionSeconds, Math.floor(result.expires_in)) : 3600;
    const setCookies = [cookieHeader(transaction, '', 0), cookieHeader(session, seal(result.access_token, session), expires)];
    if (typeof result.refresh_token === 'string' && result.refresh_token.length > 0 && result.refresh_token.length <= 2700) {
      setCookies.push(cookieHeader(refreshCookie, seal(result.refresh_token, refreshCookie), refreshLifetime));
    }
    response.setHeader('Set-Cookie', setCookies);
    return { signedIn: true };
  }

  @Get('login')
  login(@Req() request: WebRequest, @Res() response: WebResponse) {
    return this.begin(request, response, 'login');
  }

  @Get('register')
  register(@Req() request: WebRequest, @Res() response: WebResponse) {
    return this.begin(request, response, 'register');
  }

  @Get('recover')
  recover(@Req() request: WebRequest, @Res() response: WebResponse) {
    return this.begin(request, response, 'recover');
  }

  @Get('google')
  google(@Req() request: WebRequest, @Res() response: WebResponse) {
    if (!this.options().google && acceptsSignInPage(request)) throw new GoneException('Google sign-in is disabled');
    return this.begin(request, response, 'google');
  }

  @Get('password')
  password(@Req() request: WebRequest, @Res() response: WebResponse) {
    return this.begin(request, response, 'password');
  }

  @Get('sessions')
  async sessions(@Res() response: WebResponse) {
    try {
      const url = new URL((await metadata()).authorization);
      const suffix = '/protocol/openid-connect/auth';
      if (!url.pathname.endsWith(suffix)) throw new Error('Unsupported account console');
      url.pathname = url.pathname.slice(0, -suffix.length) + '/account/account-security/device-activity';
      url.search = '';
      url.hash = '';
      return response.redirect(url.href);
    } catch {
      return response.redirect('/login?error=unavailable');
    }
  }

  private async begin(request: WebRequest, response: WebResponse, intent: AuthIntent) {
    const mode = request.query.mode;
    const explicitMode = mode === 'individual' || mode === 'company' || mode === 'operations' ? mode : undefined;
    const workspace = intent === 'register'
      ? 'individual'
      : (intent === 'login' || intent === 'password') && explicitMode
        ? explicitMode
        : 'auto';
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    let url: URL;
    try {
      const options = this.options();
      if (intent === 'google' && !options.google) throw new Error('Google sign-in is disabled');
      if ((intent === 'register' || intent === 'recover') && !options.selfService) {
        if (acceptsSignInPage(request)) return response.redirect('/login?error=managed');
        throw new Error('Self-service accounts are disabled');
      }
      if (intent === 'register' && this.db) {
        const rawCode = typeof request.query.code === 'string' ? request.query.code.trim() : '';
        if (rawCode) {
          const matched = await validateCompanyCode(this.db, rawCode);
          if (!matched) {
            if (acceptsSignInPage(request)) return response.redirect('/login?error=company_code');
            throw new ForbiddenException('Company code is invalid or expired');
          }
        }
      }
      url = new URL((await metadata()).authorization);
      if (intent === 'recover') {
        if (!url.pathname.endsWith('/protocol/openid-connect/auth')) throw new Error('Unsupported recovery endpoint');
        url.pathname = url.pathname.replace(/\/auth$/, '/forgot-credentials');
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      if (acceptsSignInPage(request)) return response.redirect('/login?error=unavailable');
      throw new ServiceUnavailableException('Identity provider unavailable');
    }
    for (const [name, value] of Object.entries({ response_type: 'code', client_id: required('WEB_OIDC_CLIENT_ID'),
      redirect_uri: `${webOrigin()}/v1/auth/callback`, scope: 'openid email profile', prompt: intent === 'register' ? 'create' : 'login', state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })) url.searchParams.set(name, value);
    if (intent === 'google') url.searchParams.set('kc_idp_hint', 'google');
    if (intent === 'password') url.searchParams.set('kc_action', 'UPDATE_PASSWORD');
    const loginHint = typeof request.query.login_hint === 'string' ? request.query.login_hint.trim().slice(0, 254) : '';
    if (intent === 'login' && loginHint) url.searchParams.set('login_hint', loginHint);
    const stepUp = intent === 'password' || (intent === 'login' && request.query.stepup === '1');
    if ((workspace !== 'individual' && workspace !== 'auto') || stepUp) {
      url.searchParams.set('acr_values', required('OIDC_MFA_ACR'));
      url.searchParams.set('max_age', '0');
    }
    const allowedReturnPages = [
      'account', 'support', 'timeline', 'emergency', 'booking',
      'clinic-catalog', 'platform-models', 'platform-accounts', 'platform-companies', 'platform-support', 'platform-analytics',
    ];
    const requestedPage = typeof request.query.page === 'string' ? request.query.page : '';
    const timeline = workspace === 'individual' && stepUp && requestedPage === 'timeline';
    const page = intent === 'password'
      ? 'account'
      : allowedReturnPages.includes(requestedPage)
        ? requestedPage
        : undefined;
    const lifetime = intent === 'register' || intent === 'recover' ? registrationLifetime : loginLifetime;
    const expiresAt = Date.now() + lifetime * 1000;
    response.setHeader('Set-Cookie', cookieHeader(transaction, seal(JSON.stringify({ state, verifier, workspace, page, timeline, expiresAt }), transaction), lifetime));
    response.redirect(url.href);
  }

  @Get('callback')
  async callback(@Req() request: WebRequest, @Res() response: WebResponse) {
    response.setHeader('Set-Cookie', cookieHeader(transaction, '', 0));
    try {
      const { state, verifier, workspace, page, timeline, expiresAt } = JSON.parse(open(cookie(request, transaction) ?? '', transaction));
      const { code, state: returnedState, iss } = request.query;
      if (typeof expiresAt !== 'number' || Date.now() >= expiresAt || state !== returnedState || typeof code !== 'string' ||
          (iss !== undefined && iss !== required('OIDC_ISSUER')) || !['auto', 'individual', 'company', 'operations'].includes(workspace)) throw new Error();
      const body = new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier,
        client_id: required('WEB_OIDC_CLIENT_ID'), redirect_uri: `${webOrigin()}/v1/auth/callback` });
      if (process.env.WEB_OIDC_CLIENT_SECRET) body.set('client_secret', process.env.WEB_OIDC_CLIENT_SECRET);
      const provider = await metadata();
      if (provider.requireIssuer && iss !== required('OIDC_ISSUER')) throw new Error();
      const exchange = await fetch(provider.token, { method: 'POST', body, signal: AbortSignal.timeout(7000), redirect: 'error' });
      if (!exchange.ok) throw new Error();
      const result = await exchange.json() as { access_token?: unknown; id_token?: unknown; refresh_token?: unknown; token_type?: string; expires_in?: number };
      if (result.token_type?.toLowerCase() !== 'bearer' || typeof result.access_token !== 'string' || result.access_token.length > 2700) throw new Error();
      assertPasswordFlowIdentity(result.access_token, result.id_token);
      const maxSessionSeconds = Math.max(600, Number(process.env.SESSION_MAX_AGE_SECONDS || 86400));
      const expires = typeof result.expires_in === 'number' && result.expires_in > 0 ? Math.min(maxSessionSeconds, Math.floor(result.expires_in)) : 3600;
      const setCookies = [cookieHeader(transaction, '', 0), cookieHeader(session, seal(result.access_token, session), expires)];
      if (typeof result.refresh_token === 'string' && result.refresh_token.length > 0 && result.refresh_token.length <= 2700) {
        setCookies.push(cookieHeader(refreshCookie, seal(result.refresh_token, refreshCookie), refreshLifetime));
      }
      response.setHeader('Set-Cookie', setCookies);
      const allowedReturnPages = [
        'account', 'support', 'timeline', 'emergency', 'booking',
        'clinic-catalog', 'platform-models', 'platform-accounts', 'platform-companies', 'platform-support', 'platform-analytics',
      ];
      const next = allowedReturnPages.includes(page) ? page : timeline === true ? 'timeline' : '';
      if (workspace === 'auto') {
        response.redirect(next ? `/?page=${next}` : '/');
      } else {
        response.redirect(`/?workspace=${workspace}${next ? `&page=${next}` : ''}`);
      }
    } catch {
      if (acceptsSignInPage(request)) return response.redirect('/login?error=callback');
      throw new UnauthorizedException('Sign-in could not be completed. Start a new sign-in.');
    }
  }

  @Post('refresh')
  async refreshSession(@Req() request: WebRequest, @Res({ passthrough: true }) response: WebResponse) {
    const sealedRefresh = cookie(request, refreshCookie);
    if (!sealedRefresh) throw new UnauthorizedException('Refresh token unavailable');
    let refreshToken: string;
    try {
      refreshToken = open(sealedRefresh, refreshCookie);
    } catch {
      response.setHeader('Set-Cookie', cookieHeader(refreshCookie, '', 0));
      throw new UnauthorizedException('Invalid refresh token');
    }
    try {
      const provider = await metadata();
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: required('WEB_OIDC_CLIENT_ID'),
      });
      if (process.env.WEB_OIDC_CLIENT_SECRET) body.set('client_secret', process.env.WEB_OIDC_CLIENT_SECRET);
      const exchange = await fetch(provider.token, { method: 'POST', body, signal: AbortSignal.timeout(7000), redirect: 'error' });
      if (!exchange.ok) throw new Error();
      const result = await exchange.json() as { access_token?: unknown; id_token?: unknown; refresh_token?: unknown; token_type?: string; expires_in?: number };
      if (result.token_type?.toLowerCase() !== 'bearer' || typeof result.access_token !== 'string' || result.access_token.length > 2700) throw new Error();
      assertPasswordFlowIdentity(result.access_token, result.id_token);
      const maxSessionSeconds = Math.max(600, Number(process.env.SESSION_MAX_AGE_SECONDS || 86400));
      const expires = typeof result.expires_in === 'number' && result.expires_in > 0 ? Math.min(maxSessionSeconds, Math.floor(result.expires_in)) : 3600;
      const setCookies = [cookieHeader(session, seal(result.access_token, session), expires)];
      if (typeof result.refresh_token === 'string' && result.refresh_token.length > 0 && result.refresh_token.length <= 2700) {
        setCookies.push(cookieHeader(refreshCookie, seal(result.refresh_token, refreshCookie), refreshLifetime));
      }
      response.setHeader('Set-Cookie', setCookies);
      return { refreshed: true, expiresIn: expires };
    } catch {
      response.setHeader('Set-Cookie', [cookieHeader(session, '', 0), cookieHeader(refreshCookie, '', 0)]);
      throw new UnauthorizedException('Session refresh failed');
    }
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) response: WebResponse, @Req() request?: WebRequest) {
    const expired = [cookieHeader(session, '', 0), cookieHeader(transaction, '', 0)];
    if (request && cookies(request, refreshCookie).length) {
      expired.push(cookieHeader(refreshCookie, '', 0));
    }
    response.setHeader('Set-Cookie', expired);
    return { signedOut: true };
  }
}
