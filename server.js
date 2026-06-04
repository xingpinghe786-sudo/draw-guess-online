const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST']
  }
});

const DEFAULT_WORDS = [
  '苹果','香蕉','太阳','月亮','星星','房子','树木','汽车','飞机','小猫',
  '小狗','雨伞','眼镜','手机','电脑','蛋糕','西瓜','熊猫','蝴蝶','火箭',
  '足球','钢琴','恐龙','长城','彩虹','爱心','雪花','幽灵','咖啡','冰淇淋'
];

const rooms = new Map();

app.set('trust proxy', 1);
app.use(express.static(__dirname));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

function norm(v) {
  return String(v ?? '').trim().toLowerCase();
}

function cleanWords(words) {
  const list = Array.isArray(words) ? words : String(words || '').split(/\r?\n/);
  const cleaned = list.map(v => String(v).trim()).filter(Boolean);
  return cleaned.length ? cleaned : [...DEFAULT_WORDS];
}

function roomSnapshot(room) {
  return {
    code: room.code,
    ownerId: room.ownerId,
    started: room.started,
    finished: room.finished,
    round: room.round,
    roundsTotal: room.roundsTotal,
    roundSeconds: room.roundSeconds,
    timeLeft: room.timeLeft,
    paused: room.paused,
    activeDrawerId: room.activeDrawerId,
    wordCount: room.words.length,
    players: room.players.map(p => ({ id: p.id, name: p.name, score: p.score })),
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit('room:state', roomSnapshot(room));
}

function playerIndex(room, id) {
  return room.players.findIndex(p => p.id === id);
}

function playerById(room, id) {
  return room.players.find(p => p.id === id) || null;
}

function currentDrawer(room) {
  if (!room.players.length) return null;
  return room.players[(room.round - 1) % 2] || room.players[0];
}

function pickWord(room) {
  const words = room.words.length ? room.words : DEFAULT_WORDS;
  let next = words[Math.floor(Math.random() * words.length)];
  while (words.length > 1 && next === room.currentWord) {
    next = words[Math.floor(Math.random() * words.length)];
  }
  return next;
}

function stopTimer(room) {
  if (room.timer) clearInterval(room.timer);
  room.timer = null;
}

function endMatch(room) {
  stopTimer(room);
  room.started = false;
  room.finished = true;
  const ranked = [...room.players].sort((a, b) => b.score - a.score);
  io.to(room.code).emit('match:end', {
    winnerId: ranked[0]?.id || null,
    winnerName: ranked[0]?.name || '',
    scores: room.players.map(p => ({ id: p.id, name: p.name, score: p.score })),
  });
  broadcastRoom(room);
}

function startRound(room) {
  if (room.players.length < 2) return;
  stopTimer(room);
  room.paused = false;
  room.currentWord = pickWord(room);
  room.activeDrawerId = currentDrawer(room)?.id || null;
  room.timeLeft = room.roundSeconds;
  room.started = true;
  room.finished = false;

  io.to(room.code).emit('round:start', {
    round: room.round,
    roundsTotal: room.roundsTotal,
    roundSeconds: room.roundSeconds,
    timeLeft: room.timeLeft,
    activeDrawerId: room.activeDrawerId,
    paused: room.paused,
  });

  if (room.activeDrawerId) {
    io.to(room.activeDrawerId).emit('round:word', {
      word: room.currentWord,
      round: room.round,
      roundsTotal: room.roundsTotal,
    });
  }

  broadcastRoom(room);

  room.timer = setInterval(() => {
    if (room.paused) return;
    room.timeLeft -= 1;
    io.to(room.code).emit('round:tick', { timeLeft: room.timeLeft });
    if (room.timeLeft <= 0) {
      stopTimer(room);
      io.to(room.code).emit('round:end', {
        reason: 'timeout',
        word: room.currentWord,
        round: room.round,
      });
      if (room.round >= room.roundsTotal) {
        endMatch(room);
        return;
      }
      room.round += 1;
      setTimeout(() => startRound(room), 1500);
    }
  }, 1000);
}

function getRoomBySocket(socketId) {
  for (const room of rooms.values()) {
    if (room.players.some(p => p.id === socketId)) return room;
  }
  return null;
}

io.on('connection', (socket) => {
  socket.on('room:create', (payload = {}) => {
    const code = norm(payload.code || '').toUpperCase();
    const password = String(payload.password || '').trim();
    const name = String(payload.name || '房主').trim() || '房主';
    const roundsTotal = Math.max(5, Math.min(10, Number(payload.roundsTotal) || 5));
    const roundSeconds = Math.max(20, Math.min(180, Number(payload.roundSeconds) || 60));
    const words = cleanWords(payload.words);

    if (!code) {
      socket.emit('room:error', { message: '请输入房间号。' });
      return;
    }
    if (rooms.has(code)) {
      socket.emit('room:error', { message: '这个房间号已经被占用。' });
      return;
    }

    const room = {
      code,
      password,
      ownerId: socket.id,
      players: [{ id: socket.id, name, score: 0 }],
      roundsTotal,
      roundSeconds,
      round: 1,
      started: false,
      finished: false,
      paused: false,
      timeLeft: roundSeconds,
      currentWord: '',
      activeDrawerId: null,
      timer: null,
      words,
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.name = name;
    socket.emit('room:joined', {
      me: { id: socket.id, name },
      room: roomSnapshot(room),
    });
    broadcastRoom(room);
  });

  socket.on('room:join', (payload = {}) => {
    const code = norm(payload.code || '').toUpperCase();
    const password = String(payload.password || '').trim();
    const name = String(payload.name || '玩家').trim() || '玩家';
    const room = rooms.get(code);

    if (!room) {
      socket.emit('room:error', { message: '房间不存在。' });
      return;
    }
    if (room.password !== password) {
      socket.emit('room:error', { message: '密码不正确。' });
      return;
    }
    if (room.players.length >= 2) {
      socket.emit('room:error', { message: '房间已满。' });
      return;
    }

    room.players.push({ id: socket.id, name, score: 0 });
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.name = name;
    socket.emit('room:joined', {
      me: { id: socket.id, name },
      room: roomSnapshot(room),
    });
    io.to(code).emit('room:notice', { message: `${name} 加入了房间。` });
    broadcastRoom(room);
  });

  socket.on('room:update-settings', (payload = {}) => {
    const room = getRoomBySocket(socket.id);
    if (!room || room.ownerId !== socket.id) return;
    if (typeof payload.password === 'string') room.password = payload.password.trim();
    if (payload.roundsTotal != null) room.roundsTotal = Math.max(5, Math.min(10, Number(payload.roundsTotal) || room.roundsTotal));
    if (payload.roundSeconds != null) room.roundSeconds = Math.max(20, Math.min(180, Number(payload.roundSeconds) || room.roundSeconds));
    if (payload.words != null) room.words = cleanWords(payload.words);
    broadcastRoom(room);
  });

  socket.on('game:start', () => {
    const room = getRoomBySocket(socket.id);
    if (!room || room.ownerId !== socket.id) return;
    if (room.players.length < 2) {
      socket.emit('room:error', { message: '至少需要两名玩家才能开始。' });
      return;
    }
    room.round = 1;
    room.players.forEach(p => { p.score = 0; });
    room.finished = false;
    startRound(room);
  });

  socket.on('game:pause', () => {
    const room = getRoomBySocket(socket.id);
    if (!room) return;
    if (socket.id !== room.activeDrawerId && socket.id !== room.ownerId) return;
    room.paused = !room.paused;
    io.to(room.code).emit('round:paused', { paused: room.paused });
    broadcastRoom(room);
  });

  socket.on('game:clear', () => {
    const room = getRoomBySocket(socket.id);
    if (!room || socket.id !== room.activeDrawerId) return;
    io.to(room.code).emit('game:clear', {});
  });

  socket.on('game:stroke', (payload = {}) => {
    const room = getRoomBySocket(socket.id);
    if (!room || socket.id !== room.activeDrawerId) return;
    socket.to(room.code).emit('game:stroke', payload);
  });

  socket.on('game:guess', (payload = {}) => {
    const room = getRoomBySocket(socket.id);
    if (!room || !room.started) return;
    if (socket.id === room.activeDrawerId) return;

    const guess = norm(payload.guess);
    if (!guess) return;

    if (guess === norm(room.currentWord)) {
      const guesser = playerById(room, socket.id);
      const drawer = playerById(room, room.activeDrawerId);
      if (guesser) guesser.score += 10;
      if (drawer) drawer.score += 5;
      io.to(room.code).emit('game:solved', {
        byId: socket.id,
        byName: guesser?.name || '',
        word: room.currentWord,
      });
      broadcastRoom(room);
      stopTimer(room);
      io.to(room.code).emit('round:end', {
        reason: 'solved',
        word: room.currentWord,
        round: room.round,
      });
      if (room.round >= room.roundsTotal) {
        endMatch(room);
        return;
      }
      room.round += 1;
      setTimeout(() => startRound(room), 1500);
    } else {
      socket.emit('game:guess-result', { correct: false });
    }
  });

  socket.on('disconnect', () => {
    const room = getRoomBySocket(socket.id);
    if (!room) return;
    const index = playerIndex(room, socket.id);
    if (index >= 0) room.players.splice(index, 1);

    if (!room.players.length) {
      stopTimer(room);
      rooms.delete(room.code);
      return;
    }

    if (room.ownerId === socket.id) {
      stopTimer(room);
      io.to(room.code).emit('room:closed', { message: '房主离开，房间已关闭。' });
      rooms.delete(room.code);
      return;
    }

    room.started = false;
    room.finished = false;
    stopTimer(room);
    io.to(room.code).emit('room:notice', { message: '有玩家离开，等待重新加入。' });
    broadcastRoom(room);
  });
});

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`Draw-guess multiplayer server listening on http://${HOST}:${PORT}`);
});
