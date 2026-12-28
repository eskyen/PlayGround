import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const root = process.cwd();
const port = Number(process.env.PORT || 3002);
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.mid': 'audio/midi',
  '.midi': 'audio/midi', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg'
};

async function proxyBitMidi(req, res, upstreamUrl) {
  try {
    const upstream = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; KEYDROP/1.0)',
        'Accept': upstreamUrl.pathname.startsWith('/api/') ? 'application/json' : '*/*',
        'Referer': 'https://bitmidi.com/'
      },
      redirect: 'follow'
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error('BitMidi proxy error:', error.message);
    res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Upstream BitMidi request failed' }));
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');

    if (url.pathname === '/api/bitmidi/search') {
      const upstream = new URL('https://bitmidi.com/api/midi/search');
      for (const key of ['q', 'page', 'pageSize']) {
        if (url.searchParams.has(key)) upstream.searchParams.set(key, url.searchParams.get(key));
      }
      await proxyBitMidi(req, res, upstream);
      return;
    }

    if (url.pathname === '/api/bitmidi/download') {
      const target = url.searchParams.get('url');
      if (!target) { res.writeHead(400).end('Missing MIDI URL'); return; }
      const upstream = new URL(target, 'https://bitmidi.com');
      if (upstream.origin !== 'https://bitmidi.com') { res.writeHead(400).end('Invalid MIDI origin'); return; }
      await proxyBitMidi(req, res, upstream);
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
      res.end();
      return;
    }

    let file = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end('Forbidden'); return; }
    if ((await stat(file).catch(() => null))?.isDirectory()) file = resolve(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
});

server.listen(port, '0.0.0.0', () => console.log(`KEYDROP listening on http://localhost:${port}`));
