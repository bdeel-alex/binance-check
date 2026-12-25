// Token-protected, read-only Binance market-data proxy.
// Public data only (klines / ticker price / exchangeInfo). No API keys, no account access, no trading endpoints.
const http = require('http');

const UPSTREAM = 'https://api.binance.com';
const TOKEN = process.env.PROXY_TOKEN || '';
const RATE_LIMIT = parseInt(process.env.RATE_LIMIT_PER_MIN || '60', 10);
const DEFAULT_SYMBOLS = 'BTCUSDT,ETHUSDT,BNBUSDT,SOLUSDT,XRPUSDT,ADAUSDT,DOGEUSDT,AVAXUSDT,LINKUSDT,DOTUSDT,MATICUSDT,LTCUSDT,TRXUSDT,ATOMUSDT,NEARUSDT,APTUSDT,ARBUSDT,OPUSDT,SUIUSDT,INJUSDT';
const ALLOWED = (process.env.ALLOWED_SYMBOLS || DEFAULT_SYMBOLS)
  .split(',')
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

const ROUTES = {
  '/klines': '/api/v3/klines',
  '/price': '/api/v3/ticker/price',
  '/symbols': '/api/v3/exchangeInfo'
};

const hits = new Map();

function send(res, code, obj, extraHeaders) {
  res.writeHead(code, Object.assign({ 'content-type': 'application/json' }, extraHeaders || {}));
  res.end(JSON.stringify(obj));
}

function rateLimited(key) {
  const now = Date.now();
  let rec = hits.get(key);
  if (!rec || now > rec.reset) {
    rec = { count: 0, reset: now + 60000 };
    hits.set(key, rec);
  }
  rec.count += 1;
  return rec.count > RATE_LIMIT;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';

  if (url.pathname === '/health') {
    send(res, 200, { ok: true, ts: new Date().toISOString(), allowed_paths: Object.keys(ROUTES), rate_limit_per_min: RATE_LIMIT, allowed_symbols: ALLOWED.length });
    return;
  }

  const upstreamPath = ROUTES[url.pathname];
  if (!upstreamPath) {
    send(res, 404, { error: 'not_found', allowed_paths: Object.keys(ROUTES) });
    return;
  }

  const token = req.headers['x-proxy-token'];
  if (!TOKEN || token !== TOKEN) {
    send(res, 401, { error: 'unauthorized' });
    return;
  }

  if (rateLimited(ip)) {
    send(res, 429, { error: 'rate_limited', limit_per_min: RATE_LIMIT });
    return;
  }

  const params = new URLSearchParams();
  if (url.pathname === '/klines') {
    const symbol = String(url.searchParams.get('symbol') || '').toUpperCase();
    if (!symbol) { send(res, 400, { error: 'symbol_required', allowed_symbols: ALLOWED }); return; }
    if (!ALLOWED.includes(symbol)) { send(res, 403, { error: 'symbol_not_allowed', symbol, allowed_symbols: ALLOWED }); return; }
    params.set('symbol', symbol);
    params.set('interval', url.searchParams.get('interval') || '1d');
    params.set('limit', url.searchParams.get('limit') || '200');
  } else if (url.pathname === '/price') {
    const symbol = String(url.searchParams.get('symbol') || '').toUpperCase();
    if (!symbol) { send(res, 400, { error: 'symbol_required', allowed_symbols: ALLOWED }); return; }
    if (!ALLOWED.includes(symbol)) { send(res, 403, { error: 'symbol_not_allowed', symbol, allowed_symbols: ALLOWED }); return; }
    params.set('symbol', symbol);
  } else if (url.pathname === '/symbols') {
    const wanted = String(url.searchParams.get('symbol') || '').toUpperCase();
    if (wanted && !ALLOWED.includes(wanted)) { send(res, 403, { error: 'symbol_not_allowed', symbol: wanted, allowed_symbols: ALLOWED }); return; }
    if (wanted) params.set('symbol', wanted);
  }

  const target = UPSTREAM + upstreamPath + (params.toString() ? '?' + params.toString() : '');
  const started = Date.now();
  try {
    const upstream = await fetch(target, { headers: { 'user-agent': 'bdeel-binance-proxy/1.0' } });
    const body = await upstream.text();
    const elapsed = Date.now() - started;
    res.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') || 'application/json',
      'x-upstream': 'api.binance.com',
      'x-upstream-path': upstreamPath,
      'x-upstream-status': String(upstream.status),
      'x-proxy-ms': String(elapsed)
    });
    res.end(body);
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json', 'x-upstream': 'api.binance.com' });
    res.end(JSON.stringify({ error: 'upstream_unreachable', detail: String((err && err.message) || err) }));
  }
});

const port = process.env.PORT || 10000;
server.listen(port, () => console.log('binance proxy listening on ' + port));
