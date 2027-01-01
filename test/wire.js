'use strict';
/* A real server on its own port with its own files, and players that talk to it over a web socket. */
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const { tempFile } = require('./helpers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer({ file = tempFile('wire'), env = {} } = {}) {
  const port = 5200 + Math.floor(Math.random() * 700);
  const proc = spawn(process.execPath, ['server/index.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), DATA_FILE: file, DATABASE_URL: '', MAKPUB_TEST_HOOKS: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  process.on('exit', () => proc.kill());
  for (let i = 0; i < 100 && !log.includes('running on'); i++) await sleep(50);
  if (!log.includes('running on')) throw new Error(`the server did not start:\n${log}`);
  return { port, file, base: `http://localhost:${port}`, log: () => log, stop: () => new Promise((r) => { proc.on('exit', r); proc.kill(); }) };
}

/** One connection, speaking Socket.IO: emit(event, data) gives the server's answer; got[event] is what came. */
async function connect(server, id, name = id) {
  const ws = new WebSocket(`ws://localhost:${server.port}/socket.io/?EIO=4&transport=websocket`);
  const p = { id, name, got: {}, secret: `secret-of-${id}` };
  const waiting = new Map();
  let seq = 0;
  await new Promise((ready, fail) => {
    ws.on('error', fail);
    ws.on('message', (raw) => {
      const m = String(raw);
      if (m[0] === '0') ws.send('40');
      else if (m === '2') ws.send('3');
      else if (m.startsWith('40')) ready();
      else if (m.startsWith('42')) { const [ev, data] = JSON.parse(m.slice(m.indexOf('['))); (p.got[ev] = p.got[ev] || []).push(data); }
      else if (m.startsWith('43')) { const k = m.indexOf('['); waiting.get(Number(m.slice(2, k)))(JSON.parse(m.slice(k))[0]); }
    });
  });
  p.emit = (ev, data = null) => new Promise((res) => { const k = ++seq; waiting.set(k, res); ws.send(`42${k}${JSON.stringify([ev, data])}`); });
  p.tell = (ev, data = null) => ws.send(`42${JSON.stringify([ev, data])}`);
  p.me = (extra = {}) => ({ clientId: id, secret: p.secret, name, ...extra });
  p.last = (ev) => (p.got[ev] || []).at(-1);
  p.close = () => ws.close();
  return p;
}

module.exports = { startServer, connect, sleep };
