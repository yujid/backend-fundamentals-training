interface SessionUi {
  onSessionExpired(): void;
  onUnavailable(): void;
}

// Share one instance across the client's protected requests.
export function createProtectedFetch(apiOrigin: string, ui: SessionUi) {
  let pending: Promise<Response> | undefined;
  let generation = 0;

  async function refresh() {
    console.info({ event: 'session_refresh', result: 'started' });

    try {
      const response = await fetch(new URL('/auth/refresh', apiOrigin), {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Protection': '1' },
      });

      console.info({ event: 'session_refresh', status: response.status });

      if (response.status === 204) generation++;
      if (response.status === 401) ui.onSessionExpired();
      if (response.status === 503) ui.onUnavailable();

      return response;
    } catch (error) {
      console.info({ event: 'session_refresh', result: 'failed' });
      throw error;
    } finally {
      pending = undefined;
    }
  }

  return async (path: string, options: RequestInit = {}) => {
    const url = new URL(path, apiOrigin);

    if (url.origin !== new URL(apiOrigin).origin)
      throw new Error('Invalid API origin');

    const headers = new Headers(options.headers);

    if (!['GET', 'HEAD'].includes(options.method?.toUpperCase() ?? 'GET')) {
      headers.set('X-CSRF-Protection', '1');
    }

    const send = () =>
      fetch(url, { ...options, headers, credentials: 'include' });

    const sentAt = generation;
    const response = await send();

    if (response.status !== 401 || options.body instanceof ReadableStream)
      return response;

    const error = (await response
      .clone()
      .json()
      .catch(() => null)) as { code?: string } | null;

    if (error?.code !== 'invalid_session') return response;

    // A concurrent refresh may already have replaced the cookies.
    if (sentAt === generation) {
      const result = await (pending ??= refresh());

      if (result.status !== 204) return result.clone();
    }

    const retry = await send();

    if (retry.status === 401) ui.onSessionExpired();

    return retry;
  };
}
