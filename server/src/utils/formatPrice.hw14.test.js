// AI-generated tests for formatPriceLabel, SDEV 3320 Week 14
import { describe, test, expect } from '@jest/globals';
import { formatPriceLabel } from './formatPrice.js';

const label = (price_min, price_max) => formatPriceLabel({ price_min, price_max });

describe('formatPriceLabel (Week 14)', () => {
  test('both prices null', () => {
    expect(label(null, null)).toBe('See Price on Official Seller');
  });
  test('both prices missing (undefined)', () => {
    expect(formatPriceLabel({})).toBe('See Price on Official Seller');
  });
  test('only a maximum price', () => {
    expect(label(null, 60)).toBe('See Price on Official Seller');
  });
  test('min and max of 0 is free', () => {
    expect(label(0, 0)).toBe('Free');
  });
  test('smallest paid price, one cent', () => {
    expect(label(0.01, 0.01)).toBe('$0.01');
  });
  test('same whole-dollar price', () => {
    expect(label(25, 25)).toBe('$25');
  });
  test('whole-dollar range', () => {
    expect(label(25, 60)).toBe('$25 - $60');
  });
  test('range with cents on one side', () => {
    expect(label(49.5, 60)).toBe('$49.50 - $60');
  });
  test('minimum of 0 with a paid maximum shows Free', () => {
    expect(label(0, 50)).toBe('Free');
  });
  test('minimum with a null maximum shows the single price', () => {
    expect(label(25, null)).toBe('$25');
  });
});
