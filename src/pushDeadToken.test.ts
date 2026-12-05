import { describe, expect, it } from 'vitest';
import { isDeadTokenError } from './push';

describe('isDeadTokenError', () => {
  it('drops a device only when FCM says its token is gone', () => {
    expect(isDeadTokenError('messaging/registration-token-not-registered')).toBe(true);
    expect(isDeadTokenError('messaging/invalid-registration-token')).toBe(true);
  });
  it('keeps the device when the message itself was refused', () => {
    expect(isDeadTokenError('messaging/invalid-argument')).toBe(false);
    expect(isDeadTokenError('messaging/internal-error')).toBe(false);
    expect(isDeadTokenError('')).toBe(false);
  });
});
