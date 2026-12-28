import test from 'node:test';
import assert from 'node:assert/strict';
import { explainFrequencyAr, explainRowForPatient } from '../../web/src/ocr-explain.js';

test('explainFrequencyAr: never doubles dose and handles every known shorthand safely', () => {
  assert.equal(explainFrequencyAr('١×٢'), 'وحدة واحدة مرتين يومياً');
  assert.equal(explainFrequencyAr('1x2'), 'وحدة واحدة مرتين يومياً');
  assert.equal(explainFrequencyAr('٢×٢'), 'وحدتان مرتين يومياً');
  assert.equal(explainFrequencyAr('١/٢×٢'), 'نصف وحدة مرتين يومياً');
  assert.equal(explainFrequencyAr('×٢'), 'مرتين يومياً (الكمية في المرة غير واضحة — يحتاج مراجعة)');
  assert.equal(explainFrequencyAr('١ م ×٢'), 'ملعقة واحدة مرتين يومياً');
  assert.equal(explainFrequencyAr('OD'), 'مرة واحدة يومياً');
  assert.equal(explainFrequencyAr('QD'), 'مرة واحدة يومياً');
  assert.equal(explainFrequencyAr('BID'), 'مرتين يومياً');
  assert.equal(explainFrequencyAr('TID'), '3 مرات يومياً');
  assert.equal(explainFrequencyAr('QID'), '4 مرات يومياً');
  assert.equal(explainFrequencyAr('PRN'), 'عند اللزوم');
  assert.ok(explainFrequencyAr('مساءً').includes('مساءً'));
  assert.ok(explainFrequencyAr('صباحاً').includes('صباحاً'));
});

test('explainFrequencyAr: marks unknown or ambiguous shorthand as needing review without inventing numbers', () => {
  const unknown = explainFrequencyAr('5×9');
  assert.ok(unknown.includes('غير واضح في المستند'));
  assert.ok(unknown.includes('يحتاج مراجعة'));
  const weird = explainFrequencyAr('abc/??');
  assert.ok(weird.includes('غير واضح في المستند'));
  assert.ok(weird.includes('يحتاج مراجعة'));
});

test('explainRowForPatient: rejects plainExplanationAr that contradicts saved form or invents missing form', () => {
  const sprayWithSpoonProse = explainRowForPatient('PRESCRIPTION', {
    title: 'Flix',
    details: { form: 'بخاخ', dose: '١ بخة', frequency: 'مرتين يومياً', duration: null },
    plainExplanationAr: 'ملعقة، ٢ مرة في اليوم، قبل النوم',
  });
  assert.ok(sprayWithSpoonProse.includes('بخاخ'));
  assert.ok(!sprayWithSpoonProse.includes('ملعقة'));

  const nullFormWithTabletProse = explainRowForPatient('PRESCRIPTION', {
    title: 'Klacid 250',
    details: { strength: '250', form: null, dose: null, frequency: '١×٢', duration: null },
    plainExplanationAr: '٢ قرص/كبسولة، ٢ مرة في اليوم، بعد الأكل',
  });
  assert.ok(nullFormWithTabletProse.includes('وحدة واحدة مرتين يومياً'));
  assert.ok(!nullFormWithTabletProse.includes('٢ قرص'));
  assert.ok(nullFormWithTabletProse.includes('يحتاج مراجعة'));

  const validSprayProse = explainRowForPatient('PRESCRIPTION', {
    title: 'Flix',
    details: { form: 'بخاخ', dose: '١ بخة', frequency: 'مرتين يومياً', duration: null },
    plainExplanationAr: 'دواء Flix (بخاخة) - الجرعة: بخة واحدة مرتين يومياً.',
  });
  assert.equal(validSprayProse, 'دواء Flix (بخاخة) - الجرعة: بخة واحدة مرتين يومياً.');
});
