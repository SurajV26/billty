import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import './build.mjs';

const page = await readFile(new URL('../build/web-assets/index.html', import.meta.url));
const host = '127.0.0.1';
const port = 5173;

createServer((request, response) => {
  if (request.url !== '/') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(page);
}).listen(port, host, () => console.log('Dev preview at http://' + host + ':' + port + '/'));
