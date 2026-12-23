import { expect, it } from 'vitest';
import { isCronRequest } from './cron-auth';

it('lets in only the configured secret', () => {
  expect(isCronRequest('Bearer s3cret-value-long', 's3cret-value-long')).toBe(true);
  expect(isCronRequest('Bearer other', 's3cret-value-long')).toBe(false);
  expect(isCronRequest('s3cret-value-long', 's3cret-value-long')).toBe(false);
  expect(isCronRequest(null, 's3cret-value-long')).toBe(false);
  expect(isCronRequest('Bearer undefined', undefined)).toBe(false);
  expect(isCronRequest('Bearer ', '')).toBe(false);
});
