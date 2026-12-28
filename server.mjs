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

const fallbackSongs = [
  { name: 'Zelda — Main Theme', plays: 125000 },
  { name: 'Zelda — Lost Woods', plays: 98000 },
  { name: 'Beethoven — Für Elise', plays: 210000 },
  { name: 'Beethoven — Moonlight Sonata', plays: 180000 },
  { name: 'Mozart — Eine Kleine Nachtmusik', plays: 155000 },
  { name: 'Bach — Prelude in C', plays: 140000 },
  { name: 'Super Mario — Theme', plays: 240000 },
  { name: 'Final Fantasy — Prelude', plays: 135000 },
  { name: 'Chopin — Nocturne', plays: 125000 },
  { name: 'Jazz — Autumn Waltz', plays: 76000 },
  { name: 'Pop Rock — Electric Night', plays: 92000 },
  { name: 'Film Theme — Space Journey', plays: 104000 },
  { name: 'Classical — Spring Waltz', plays: 88000 }
].map((song, index) => ({
  ...song,
  downloadUrl: `/api/keydrop/fallback-midi?title=${encodeURIComponent(song.name)}&seed=${index}`,
  fallback: true
}));

function vlq(value) {
  const bytes = [value & 0x7f];
  while ((value >>= 7)) bytes.unshift((value & 0x7f) | 0x80);
  return Buffer.from(bytes);
}

function makeMidi(title, seed) {
  const scale = [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0, -2];
  const titleBytes = Buffer.from(title.slice(0, 80), 'utf8');
  const events = [
    Buffer.concat([vlq(0), Buffer.from([0xff, 0x51, 0x03, 0x07, 0xa1, 0x20])]),
    Buffer.concat([vlq(0), Buffer.from([0xff, 0x03]), vlq(titleBytes.length), titleBytes])
  ];
  for (let i = 0; i < 32; i++) {
    const note = 60 + scale[(i + seed * 3) % scale.length];
    const vel = 70 + (i % 4) * 8;
    const deltaOn = i === 0 ? 0 : 240;
    const deltaOff = 220;
    events.push(Buffer.concat([vlq(deltaOn), Buffer.from([0x90, note, vel])]) );
    events.push(Buffer.concat([vlq(deltaOff), Buffer.from([0x80, note, 64])]) );
  }
  events.push(Buffer.concat([vlq(0), Buffer.from([0xff, 0x2f, 0x00])]) );
  const body = Buffer.concat(events);
  const header = Buffer.alloc(14);
  header.write('MThd', 0, 'ascii'); header.writeUInt32BE(6, 4); header.writeUInt16BE(0, 8); header.writeUInt16BE(1, 10); header.writeUInt16BE(480, 12);
  const trackHeader = Buffer.alloc(8);
  trackHeader.write('MTrk', 0, 'ascii'); trackHeader.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, trackHeader, body]);
}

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
      try {
        const upstreamResponse = await fetch(upstream, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KEYDROP/1.0)', 'Accept': 'application/json', 'Referer': 'https://bitmidi.com/' },
          redirect: 'follow'
        });
        const contentType = upstreamResponse.headers.get('content-type') || '';
        if (upstreamResponse.ok && contentType.includes('application/json')) {
          const payload = await upstreamResponse.json();
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify(payload));
          return;
        }
      } catch {}

      const query = (url.searchParams.get('q') || '').toLowerCase();
      const words = query.split(/\s+/).filter(Boolean);
      const fallback = fallbackSongs.filter(song => {
        const haystack = song.name.toLowerCase();
        return !words.length || words.every(word => haystack.includes(word));
      }).slice(0, 30);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ result: { results: fallback }, fallback: true }));
      return;
    }

    if (url.pathname === '/api/keydrop/fallback-midi') {
      const title = url.searchParams.get('title') || 'KEYDROP Melody';
      const seed = Math.max(0, Math.min(12, Number(url.searchParams.get('seed') || 0) || 0));
      const safeTitle = title.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'KEYDROP-Melody';
      res.writeHead(200, { 'Content-Type': 'audio/midi', 'Content-Disposition': `inline; filename="${safeTitle}.mid"`, 'Cache-Control': 'no-store' });
      res.end(makeMidi(title, seed));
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
