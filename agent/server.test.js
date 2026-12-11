'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createServer } = require('./server');

async function withServer(statePath, run) {
  const server = createServer({ statePath });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('health endpoint reports readiness', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-agent-'));
  try {
    await withServer(path.join(directory, 'state.json'), async (url) => {
      const response = await fetch(`${url}/readyz`);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), 'ready\n');
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('turns update both memory and durable state and reject invalid input', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'substrate-agent-'));
  const statePath = path.join(directory, 'state.json');
  try {
    await withServer(statePath, async (url) => {
      const invalid = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"message":"   "}'
      });
      assert.equal(invalid.status, 400);

      const malformed = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"message":'
      });
      assert.equal(malformed.status, 400);

      const oversized = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'x'.repeat(9000) })
      });
      assert.equal(oversized.status, 413);

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'remember the blue deployment' })
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        memoryTurns: 1,
        turns: 1,
        lastMessage: 'remember the blue deployment'
      });
    });

    await withServer(statePath, async (url) => {
      const response = await fetch(url);
      assert.deepEqual(await response.json(), {
        memoryTurns: 0,
        turns: 1,
        lastMessage: 'remember the blue deployment'
      });
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
