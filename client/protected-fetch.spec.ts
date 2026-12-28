import { createProtectedFetch } from './protected-fetch';

const expired = () =>
  Response.json({ code: 'invalid_session' }, { status: 401 });

function setup() {
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  const fetch = jest.spyOn(globalThis, 'fetch');
  const ui = { onSessionExpired: jest.fn(), onUnavailable: jest.fn() };

  return {
    fetch,
    ui,
    request: createProtectedFetch('https://api.example.test', ui),
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('shares a refresh and replays each request once with credentials and CSRF', async () => {
  const { fetch, request } = setup();

  let resolve!: (response: Response) => void;
  const refresh = new Promise<Response>((done) => {
    resolve = done;
  });

  fetch
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(expired())
    .mockReturnValueOnce(refresh)
    .mockResolvedValue(new Response(null, { status: 204 }));

  const update = () => request('/documents', { method: 'PATCH', body: '{}' });
  const both = Promise.all([update(), update()]);

  await new Promise((done) => setImmediate(done));
  resolve(new Response(null, { status: 204 }));

  expect((await both).map((result) => result.status)).toEqual([204, 204]);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(fetch).toHaveBeenNthCalledWith(
    3,
    new URL('https://api.example.test/auth/refresh'),
    expect.objectContaining({ method: 'POST' }),
  );

  for (const [, init] of fetch.mock.calls) {
    expect(init?.credentials).toBe('include');
    expect(new Headers(init?.headers).get('x-csrf-protection')).toBe('1');
  }
});

it.each([401, 503])('stops on refresh status %i', async (status) => {
  const { fetch, request, ui } = setup();

  fetch
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(new Response(null, { status }));

  expect((await request('/documents')).status).toBe(status);
  expect(ui.onSessionExpired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  expect(ui.onUnavailable).toHaveBeenCalledTimes(status === 503 ? 1 : 0);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('ends the session on a second 401', async () => {
  const { fetch, request, ui } = setup();

  fetch
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(expired());

  expect((await request('/documents')).status).toBe(401);
  expect(ui.onSessionExpired).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([401, 403, 429, 503])(
  'does not refresh on unrelated errors (%i)',
  async (status) => {
    const { fetch, request } = setup();
    fetch.mockResolvedValueOnce(Response.json({ code: 'other' }, { status }));

    expect((await request('/documents')).status).toBe(status);
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it('never replays a stream or a lost response', async () => {
  const { fetch, request } = setup();

  fetch
    .mockResolvedValueOnce(expired())
    .mockRejectedValueOnce(new Error('offline'));

  expect(
    (
      await request('/documents', {
        method: 'POST',
        body: new ReadableStream(),
      })
    ).status,
  ).toBe(401);

  await expect(request('/documents')).rejects.toThrow('offline');
  expect(fetch).toHaveBeenCalledTimes(2);
});
