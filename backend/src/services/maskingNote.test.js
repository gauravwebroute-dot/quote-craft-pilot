import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePartPrice, maskingRequiredByNote } from './pricingEngine.js';
import { DEFAULT_RATE_CARD } from '../config/rateCard.js';

test('masking words in the drawing notes count as masking required', () => {
  for (const t of ['MASK PER DRAWING; MASK PRIOR TO COATING', 'Masking required', 'masked areas per print', 'Mask threads'])
    assert.equal(maskingRequiredByNote(t), true, t);
});

test('negations, empty and NOT_SPECIFIED do not count', () => {
  for (const t of ['NOT_SPECIFIED', '', null, undefined, 'No masking required', 'do not mask', 'Masking: none', 'None (per scope of work)', 'Required (per scope of work)'])
    assert.equal(maskingRequiredByNote(t), false, String(t));
});

const base = { partNumber: 'P1', partName: 'Plate', quantity: 5, totalSurfaceAreaSqIn: 100, coatingAreaSqIn: 100, maskingAreaSqIn: 0, coatingBom: { process: 'Powder' } };
const masking = (bomMasking) =>
  calculatePartPrice({ ...base, coatingBom: { ...base.coatingBom, masking: bomMasking } }, structuredClone(DEFAULT_RATE_CARD), {}, {}).breakdown.masking;

test('"MASK PER DRAWING" turns masking on and charges it on the total area', () => {
  const on = masking('MASK PER DRAWING; MASK PRIOR TO COATING');
  assert.ok(on.cost > 0, 'masking is charged');
  assert.match(on.rateText, /masked area could not be measured/);
  const off = masking('NOT_SPECIFIED');
  assert.equal(off.cost, 0);
  assert.match(off.rateText, /no masking required/);
});

test('a measured masked area keeps the normal text without the review note', () => {
  const r = calculatePartPrice({ ...base, maskingAreaSqIn: 10, coatingBom: { process: 'Powder', masking: 'MASK PER DRAWING' } }, structuredClone(DEFAULT_RATE_CARD), {}, {}).breakdown.masking;
  assert.ok(r.cost > 0);
  assert.doesNotMatch(r.rateText, /could not be measured/);
});

test('"do not coat" counts as masking required, but plain negations still do not', () => {
  assert.equal(maskingRequiredByNote('DO NOT COAT INSIDE BORE'), true);
  assert.equal(maskingRequiredByNote('Do not coat threads'), true);
  assert.equal(maskingRequiredByNote('no masking required'), false);
  assert.equal(maskingRequiredByNote('Coat all surfaces'), false);
});
