// The two ways to run the app: the server for a PC, and the function for Vercel.

import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createLocalServer } from '../src/local-server.js';
import { fakeRedis } from './support.js';

async function listen(t, server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return server.address().port;
}

/** Sends the address as it is. fetch would clean it up first. */
const getStatus = (port, path) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
      .on('error', reject);
  });

test('the local server shows the pages under short addresses, with security headers', async (t) => {
  const port = await listen(t, createLocalServer(() => Response.json({})));
  for (const page of ['', 'admin', 'play', 'screen', 'history', 'replay', 'setup']) {
    const response = await fetch(`http://127.0.0.1:${port}/${page}`);
    assert.equal(response.status, 200, page);
    assert.match(await response.text(), /<!doctype html>/);
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
  }
});

test('the local server only shows files from the public folder', async (t) => {
  const port = await listen(t, createLocalServer(() => Response.json({})));
  const places = ['/nothing', '/../package.json', '/..%2fpackage.json', '/data/sports-vote.json'];
  for (const place of places) assert.equal(await getStatus(port, place), 404, place);
  assert.equal(await getStatus(port, '//'), 400);
});

test('the local server passes requests and answers on, but not a faked address', async (t) => {
  const answer = async (request) =>
    Response.json(
      {
        address: request.headers.get('x-forwarded-for'),
        body: await request.json(),
        path: new URL(request.url).pathname,
      },
      { status: 201, headers: [['Set-Cookie', 'a=1'], ['Set-Cookie', 'b=2']] },
    );
  const port = await listen(t, createLocalServer(answer));
  const response = await fetch(`http://127.0.0.1:${port}/api/play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.99' },
    body: JSON.stringify({ move: 'Jäger' }),
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.headers.getSetCookie(), ['a=1', 'b=2']);
  assert.deepEqual(await response.json(), {
    address: '127.0.0.1',
    body: { move: 'Jäger' },
    path: '/api/play',
  });
});

test('the Vercel function says so when no database is connected', async () => {
  const { default: api } = await import('../api/index.js?without-database');
  const response = await api.fetch(new Request('https://sports.example/api/state'));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /No database/);
});

test('the Vercel function works with the address before and after the rewrite', async (t) => {
  const redis = fakeRedis();
  const database = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const headers = { Authorization: req.headers.authorization };
    const answer = await redis.fetch(req.url, { body, headers });
    res.end(await answer.text());
  });
  process.env.KV_REST_API_URL = `http://127.0.0.1:${await listen(t, database)}`;
  process.env.KV_REST_API_TOKEN = redis.token;
  process.env.SETUP_CODE = 'let me in, please';
  const { default: api } = await import('../api/index.js?with-database');

  const account = { loginId: 'coach', password: 'correct horse', code: 'let me in, please' };
  const setup = await api.fetch(
    new Request('https://sports.example/api?path=setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    }),
  );
  assert.equal(setup.status, 200);
  const cookie = setup.headers.getSetCookie()[0].split(';')[0];
  for (const place of ['api/state', 'api?path=state', 'api/state?path=state']) {
    const request = new Request(`https://sports.example/${place}`, { headers: { cookie } });
    assert.equal((await (await api.fetch(request)).json()).account, 'admin', place);
  }
});
