import {
  activeUserResponse,
  confirmationRequiredResponse,
  confirmBody,
  errorResponse,
  rateLimitResponse,
  registerBody,
  resendBody,
} from './registration.dto.js';

export const register = {
  path: '/auth/register',
  summary: 'Register an account',
  body: registerBody,
  response: {
    201: activeUserResponse,
    202: confirmationRequiredResponse,
    400: errorResponse,
    403: errorResponse,
    409: errorResponse,
    429: rateLimitResponse,
    503: errorResponse,
  },
};

export const confirm = {
  path: '/auth/register/confirm',
  summary: 'Confirm registration by code or link token',
  body: confirmBody,
  response: { 200: activeUserResponse, 400: errorResponse, 403: errorResponse, 429: rateLimitResponse, 503: errorResponse },
};

export const resend = {
  path: '/auth/register/resend',
  summary: 'Resend a pending registration confirmation',
  body: resendBody,
  response: { 202: confirmationRequiredResponse, 400: errorResponse, 403: errorResponse, 429: rateLimitResponse, 503: errorResponse },
};
