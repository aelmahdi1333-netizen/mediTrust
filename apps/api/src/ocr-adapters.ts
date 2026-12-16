import { readBoundedBytes } from './bounded-body.js';
import type { DocumentKind } from './generated/prisma/client.js';
import {
  classificationInstructions, classificationOutputShape, maxProviderResponseBytes, ocrInstructions,
  ocrOutputShape, parseClassificationOutput, parseOcrOutput, type DetectedDocumentType, type OcrResult,
} from './ocr-output.js';

const providerTimeoutMs = 90_000;
const maxOutputTokens = 4_096;
const maxClaudeBase64Bytes = 10_000_000;

async function providerJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`OCR provider request failed (HTTP ${response.status})`);
  }
  const bytes = await readBoundedBytes(response.body, maxProviderResponseBytes, 'OCR provider response exceeds size limit');
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Invalid OCR provider response');
  }
}

export async function claudeExtraction(
  model: string,
  apiKey: string,
  kind: DocumentKind | DetectedDocumentType,
  image: Buffer,
  mimeType: 'image/jpeg' | 'application/pdf' = 'image/jpeg',
  autoClassify = false,
): Promise<OcrResult> {
  if (4 * Math.ceil(image.length / 3) > maxClaudeBase64Bytes) throw new Error('Image exceeds the Claude provider limit');
  const headers = new Headers({
    'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json',
  });
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
  if (workspace) headers.set('anthropic-workspace-id', workspace);

  const mediaBlock = mimeType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: image.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.toString('base64') } };

  let targetType: DocumentKind | DetectedDocumentType = kind;
  if (autoClassify) {
    try {
      const clsRes = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(providerTimeoutMs),
        body: JSON.stringify({
          model, max_tokens: 128, system: classificationInstructions,
          messages: [{ role: 'user', content: [mediaBlock, { type: 'text', text: 'Classify document type' }] }],
          output_config: { format: { type: 'json_schema', schema: classificationOutputShape() } },
        }),
      });
      const clsPayload = await providerJson(clsRes) as { content?: Array<{ type?: unknown; text?: unknown } | null> } | null;
      const clsText = clsPayload?.content?.find((b) => b?.type === 'text')?.text;
      if (typeof clsText === 'string') {
        targetType = parseClassificationOutput(clsText) ?? kind;
      }
    } catch {
      targetType = kind;
    }
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(providerTimeoutMs),
    body: JSON.stringify({
      model, max_tokens: maxOutputTokens, system: ocrInstructions,
      messages: [{ role: 'user', content: [
        mediaBlock,
        { type: 'text', text: targetType },
      ] }],
      output_config: { format: { type: 'json_schema', schema: ocrOutputShape(targetType) } },
    }),
  });
  const payload = await providerJson(response) as { stop_reason?: unknown; content?: Array<{ type?: unknown; text?: unknown } | null> } | null;
  if (payload?.stop_reason !== 'end_turn' || !Array.isArray(payload.content)) throw new Error('Incomplete Claude OCR result');
  const blocks = payload.content.filter((block) => block?.type === 'text');
  const text = blocks[0]?.text;
  if (blocks.length !== 1 || typeof text !== 'string') throw new Error('Invalid Claude OCR result');
  return parseOcrOutput(targetType, text);
}

export async function localExtraction(
  endpoint: URL,
  model: string,
  kind: DocumentKind | DetectedDocumentType,
  image: Buffer,
  autoClassify = false,
): Promise<OcrResult> {
  // The worker validates the operator-configured origin. Check cloud settings before sending the image.
  const signal = AbortSignal.timeout(providerTimeoutMs);
  const statusResponse = await fetch(new URL('/api/status', endpoint), { redirect: 'error', signal });
  const status = await providerJson(statusResponse) as { cloud?: { disabled?: unknown } } | null;
  if (status?.cloud?.disabled !== true) throw new Error('Ollama cloud features must be disabled');

  let targetType: DocumentKind | DetectedDocumentType = kind;
  if (autoClassify) {
    try {
      const clsRes = await fetch(new URL('/api/chat', endpoint), {
        method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal,
        body: JSON.stringify({
          model, stream: false, think: false, format: classificationOutputShape(),
          options: { temperature: 0, num_predict: 128 },
          messages: [{ role: 'system', content: classificationInstructions }, { role: 'user', content: 'Classify document type', images: [image.toString('base64')] }],
        }),
      });
      const clsPayload = await providerJson(clsRes) as { message?: { content?: unknown } } | null;
      if (typeof clsPayload?.message?.content === 'string') {
        targetType = parseClassificationOutput(clsPayload.message.content) ?? kind;
      }
    } catch {
      targetType = kind;
    }
  }

  const response = await fetch(new URL('/api/chat', endpoint), {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal,
    body: JSON.stringify({
      model, stream: false, think: false, format: ocrOutputShape(targetType),
      options: { temperature: 0, num_predict: maxOutputTokens },
      messages: [{ role: 'system', content: ocrInstructions }, { role: 'user', content: targetType, images: [image.toString('base64')] }],
    }),
  });
  const payload = await providerJson(response) as {
    done?: unknown; done_reason?: unknown; remote_host?: unknown; remote_model?: unknown; message?: { role?: unknown; content?: unknown };
  } | null;
  if (payload?.done !== true || payload.done_reason !== 'stop' || payload.remote_host !== undefined || payload.remote_model !== undefined ||
      payload.message?.role !== 'assistant' || typeof payload.message.content !== 'string') {
    throw new Error('Invalid or incomplete Ollama OCR result');
  }
  return parseOcrOutput(targetType, payload.message.content);
}

function geminiModelCandidates(model: string): string[] {
  const normalized = model.trim() || 'gemini-3.5-flash';
  const list = [normalized];
  if (normalized === 'gemini-2.5-flash' || normalized === 'gemini-2.5-flash-lite') {
    list.push('gemini-3.5-flash', 'gemini-3.5-flash-lite');
  } else if (normalized === 'gemini-3.5-flash') {
    list.push('gemini-3.5-flash-lite');
  } else if (normalized === 'gemini-3.5-flash-lite') {
    list.push('gemini-3.5-flash');
  }
  return [...new Set(list)];
}

async function callGemini(model: string, apiKey: string, payloadBody: object) {
  const candidates = geminiModelCandidates(model);
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidateModel = candidates[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(providerTimeoutMs),
      body: JSON.stringify(payloadBody),
    });
    if ((response.status === 404 || response.status === 503) && i < candidates.length - 1) {
      await response.body?.cancel().catch(() => undefined);
      lastError = new Error(`Gemini model ${candidateModel} unavailable (HTTP ${response.status})`);
      continue;
    }
    return providerJson(response) as Promise<{
      candidates?: Array<{
        finishReason?: unknown;
        content?: { parts?: Array<{ text?: unknown; thought?: unknown } | null> };
      } | null>;
    } | null>;
  }
  throw lastError ?? new Error('Gemini provider request failed');
}

export async function geminiExtraction(
  model: string,
  apiKey: string,
  kind: DocumentKind | DetectedDocumentType,
  image: Buffer,
  mimeType: 'image/jpeg' | 'application/pdf' = 'image/jpeg',
  autoClassify = false,
): Promise<OcrResult> {
  let targetType: DocumentKind | DetectedDocumentType = kind;
  if (autoClassify) {
    try {
      const clsPayload = await callGemini(model, apiKey, {
        systemInstruction: { parts: [{ text: classificationInstructions }] },
        contents: [{
          role: 'user',
          parts: [
            { text: 'Classify document type' },
            { inlineData: { mimeType, data: image.toString('base64') } },
          ],
        }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 128,
          responseMimeType: 'application/json',
          responseJsonSchema: classificationOutputShape(),
        },
      });
      const clsParts = clsPayload?.candidates?.[0]?.content?.parts ?? [];
      const clsText = clsParts.find((p) => p && !p.thought && typeof p.text === 'string')?.text
        ?? clsParts.find((p) => typeof p?.text === 'string')?.text;
      if (typeof clsText === 'string') {
        targetType = parseClassificationOutput(clsText) ?? kind;
      }
    } catch {
      targetType = kind;
    }
  }

  const payload = await callGemini(model, apiKey, {
    systemInstruction: { parts: [{ text: ocrInstructions }] },
    contents: [{
      role: 'user',
      parts: [
        { text: targetType },
        { inlineData: { mimeType, data: image.toString('base64') } },
      ],
    }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens,
      responseMimeType: 'application/json',
      responseJsonSchema: ocrOutputShape(targetType),
    },
  });
  const candidate = payload?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts.find((p) => p && !p.thought && typeof p.text === 'string')?.text
    ?? parts.find((p) => typeof p?.text === 'string')?.text;
  if (!candidate || candidate.finishReason !== 'STOP' || typeof text !== 'string') {
    throw new Error(`Invalid or incomplete Gemini OCR result (finishReason=${String(candidate?.finishReason)})`);
  }
  return parseOcrOutput(targetType, text);
}

const reportQaInstructions = 'You are a helpful medical-record assistant. Answer the patient\'s question based ONLY on the supplied medical reports and record entries below. Reply clearly in the same language as the question (Arabic or English). Do not invent lab values, diagnoses, or medication doses that are not in the supplied data. Remind the patient briefly to consult their doctor for medical decisions.';

export async function geminiReportQa(model: string, apiKey: string, question: string, contextText: string): Promise<string> {
  const payload = await callGemini(model, apiKey, {
    systemInstruction: { parts: [{ text: reportQaInstructions }] },
    contents: [{
      role: 'user',
      parts: [{ text: `Patient reports and records:\n${contextText}\n\nQuestion:\n${question}` }],
    }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
  });
  const candidate = payload?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts.find((p) => p && !p.thought && typeof p.text === 'string')?.text
    ?? parts.find((p) => typeof p?.text === 'string')?.text;
  if (!candidate || typeof text !== 'string' || !text.trim()) {
    throw new Error('Invalid or incomplete Gemini answer');
  }
  return text.trim();
}

export async function openAiReportQa(model: string, apiKey: string, question: string, contextText: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(providerTimeoutMs),
    body: JSON.stringify({
      model,
      store: false,
      max_output_tokens: 1000,
      instructions: reportQaInstructions,
      input: [{ role: 'user', content: [{ type: 'input_text', text: `Patient reports and records:\n${contextText}\n\nQuestion:\n${question}` }] }],
    }),
  });
  const payload = await providerJson(response) as { status?: string; output?: Array<{ content?: Array<{ type?: string; text?: string }> }> } | null;
  const output = payload?.output?.flatMap((item) => item.content ?? []).filter((item) => item.type === 'output_text');
  const text = output?.[0]?.text;
  if (payload?.status !== 'completed' || typeof text !== 'string' || !text.trim()) {
    throw new Error('Invalid or incomplete OpenAI answer');
  }
  return text.trim();
}

export async function claudeReportQa(model: string, apiKey: string, question: string, contextText: string): Promise<string> {
  const headers = new Headers({
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
  });
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
  if (workspace) headers.set('anthropic-workspace-id', workspace);
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(providerTimeoutMs),
    body: JSON.stringify({
      model,
      max_tokens: 1000,
      system: reportQaInstructions,
      messages: [{ role: 'user', content: `Patient reports and records:\n${contextText}\n\nQuestion:\n${question}` }],
    }),
  });
  const payload = await providerJson(response) as { stop_reason?: unknown; content?: Array<{ type?: unknown; text?: unknown } | null> } | null;
  const text = payload?.content?.find((b) => b?.type === 'text')?.text;
  if (payload?.stop_reason !== 'end_turn' || typeof text !== 'string' || !text.trim()) {
    throw new Error('Invalid or incomplete Claude answer');
  }
  return text.trim();
}

export async function geminiDrugInteractionCheck(
  model: string,
  apiKey: string,
  contextText: string,
): Promise<{
  warnings: Array<{ severity: 'HIGH' | 'MEDIUM' | 'LOW'; title: string; detail: string; recommendation: string }>;
  summary: string;
}> {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['warnings', 'summary'],
    properties: {
      summary: { type: 'string' },
      warnings: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['severity', 'title', 'detail', 'recommendation'],
          properties: {
            severity: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
            title: { type: 'string' },
            detail: { type: 'string' },
            recommendation: { type: 'string' },
          },
        },
      },
    },
  };
  const payload = await callGemini(model, apiKey, {
    systemInstruction: {
      parts: [{
        text: 'You are a clinical pharmacist safety assistant. Review the patient allergies, active medications, conditions, and optional candidate drug below. Identify any drug-allergy conflicts, duplicate therapies, or clinically notable drug-drug interactions. Reply in clear Arabic with concise medical accuracy. Return empty warnings array if no notable conflicts are found. Never prescribe; always advise consulting the treating physician or pharmacist.',
      }],
    },
    contents: [{ role: 'user', parts: [{ text: contextText }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
    },
  });
  const candidate = payload?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts.find((p) => p && !p.thought && typeof p.text === 'string')?.text
    ?? parts.find((p) => typeof p?.text === 'string')?.text;
  if (!candidate || typeof text !== 'string') throw new Error('Drug interaction analysis unavailable');
  const parsed = JSON.parse(text) as { warnings?: unknown; summary?: unknown };
  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
        .slice(0, 12)
        .map((w) => ({
          severity: (w.severity === 'HIGH' || w.severity === 'MEDIUM' || w.severity === 'LOW' ? w.severity : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
          title: String(w.title ?? '').slice(0, 180),
          detail: String(w.detail ?? '').slice(0, 600),
          recommendation: String(w.recommendation ?? '').slice(0, 400),
        }))
    : [];
  return { warnings, summary: String(parsed.summary ?? '').slice(0, 1000) };
}
