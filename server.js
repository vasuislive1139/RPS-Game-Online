// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files from ./public
app.use(express.static('public'));

// In-memory rooms store
const rooms = {};
const WIN_SCORE = 5;

// Determine round winner
function roundOutcome(a, b) {
  if (a === b) return 'draw';
  if ((a === 'Rock' && b === 'Scissors') ||
      (a === 'Paper' && b === 'Rock') ||
      (a === 'Scissors' && b === 'Paper')) return 'p1';
  return 'p2';
}

// Room code generator
function makeCode(len = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

io.on('connection', socket => {
  console.log('socket connected', socket.id);

  socket.on('createRoom', (_, callback) => {
    const code = makeCode(6);
    rooms[code] = {
      p1: socket.id,
      p2: null,
      scores: { p1: 0, p2: 0 },
      picks: { p1: null, p2: null },
    };
    socket.join(code);
    socket.emit('roomJoined', { room: code, role: 'p1' });
    console.log(`Room ${code} created by ${socket.id}`);
    if (callback) callback({ ok: true, room: code });
  });

  socket.on('joinRoom', (code, callback) => {
    const room = rooms[code];
    if (!room) {
      if (callback) callback({ ok: false, err: 'Room not found' });
      return;
    }
    if (room.p2) {
      if (callback) callback({ ok: false, err: 'Room full' });
      return;
    }
    room.p2 = socket.id;
    socket.join(code);
    io.to(room.p1).emit('playerJoined', { role: 'p1', room: code });
    io.to(room.p2).emit('roomJoined', { room: code, role: 'p2' });
    io.in(code).emit('updateState', { scores: room.scores });
    console.log(`${socket.id} joined room ${code}`);
    if (callback) callback({ ok: true });
  });

  socket.on('pick', async ({ room, move }, cb) => {
    const r = rooms[room];
    if (!r) { if (cb) cb({ ok:false, err:'no room' }); return; }

    const side = (socket.id === r.p1) ? 'p1' : (socket.id === r.p2) ? 'p2' : null;
    if (!side) { if (cb) cb({ ok:false, err:'not in room' }); return; }

    r.picks[side] = move;
    socket.to(room).emit('opponentPicked');

    if (r.picks.p1 && r.picks.p2) {
      const result = roundOutcome(r.picks.p1, r.picks.p2); // 'p1' | 'p2' | 'draw'
      if (result === 'p1') r.scores.p1 += 1;
      else if (result === 'p2') r.scores.p2 += 1;

      io.in(room).emit('roundResult', {
        moves: { p1: r.picks.p1, p2: r.picks.p2 },
        winner: result,
        scores: r.scores
      });

      if (r.scores.p1 >= WIN_SCORE || r.scores.p2 >= WIN_SCORE) {
        const matchWinner = r.scores.p1 >= WIN_SCORE ? 'p1' : 'p2';
        io.in(room).emit('matchOver', { winner: matchWinner, scores: r.scores });
        r.scores = { p1: 0, p2: 0 };
        r.picks = { p1: null, p2: null };
      } else {
        r.picks = { p1: null, p2: null };
      }
      io.in(room).emit('updateState', { scores: r.scores });
    }

    if (cb) cb({ ok: true });
  });

  socket.on('resetMatch', (room) => {
    const r = rooms[room];
    if (!r) return;
    r.scores = { p1: 0, p2: 0 };
    r.picks = { p1: null, p2: null };
    io.in(room).emit('matchReset', { scores: r.scores });
  });

  socket.on('disconnect', () => {
    for (const code of Object.keys(rooms)) {
      const r = rooms[code];
      if (r.p1 === socket.id || r.p2 === socket.id) {
        io.in(code).emit('playerLeft');
        delete rooms[code];
        console.log(`Room ${code} deleted because ${socket.id} disconnected`);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Server listening on port', PORT);
});
