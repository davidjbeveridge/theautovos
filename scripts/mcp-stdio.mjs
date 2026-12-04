#!/usr/bin/env node
// Streamable HTTP adapter for local clients that start their MCP server as a subprocess.
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const defaultFile = path.join(homedir(), '.local', 'state', 'autovos-mcp', 'connection.json');
const file = process.argv[2] || defaultFile;
const canonicalEndpoint = 'https://theautovos.com/mcp';

async function connection(filePath) {
  const directory = await lstat(path.dirname(filePath));
  if (!directory.isDirectory() || (directory.mode & 0o077) || directory.uid !== process.getuid()) {
    throw new Error('The connection directory must be private and owned by this user.');
  }
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || (info.mode & 0o077) || info.uid !== process.getuid() || info.size > 2048) {
      throw new Error('The connection file must be private and owned by this user.');
    }
    const { endpoint, token } = JSON.parse(await handle.readFile('utf8'));
    const url = new URL(endpoint);
    const localFixture = url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port &&
      url.pathname === '/mcp' && !url.search && !url.hash && !url.username && !url.password;
    if ((url.href !== canonicalEndpoint && !localFixture) || !/^avm_[\w-]{43}$/.test(token)) throw new Error('Invalid connection.');
    return { endpoint: url.href, token };
  } finally {
    await handle.close();
  }
}

async function start() {
  const { endpoint, token } = await connection(file);
  let version;
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    let request;
    try { request = JSON.parse(line); } catch { continue; }
    try {
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
        headers: {
          authorization: 'Bearer ' + token, accept: 'application/json, text/event-stream',
          'content-type': 'application/json', ...(version ? { 'mcp-protocol-version': version } : {})
        },
        body: line
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      if (response.status === 202) continue;
      const reply = await response.json();
      if (request.method === 'initialize') version = reply.result?.protocolVersion;
      process.stdout.write(JSON.stringify(reply) + '\n');
    } catch (error) {
      if (request?.id === undefined) continue;
      const message = error.message === 'HTTP 401'
        ? 'The Auto Vos token is invalid or revoked. Replace it through Dashboard Connections.'
        : 'The Auto Vos endpoint did not complete the request.';
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message } }) + '\n');
    }
  }
}

start().catch(() => {
  process.stderr.write('Auto Vos MCP setup needs a valid private connection file.\n');
  process.exitCode = 1;
});
