import { expect } from '@jest/globals';
import { createTestApp } from './create-test-app';

it('checks migrated tables and serves the OpenAPI contract', async () => {
  const { request } = await createTestApp();
  const health = await request('/health', { method: 'GET' });
  expect(health.status).toBe(200);
  expect(health.json()).toMatchObject({
    status: 'ok',
    details: { postgres: { status: 'up' } },
  });
  const spec = await request('/openapi.json', { method: 'GET' });
  expect(spec.status).toBe(200);
  const api = spec.json();
  expect(api).toMatchObject({
    openapi: '3.1.0',
    paths: {
      '/users/{userId}': {
        get: { security: [{ access_token: [] }] },
        patch: { security: [{ access_token: [] }] },
      },
      '/users/{userId}/email-change': {
        post: { responses: { 202: expect.anything(), 503: expect.anything() } },
      },
      '/users/{userId}/email-change/resend': {
        post: { security: [{ access_token: [] }] },
      },
      '/users/{userId}/photo': {
        put: {
          requestBody: {
            content: { 'multipart/form-data': expect.anything() },
          },
          responses: { 413: expect.anything(), 415: expect.anything() },
        },
        delete: { responses: { 204: expect.anything() } },
        get: {
          security: [{ access_token: [] }],
          parameters: [
            {
              name: 'userId',
              in: 'path',
              required: true,
              schema: { pattern: '^[A-Za-z0-9_-]{1,128}$' },
            },
          ],
          responses: {
            400: expect.anything(),
            401: expect.anything(),
            403: expect.anything(),
            404: expect.anything(),
            429: expect.anything(),
            200: {
              content: { 'image/webp': { schema: { format: 'binary' } } },
            },
            503: { content: { 'application/json': expect.anything() } },
          },
        },
      },
      '/auth/refresh': { post: { security: [{ refresh_token: [] }] } },
      '/admin/rbac/roles': {
        get: { security: [{ access_token: [] }] },
        post: { security: [{ access_token: [] }] },
      },
      '/admin/rbac/users/{userId}/roles': {
        put: { security: [{ access_token: [] }] },
      },
      '/auth/login': {
        post: {
          responses: { 204: { headers: { 'Set-Cookie': expect.anything() } } },
        },
      },
    },
  });
  for (const path of [
    '/auth/register/confirm',
    '/auth/login/confirm',
    '/users/{userId}/email-change/confirm',
  ]) {
    expect(api).toHaveProperty(
      [
        'paths',
        path,
        'post',
        'requestBody',
        'content',
        'application/json',
        'schema',
        'oneOf',
        'length',
      ],
      2,
    );
  }
  expect(api).toHaveProperty(
    'components.schemas.ConfirmationRequiredDto.properties.attemptId',
  );
});
