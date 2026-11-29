import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { testSvgEndpoint } from './testSvgEndpoint';
import { TEST_SVG_PATH } from './testSvgPath';

describe('local test SVG endpoint', () => {
  let server: ViteDevServer;
  let origin: string;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
  const publish = (body: string, extraHeaders: Record<string, string> = {}) => fetch(`${origin}${TEST_SVG_PATH}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'image/svg+xml', 'X-Outline-Test-Publish': '1', ...extraHeaders },
    body,
  });

  beforeAll(async () => {
    server = await createServer({ configFile: false, plugins: [testSvgEndpoint()], server: { host: '127.0.0.1', port: 0, hmr: false } });
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not start on TCP.');
    origin = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => { await server?.close(); });

  it('only exposes an SVG after explicit publication and replaces the previous one', async () => {
    expect((await fetch(`${origin}${TEST_SVG_PATH}`)).status).toBe(404);
    expect((await publish(svg)).status).toBe(204);
    const response = await fetch(`${origin}${TEST_SVG_PATH}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe(svg);
    const replacement = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    expect((await publish(replacement)).status).toBe(204);
    expect(await (await fetch(`${origin}${TEST_SVG_PATH}`)).text()).toBe(replacement);
  });

  it('rejects cross-origin, malformed, and oversized writes without replacing the SVG', async () => {
    expect((await publish(svg)).status).toBe(204);
    const before = await (await fetch(`${origin}${TEST_SVG_PATH}`)).text();
    expect((await publish(svg, { Origin: 'http://example.com' })).status).toBe(403);
    expect((await fetch(`${origin}${TEST_SVG_PATH}`, { headers: { Origin: 'http://example.com' } })).status).toBe(403);
    expect((await publish('not an SVG')).status).toBe(400);
    expect((await publish('x'.repeat(32 * 1024 * 1024 + 1))).status).toBe(413);
    expect(await (await fetch(`${origin}${TEST_SVG_PATH}`)).text()).toBe(before);
  });
});
