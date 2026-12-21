import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectOcrProvider } from '../../../dist/ocr-policy.js';

test('D9: server rejects external OCR provider when consent is omitted or false', () => {
  const prev = process.env.OCR_EXTERNAL_APPROVED;
  process.env.OCR_EXTERNAL_APPROVED = 'true';
  try {
    assert.throws(() => selectOcrProvider('gemini', undefined, ['manual', 'gemini']), /consent/i);
    assert.throws(() => selectOcrProvider('gemini', '0', ['manual', 'gemini']), /consent/i);
    const ok = selectOcrProvider('gemini', '1', ['manual', 'gemini']);
    assert.equal(ok.provider, 'gemini');
    assert.ok(ok.externalConsentAt instanceof Date);
  } finally {
    if (prev === undefined) delete process.env.OCR_EXTERNAL_APPROVED;
    else process.env.OCR_EXTERNAL_APPROVED = prev;
  }
});

test('D9: DoctorWorkspace shows inline consent error and never sends consent=1 when unticked', () => {
  const src = readFileSync(new URL('../../web/src/doctor-and-share.jsx', import.meta.url), 'utf8');
  assert.equal(src.includes('if (external && consent) params.set("consent", "1")'), true);
  assert.equal(src.includes('يجب الموافقة على إرسال الصورة لمزوّد القراءة الذكية المختار قبل الإرسال.'), true);
});

test('D9: DoctorWorkspace never auto-ticks consent; only the checkbox sets it', () => {
  const src = readFileSync(new URL('../../web/src/doctor-and-share.jsx', import.meta.url), 'utf8');
  assert.equal(src.includes('setConsent(next === "openai"'), false);
  assert.equal(src.includes('setConsent(nextDefault === "openai"'), false);
  assert.equal(src.includes('setConsent(e.target.checked)'), true);
});
