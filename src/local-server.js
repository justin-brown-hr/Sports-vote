// Serves the pages and the API on a PC, in the same way as Vercel does online.

import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';

const projectFolder = path.join(import.meta.dirname, '..');
const publicFolder = path.join(projectFolder, 'public');
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

// The pages get the same security headers as on Vercel.
const { headers: rules } = JSON.parse(readFileSync(path.join(projectFolder, 'vercel.json'), 'utf8'));
const pageHeaders = rules.flatMap(({ headers }) => headers);

/** The answer function comes from createApp. */
export function createLocalServer(answer) {
  return http.createServer(async (req, res) => {
    for (const { key, value } of pageHeaders) res.setHeader(key, value);
    const url = URL.parse(req.url, `http://${req.headers.host ?? 'localhost'}`);
    if (!url) send(res, 400, 'This address is not valid.');
    else if (url.pathname.startsWith('/api/')) await sendAnswer(res, await answer(toRequest(req, url)));
    else await sendPage(res, url.pathname);
  });
}

function toRequest(req, url) {
  const headers = new Headers(req.headers);
  headers.set('x-forwarded-for', req.socket.remoteAddress); // so that visitors can't fake it
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const body = hasBody ? Readable.toWeb(req) : undefined;
  return new Request(url, { method: req.method, headers, body, duplex: 'half' });
}

async function sendAnswer(res, answer) {
  res.statusCode = answer.status;
  res.setHeaders(answer.headers);
  res.end(Buffer.from(await answer.arrayBuffer()));
}

/** Like on Vercel, /admin shows admin.html. */
async function sendPage(res, pathname) {
  const name = pathname === '/' ? '/index' : pathname;
  const file = path.join(publicFolder, path.extname(name) ? name : `${name}.html`);
  const type = contentTypes[path.extname(file)];
  const content =
    type && file.startsWith(publicFolder + path.sep) && (await readFile(file).catch(() => null));
  if (content) send(res, 200, content, type);
  else send(res, 404, 'Page not found.');
}

function send(res, status, content, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(content);
}
