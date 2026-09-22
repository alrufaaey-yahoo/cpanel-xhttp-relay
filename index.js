const http = require('http');
const https = require('https');
const { URL } = require('url');

const TARGET_DOMAIN = (process.env.TARGET_DOMAIN || 'https://vps.thumbayan.com:443').replace(/\/+$/, '');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number.parseInt(process.env.PORT || '3000', 10);

const STRIP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'forwarded',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
]);

const STRIP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function getTargetUrl(requestUrl) {
  const target = new URL(TARGET_DOMAIN);
  if (!['http:', 'https:'].includes(target.protocol)) {
    throw new Error('TARGET_DOMAIN must use http or https');
  }

  // Forward only the path and query string. This prevents an absolute-form
  // request URL from changing the configured upstream host.
  const incoming = new URL(requestUrl, 'http://relay.local');
  target.pathname = incoming.pathname;
  target.search = incoming.search;
  return target;
}

function copyRequestHeaders(req) {
  const headers = {};
  let clientIp;

  for (const [name, value] of Object.entries(req.headers)) {
    const lowerName = name.toLowerCase();
    if (STRIP_REQUEST_HEADERS.has(lowerName) || lowerName.startsWith('x-vercel-')) continue;

    if (lowerName === 'x-real-ip' || lowerName === 'x-forwarded-for') {
      if (!clientIp && value) clientIp = Array.isArray(value) ? value[0] : value;
      continue;
    }

    headers[name] = value;
  }

  if (clientIp) headers['x-forwarded-for'] = clientIp;
  return headers;
}

function copyResponseHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !STRIP_RESPONSE_HEADERS.has(name.toLowerCase())),
  );
}

function sendError(res, statusCode, message) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(message);
}

let targetOrigin;
try {
  targetOrigin = new URL(TARGET_DOMAIN).origin;
} catch (error) {
  console.error(`Invalid TARGET_DOMAIN: ${error.message}`);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'ok', upstream: targetOrigin || null, timestamp: new Date().toISOString() }));
    return;
  }

  if (!targetOrigin) {
    sendError(res, 500, 'Misconfigured: TARGET_DOMAIN is invalid');
    return;
  }

  let targetUrl;
  try {
    targetUrl = getTargetUrl(req.url || '/');
  } catch (error) {
    console.error(`Target URL error: ${error.message}`);
    sendError(res, 500, 'Misconfigured: TARGET_DOMAIN is invalid');
    return;
  }

  const client = targetUrl.protocol === 'https:' ? https : http;
  const proxyReq = client.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: req.method,
      headers: copyRequestHeaders(req),
      servername: targetUrl.hostname,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, copyResponseHeaders(proxyRes.headers));
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (error) => {
    console.error(`Proxy request error: ${error.message}`);
    sendError(res, 502, 'Bad Gateway: Proxy request failed');
  });

  req.on('aborted', () => proxyReq.destroy());
  res.on('close', () => {
    if (!res.writableEnded) proxyReq.destroy();
  });

  req.pipe(proxyReq);
});

server.on('clientError', (error, socket) => {
  console.error(`Client error: ${error.message}`);
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(PORT, HOST, () => {
  console.log(`XHTTP relay listening on ${HOST}:${PORT}; upstream: ${targetOrigin || 'invalid'}`);
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
