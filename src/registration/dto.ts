import { z } from 'zod';
import { CONFIRMATION_TTL_SECONDS, RESEND_DELAY_SECONDS } from './registration.constants.js';

const emailPattern = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const email = z.string().trim().toLowerCase().check(z.email({ pattern: emailPattern })).max(254);
const uuid = z.guid();
const passwordLength = { minLength: 8, maxLength: 128 };
const password = z.string()
  .regex(/(?=[\s\S]*\p{L})(?=[\s\S]*\p{Nd})/u)
  .refine(value => {
    const length = [...value].length;
    return length >= passwordLength.minLength && length <= passwordLength.maxLength;
  })
  .meta({
    ...passwordLength,
    description: '8–128 Unicode characters, with at least one letter and one digit. Whitespace is preserved.',
  });

export const registerBody = z.strictObject({ email, password });
export const confirmBody = z.xor([
  z.strictObject({ attemptId: uuid, code: z.string().length(6).regex(/^[0-9]{6}$/) }),
  z.strictObject({ token: z.string().length(43).regex(/^[A-Za-z0-9_-]{43}$/) }),
]);
export const resendBody = z.strictObject({ email });

const confirmationMethod = z.enum(['otp', 'magic_link']);
export const activeUserResponse = z.strictObject({ id: uuid, email, status: z.literal('active') });
export const confirmationRequiredResponse = z.strictObject({
  confirmationRequired: z.literal(true),
  method: confirmationMethod,
  attemptId: uuid,
  expiresInSeconds: z.literal(CONFIRMATION_TTL_SECONDS),
  resendAfterSeconds: z.literal(RESEND_DELAY_SECONDS),
});
export const errorResponse = z.strictObject({ code: z.string() });
export const rateLimitResponse = errorResponse.extend({ retryAfterSeconds: z.number().int().min(1).optional() });

export type RegisterDto = z.infer<typeof registerBody>;
export type ConfirmRegistrationDto = z.infer<typeof confirmBody>;
export type ResendRegistrationDto = z.infer<typeof resendBody>;
export type ActiveUserDto = z.infer<typeof activeUserResponse>;
export type ConfirmationRequiredDto = z.infer<typeof confirmationRequiredResponse>;
export type ConfirmationMethod = z.infer<typeof confirmationMethod>;
