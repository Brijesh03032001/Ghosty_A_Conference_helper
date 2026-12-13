import { guardedFetch, isOnline, useNetworkStore } from '../useNetworkStore';

describe('simulate offline', () => {
  const realFetch = global.fetch;
  beforeEach(() => {
    global.fetch = jest.fn(() => Promise.resolve(new Response('ok'))) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    useNetworkStore.setState({ connected: true, simulateOffline: false });
  });

  it('fails every request the way a dropped connection does', async () => {
    useNetworkStore.setState({ simulateOffline: true });
    await expect(guardedFetch('https://example.supabase.co/rest/v1/contacts')).rejects.toThrow(
      new TypeError('Network request failed')
    );
    expect(global.fetch).not.toHaveBeenCalled();
    expect(isOnline()).toBe(false);
  });

  it('passes requests through otherwise', async () => {
    await guardedFetch('https://example.supabase.co/rest/v1/contacts', { method: 'GET' });
    expect(global.fetch).toHaveBeenCalledWith('https://example.supabase.co/rest/v1/contacts', { method: 'GET' });
    expect(isOnline()).toBe(true);
  });

  it('treats a lost connection as offline', () => {
    useNetworkStore.setState({ connected: false });
    expect(isOnline()).toBe(false);
  });
});
