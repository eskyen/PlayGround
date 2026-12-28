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

function decodeHtml(text) {
  return text.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function htmlText(text) {
  return decodeHtml(text.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseMutopiaResults(html, pageSize, query) {
  const queryTerms = query.toLowerCase().split(/[^a-z0-9]+/i).filter(term => term.length >= 3);
  const resultTables = [...html.matchAll(/<table\b[^>]*class=["'][^"']*\bresult-table\b[^"']*["'][^>]*>([\s\S]*?)<\/table>/gi)];
  const results = [];
  for (const tableMatch of resultTables) {
    if (results.length >= pageSize) break;
    const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(match => {
      const source = match[1];
      const cells = [...source.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cell[1]);
      return { source, cells, text: cells.map(htmlText) };
    });
    const row = rows[0];
    if (!row || row.text.length < 2 || !/^by\s/i.test(row.text[1])) continue;
    const author = row.text[1].replace(/^by\s+/i, '');
    const title = `${row.text[0]} — ${author}`;
    if (queryTerms.length && !queryTerms.some(term => title.toLowerCase().includes(term))) continue;
    const license = rows[2]?.text[1] || '';
    if (!/public domain|creative commons|\bcc0\b/i.test(license)) continue;
    const midiMatch = rows[3]?.source.match(/href=["']([^"']+\.mid(?:i)?(?:\?[^"']*)?)["']/i);
    if (!midiMatch) continue;
    const midiUrl = new URL(decodeHtml(midiMatch[1]), 'https://www.mutopiaproject.org');
    if (midiUrl.origin !== 'https://www.mutopiaproject.org' || !midiUrl.pathname.startsWith('/ftp/')) continue;
    const infoHref = rows[2].source.match(/href=["']([^"']*piece-info\.cgi\?id=[^"']+)["']/i)?.[1];
    results.push({
      name: title,
      author,
      license,
      source: 'Mutopia Project',
      sourceUrl: infoHref ? new URL(decodeHtml(infoHref), 'https://www.mutopiaproject.org').href : 'https://www.mutopiaproject.org/',
      downloadUrl: `/api/midi/download?url=${encodeURIComponent(midiUrl.href)}`
    });
  }
  return results;
}

async function searchMutopia(query, pageSize) {
  const upstream = new URL('https://www.mutopiaproject.org/cgibin/make-table.cgi');
  upstream.searchParams.set('searchingfor', query);
  const response = await fetch(upstream, { headers: { 'User-Agent': 'KEYDROP MIDI Trainer/1.0', 'Accept': 'text/html' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Mutopia HTTP ${response.status}`);
  return parseMutopiaResults(await response.text(), pageSize, query);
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

    if (url.pathname === '/api/bitmidi/search' || url.pathname === '/api/midi/search') {
      const query = (url.searchParams.get('q') || '').trim().slice(0, 100);
      const pageSize = Math.max(1, Math.min(30, Number(url.searchParams.get('pageSize') || 30)));
      if (!query) { res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Search query is required' })); return; }

      try {
        const upstream = new URL('https://bitmidi.com/api/midi/search');
        upstream.searchParams.set('q', query);
        upstream.searchParams.set('page', url.searchParams.get('page') || '0');
        upstream.searchParams.set('pageSize', String(pageSize));
        const response = await fetch(upstream, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KEYDROP/1.0)', 'Accept': 'application/json', 'Referer': 'https://bitmidi.com/' },
          redirect: 'follow', signal: AbortSignal.timeout(8000)
        });
        const payload = response.ok && (response.headers.get('content-type') || '').includes('application/json') ? await response.json() : null;
        const result = payload?.result || payload;
        if (Array.isArray(result?.results) && result.results.length) {
          result.results = result.results.map(song => ({ ...song, source: 'BitMidi' }));
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ...payload, source: 'BitMidi' }));
          return;
        }
      } catch {}

      try {
        const results = await searchMutopia(query, pageSize);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ result: { results }, source: 'Mutopia Project' }));
      } catch (error) {
        console.error('MIDI search error:', error.message);
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Online MIDI catalogs are unavailable right now' }));
      }
      return;
    }

    if (url.pathname === '/api/bitmidi/download' || url.pathname === '/api/midi/download') {
      const target = url.searchParams.get('url');
      if (!target) { res.writeHead(400).end('Missing MIDI URL'); return; }
      const upstream = new URL(target, 'https://bitmidi.com');
      const isBitMidi = upstream.origin === 'https://bitmidi.com' && /\.midi?$/i.test(upstream.pathname);
      const isMutopia = upstream.origin === 'https://www.mutopiaproject.org' && upstream.pathname.startsWith('/ftp/') && /\.midi?$/i.test(upstream.pathname);
      if (!isBitMidi && !isMutopia) { res.writeHead(400).end('Invalid MIDI URL'); return; }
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
