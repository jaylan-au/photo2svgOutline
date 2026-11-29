import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { TEST_SVG_PATH } from './testSvgPath';

const MAX_BYTES = 32 * 1024 * 1024;

export function testSvgEndpoint(): Plugin {
  let latestSvg: string | undefined;
  return {
    name: 'local-test-svg-endpoint',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(TEST_SVG_PATH, (req: IncomingMessage, res: ServerResponse) => {
        const host = req.headers.host ?? '';
        const origin = req.headers.origin;
        const localHost = /^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host);
        const remote = req.socket.remoteAddress;
        const localClient = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
        const sameOrigin = !origin || origin === `http://${host}`;
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        if (!localHost || !localClient || !sameOrigin) {
          res.writeHead(403).end('Only same-origin requests from this computer are allowed.');
          return;
        }
        if (req.method === 'GET') {
          if (latestSvg === undefined) res.writeHead(404).end('No SVG has been published for testing.');
          else res.writeHead(200).end(latestSvg);
          return;
        }
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'GET, POST');
          res.writeHead(405).end('Method not allowed.');
          return;
        }
        if (!origin || req.headers['x-outline-test-publish'] !== '1' || req.headers['content-type'] !== 'image/svg+xml') {
          res.writeHead(415).end('A same-origin SVG publish request is required.');
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_BYTES) chunks.push(chunk);
        });
        req.on('end', () => {
          if (size > MAX_BYTES) { res.writeHead(413).end('SVG exceeds the 32 MiB testing limit.'); return; }
          const svg = Buffer.concat(chunks).toString('utf8');
          if (!svg.startsWith('<svg ') || !svg.endsWith('</svg>')) {
            res.writeHead(400).end('Expected an SVG document.');
            return;
          }
          latestSvg = svg;
          res.writeHead(204).end();
        });
        req.on('error', () => {
          if (!res.headersSent) res.writeHead(400).end('Could not read the SVG request.');
        });
      });
    },
  };
}
