const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const DEPARTMENTS = [
  { id: 'rd-concrete', name: 'R&D and Concrete Technology' },
  { id: 'planning', name: 'Planning & Controls' },
  { id: 'structural-production', name: 'Structural Production' },
  { id: 'structural-estimation', name: 'Structural Estimation' },
  { id: 'quality-hse', name: 'Quality and HSE' },
  { id: 'hr', name: 'Human Resources' },
  { id: 'design', name: 'Design' },
  { id: 'sales-marketing', name: 'Sales & Marketing' },
  { id: 'flooring-production', name: 'Flooring Production' },
  { id: 'finance', name: 'Finance & Accounting' },
];
const HISTORY_LIMIT = 100;

function lanIp() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list) if (i.family === 'IPv4' && !i.internal) return i.address;
  return 'localhost';
}
// Base URL encoded in the QR. Override with PUBLIC_URL when hosted.
const PUBLIC_URL = process.env.PUBLIC_URL || `http://${lanIp()}:${PORT}`;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/departments', (_req, res) => res.json(DEPARTMENTS));
app.get('/qr.svg', async (req, res) => {
  const svg = await QRCode.toString(PUBLIC_URL + '/', { type: 'svg', margin: 1 });
  res.type('image/svg+xml').send(svg);
});
app.get('/api/results', (_req, res) => {
  res.json(DEPARTMENTS.map(d => {
    const room = rooms.get(d.id);
    const ideas = room.ideas
      .map(i => ({ text: i.text, name: i.name, votes: i.voters.size, ts: i.ts }))
      .sort((x, y) => y.votes - x.votes || x.ts - y.ts);
    return { id: d.id, name: d.name, ideas, totalVotes: ideas.reduce((n, i) => n + i.votes, 0) };
  }));
});
app.get('/api/info', (_req, res) => res.json({ url: PUBLIC_URL }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const rooms = new Map(DEPARTMENTS.map(d => [d.id, { history: [], clients: new Set(), ideas: [] }]));

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

function broadcast(roomId, payload) {
  const msg = JSON.stringify(payload);
  for (const c of rooms.get(roomId).clients) if (c.readyState === 1) c.send(msg);
}
function ideasFor(roomId, cid) {
  return rooms.get(roomId).ideas.map(i => ({
    id: i.id, name: i.name, text: i.text, ts: i.ts,
    votes: i.voters.size, voted: i.voters.has(cid),
  }));
}
function sendIdeas(ws) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ideas', ideas: ideasFor(ws.room, ws.cid) }));
}
function broadcastIdeas(roomId) {
  for (const c of rooms.get(roomId).clients) sendIdeas(c);
}
function presence(roomId) {
  broadcast(roomId, { type: 'presence', count: rooms.get(roomId).clients.size });
}

wss.on('connection', ws => {
  ws.room = null;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.type === 'join') {
      const room = rooms.get(m.room);
      const name = clean(m.name, 24);
      if (!room || !name) return ws.send(JSON.stringify({ type: 'error', error: 'Invalid name or department' }));
      ws.room = m.room; ws.name = name; ws.cid = clean(m.clientId, 64) || Math.random().toString(36);
      room.clients.add(ws);
      ws.send(JSON.stringify({ type: 'history', messages: room.history }));
      sendIdeas(ws);
      const sys = { type: 'system', text: `${name} joined`, ts: Date.now() };
      room.history.push(sys); room.history = room.history.slice(-HISTORY_LIMIT);
      broadcast(ws.room, sys);
      presence(ws.room);
    } else if (m.type === 'idea' && ws.room) {
      const text = clean(m.text, 280);
      const room = rooms.get(ws.room);
      if (!text || room.ideas.length >= 200) return;
      room.ideas.push({ id: Math.random().toString(36).slice(2, 10), name: ws.name, text, ts: Date.now(), voters: new Set([ws.cid]) });
      broadcastIdeas(ws.room);
    } else if (m.type === 'vote' && ws.room) {
      const idea = rooms.get(ws.room).ideas.find(i => i.id === m.id);
      if (!idea) return;
      if (idea.voters.has(ws.cid)) idea.voters.delete(ws.cid); else idea.voters.add(ws.cid);
      broadcastIdeas(ws.room);
    } else if (m.type === 'chat' && ws.room) {
      const text = clean(m.text, 1000);
      if (!text) return;
      const msg = { type: 'chat', name: ws.name, text, ts: Date.now() };
      const room = rooms.get(ws.room);
      room.history.push(msg); room.history = room.history.slice(-HISTORY_LIMIT);
      broadcast(ws.room, msg);
    }
  });

  ws.on('close', () => {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    room.clients.delete(ws);
    const sys = { type: 'system', text: `${ws.name} left`, ts: Date.now() };
    room.history.push(sys); room.history = room.history.slice(-HISTORY_LIMIT);
    broadcast(ws.room, sys);
    presence(ws.room);
  });
});

// drop dead connections
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 30000);

server.listen(PORT, () => {
  console.log(`Chat running on http://localhost:${PORT}`);
  console.log(`Results:     http://localhost:${PORT}/results.html`);
  console.log(`QR poster:   http://localhost:${PORT}/poster.html  (encodes ${PUBLIC_URL}/)`);
});
