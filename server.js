const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createGzip } = require('node:zlib');
const { pipeline } = require('node:stream');
const geoAccess = require('./geo-access').createGeoAccess();
const routinePaths = require('./config/routine-paths.json');
const namedRoutines = new Map(routinePaths.map(routine => [routine.slug, routine.id]));
for (const routine of require('./config/routine-media.json')) {
  namedRoutines.set(routine.slug, routine.slug);
}
const legacyRoutines = new Map(routinePaths.map(routine => [routine.id, routine.slug]));

const root = path.join(__dirname, 'web');
const port = process.env.PORT || 3000;
const origin = process.env.PUBLIC_ORIGIN || 'https://mukvik-routine-pack-production.up.railway.app';
const storefrontOrigin = 'https://routinepack.download';
const indexedPages = new Set([
  '/', '/routines/', '/price/', '/about/', '/legal/privacy/', '/legal/terms/',
  '/legal/refunds/', '/legal/delivery/', '/standard-terms.html',
  ...[...namedRoutines.keys(),
    'get-right-x-just-a-lil-bit','call-me-maybe-poker-face','tell-me-why-trust-me','calm-down-crazy-in-love'
  ].map(slug => '/routines/' + slug + '/'),
  ...['work-it-x-candy-shop','rihanna-routine',...require('./config/free-routines.json').map(routine => routine.slug)]
    .map(slug => '/free/' + slug + '/')
]);
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  [...indexedPages].sort().map(page => '<url><loc>' + storefrontOrigin + page + '</loc></url>').join('') + '</urlset>\n';
const apiOrigin = 'https://mukvik-routine-pack-production.up.railway.app';
const apiKey = process.env.NOWPAYMENTS_API_KEY;const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET;
const deliveryUrl = process.env.PRODUCT_DELIVERY_URL;const bundle4DeliveryUrl = process.env.ROUTINE_BUNDLE_DELIVERY_URL;
const routine03DeliveryUrl = process.env.ROUTINE_03_DELIVERY_URL;
const routine05DeliveryUrl = process.env.ROUTINE_05_DELIVERY_URL;
const routine07DeliveryUrl = process.env.ROUTINE_07_DELIVERY_URL;
const routine08DeliveryUrl = process.env.ROUTINE_08_DELIVERY_URL;
const routine09DeliveryUrl = process.env.ROUTINE_09_DELIVERY_URL;
const products = {  pack: { code: 'pack', name: 'ROUTINE PACK 1', price: 49, description: 'MUKVIK ROUTINE PACK 1, MP3 + videos', deliveryUrl: () => deliveryUrl },  bundle4: { code: 'bundle4', name: '4 ROUTINES BUNDLE', price: 4, description: 'MUKVIK routines 01, 02, 04 and 06, eight audio files', deliveryUrl: () => bundle4DeliveryUrl },
  routine3: { code: 'routine3', name: 'YEAH X LA VIDA ES UN CARNAVAL', price: 4, description: 'MUKVIK routine 03, two audio files', deliveryUrl: () => routine03DeliveryUrl },
  routine5: { code: 'routine5', name: 'NOT LIKE US X CANDY SHOP', price: 2, description: 'MUKVIK routine 05, two audio files', deliveryUrl: () => routine05DeliveryUrl },
  routine7: { code: 'routine7', name: 'MACARENA X CANDY SHOP', price: 3, description: 'MUKVIK routine 07, two audio files', deliveryUrl: () => routine07DeliveryUrl },
  routine8: { code: 'routine8', name: "LEVITATION TO CAN'T STOP X ROMPE", price: 3, description: 'MUKVIK routine 08, two audio files', deliveryUrl: () => routine08DeliveryUrl },
  routine9: { code: 'routine9', name: 'I KNOW YOU WANT ME X CHANDELIER', price: 2, description: 'MUKVIK routine 09, two audio files', deliveryUrl: () => routine09DeliveryUrl }
};
const productsByCode = Object.fromEntries(Object.values(products).map(product => [product.code, product]));
const analytics = require('./analytics').createAnalytics();
const commerce = require('./commerce').createCommerce();
const paymentRefs = new Map();
const paymentLookups = new Map();
const allowedOrigins = new Set([storefrontOrigin, 'https://www.routinepack.download', 'https://mukvik-routine-pack.mukvik1.chatgpt.site']);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.m3u8': 'application/vnd.apple.mpegurl',
  '.m4s': 'video/iso.segment'
};

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(data));
}

function sign(value) {
  return crypto.createHmac('sha256', ipnSecret).update(value).digest('hex');
}

function tokenFor(orderId) {
  return `${orderId}.${sign(orderId)}`;
}

function readOrder(token) {
  if (typeof token !== 'string' || !/^[a-z0-9]{2,12}_[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token) || !ipnSecret) return null;
  const [orderId, signature] = token.split('.');
  return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(orderId), 'hex')) ? orderId : null;
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortDeep(value[key])]));
  return value;
}

async function provider(url, options = {}) {
  const response = await fetch(`https://api.nowpayments.io${url}`, {
    ...options,
    headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(12000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`NOWPayments returned HTTP ${response.status}: ${String(data.message || data.code || 'request failed').slice(0, 120)}`);
  return data;
}

const checkouts = new Map();
async function readJsonBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 16384) throw new Error('Payload too large'); chunks.push(chunk); }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function checkout(req, res) {
  let payload;
  try { payload = await readJsonBody(req); } catch { return json(res, 400, { error: 'Invalid checkout request.' }); }
  const product = products[payload.productId || 'pack'];
  if (!product) return json(res, 404, { error: 'This product is not available.' });
  const productDeliveryUrl = product.deliveryUrl();
  if (!apiKey || !ipnSecret || !productDeliveryUrl) return json(res, 503, { error: 'Checkout is temporarily unavailable. Please try again later.' });
  const ip = (String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0]).slice(0, 100);
  const now = Date.now(); const recent = (checkouts.get(ip) || []).filter(time => now - time < 60000);
  if (recent.length >= 5) return json(res, 429, { error: 'Please wait a minute before trying again.' });
  recent.push(now); checkouts.set(ip, recent);
  const orderId = `${product.code}_${crypto.randomBytes(16).toString('hex')}`; const order = tokenFor(orderId);
  try {
    const invoice = await provider('/v1/invoice', { method: 'POST', body: JSON.stringify({
      price_amount: product.price, price_currency: product.priceCurrency || 'usd', pay_currency: product.payCurrency || undefined, order_id: orderId,
      order_description: product.description, ipn_callback_url: `${apiOrigin}/api/nowpayments-ipn`,
      success_url: `${storefrontOrigin}/${product.code === 'pack' ? 'packs' : 'routines'}/?order=${encodeURIComponent(order)}`,
      cancel_url: `${storefrontOrigin}/${product.code === 'pack' ? 'packs' : 'routines'}/`,
      partially_paid_url: `${storefrontOrigin}/${product.code === 'pack' ? 'packs' : 'routines'}/?order=${encodeURIComponent(order)}`
    }) });
    if (!invoice.invoice_url || !/^https:\/\/([a-z0-9-]+\.)?nowpayments\.io\//i.test(invoice.invoice_url)) throw new Error('Unexpected checkout address');
    json(res, 200, { invoiceUrl: invoice.invoice_url });
  } catch (error) { console.error('Checkout error:', error.message); json(res, 502, { error: 'Could not open checkout. Please try again shortly.' }); }
}
async function paymentStatus(url, res) {
  const orderId = readOrder(url.searchParams.get('order'));
  if (!orderId) return json(res, 400, { error: 'Invalid order link.' });
  const product = productsByCode[orderId.split('_')[0]];
  if (!product) return json(res, 404, { error: 'Product not found.' });
  let paymentId = url.searchParams.get('paymentId') || paymentRefs.get(orderId);
  if (!paymentId && apiKey) {
    const lastLookup = paymentLookups.get(orderId) || 0;
    if (Date.now() - lastLookup > 15000) {
      paymentLookups.set(orderId, Date.now());
      try {
        const listing = await provider('/v1/payment?limit=100&page=0&sortBy=created_at&orderBy=desc');
        const payments = Array.isArray(listing) ? listing : (listing.data || listing.payments || []);
        const match = payments.find(item => item.order_id === orderId && /^\d{1,24}$/.test(String(item.payment_id)));
        if (match) { paymentId = String(match.payment_id); paymentRefs.set(orderId, paymentId); }
      } catch (error) { console.error('Payment lookup error:', error.message); }
    }
  }
  if (!paymentId) return json(res, 200, { status: 'waiting', productName: product.name, message: 'Return to the payment page and wait for confirmation. If you have already paid, contact MUKVIK with your payment ID.' });
  if (!/^\d{1,24}$/.test(paymentId)) return json(res, 400, { error: 'Invalid payment ID.' });
  const productDeliveryUrl = product.deliveryUrl();
  if (!apiKey || !productDeliveryUrl) return json(res, 503, { error: 'Payment check is temporarily unavailable.' });
  try {
    const payment = await provider(`/v1/payment/${paymentId}`);
    if (payment.order_id !== orderId || Number(payment.price_amount) !== product.price || String(payment.price_currency).toLowerCase() !== (product.priceCurrency || 'usd')) return json(res, 404, { error: 'Payment does not match this order.' });
    const status = String(payment.payment_status || '').toLowerCase();
    if (status === 'finished') return json(res, 200, { status, productName: product.name, deliveryUrl: productDeliveryUrl });
    const done = ['failed', 'expired', 'refunded'].includes(status);
    json(res, 200, { status: done ? 'failed' : 'waiting', productName: product.name, message: done ? 'The payment was not completed. You can start a new checkout.' : 'Your payment is being confirmed. This page checks again automatically.' });
  } catch (error) { console.error('Payment check error:', error.message); json(res, 502, { error: 'We could not check the payment yet. Please try again.' }); }
}
async function ipn(req, res) {
  if (!ipnSecret) return json(res, 503, { error: 'Unavailable' });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) return json(res, 413, { error: 'Payload too large' });
    chunks.push(chunk);
  }
  let payload;
  try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return json(res, 400, { error: 'Invalid JSON' }); }
  const signature = req.headers['x-nowpayments-sig'];
  if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/i.test(signature)) return json(res, 401, { error: 'Invalid signature' });
  const expected = crypto.createHmac('sha512', ipnSecret.trim()).update(JSON.stringify(sortDeep(payload))).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) return json(res, 401, { error: 'Invalid signature' });
  const callbackOrderId = typeof payload.order_id === 'string' ? payload.order_id : '';
  const callbackProduct = productsByCode[callbackOrderId.split('_')[0]];
  if (callbackProduct && /^[a-z0-9]{2,12}_[a-f0-9]{32}$/.test(callbackOrderId) && /^\d{1,24}$/.test(String(payload.payment_id))) {
    paymentRefs.set(callbackOrderId, String(payload.payment_id));
  }
  json(res, 200, { ok: true });
}

function serveNotFound(req, res) {
  const page = path.join(root, '404.html');
  fs.readFile(page, (error, body) => {
    if (error) return json(res,404,{error:'Not found'});
    res.writeHead(404, {
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'
    });
    res.end(req.method==='HEAD' ? undefined : body);
  });
}

function serveStatic(req, res, pathname, publicPath, privateView) {
  const relativePath = pathname === '/' ? 'index.html' : (pathname === '/account' || pathname === '/account/' ? 'account/index.html' : pathname.replace(/^\/+/, '')+(pathname.endsWith('/')?'index.html':''));
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(`${root}${path.sep}`)) return json(res, 403, { error: 'Forbidden' });
  if (filePath.startsWith(path.join(root, 'downloads') + path.sep)) return json(res, 403, { error: 'Sign in to download free routines.' });
  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      if (path.extname(relativePath) === '.html') return serveNotFound(req,res);
      return json(res, 404, { error: 'Not found' });
    }
    const size = stat.size;
    const contentType = types[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const isHtml = contentType.startsWith('text/html');
    const compressible = size >= 1024 && /^(?:text\/|image\/svg\+xml)/.test(contentType);
    const etag = `W/"${size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
    const headers = { 'Accept-Ranges': 'bytes', 'Cache-Control': isHtml ? 'public, no-cache' : relativePath.startsWith('assets/') ? 'public, max-age=3600' : 'public, max-age=300', 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', ETag: etag };
    if (isHtml && !privateView && indexedPages.has(publicPath)) {
      headers.Link = '<' + storefrontOrigin + publicPath + '>; rel="canonical"';
    }
    if (privateView || ['account/index.html','routines/library-detail.html','legal/seller/index.html','merchant-config.json'].includes(relativePath) &&
        !(relativePath==='routines/library-detail.html' && indexedPages.has(publicPath))) {
      headers['X-Robots-Tag'] = 'noindex';
      headers['Cache-Control'] = 'no-store';
    }
    if (compressible) headers.Vary = [res.getHeader('Vary'), 'Accept-Encoding'].filter(Boolean).join(', ');
    const validators = String(req.headers['if-none-match'] || '').split(',').map(value => value.trim().replace(/^W\//, ''));
    if (validators.includes('*') || validators.includes(etag.slice(2))) return res.writeHead(304, headers).end();
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
      const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      const end = match[2] && match[1] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
      res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
      if (req.method === 'HEAD') return res.end();
      return pipeline(fs.createReadStream(filePath, { start, end }), res, () => {});
    }
    const gzip = compressible && String(req.headers['accept-encoding'] || '').split(',').some(value => {
      const [name, quality] = value.trim().toLowerCase().split(/\s*;\s*/, 2);
      return name === 'gzip' && (!quality || /^q=(?:0?\.\d*[1-9]\d*|1(?:\.0*)?)$/.test(quality));
    });
    res.writeHead(200, gzip ? { ...headers, 'Content-Encoding': 'gzip' } : { ...headers, 'Content-Length': size });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath);
    if (gzip) return pipeline(stream, createGzip({ level: 4 }), res, () => {});
    pipeline(stream, res, () => {});
  });
}

http.createServer(async (req, res) => {
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const requestOrigin = req.headers.origin;
  if (allowedOrigins.has(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    if (!allowedOrigins.has(requestOrigin)) return res.writeHead(403).end();
    return res.writeHead(204).end();
  }
  let url;
  try { url = new URL(req.url, origin); }
  catch { return json(res, 400, { error: 'Invalid request' }); }
  if (geoAccess(req, res, url)) return;
  if (req.method === 'POST' && url.pathname === '/api/v2/traffic') return analytics.handle(req, res);
  if (commerce && await commerce.handle(req, res, url)) return;
  if (req.method === 'POST' && url.pathname === '/api/checkout') return json(res, 410, { error: 'Online checkout is unavailable. Contact MUKVIK to purchase.' });
  if (req.method === 'GET' && url.pathname === '/api/payment-status') return paymentStatus(url, res);
  if (req.method === 'POST' && url.pathname === '/api/nowpayments-ipn') return ipn(req, res);
  if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return json(res, 400, { error: 'Invalid path' }); }
  if (process.env.COMMERCE_ENABLED !== 'true' && (pathname === '/account' || pathname.startsWith('/account/'))) return json(res, 404, { error: 'Not found' });
  if (process.env.MONOBANK_ENABLED === 'true' && (pathname === '/account' || pathname === '/account/')) {
    res.writeHead(302, {Location:'https://routinepack.download/?account=1', 'Cache-Control':'no-store'});
    return res.end();
  }
  if (/^\/packs(?:\/|$)/.test(pathname)) {
    const routine = /^\/packs\/(routine-0[1-6])(?:\/index\.html|\/)?$/.exec(pathname)?.[1];
    const destination = routine ? '/routines/'+legacyRoutines.get(routine)+'/' : pathname.includes('/get-the-pack') ? '/price/' : '/routines/';
    res.writeHead(302, {Location: destination+url.search, 'Cache-Control':'no-store'});
    return res.end();
  }
  if (['/free', '/free/', '/free/index.html'].includes(pathname)) {
    res.writeHead(302, {Location:'/routines/'+url.search+'#free-routines', 'Cache-Control':'no-store'});
    return res.end();
  }
  if (/^\/free\/get-right-x-just-a-lil-bit(?:\/index\.html|\/)?$/.test(pathname)) {
    res.writeHead(302,{Location:'/routines/get-right-x-just-a-lil-bit/'+url.search,'Cache-Control':'no-store'});
    return res.end();
  }
  const oldOrder = url.searchParams.get('monoOrder');
  if (pathname === '/' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(oldOrder || '')) {
    res.writeHead(302, {Location:'/?account=1&orderId='+encodeURIComponent(oldOrder), 'Cache-Control':'no-store'});
    return res.end();
  }
  const detail = /^\/routines\/([a-z0-9-]+)(?:\/index\.html|\/)?$/.exec(pathname)?.[1];
  if (legacyRoutines.has(detail)) {
    res.writeHead(301, { Location: '/routines/'+legacyRoutines.get(detail)+'/'+url.search, 'Cache-Control':'no-store' });
    return res.end();
  }
  if (pathname === '/robots.txt' || pathname === '/sitemap.xml') {
    const xml = pathname === '/sitemap.xml';
    const body = xml ? sitemap : 'User-agent: *\nDisallow: /api/\nDisallow: /downloads/\nSitemap: ' + storefrontOrigin + '/sitemap.xml\n';
    res.writeHead(200, {'Content-Type':xml?'application/xml; charset=utf-8':'text/plain; charset=utf-8','Cache-Control':'public, max-age=300'});
    return res.end(req.method==='HEAD' ? undefined : body);
  }
  if (pathname === '/404.html') return serveNotFound(req,res);
  const normalized = pathname.replace(/\/index\.html$/, '/');
  const publicPath = indexedPages.has(normalized + '/') ? normalized + '/' : normalized;
  const privateView = ['account','orderId','subscription','upgrade'].some(key=>url.searchParams.has(key));
  if (!path.extname(pathname) && !pathname.endsWith('/') && !detail && !indexedPages.has(publicPath)) return serveNotFound(req,res);
  const file = (namedRoutines.has(detail) || detail==='get-right-x-just-a-lil-bit') ? '/routines/library-detail.html' :
    indexedPages.has(pathname+'/') ? pathname+'/' : pathname;
  serveStatic(req,res,file,publicPath,privateView);
}).listen(port, () => console.log(`MUKVIK Routine Pack running on ${port}`));
