import { expect, it } from 'vitest';
import { normalizePhone } from '../routes/public';

it('normalise les numéros camerounais et internationaux', () => {
  expect(normalizePhone('677 00 00 00')).toBe('+237677000000');
  expect(normalizePhone('+237 6 77 00 00 00')).toBe('+237677000000');
  expect(normalizePhone('00237677000000')).toBe('+237677000000');
  expect(normalizePhone('12')).toBeNull();
});
