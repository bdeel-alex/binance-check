// Binance API reachability checker - reports where this server runs and whether Binance answers.
const http = require('http');
const { execSync } = require('child_process');

const CURL = {
  ping: 'curl -s -o /dev/null -w "%{http_code}" https://api.binance.com/api/v3/ping',
  price: 'curl -s "https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT"',
  klines: 'curl -s "https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=3"',
  ipinfo: 'curl -s https://ipinfo.io'
};

function sh(cmd) {
  try {
    return execSync(cmd, { timeout: 20000, encoding: 'utf8' }).trim();
  } catch (e) {
    const code = e.status !== undefined ? 'exit=' + e.status + ' ' : '';
    return 'ERR ' + code + String(e.stderr || e.message || '').trim();
  }
}

async function viaFetch(url) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'binance-check/1.0' } });
    const t = await r.text();
    return { status: r.status, body: t.slice(0, 800) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/check')) {
    const out = {
      ran_at_utc: new Date().toISOString(),
      curl: {
        ping: sh(CURL.ping),
        price: sh(CURL.price),
        klines: sh(CURL.klines),
        ipinfo: sh(CURL.ipinfo)
      },
      fetch_fallback: {
        ping: await viaFetch('https://api.binance.com/api/v3/ping'),
        price: await viaFetch('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT'),
        klines: await viaFetch('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=3')
      },
      env: { PORT: process.env.PORT || null, RENDER_REGION: process.env.RENDER_REGION || null }
    };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out, null, 2));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('ok\n');
});

const port = process.env.PORT || 10000;
server.listen(port, () => console.log('listening on ' + port));

// keep-alive: self ping every 10 minutes so a free instance does not spin down
const selfUrl = process.env.RENDER_EXTERNAL_URL;
if (selfUrl) {
  setInterval(() => { fetch(selfUrl + '/').catch(() => {}); }, 10 * 60 * 1000);
}
