'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

function readState(statePath) {
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (!Number.isInteger(state.turns) || state.turns < 0 ||
        typeof state.lastMessage !== 'string') {
      throw new Error('state file has an invalid shape');
    }
    return state;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { turns: 0, lastMessage: '' };
    }
    throw new Error(`unable to read agent state at ${statePath}: ${error.message}`);
  }
}

function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 });
}

function createServer({ statePath = process.env.AGENT_STATE_PATH || '/workspace/state.json' } = {}) {
  const state = readState(statePath);
  let memoryTurns = 0;

  return http.createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/readyz') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('ready\n');
      return;
    }

    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ memoryTurns, ...state }));
      return;
    }

    if (request.method !== 'POST' || request.url !== '/') {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not found' }));
      return;
    }

    let body = '';
    let bodySize = 0;
    let bodyTooLarge = false;
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      if (bodyTooLarge) {
        return;
      }

      bodySize += Buffer.byteLength(chunk, 'utf8');
      if (bodySize > 8192) {
        bodyTooLarge = true;
        response.writeHead(413, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'request body too large' }));
        return;
      }
      body += chunk;
    });
    request.on('end', () => {
      if (response.writableEnded) {
        return;
      }

      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'request body must be valid JSON' }));
        return;
      }

      if (!payload || typeof payload.message !== 'string' || !payload.message.trim()) {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'message must be a non-empty string' }));
        return;
      }

      const nextState = {
        turns: state.turns + 1,
        lastMessage: payload.message
      };

      try {
        writeState(statePath, nextState);
      } catch (error) {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: error.message }));
        return;
      }

      memoryTurns += 1;
      Object.assign(state, nextState);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ memoryTurns, ...state }));
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 80);
  const server = createServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`stateful agent listening on port ${port}`);
  });
}

module.exports = { createServer };
