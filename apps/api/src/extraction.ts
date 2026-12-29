import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { PrismaPg } from '@prisma/adapter-pg';
import { readBoundedBytes } from './bounded-body.js';
import { databaseConnectionString, required } from './db.js';
import { PrismaClient, type DocumentKind, type OcrProvider } from './generated/prisma/client.js';
import { decryptModelApiKey } from './model-secrets.js';
import { claudeExtraction, geminiExtraction, localExtraction } from './ocr-adapters.js';
import {
  classificationInstructions, classificationOutputShape, EXTRACTION_SCHEMA_VERSION, maxProviderResponseBytes,
  ocrInstructions, ocrOutputShape, parseClassificationOutput, parseOcrOutput, type DetectedDocumentType, type OcrResult,
} from './ocr-output.js';
import { availableOcrProviders, needsExternalConsent, syntheticOcrEnabled } from './ocr-policy.js';
import { PrivateImages } from './storage.js';

const attemptLimit = 3;
const leaseSeconds = 120;
const leaseHeartbeatMs = 30_000;
const maxRetryBackoffMs = 300_000;

export function retryBackoffMs(attempt: number, random: () => number = Math.random): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const base = Math.min(maxRetryBackoffMs, 10_000 * (2 ** (safeAttempt - 1)));
  const jitter = Math.floor(base * 0.2 * Math.max(0, Math.min(1, random())));
  return base + jitter;
}

export function workerConcurrency(raw: string | undefined = process.env.WORKER_CONCURRENCY): number {
  const parsed = Number.parseInt(String(raw ?? '1'), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(8, parsed);
}
type Job = { id: string; kind: DocumentKind; mimeType?: string | null; objectKey: string; sha256: string; attempts: number;
  requestedProvider: OcrProvider | null; resolvedModelId?: string | null; aiTier?: string | null;
  externalConsentAt: Date | null; forcedDocumentType?: DetectedDocumentType | null };
type Adapter = { label: string; extract: (job: Job, image: Buffer, forcedType?: DetectedDocumentType) => Promise<OcrResult> };
const manualResult = (kind: DocumentKind): OcrResult => ({
  detectedType: kind,
  schemaVersion: EXTRACTION_SCHEMA_VERSION,
  rows: [],
  notes: ['MANUAL_REVIEW_REQUIRED'],
});

export function workerDatabase() {
  return new PrismaClient({ adapter: new PrismaPg({
    connectionString: databaseConnectionString('WORKER_DATABASE_URL'),
    connectionTimeoutMillis: 5000,
  }) });
}

function localEndpoint() {
  const endpoint = new URL(required('OLLAMA_OCR_URL'));
  const host = endpoint.hostname;
  const ip = isIP(host.replace(/^\[|\]$/g, ''));
  const privateHost = ['localhost', 'ollama', 'host.docker.internal'].includes(host) ||
    (ip === 4 && /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) ||
    (ip === 6 && (host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/i.test(host)));
  if (!privateHost || !['http:', 'https:'].includes(endpoint.protocol) || endpoint.pathname !== '/api/chat' ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('OLLAMA_OCR_URL must be a private Ollama endpoint ending in /api/chat');
  }
  return endpoint;
}

function extractionConfiguration() {
  const providers = new Map<OcrProvider, Adapter>([['manual', { label: 'manual', extract: async (job) => manualResult(job.kind) }]]);
  if (syntheticOcrEnabled()) {
    providers.set('mock', { label: 'mock', extract: async (job) => {
      if (job.sha256 !== process.env.OCR_MOCK_FIXTURE_SHA256) return manualResult(job.kind);
      return {
        detectedType: job.kind,
        schemaVersion: EXTRACTION_SCHEMA_VERSION,
        rows: job.kind === 'LAB_REPORT'
          ? [{ title: 'فحص تجريبي', details: { value: '12.5', unit: 'g/dL', range: null, flag: null } }]
          : [{ title: 'دواء تجريبي', details: { dose: null, frequency: 'مرة يوميًا' } }],
        notes: ['SYNTHETIC_FIXTURE'],
      };
    } });
  }
  for (const provider of availableOcrProviders()) {
    if (provider === 'openai') {
      const model = required('OPENAI_OCR_MODEL');
      const apiKey = required('OPENAI_API_KEY');
      providers.set(provider, { label: `openai:${model}`, extract: (job, image, forcedType) => openAiExtraction(model, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) });
    } else if (provider === 'claude') {
      const model = required('CLAUDE_OCR_MODEL');
      const apiKey = required('ANTHROPIC_API_KEY');
      providers.set(provider, { label: `claude:${model}`, extract: (job, image, forcedType) => claudeExtraction(model, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) });
    } else if (provider === 'gemini') {
      const model = process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-3.5-flash';
      const apiKey = required('GEMINI_API_KEY');
      providers.set(provider, { label: `gemini:${model}`, extract: (job, image, forcedType) => geminiExtraction(model, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) });
    } else if (provider === 'local') {
      const endpoint = localEndpoint();
      const model = required('OLLAMA_OCR_MODEL');
      providers.set(provider, { label: `local:${model}`, extract: (job, image, forcedType) => job.mimeType === 'application/pdf' ? Promise.resolve(manualResult(job.kind)) : localExtraction(endpoint, model, forcedType ?? job.kind, image, !forcedType) });
    }
  }
  return providers;
}

export async function openAiExtraction(
  model: string,
  apiKey: string,
  kind: DocumentKind | DetectedDocumentType,
  image: Buffer,
  mimeType: 'image/jpeg' | 'application/pdf' = 'image/jpeg',
  autoClassify = false,
): Promise<OcrResult> {
  const mediaPart = mimeType === 'application/pdf'
    ? { type: 'input_file', filename: 'report.pdf', file_data: `data:application/pdf;base64,${image.toString('base64')}` }
    : { type: 'input_image', image_url: `data:image/jpeg;base64,${image.toString('base64')}`, detail: 'high' };

  let targetType: DocumentKind | DetectedDocumentType = kind;
  if (autoClassify) {
    try {
      const clsRes = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(30_000), body: JSON.stringify({
          model, store: false, max_output_tokens: 128,
          instructions: classificationInstructions,
          input: [{ role: 'user', content: [{ type: 'input_text', text: 'Classify document type' }, mediaPart] }],
          text: { format: { type: 'json_schema', name: 'classify_document', strict: true, schema: classificationOutputShape() } },
        }),
      });
      if (clsRes.ok && clsRes.body) {
        const clsBody = await readBoundedBytes(clsRes.body, maxProviderResponseBytes, 'Provider response exceeds size limit');
        const clsPayload = JSON.parse(clsBody.toString('utf8')) as { output?: { content?: { type: string; text?: string }[] }[] };
        const clsText = clsPayload.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text;
        if (clsText) targetType = parseClassificationOutput(clsText) ?? kind;
      } else {
        await clsRes.body?.cancel().catch(() => undefined);
      }
    } catch {
      targetType = kind;
    }
  }

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(60_000), body: JSON.stringify({
      model, store: false, max_output_tokens: 2500,
      instructions: ocrInstructions,
      input: [{ role: 'user', content: [{ type: 'input_text', text: targetType }, mediaPart] }],
      text: { format: { type: 'json_schema', name: 'transcribed_document', strict: true, schema: ocrOutputShape(targetType) } },
    }),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Provider request failed');
  }
  const body = await readBoundedBytes(response.body, maxProviderResponseBytes, 'Provider response exceeds size limit');
  const payload = JSON.parse(body.toString('utf8')) as { status?: string; output?: { content?: { type: string; text?: string }[] }[] };
  const output = payload.output?.flatMap((item) => item.content ?? []).filter((item) => item.type === 'output_text');
  if (payload.status !== 'completed' || output?.length !== 1 || !output[0].text) throw new Error('Provider output unavailable');
  return parseOcrOutput(targetType, output[0].text);
}

export class ExtractionWorker {
  private readonly files = new PrivateImages();
  private readonly providers = extractionConfiguration();

  constructor(private readonly db: PrismaClient) {}

  private buildAdapterFromModel(dbModel: { provider: OcrProvider | null; modelId: string; apiKeyEncrypted: string | null; endpointUrl: string | null }): Adapter | undefined {
    const provider = dbModel.provider;
    if (!provider || provider === 'manual' || provider === 'mock') return undefined;
    const storedKey = dbModel.apiKeyEncrypted ? decryptModelApiKey(dbModel.apiKeyEncrypted) : null;
    if (provider === 'openai') {
      const apiKey = storedKey || process.env.OPENAI_API_KEY?.trim();
      if (apiKey) return { label: `openai:${dbModel.modelId}`, extract: (job, image, forcedType) => openAiExtraction(dbModel.modelId, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) };
    } else if (provider === 'claude') {
      const apiKey = storedKey || process.env.ANTHROPIC_API_KEY?.trim();
      if (apiKey) return { label: `claude:${dbModel.modelId}`, extract: (job, image, forcedType) => claudeExtraction(dbModel.modelId, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) };
    } else if (provider === 'gemini') {
      const apiKey = storedKey || process.env.GEMINI_API_KEY?.trim();
      if (apiKey) return { label: `gemini:${dbModel.modelId}`, extract: (job, image, forcedType) => geminiExtraction(dbModel.modelId, apiKey, forcedType ?? job.kind, image, job.mimeType === 'application/pdf' ? 'application/pdf' : 'image/jpeg', !forcedType) };
    } else if (provider === 'local') {
      const rawUrl = dbModel.endpointUrl?.trim() || process.env.OLLAMA_OCR_URL?.trim();
      if (rawUrl) {
        const endpoint = new URL(rawUrl);
        const host = endpoint.hostname;
        const ip = isIP(host.replace(/^\[|\]$/g, ''));
        const privateHost = ['localhost', 'ollama', 'host.docker.internal'].includes(host) ||
          (ip === 4 && /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) ||
          (ip === 6 && (host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/i.test(host)));
        if (!privateHost || !['http:', 'https:'].includes(endpoint.protocol) || endpoint.pathname !== '/api/chat' ||
            endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
          throw new Error('OLLAMA_OCR_URL must be a private Ollama endpoint ending in /api/chat');
        }
        return { label: `local:${dbModel.modelId}`, extract: (job, image, forcedType) => job.mimeType === 'application/pdf' ? Promise.resolve(manualResult(job.kind)) : localExtraction(endpoint, dbModel.modelId, forcedType ?? job.kind, image, !forcedType) };
      }
    }
    return undefined;
  }

  private async resolveProvider(requested: OcrProvider, resolvedModelId?: string | null): Promise<{ adapter?: Adapter; dbConfigured: boolean; effectiveProvider: OcrProvider }> {
    if (requested === 'manual' || requested === 'mock') {
      return { adapter: this.providers.get(requested), dbConfigured: false, effectiveProvider: requested };
    }
    if (resolvedModelId) {
      const exact = await this.db.aiModel?.findFirst?.({
        where: { id: resolvedModelId, target: 'SERVER_OCR', enabled: true },
      });
      if (exact?.provider) {
        const adapter = this.buildAdapterFromModel(exact);
        if (adapter) return { adapter, dbConfigured: true, effectiveProvider: exact.provider };
      }
    }
    const dbModel = await this.db.aiModel?.findFirst?.({
      where: { target: 'SERVER_OCR', provider: requested, enabled: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    if (dbModel?.provider) {
      const adapter = this.buildAdapterFromModel(dbModel);
      if (adapter) return { adapter, dbConfigured: true, effectiveProvider: dbModel.provider };
    }
    // Safe fallback to any enabled SERVER_OCR model with a valid key
    const fallbackModels = await this.db.aiModel?.findMany?.({
      where: { target: 'SERVER_OCR', enabled: true, provider: { not: null } },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      take: 10,
    }) ?? [];
    for (const candidate of fallbackModels) {
      if (!candidate.provider) continue;
      const adapter = this.buildAdapterFromModel(candidate);
      if (adapter) return { adapter, dbConfigured: true, effectiveProvider: candidate.provider };
    }
    return { adapter: this.providers.get(requested), dbConfigured: false, effectiveProvider: requested };
  }

  async tick(): Promise<boolean> {
    await this.db.$executeRaw`UPDATE "Document" SET status = 'FAILED', "failureReason" = COALESCE("failureReason", 'AI_PROCESSING_TIMEOUT'), "leaseId" = NULL, "leaseUntil" = NULL
      WHERE status = 'PROCESSING' AND "leaseUntil" <= now() AND attempts >= ${attemptLimit}`;
    const lease = randomUUID();
    const [job] = await this.db.$queryRaw<Job[]>`
      WITH candidate AS (
        SELECT id FROM "Document" WHERE attempts < ${attemptLimit} AND
          ((status = 'QUEUED' AND "availableAt" <= now()) OR (status = 'PROCESSING' AND "leaseUntil" <= now()))
        ORDER BY "availableAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      UPDATE "Document" AS d SET status = 'PROCESSING', attempts = d.attempts + 1,
        "leaseId" = ${lease}::uuid, "leaseUntil" = now() + ${leaseSeconds} * interval '1 second'
      FROM candidate WHERE d.id = candidate.id
      RETURNING d.id, d.kind::text, d."mimeType", d."objectKey", d.sha256, d.attempts, d."requestedProvider"::text, d."resolvedModelId"::text, d."aiTier"::text, d."externalConsentAt", d."forcedDocumentType"`;
    if (!job) return false;
    const requested = job.requestedProvider ?? 'manual';
    const { adapter: provider, dbConfigured, effectiveProvider } = await this.resolveProvider(requested, job.resolvedModelId);
    const externalApproved = process.env.OCR_EXTERNAL_APPROVED === 'true';
    const ineligible = needsExternalConsent(effectiveProvider) &&
      (!job.externalConsentAt || !externalApproved || (!availableOcrProviders().includes(effectiveProvider) && !dbConfigured));
    const where = { id: job.id, status: 'PROCESSING' as const, leaseId: lease };
    if (!provider || ineligible) {
      await this.db.document.updateMany({ where, data: { status: 'FAILED', failureReason: 'AI_MODEL_UNAVAILABLE', leaseId: null, leaseUntil: null } });
      return true;
    }
    const startedAt = Date.now();
    const heartbeat = setInterval(() => {
      void this.db.$executeRaw`
        UPDATE "Document"
        SET "leaseUntil" = now() + ${leaseSeconds} * interval '1 second'
        WHERE id = ${job.id}::uuid AND status = 'PROCESSING' AND "leaseId" = ${lease}::uuid
      `.catch(() => undefined);
    }, leaseHeartbeatMs);
    heartbeat.unref?.();
    try {
      const forcedType = job.forcedDocumentType ?? undefined;
      const result = await provider.extract(job, await this.files.read(job.objectKey, job.sha256), forcedType);
      const nextStatus =
        requested !== 'manual' && result.readFailed
          ? 'FAILED'
          : requested !== 'manual' && !forcedType && result.detectedType !== job.kind
            ? 'NEEDS_TYPE_CONFIRMATION'
            : 'REVIEW';
      await this.db.document.updateMany({ where, data: {
        status: nextStatus,
        failureReason: nextStatus === 'FAILED' ? 'AI_READ_FAILED' : null,
        forcedDocumentType: null,
        draft: JSON.parse(JSON.stringify(result)),
        provider: provider.label,
        version: { increment: 1 },
        leaseId: null,
        leaseUntil: null,
      } });
      console.info('OCR extraction completed', {
        jobId: job.id,
        tier: job.aiTier ?? null,
        provider: provider.label,
        status: nextStatus,
        durationMs: Date.now() - startedAt,
      });
    } catch (err) {
      const exhausted = job.attempts >= attemptLimit;
      const backoffMs = retryBackoffMs(job.attempts);
      console.error('OCR extraction failed', {
        jobId: job.id,
        tier: job.aiTier ?? null,
        provider: provider.label,
        attempt: job.attempts,
        backoffMs: exhausted ? 0 : backoffMs,
        durationMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : 'UnknownError',
      });
      await this.db.document.updateMany({ where, data: {
        status: exhausted ? 'FAILED' : 'QUEUED',
        failureReason: exhausted ? 'AI_PROCESSING_FAILED' : null,
        leaseId: null,
        leaseUntil: null,
        availableAt: new Date(Date.now() + backoffMs),
      } });
    } finally {
      clearInterval(heartbeat);
    }
    return true;
  }
}
