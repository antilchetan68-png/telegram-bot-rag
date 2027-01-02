const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const next = require("next");
const { Server } = require("socket.io");
const { Chess } = require("chess.js");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const dev = process.argv.includes("--dev") || process.env.NODE_ENV === "development";
const rooms = new Map();
const NAMES = ["Chetan", "Nk"];
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_CHAT_MESSAGES = 120;
const EMPTY_ROOM_TTL = 30 * 60 * 1000;

process.env.MATCH_INTERNAL_SECRET ||= crypto.randomBytes(32).toString("hex");

const nextApp = next({ dev, hostname: HOST, port: PORT });
const nextHandler = nextApp.getRequestHandler();
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true },
  maxHttpBuffer: 1_000_000,
  connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
});

function canonicalName(value) {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  if (clean === "chetan") return "Chetan";
  if (clean === "nk") return "Nk";
  return null;
}

function makeRoomCode() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = "";
    const bytes = crypto.randomBytes(6);
    for (const byte of bytes) code += ROOM_ALPHABET[byte % ROOM_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
  throw new Error("Could not allocate a room code");
}

function makeSeat() {
  return { token: null, socketId: null, connected: false, lastSeen: null };
}

function createRoom(hostName) {
  const code = makeRoomCode();
  const room = {
    code,
    chess: new Chess(),
    seats: { Chetan: makeSeat(), Nk: makeSeat() },
    whiteName: "Chetan",
    round: 1,
    gameId: crypto.randomUUID(),
    gameOver: null,
    startedAt: null,
    endedAt: null,
    moveLog: [],
    archivedGameIds: new Set(),
    drawOffer: null,
    rematchVotes: new Set(),
    messages: [],
    voice: new Map(),
    typing: new Map(),
    createdAt: Date.now(),
    lastActive: Date.now(),
    cleanupTimer: null,
  };
  rooms.set(code, room);
  joinSeat(room, hostName, null, null);
  return room;
}

function otherName(name) {
  return name === "Chetan" ? "Nk" : "Chetan";
}

function colorFor(room, name) {
  return room.whiteName === name ? "w" : "b";
}

function joinSeat(room, name, token, socketId) {
  const seat = room.seats[name];
  seat.token = token || crypto.randomBytes(24).toString("hex");
  seat.socketId = socketId;
  seat.connected = Boolean(socketId);
  seat.lastSeen = Date.now();
  room.lastActive = Date.now();
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  return seat;
}

function bothPresent(room) {
  return NAMES.every((name) => room.seats[name].connected);
}

function bothSeated(room) {
  return NAMES.every((name) => Boolean(room.seats[name].token));
}

function capturedPieces(room) {
  const captured = { w: [], b: [] };
  for (const move of room.moveLog) {
    if (move.captured) captured[move.color].push(move.captured);
  }
  return captured;
}

function gameStatus(room) {
  if (room.gameOver) return { ...room.gameOver, kind: "ended" };
  if (!bothSeated(room)) return { kind: "waiting", label: "Waiting for your opponent" };
  if (!bothPresent(room)) return { kind: "paused", label: "Opponent disconnected — game paused" };
  if (room.chess.isCheck()) return { kind: "check", label: `${room.chess.turn() === "w" ? "White" : "Black"} is in check` };
  return { kind: "playing", label: "Game in progress" };
}

function publicState(room) {
  return {
    code: room.code,
    round: room.round,
    fen: room.chess.fen(),
    pgn: room.chess.pgn(),
    turn: room.chess.turn(),
    whiteName: room.whiteName,
    players: NAMES.map((name) => ({
      name,
      color: colorFor(room, name),
      connected: room.seats[name].connected,
      seated: Boolean(room.seats[name].token),
    })),
    moves: room.moveLog.map(({ san, from, to, color, captured, promotion }) => ({ san, from, to, color, captured, promotion })),
    captured: capturedPieces(room),
    lastMove: room.moveLog.length ? (({ from, to }) => ({ from, to }))(room.moveLog.at(-1)) : null,
    status: gameStatus(room),
    gameOver: room.gameOver,
    drawOffer: room.drawOffer,
    rematchVotes: [...room.rematchVotes],
    messages: room.messages,
    voice: NAMES.filter((name) => room.voice.has(name)).map((name) => ({
      name,
      muted: Boolean(room.voice.get(name).muted),
    })),
  };
}

function sendState(room) {
  io.to(room.code).emit("room:state", publicState(room));
}

function ack(callback, payload) {
  if (typeof callback === "function") callback(payload);
}

function requireSeat(socket) {
  const code = socket.data.roomCode;
  const name = canonicalName(socket.data.playerName);
  const room = code ? rooms.get(code) : null;
  if (!room || !name || room.seats[name].socketId !== socket.id) return null;
  room.lastActive = Date.now();
  return { room, name };
}

function resultForTurn(turn) {
  return turn === "w" ? "0-1" : "1-0";
}

function finishGame(room, { winner, result, reason, label }) {
  if (room.gameOver) return;
  room.gameOver = { winner, result, reason, label };
  room.endedAt = new Date().toISOString();
  room.drawOffer = null;
  room.rematchVotes.clear();
  const snapshot = {
    id: room.gameId,
    roomCode: room.code,
    round: room.round,
    whitePlayer: room.whiteName,
    blackPlayer: otherName(room.whiteName),
    winner,
    result,
    reason,
    pgn: room.chess.pgn(),
    finalFen: room.chess.fen(),
    startedAt: room.startedAt || room.endedAt,
    endedAt: room.endedAt,
    moves: room.moveLog.map((move, index) => ({
      ply: index + 1,
      color: move.color,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion || null,
      fen: move.after,
      playedAt: move.playedAt,
    })),
  };
  archiveMatch(snapshot);
}

function archiveMatch(snapshot) {
  const room = rooms.get(snapshot.roomCode);
  if (room?.archivedGameIds.has(snapshot.id)) return;
  room?.archivedGameIds.add(snapshot.id);
  const url = `http://127.0.0.1:${PORT}/api/matches`;
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-match-secret": process.env.MATCH_INTERNAL_SECRET },
    body: JSON.stringify(snapshot),
  }).then(async (response) => {
    if (!response.ok) throw new Error(`Archive responded ${response.status}: ${await response.text()}`);
  }).catch((error) => {
    room?.archivedGameIds.delete(snapshot.id);
    console.error(`Match ${snapshot.id} was not archived:`, error.message);
  });
}

function checkAutomaticEnding(room) {
  if (room.chess.isCheckmate()) {
    const winner = otherName(room.chess.turn() === "w" ? room.whiteName : otherName(room.whiteName));
    finishGame(room, {
      winner,
      result: resultForTurn(room.chess.turn()),
      reason: "checkmate",
      label: `Checkmate — ${winner} wins`,
    });
    return true;
  }
  const draws = [
    [room.chess.isStalemate(), "stalemate", "Draw by stalemate"],
    [room.chess.isThreefoldRepetition(), "threefold repetition", "Draw by threefold repetition"],
    [room.chess.isInsufficientMaterial(), "insufficient material", "Draw by insufficient material"],
    [room.chess.isDrawByFiftyMoves(), "fifty-move rule", "Draw by the fifty-move rule"],
  ];
  for (const [applies, reason, label] of draws) {
    if (applies) {
      finishGame(room, { winner: null, result: "1/2-1/2", reason, label });
      return true;
    }
  }
  if (room.chess.isDraw()) {
    finishGame(room, { winner: null, result: "1/2-1/2", reason: "draw", label: "Game drawn" });
    return true;
  }
  return false;
}

function leaveVoice(socket, notify = true) {
  const context = requireSeat(socket) || (socket.data.roomCode ? {
    room: rooms.get(socket.data.roomCode),
    name: canonicalName(socket.data.playerName),
  } : null);
  if (!context?.room || !context.name) return;
  const { room, name } = context;
  if (!room.voice.has(name)) return;
  room.voice.delete(name);
  socket.to(room.code).emit("voice:peer-left", { name });
  if (notify) sendState(room);
}

function scheduleRoomCleanup(room) {
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  room.cleanupTimer = setTimeout(() => {
    if (!NAMES.some((name) => room.seats[name].connected)) rooms.delete(room.code);
  }, EMPTY_ROOM_TTL);
}

function attachSocket(socket, room, name, token) {
  const previousCode = socket.data.roomCode;
  if (previousCode && previousCode !== room.code) {
    const previous = rooms.get(previousCode);
    if (previous) {
      leaveVoice(socket, false);
      const oldName = canonicalName(socket.data.playerName);
      if (oldName && previous.seats[oldName].socketId === socket.id) {
        previous.seats[oldName].connected = false;
        previous.seats[oldName].socketId = null;
        sendState(previous);
      }
    }
    socket.leave(previousCode);
  }
  const seat = joinSeat(room, name, token || room.seats[name].token, socket.id);
  socket.join(room.code);
  socket.data.roomCode = room.code;
  socket.data.playerName = name;
  socket.emit("room:joined", { code: room.code, name, token: seat.token, state: publicState(room) });
  if (bothPresent(room) && !room.gameOver && !room.startedAt) room.startedAt = new Date().toISOString();
  sendState(room);
}

io.on("connection", (socket) => {
  socket.on("room:create", (payload, callback) => {
    try {
      const name = canonicalName(payload?.name);
      if (!name) return ack(callback, { ok: false, error: "Choose Chetan or Nk" });
      const room = createRoom(name);
      const token = room.seats[name].token;
      attachSocket(socket, room, name, token);
      ack(callback, { ok: true, code: room.code, name, token });
    } catch (error) {
      console.error(error);
      ack(callback, { ok: false, error: "Could not create the room" });
    }
  });

  socket.on("room:join", (payload, callback) => {
    try {
      const code = typeof payload?.code === "string" ? payload.code.toUpperCase().replace(/[^A-Z2-9]/g, "") : "";
      const name = canonicalName(payload?.name);
      const room = rooms.get(code);
      if (!room) return ack(callback, { ok: false, error: "Room not found. Check the six-character code." });
      if (!name) return ack(callback, { ok: false, error: "Choose Chetan or Nk" });
      const seat = room.seats[name];
      const token = typeof payload?.token === "string" ? payload.token : null;
      if (seat.connected && seat.socketId !== socket.id && seat.token !== token) {
        return ack(callback, { ok: false, error: `${name} is already connected in this room` });
      }
      attachSocket(socket, room, name, token);
      ack(callback, { ok: true, code, name, token: room.seats[name].token });
    } catch (error) {
      console.error(error);
      ack(callback, { ok: false, error: "Could not join the room" });
    }
  });

  socket.on("room:leave", (_payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: true });
    const { room, name } = context;
    leaveVoice(socket, false);
    room.seats[name] = makeSeat();
    room.rematchVotes.delete(name);
    if (room.drawOffer === name) room.drawOffer = null;
    socket.leave(room.code);
    socket.data.roomCode = null;
    socket.data.playerName = null;
    sendState(room);
    if (!NAMES.some((player) => Boolean(room.seats[player].token))) {
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      rooms.delete(room.code);
    }
    ack(callback, { ok: true });
  });

  socket.on("game:move", (payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "Join the room before moving" });
    const { room, name } = context;
    if (!bothPresent(room)) return ack(callback, { ok: false, error: "Both players must be connected" });
    if (room.gameOver) return ack(callback, { ok: false, error: "This game is over. Start a rematch." });
    if (colorFor(room, name) !== room.chess.turn()) return ack(callback, { ok: false, error: "It is not your turn" });
    const from = typeof payload?.from === "string" ? payload.from.toLowerCase() : "";
    const to = typeof payload?.to === "string" ? payload.to.toLowerCase() : "";
    const promotion = typeof payload?.promotion === "string" ? payload.promotion.toLowerCase() : undefined;
    if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || (promotion && !["q", "r", "b", "n"].includes(promotion))) {
      return ack(callback, { ok: false, error: "Invalid move" });
    }
    try {
      const move = room.chess.move({ from, to, promotion });
      const logged = { ...move, playedAt: new Date().toISOString() };
      room.moveLog.push(logged);
      room.drawOffer = null;
      room.rematchVotes.clear();
      checkAutomaticEnding(room);
      sendState(room);
      socket.to(room.code).emit("game:opponent-move", { san: move.san });
      ack(callback, { ok: true, move: { san: move.san, from: move.from, to: move.to } });
    } catch {
      ack(callback, { ok: false, error: "Illegal move for the current position" });
    }
  });

  socket.on("game:resign", (_payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "You are not seated" });
    const { room, name } = context;
    if (room.gameOver || !bothSeated(room)) return ack(callback, { ok: false, error: "No active game to resign" });
    const winner = otherName(name);
    finishGame(room, {
      winner,
      result: colorFor(room, name) === "w" ? "0-1" : "1-0",
      reason: "resignation",
      label: `${name} resigned — ${winner} wins`,
    });
    sendState(room);
    ack(callback, { ok: true });
  });

  socket.on("game:draw", (payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "You are not seated" });
    const { room, name } = context;
    if (room.gameOver || !bothPresent(room)) return ack(callback, { ok: false, error: "Draw offers need two connected players" });
    const action = payload?.action;
    if (action === "offer") {
      if (room.drawOffer === name) return ack(callback, { ok: false, error: "Your draw offer is already waiting" });
      room.drawOffer = name;
    } else if (action === "accept" && room.drawOffer && room.drawOffer !== name) {
      finishGame(room, { winner: null, result: "1/2-1/2", reason: "agreement", label: "Draw agreed" });
    } else if (action === "decline" && room.drawOffer === otherName(name)) {
      room.drawOffer = null;
    } else {
      return ack(callback, { ok: false, error: "That draw action is not available" });
    }
    sendState(room);
    ack(callback, { ok: true });
  });

  socket.on("game:rematch", (_payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "You are not seated" });
    const { room, name } = context;
    if (!room.gameOver) return ack(callback, { ok: false, error: "A rematch starts after the game ends" });
    room.rematchVotes.add(name);
    if (room.rematchVotes.size === 2 && bothPresent(room)) {
      room.chess = new Chess();
      room.round += 1;
      room.gameId = crypto.randomUUID();
      room.whiteName = otherName(room.whiteName);
      room.gameOver = null;
      room.startedAt = new Date().toISOString();
      room.endedAt = null;
      room.moveLog = [];
      room.drawOffer = null;
      room.rematchVotes.clear();
      io.to(room.code).emit("game:rematch", { round: room.round, whiteName: room.whiteName });
    }
    sendState(room);
    ack(callback, { ok: true });
  });

  socket.on("chat:send", (payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "Join a room to chat" });
    const { room, name } = context;
    const message = typeof payload?.text === "string" ? payload.text.trim() : "";
    if (!message) return ack(callback, { ok: false, error: "Type a message first" });
    if (message.length > 500) return ack(callback, { ok: false, error: "Messages are limited to 500 characters" });
    const now = Date.now();
    socket.data.chatTimes = (socket.data.chatTimes || []).filter((time) => now - time < 10_000);
    if (socket.data.chatTimes.length >= 8) return ack(callback, { ok: false, error: "You are sending messages too quickly" });
    socket.data.chatTimes.push(now);
    const entry = { id: crypto.randomUUID(), name, text: message, timestamp: new Date(now).toISOString() };
    room.messages.push(entry);
    if (room.messages.length > MAX_CHAT_MESSAGES) room.messages.splice(0, room.messages.length - MAX_CHAT_MESSAGES);
    io.to(room.code).emit("chat:message", entry);
    room.typing.delete(name);
    socket.to(room.code).emit("chat:typing", { name, typing: false });
    ack(callback, { ok: true, message: entry });
  });

  socket.on("chat:typing", (payload) => {
    const context = requireSeat(socket);
    if (!context) return;
    const { room, name } = context;
    const typing = Boolean(payload?.typing);
    room.typing.set(name, typing);
    socket.to(room.code).emit("chat:typing", { name, typing });
  });

  socket.on("voice:join", (_payload, callback) => {
    const context = requireSeat(socket);
    if (!context) return ack(callback, { ok: false, error: "Join a room before starting voice" });
    const { room, name } = context;
    room.voice.set(name, { socketId: socket.id, muted: false, joinedAt: Date.now() });
    sendState(room);
    if (NAMES.every((player) => room.voice.has(player))) {
      for (const player of NAMES) {
        const target = room.voice.get(player).socketId;
        io.to(target).emit("voice:ready", { peer: otherName(player), initiator: player === "Chetan" });
      }
    }
    ack(callback, { ok: true });
  });

  socket.on("voice:mute", (payload) => {
    const context = requireSeat(socket);
    if (!context) return;
    const { room, name } = context;
    if (!room.voice.has(name)) return;
    room.voice.get(name).muted = Boolean(payload?.muted);
    sendState(room);
  });

  socket.on("voice:signal", (payload) => {
    const context = requireSeat(socket);
    if (!context) return;
    const { room, name } = context;
    const peer = otherName(name);
    const target = room.voice.get(peer);
    if (!target || !room.voice.has(name) || !["offer", "answer", "ice"].includes(payload?.kind)) return;
    if (JSON.stringify(payload?.data || null).length > 100_000) return;
    io.to(target.socketId).emit("voice:signal", { from: name, kind: payload.kind, data: payload.data });
  });

  socket.on("voice:leave", (_payload, callback) => {
    leaveVoice(socket);
    ack(callback, { ok: true });
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const name = canonicalName(socket.data.playerName);
    const room = code ? rooms.get(code) : null;
    if (!room || !name) return;
    leaveVoice(socket, false);
    const seat = room.seats[name];
    if (seat.socketId === socket.id) {
      seat.connected = false;
      seat.socketId = null;
      seat.lastSeen = Date.now();
      room.typing.delete(name);
      room.rematchVotes.delete(name);
      if (room.drawOffer === name) room.drawOffer = null;
      sendState(room);
    }
    if (!NAMES.some((player) => room.seats[player].connected)) scheduleRoomCleanup(room);
  });
});

function iceServers() {
  const stun = (process.env.STUN_URLS || "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302")
    .split(",").map((url) => url.trim()).filter(Boolean);
  const servers = [{ urls: stun }];
  if (process.env.TURN_URLS && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    servers.push({
      urls: process.env.TURN_URLS.split(",").map((url) => url.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

async function main() {
  await nextApp.prepare();
  app.disable("x-powered-by");
  app.get("/api/config", (_request, response) => {
    response.json({ iceServers: iceServers(), voiceSecure: !dev });
  });
  app.get("/vendor/chess.js", (_request, response) => {
    response.type("text/javascript").sendFile(path.join(__dirname, "node_modules/chess.js/dist/esm/chess.js"));
  });
  app.get("/", (_request, response) => {
    response.sendFile(path.join(__dirname, "public/index.html"));
  });
  app.use(express.static(path.join(__dirname, "public"), { index: false, maxAge: dev ? 0 : "1h" }));
  app.use((request, response) => nextHandler(request, response));
  server.listen(PORT, HOST, () => {
    console.log(`Chetan vs Nk listening on http://${HOST}:${PORT} (${dev ? "development" : "production"})`);
  });
}

main().catch((error) => {
  console.error("Server failed to start", error);
  process.exit(1);
});
