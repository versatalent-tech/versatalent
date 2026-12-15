/**
 * A pretend calendar host for the tests: serves iCal feeds that tests set,
 * so talents' own calendars (6d) can be read without the internet.
 *
 *   PUT  /__feeds/:name   body = the feed; ?type= sets the content type
 *                          (default text/calendar), ?status= the HTTP status
 *   GET  /cal/:name        the feed
 *   GET  /redirect/:n/:name  redirects n times, then the feed
 *   GET  /to?url=          redirects once to any address (for the safety checks)
 *   GET  /big              more than 5 MB of calendar
 *   GET  /slow             answers after 15 seconds
 *   GET  /__hits/:name     how many times a feed was read
 *   GET  /__health
 */
import http from 'node:http';

const PORT = Number(process.env.CALENDAR_MOCK_PORT || 4014);
const feeds = new Map();
const hits = new Map();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const parts = url.pathname.split('/').filter(Boolean);
  const send = (status, body, type = 'text/plain') => {
    res.writeHead(status, { 'Content-Type': type });
    res.end(body);
  };

  if (url.pathname === '/__health') return send(200, 'ok');
  if (req.method === 'PUT' && parts[0] === '__feeds' && parts[1]) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    feeds.set(parts[1], {
      body: Buffer.concat(chunks).toString('utf8'),
      type: url.searchParams.get('type') || 'text/calendar; charset=utf-8',
      status: Number(url.searchParams.get('status') || 200),
    });
    return send(204, '');
  }
  if (parts[0] === '__hits' && parts[1]) return send(200, String(hits.get(parts[1]) ?? 0));
  if (parts[0] === 'cal' && parts[1]) {
    const feed = feeds.get(parts[1]);
    hits.set(parts[1], (hits.get(parts[1]) ?? 0) + 1);
    if (!feed) return send(404, 'Not found');
    return send(feed.status, feed.body, feed.type);
  }
  if (parts[0] === 'redirect' && parts[1] && parts[2]) {
    const n = Number(parts[1]);
    res.writeHead(302, { Location: n > 1 ? `/redirect/${n - 1}/${parts[2]}` : `/cal/${parts[2]}` });
    return res.end();
  }
  if (parts[0] === 'to') {
    res.writeHead(302, { Location: url.searchParams.get('url') || '/' });
    return res.end();
  }
  if (parts[0] === 'big') {
    res.writeHead(200, { 'Content-Type': 'text/calendar' });
    res.write('BEGIN:VCALENDAR\r\n');
    const line = `X-PADDING:${'x'.repeat(1000)}\r\n`;
    for (let i = 0; i < 6000; i++) res.write(line);
    return res.end('END:VCALENDAR\r\n');
  }
  if (parts[0] === 'slow') {
    setTimeout(() => send(200, 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', 'text/calendar'), 15_000).unref();
    return;
  }
  send(404, 'Not found');
});

server.listen(PORT, '127.0.0.1', () => console.log(`Pretend calendar host on ${PORT}`));
