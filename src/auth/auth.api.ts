import {
  authError, authRateError, confirmBody, loginBody, loginChallengeResponse,
  loginUnavailable, resendBody, resendResponse,
} from './auth.dto.js';

const errors = { 400: authError, 401: authError, 403: authError, 429: authRateError, 503: authError };

export const login = {
  path: '/auth/login',
  summary: 'Sign in with email and password',
  body: loginBody,
  setsCookies: true,
  response: { ...errors, 204: undefined, 202: loginChallengeResponse, 503: loginUnavailable },
};

export const confirm = {
  path: '/auth/login/confirm',
  summary: 'Confirm sign-in',
  body: confirmBody,
  setsCookies: true,
  response: { ...errors, 204: undefined },
};

export const resend = {
  path: '/auth/login/resend',
  summary: 'Resend a sign-in confirmation',
  body: resendBody,
  response: { 202: resendResponse, 400: authError, 403: authError, 429: authRateError, 503: authRateError },
};

export const refresh = {
  path: '/auth/refresh',
  summary: 'Refresh session cookies',
  setsCookies: true,
  response: { 204: undefined, 401: authError, 403: authError, 429: authRateError, 503: authError },
};

export const logout = {
  path: '/auth/logout',
  summary: 'Clear session cookies',
  setsCookies: true,
  response: { 204: undefined, 403: authError },
};
