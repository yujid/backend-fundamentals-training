import { z } from 'zod';
import { email } from '../common/email.schema.js';
import { LOGIN_RESEND_SECONDS, LOGIN_TTL_SECONDS } from './auth.constants.js';

const attemptId = z.guid();
const magicLinkToken = z.string()
  .regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[A-Za-z0-9_-]{43}$/i)
  .refine(token => {
    const [, secret] = token.split('.');
    return typeof secret === 'string' && Buffer.from(secret, 'base64url').toString('base64url') === secret;
  });
export const loginBody = z.strictObject({ email, password: z.string().min(1) });
export const confirmBody = z.xor([
  z.strictObject({ attemptId, code: z.string().length(6).regex(/^[0-9]{6}$/) }),
  z.strictObject({ token: magicLinkToken }),
]);
export const resendBody = z.strictObject({ attemptId });

const challenge = z.strictObject({
  method: z.enum(['otp', 'magic_link']),
  attemptId,
});
export const resendResponse = challenge.extend({
  expiresInSeconds: z.literal(LOGIN_TTL_SECONDS),
  resendAfterSeconds: z.literal(LOGIN_RESEND_SECONDS),
});
export const loginChallengeResponse = resendResponse.extend({ confirmationRequired: z.literal(true) });
export const authError = z.strictObject({ code: z.string() });
export const authRateError = authError.extend({ retryAfterSeconds: z.number().int().positive().optional() });
export const loginUnavailable = z.union([
  authError,
  challenge.extend({ confirmationRequired: z.literal(true), retryAfterSeconds: z.number().int().positive(), code: z.string() }),
]);

export type LoginDto = z.infer<typeof loginBody>;
export type ConfirmLoginDto = z.infer<typeof confirmBody>;
export type ResendLoginDto = z.infer<typeof resendBody>;
