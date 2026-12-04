import { BadRequestException } from '@nestjs/common';
import type { OcrProvider } from './generated/prisma/client.js';

const selectableProviders = ['manual', 'local', 'openai', 'claude', 'gemini'] as const;
const aiProviderPriority = ['gemini', 'openai', 'claude', 'local'] as const;

export type SelectableOcrProvider = (typeof selectableProviders)[number];

export function needsExternalConsent(provider: string): provider is 'openai' | 'claude' | 'gemini' {
  return provider === 'openai' || provider === 'claude' || provider === 'gemini';
}

export function availableOcrProviders(extraProviders: Iterable<string> = []) {
  const configured = new Set((process.env.OCR_AVAILABLE_PROVIDERS ?? '').split(',').map((item) => item.trim()));
  for (const extra of extraProviders) configured.add(extra);
  return selectableProviders.filter((provider) => provider === 'manual' ||
    (configured.has(provider) && (!needsExternalConsent(provider) || process.env.OCR_EXTERNAL_APPROVED === 'true')));
}

export function defaultOcrProvider(
  providers: readonly string[],
  preferredDefault?: string | null,
): SelectableOcrProvider {
  if (
    preferredDefault &&
    preferredDefault !== 'manual' &&
    providers.includes(preferredDefault) &&
    (aiProviderPriority as readonly string[]).includes(preferredDefault)
  ) {
    return preferredDefault as SelectableOcrProvider;
  }
  for (const candidate of aiProviderPriority) {
    if (providers.includes(candidate)) return candidate;
  }
  return 'manual';
}

export function syntheticOcrEnabled() {
  return process.env.NODE_ENV !== 'production' && (process.env.OCR_PROVIDER ?? 'mock') === 'mock';
}

export type OcrSelection = { provider: OcrProvider; explicit: boolean; externalConsentAt: Date | null };

export function selectOcrProvider(value: unknown, consent: unknown, extraProviders: Iterable<string> = []): OcrSelection {
  if (value === undefined) {
    if (consent !== undefined) throw new BadRequestException('Select an external provider before granting consent');
    return { provider: syntheticOcrEnabled() ? 'mock' : 'manual', explicit: false, externalConsentAt: null };
  }
  const available = availableOcrProviders(extraProviders).find((provider) => provider === value);
  if (!available) throw new BadRequestException('Document processing provider is unavailable');
  const external = needsExternalConsent(available);
  if (external && consent !== '1') throw new BadRequestException('External document processing requires consent');
  if (!external && consent !== undefined) throw new BadRequestException('Consent applies to external providers only');
  return { provider: available, explicit: true, externalConsentAt: external ? new Date() : null };
}
