const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');

const upstream = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    res.writeHead(201, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify({ method: req.method, url: req.url, body }));
  });
});

upstream.listen(0, '127.0.0.1', () => {
  const upstreamPort = upstream.address().port;
  const relayPort = upstreamPort + 1;
  const relay = spawn(process.execPath, ['index.js'], {
    cwd: __dirname,
    env: { ...process.env, TARGET_DOMAIN: `http://127.0.0.1:${upstreamPort}`, HOST: '127.0.0.1', PORT: String(relayPort) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  relay.stdout.on('data', (chunk) => { output += chunk; });
  relay.stderr.on('data', (chunk) => { output += chunk; });

  const request = (path, options = {}, body = '') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: relayPort, path, ...options }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ statusCode: res.statusCode, data }));
    });
    req.on('error', reject);
    req.end(body);
  });

  setTimeout(async () => {
    try {
      const health = await request('/health');
      assert.equal(health.statusCode, 200);
      assert.equal(JSON.parse(health.data).status, 'ok');

      const forwarded = await request('/api?x=1', { method: 'POST', headers: { 'content-type': 'text/plain' } }, 'hello');
      assert.equal(forwarded.statusCode, 201);
      assert.deepEqual(JSON.parse(forwarded.data), { method: 'POST', url: '/api?x=1', body: 'hello' });
      console.log('Local relay integration test passed');
      relay.kill('SIGTERM');
      upstream.close(() => process.exit(0));
    } catch (error) {
      console.error(output);
      console.error(error);
      relay.kill('SIGTERM');
      upstream.close(() => process.exit(1));
    }
  }, 250);
});
