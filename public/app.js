import { Chess } from "/vendor/chess.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const socket = io({ autoConnect: true, reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 700, reconnectionDelayMax: 5000 });
const PIECES = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};
const PIECE_NAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const PIECE_VALUES = { q: 9, r: 5, b: 3, n: 3, p: 1 };
const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

const ui = {
  selectedPlayer: "Chetan",
  code: null,
  name: null,
  token: null,
  state: null,
  chess: new Chess(),
  selected: null,
  legalMoves: [],
  flipped: false,
  lastColor: null,
  movePending: false,
  reviewPly: null,
  positionFens: [new Chess().fen()],
  activeTab: "chat",
  sheetOpen: false,
  unread: 0,
  knownMessages: new Set(),
  pendingPromotion: null,
  drag: null,
  suppressClickUntil: 0,
  typingTimer: null,
  remoteTypingTimer: null,
  resumeInProgress: false,
};

const voice = {
  wanted: false,
  stream: null,
  pc: null,
  status: "off",
  muted: false,
  ptt: localStorage.getItem("cn-ptt") === "true",
  talking: false,
  iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
  pendingIce: [],
  error: null,
  playbackBlocked: false,
};

function otherName(name = ui.name) {
  return name === "Chetan" ? "Nk" : "Chetan";
}

function toast(message, type = "info", duration = 3300) {
  const item = document.createElement("div");
  item.className = `toast ${type === "error" ? "is-error" : type === "success" ? "is-success" : ""}`;
  item.textContent = message;
  $("#toast-region").append(item);
  setTimeout(() => item.remove(), duration);
}

function setConnection(connected, connecting = false) {
  for (const element of [$("#lobby-connection"), $("#game-connection")]) {
    element.classList.toggle("is-online", connected);
    element.classList.toggle("is-connecting", !connected && connecting);
    element.classList.toggle("is-offline", !connected && !connecting);
    const text = connected ? "Connected" : connecting ? "Reconnecting" : "Disconnected";
    if (element.id === "game-connection") element.querySelector("b").textContent = text;
    else element.lastChild.textContent = text;
  }
}

function emitAck(event, payload, timeout = 8000) {
  return new Promise((resolve) => {
    if (!socket.connected) return resolve({ ok: false, error: "You are offline. Reconnecting…" });
    socket.timeout(timeout).emit(event, payload, (error, response) => {
      if (error) resolve({ ok: false, error: "The server did not respond. Check your connection and try again." });
      else resolve(response || { ok: false, error: "Unexpected server response" });
    });
  });
}

function seatStorageKey(code) {
  return `cn-seat-${code}`;
}

function saveSeat() {
  if (!ui.code || !ui.name || !ui.token) return;
  localStorage.setItem(seatStorageKey(ui.code), JSON.stringify({ name: ui.name, token: ui.token }));
  sessionStorage.setItem("cn-room-active", "true");
}

function clearActiveSeat() {
  sessionStorage.removeItem("cn-room-active");
}

function updateRoomUrl(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  history.replaceState(null, "", `${url.pathname}${url.search}`);
}

async function createRoom() {
  const button = $("#create-room");
  button.disabled = true;
  $("#lobby-error").textContent = "";
  const response = await emitAck("room:create", { name: ui.selectedPlayer });
  button.disabled = false;
  if (!response.ok) {
    $("#lobby-error").textContent = response.error;
    return;
  }
  enterRoom(response);
}

async function joinRoom(code, name = ui.selectedPlayer, token = null, quiet = false) {
  if (!code || code.length !== 6) {
    $("#lobby-error").textContent = "Enter the complete six-character room code.";
    return { ok: false };
  }
  $("#join-room").disabled = true;
  if (!quiet) $("#lobby-error").textContent = "";
  const response = await emitAck("room:join", { code, name, token });
  $("#join-room").disabled = false;
  if (!response.ok) {
    if (!quiet) $("#lobby-error").textContent = response.error;
    return response;
  }
  enterRoom(response);
  return response;
}

function enterRoom(response) {
  const isNewRoom = ui.code !== response.code || ui.name !== response.name;
  ui.code = response.code;
  ui.name = response.name;
  ui.token = response.token;
  saveSeat();
  updateRoomUrl(ui.code);
  $("#lobby-view").hidden = true;
  $("#game-view").hidden = false;
  $("#header-room-code").textContent = ui.code;
  if (isNewRoom) {
    ui.state = null;
    ui.knownMessages = new Set();
    ui.unread = 0;
    ui.reviewPly = null;
    ui.lastColor = null;
    ui.selected = null;
    ui.legalMoves = [];
  }
  if (response.state) applyRoomState(response.state, true);
  document.title = `${ui.code} · Chetan vs Nk`;
  window.scrollTo({ top: 0, behavior: "instant" });
}

async function resumeRoom() {
  if (ui.resumeInProgress || !socket.connected) return;
  let code = ui.code;
  let name = ui.name;
  let token = ui.token;
  if (!code && sessionStorage.getItem("cn-room-active") === "true") {
    code = new URL(location.href).searchParams.get("room")?.toUpperCase() || null;
    if (code) {
      try {
        const saved = JSON.parse(localStorage.getItem(seatStorageKey(code)) || "null");
        name = saved?.name;
        token = saved?.token;
      } catch { /* A damaged local seat record simply returns to the lobby. */ }
    }
  }
  if (!code || !name) return;
  ui.resumeInProgress = true;
  const response = await joinRoom(code, name, token, true);
  ui.resumeInProgress = false;
  if (response.ok && voice.wanted && voice.stream) await emitAck("voice:join", {});
  if (!response.ok && !ui.code) {
    clearActiveSeat();
    toast(response.error || "Your previous room is no longer available.", "error");
  }
}

function pieceSvg(color, type, extraClass = "") {
  return `<svg class="piece-svg is-${color === "w" ? "white" : "black"} ${extraClass}" viewBox="0 0 100 100" aria-hidden="true"><text x="50" y="53">${PIECES[color][type]}</text></svg>`;
}

function currentPosition() {
  if (ui.reviewPly === null) return ui.chess;
  return new Chess(ui.positionFens[ui.reviewPly] || ui.positionFens[0]);
}

function canInteract() {
  return Boolean(
    ui.state && !ui.state.gameOver && ui.reviewPly === null && !ui.movePending &&
    ui.state.status.kind !== "waiting" && ui.state.status.kind !== "paused" &&
    ui.state.players.find((player) => player.name === ui.name)?.color === ui.state.turn,
  );
}

function renderBoard() {
  if (!ui.state) return;
  const position = currentPosition();
  const board = position.board();
  const files = ui.flipped ? [...FILES].reverse() : FILES;
  const ranks = ui.flipped ? [1,2,3,4,5,6,7,8] : [8,7,6,5,4,3,2,1];
  const legalTargets = new Map(ui.legalMoves.map((move) => [move.to, move]));
  let lastMove = ui.state.lastMove;
  if (ui.reviewPly !== null) {
    const move = ui.reviewPly > 0 ? ui.state.moves[ui.reviewPly - 1] : null;
    lastMove = move ? { from: move.from, to: move.to } : null;
  }
  let checkedKing = null;
  if (position.isCheck()) {
    const kingColor = position.turn();
    for (const row of board) for (const piece of row) {
      if (piece?.type === "k" && piece.color === kingColor) checkedKing = piece.square;
    }
  }
  const fragment = document.createDocumentFragment();
  ranks.forEach((rank, rowIndex) => {
    files.forEach((file, columnIndex) => {
      const square = `${file}${rank}`;
      const piece = board[8 - rank][FILES.indexOf(file)];
      const button = document.createElement("button");
      button.type = "button";
      button.className = `board-square ${(FILES.indexOf(file) + rank) % 2 ? "is-dark" : "is-light"}`;
      button.dataset.square = square;
      button.setAttribute("role", "gridcell");
      button.setAttribute("aria-label", `${square}${piece ? `, ${piece.color === "w" ? "white" : "black"} ${PIECE_NAMES[piece.type]}` : ", empty"}`);
      if (lastMove && (lastMove.from === square || lastMove.to === square)) button.classList.add("is-last");
      if (ui.selected === square && ui.reviewPly === null) button.classList.add("is-selected");
      if (legalTargets.has(square) && ui.reviewPly === null) button.classList.add(piece ? "is-capture" : "is-legal");
      if (checkedKing === square) button.classList.add("is-check");
      if (ui.reviewPly !== null) button.classList.add("is-review");
      if (piece) button.innerHTML = pieceSvg(piece.color, piece.type);
      if (rowIndex === 7) button.insertAdjacentHTML("beforeend", `<span class="board-coordinate file">${file}</span>`);
      if (columnIndex === 0) button.insertAdjacentHTML("beforeend", `<span class="board-coordinate rank">${rank}</span>`);
      fragment.append(button);
    });
  });
  $("#chessboard").replaceChildren(fragment);
  $("#board-review-badge").hidden = ui.reviewPly === null;
}

function selectSquare(square) {
  const piece = ui.chess.get(square);
  const self = ui.state?.players.find((player) => player.name === ui.name);
  if (!piece || !self || piece.color !== self.color) return false;
  ui.selected = square;
  ui.legalMoves = ui.chess.moves({ square, verbose: true });
  renderBoard();
  return true;
}

function handleSquareTap(square) {
  if (!ui.state || ui.reviewPly !== null || ui.movePending) return;
  const target = ui.legalMoves.find((move) => move.to === square);
  if (ui.selected && target) {
    attemptMove(ui.selected, square);
    return;
  }
  if (ui.selected === square) {
    ui.selected = null;
    ui.legalMoves = [];
    renderBoard();
    return;
  }
  if (selectSquare(square)) {
    if (!canInteract()) {
      ui.selected = null;
      ui.legalMoves = [];
      renderBoard();
      if (ui.state.gameOver) toast("This game is complete. Request a rematch to play again.");
      else if (ui.state.status.kind === "paused") toast("The game is paused until your opponent reconnects.");
      else if (ui.state.turn !== ui.state.players.find((p) => p.name === ui.name)?.color) toast(`${otherName()} has the next move.`);
    }
    return;
  }
  ui.selected = null;
  ui.legalMoves = [];
  renderBoard();
}

async function attemptMove(from, to, promotion) {
  if (!canInteract()) {
    toast("You cannot move right now.", "error");
    return;
  }
  const candidates = ui.chess.moves({ square: from, verbose: true }).filter((move) => move.to === to);
  if (!candidates.length) {
    toast("That piece cannot move there.", "error");
    ui.selected = null;
    ui.legalMoves = [];
    renderBoard();
    return;
  }
  if (candidates.some((move) => move.promotion) && !promotion) {
    openPromotion(from, to);
    return;
  }
  ui.movePending = true;
  ui.selected = null;
  ui.legalMoves = [];
  renderBoard();
  const response = await emitAck("game:move", { from, to, promotion });
  ui.movePending = false;
  if (!response.ok) {
    toast(response.error, "error");
    if (ui.state) ui.chess.load(ui.state.fen);
  } else if (navigator.vibrate) navigator.vibrate(12);
  renderAll();
}

function openPromotion(from, to) {
  ui.pendingPromotion = { from, to };
  const color = ui.state.players.find((player) => player.name === ui.name).color;
  const options = $("#promotion-options");
  options.innerHTML = "";
  for (const type of ["q", "r", "b", "n"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "promotion-option";
    button.dataset.promotion = type;
    button.setAttribute("aria-label", `Promote to ${PIECE_NAMES[type]}`);
    button.innerHTML = pieceSvg(color, type);
    options.append(button);
  }
  $("#promotion-dialog").showModal();
}

function renderPlayers() {
  const self = ui.state.players.find((player) => player.name === ui.name);
  const opponent = ui.state.players.find((player) => player.name !== ui.name);
  if (!self || !opponent) return;
  if (ui.lastColor !== self.color) {
    ui.flipped = self.color === "b";
    ui.lastColor = self.color;
  }
  $("#self-name").textContent = self.name;
  $("#self-avatar").textContent = self.name[0];
  $("#self-avatar").className = `avatar ${self.name === "Chetan" ? "is-chetan" : "is-nk"}`;
  $("#self-color").textContent = self.color === "w" ? "White" : "Black";
  $("#opponent-name").textContent = opponent.name;
  $("#opponent-avatar").textContent = opponent.name[0];
  $("#opponent-avatar").className = `avatar ${opponent.name === "Chetan" ? "is-chetan" : "is-nk"}`;
  $("#opponent-color").textContent = opponent.color === "w" ? "White" : "Black";
  const presence = $("#opponent-presence");
  presence.classList.toggle("is-online", opponent.connected);
  presence.innerHTML = `<i></i>${opponent.connected ? "Connected" : opponent.seated ? "Reconnecting…" : "Not here yet"}`;
  const selfVoice = ui.state.voice.find((entry) => entry.name === self.name);
  const opponentVoice = ui.state.voice.find((entry) => entry.name === opponent.name);
  $("#self-voice").hidden = !selfVoice;
  $("#self-voice").classList.toggle("is-muted", Boolean(selfVoice?.muted));
  $("#opponent-voice").hidden = !opponentVoice;
  $("#opponent-voice").classList.toggle("is-muted", Boolean(opponentVoice?.muted));
  $("#opponent-voice span").textContent = opponentVoice?.muted ? "Muted" : "Voice";
  renderCaptured(self, opponent);
}

function renderCaptured(self, opponent) {
  const values = { w: 0, b: 0 };
  for (const color of ["w", "b"]) {
    values[color] = (ui.state.captured[color] || []).reduce((sum, piece) => sum + (PIECE_VALUES[piece] || 0), 0);
  }
  const renderTray = (element, player, other) => {
    const pieces = ui.state.captured[player.color] || [];
    const capturedColor = player.color === "w" ? "b" : "w";
    const difference = values[player.color] - values[other.color];
    element.innerHTML = pieces.map((piece) => `<span class="captured-piece" title="${PIECE_NAMES[piece]}">${pieceSvg(capturedColor, piece)}</span>`).join("") +
      (difference > 0 ? `<span class="material-score">+${difference}</span>` : "");
  };
  renderTray($("#self-captured"), self, opponent);
  renderTray($("#opponent-captured"), opponent, self);
  $("#material-summary").innerHTML = `<span>Chetan ${values[ui.state.players.find((p) => p.name === "Chetan").color]}</span><span>${values.w === values.b ? "Material level" : `${values.w > values.b ? "White" : "Black"} +${Math.abs(values.w - values.b)}`}</span><span>Nk ${values[ui.state.players.find((p) => p.name === "Nk").color]}</span>`;
}

function renderStatus() {
  const state = ui.state;
  const self = state.players.find((player) => player.name === ui.name);
  const banner = $("#turn-banner");
  banner.className = "turn-banner";
  let text;
  if (ui.reviewPly !== null) text = `Reviewing ${ui.reviewPly === 0 ? "the starting position" : `move ${Math.ceil(ui.reviewPly / 2)} · ${state.moves[ui.reviewPly - 1]?.san}`}`;
  else if (state.gameOver) text = state.gameOver.label;
  else if (state.status.kind === "waiting") text = `Share ${state.code} with ${otherName()}`;
  else if (state.status.kind === "paused") text = "Game paused — opponent reconnecting";
  else if (state.turn === self.color) {
    text = state.status.kind === "check" ? "Check — protect your king" : `Your turn · ${self.color === "w" ? "White" : "Black"} to move`;
    banner.classList.add("is-your-turn");
  } else text = `${otherName()}’s turn · ${state.turn === "w" ? "White" : "Black"} to move`;
  if (state.status.kind === "check") banner.classList.add("is-check");
  if (["waiting", "paused"].includes(state.status.kind)) banner.classList.add("is-waiting");
  $("#turn-status").textContent = ui.movePending ? "Sending your move…" : text;
  $("#round-label").textContent = `Round ${state.round}`;
  const active = !state.gameOver && state.status.kind !== "waiting";
  $("#resign-game").disabled = !active;
  $("#offer-draw").disabled = !active || state.status.kind === "paused";
  $("#offer-draw").classList.toggle("is-pending", state.drawOffer === ui.name);
  $("#offer-draw span").textContent = state.drawOffer === ui.name ? "Offered" : "Draw";
  const opponentOffer = state.drawOffer && state.drawOffer !== ui.name;
  $("#draw-offer").hidden = !opponentOffer;
  if (opponentOffer) $("#draw-offer-name").textContent = state.drawOffer;
  $("#game-result").hidden = !state.gameOver;
  if (state.gameOver) {
    $("#result-title").textContent = state.gameOver.label;
    $("#result-detail").textContent = `${state.gameOver.result} · ${state.gameOver.reason} · ${state.moves.length} plies`;
    const voted = state.rematchVotes.includes(ui.name);
    $("#rematch-button").textContent = voted ? "Rematch requested" : state.rematchVotes.length ? "Accept rematch" : "Request rematch";
    $("#rematch-button").disabled = voted || state.players.some((player) => !player.connected);
    $("#rematch-status").textContent = voted ? `Waiting for ${otherName()} to accept.` : state.rematchVotes.length ? `${state.rematchVotes[0]} is ready for another game.` : "Colors swap for the next round.";
  }
}

function rebuildPositions() {
  const replay = new Chess();
  ui.positionFens = [replay.fen()];
  for (const move of ui.state.moves) {
    try {
      replay.move({ from: move.from, to: move.to, promotion: move.promotion || undefined });
      ui.positionFens.push(replay.fen());
    } catch {
      ui.reviewPly = null;
      break;
    }
  }
  ui.chess.load(ui.state.fen);
  if (ui.reviewPly !== null && ui.reviewPly > ui.state.moves.length) ui.reviewPly = null;
}

function renderMoves() {
  const moves = ui.state.moves;
  $("#move-count").textContent = `${moves.length} ${moves.length === 1 ? "ply" : "plies"}`;
  $("#moves-empty").hidden = moves.length > 0;
  $("#review-controls").hidden = moves.length === 0;
  const list = $("#move-list");
  list.innerHTML = "";
  for (let index = 0; index < moves.length; index += 2) {
    const row = document.createElement("li");
    row.className = "move-row";
    const number = document.createElement("span");
    number.className = "move-number";
    number.textContent = `${index / 2 + 1}.`;
    row.append(number);
    for (const ply of [index + 1, index + 2]) {
      if (ply > moves.length) {
        row.append(document.createElement("span"));
        continue;
      }
      const button = document.createElement("button");
      button.className = "move-san";
      button.dataset.ply = String(ply);
      button.textContent = moves[ply - 1].san;
      if (ply === ui.reviewPly) button.classList.add("is-current");
      if (ply === moves.length && ui.reviewPly === null) button.classList.add("is-latest");
      button.setAttribute("aria-label", `Review ${moves[ply - 1].san}`);
      row.append(button);
    }
    list.append(row);
  }
  $("#review-label").textContent = ui.reviewPly === null ? "Live position" : ui.reviewPly === 0 ? "Start" : `${ui.reviewPly} / ${moves.length}`;
  $("#review-prev").disabled = ui.reviewPly === 0;
  $("#review-next").disabled = ui.reviewPly === null || ui.reviewPly >= moves.length;
  if (list.lastElementChild && ui.reviewPly === null && ui.activeTab === "moves") {
    requestAnimationFrame(() => { $("#moves-panel").scrollTop = $("#moves-panel").scrollHeight; });
  }
}

function setReview(ply) {
  if (!ui.state) return;
  ui.reviewPly = Math.max(0, Math.min(ply, ui.state.moves.length));
  ui.selected = null;
  ui.legalMoves = [];
  renderBoard();
  renderStatus();
  renderMoves();
}

function returnLive() {
  ui.reviewPly = null;
  ui.selected = null;
  ui.legalMoves = [];
  renderBoard();
  renderStatus();
  renderMoves();
}

let playContext;
function playMoveSound(isCapture = false) {
  try {
    playContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = playContext.createOscillator();
    const gain = playContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = isCapture ? 180 : 250;
    gain.gain.setValueAtTime(0.035, playContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, playContext.currentTime + 0.08);
    oscillator.connect(gain).connect(playContext.destination);
    oscillator.start();
    oscillator.stop(playContext.currentTime + 0.08);
  } catch { /* Sound is optional when Web Audio is unavailable. */ }
}

function applyRoomState(nextState, initial = false) {
  const previous = ui.state;
  const previousLastId = previous?.messages?.at(-1)?.id;
  const freshMessages = nextState.messages.filter((message) => !ui.knownMessages.has(message.id));
  for (const message of nextState.messages) ui.knownMessages.add(message.id);
  ui.state = nextState;
  rebuildPositions();
  if (previous && (previous.fen !== nextState.fen || previous.round !== nextState.round)) {
    ui.selected = null;
    ui.legalMoves = [];
    ui.movePending = false;
    if (previous.round === nextState.round && nextState.moves.length > previous.moves.length) {
      playMoveSound(Boolean(nextState.moves.at(-1)?.captured));
    }
  }
  renderAll();
  if (!initial && freshMessages.length) {
    const incoming = freshMessages.filter((message) => message.name !== ui.name);
    if (incoming.length && (ui.activeTab !== "chat" || (innerWidth < 960 && !ui.sheetOpen))) {
      ui.unread += incoming.length;
      renderUnread();
    }
  }
  if (previousLastId !== nextState.messages.at(-1)?.id || initial) renderChat(true);
  if (!previous?.gameOver && nextState.gameOver) {
    setTimeout(loadRecentMatches, 1000);
    if (innerWidth < 960 && nextState.gameOver.winner) toast(nextState.gameOver.label, "success", 4500);
  }
  if (previous?.drawOffer !== nextState.drawOffer && nextState.drawOffer && nextState.drawOffer !== ui.name) {
    openTab("chat", false);
    toast(`${nextState.drawOffer} offered a draw.`);
  }
  renderVoice();
}

function renderAll() {
  if (!ui.state) return;
  renderPlayers();
  renderBoard();
  renderStatus();
  renderMoves();
  renderVoice();
}

function formatTime(timestamp) {
  return new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(new Date(timestamp));
}

function renderChat(force = false) {
  if (!ui.state) return;
  const container = $("#chat-messages");
  const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100;
  const ownLatest = ui.state.messages.at(-1)?.name === ui.name;
  container.innerHTML = "";
  if (!ui.state.messages.length) {
    const empty = document.createElement("div");
    empty.id = "chat-empty";
    empty.className = "panel-empty";
    empty.innerHTML = `<span class="empty-icon"><svg><use href="#i-chat"/></svg></span><h3>Your private conversation</h3><p>Say hello to your opponent. Messages stay with this live room.</p>`;
    container.append(empty);
    return;
  }
  let lastDay = "";
  for (const message of ui.state.messages) {
    const date = new Date(message.timestamp);
    const day = date.toDateString();
    if (day !== lastDay) {
      const divider = document.createElement("div");
      divider.className = "chat-day";
      divider.textContent = day === new Date().toDateString() ? "Today" : new Intl.DateTimeFormat([], { month: "short", day: "numeric" }).format(date);
      container.append(divider);
      lastDay = day;
    }
    const item = document.createElement("div");
    item.className = `chat-message ${message.name === ui.name ? "is-self" : ""}`;
    const avatar = document.createElement("span");
    avatar.className = `avatar ${message.name === "Chetan" ? "is-chetan" : "is-nk"}`;
    avatar.textContent = message.name[0];
    const content = document.createElement("div");
    content.className = "message-content";
    const meta = document.createElement("div");
    meta.className = "message-meta";
    const sender = document.createElement("strong");
    sender.textContent = message.name === ui.name ? "You" : message.name;
    const time = document.createElement("time");
    time.dateTime = message.timestamp;
    time.textContent = formatTime(message.timestamp);
    meta.append(sender, time);
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = message.text;
    content.append(meta, bubble);
    item.append(avatar, content);
    container.append(item);
  }
  if (force || nearBottom || ownLatest) requestAnimationFrame(() => { container.scrollTop = container.scrollHeight; });
}

function renderUnread() {
  for (const badge of [$("#chat-unread"), $("#mobile-unread")]) {
    badge.hidden = ui.unread === 0;
    badge.textContent = ui.unread > 99 ? "99+" : String(ui.unread);
  }
}

function openTab(tab, expand = true) {
  ui.activeTab = tab;
  for (const button of $$(".panel-tab")) {
    const active = button.dataset.tab === tab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
  for (const panel of $$(".tab-panel")) panel.hidden = panel.id !== `${tab}-panel`;
  if (tab === "chat") {
    ui.unread = 0;
    renderUnread();
    requestAnimationFrame(() => { const box = $("#chat-messages"); box.scrollTop = box.scrollHeight; });
  }
  if (expand && innerWidth < 960) setSheetOpen(true);
}

function setSheetOpen(open) {
  ui.sheetOpen = open;
  $("#side-panel").classList.toggle("is-open", open);
  $("#sheet-handle").setAttribute("aria-expanded", String(open));
  if (open && ui.activeTab === "chat") {
    ui.unread = 0;
    renderUnread();
  }
}

async function copyInvitation() {
  if (!ui.code) return;
  const url = new URL(location.href);
  url.searchParams.set("room", ui.code);
  const text = `${ui.code} · ${url}`;
  try {
    await navigator.clipboard.writeText(text);
    toast("Room code and invitation link copied.", "success");
  } catch {
    const input = document.createElement("textarea");
    input.value = text;
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.append(input);
    input.select();
    const copied = document.execCommand("copy");
    input.remove();
    toast(copied ? "Room code copied." : `Your room code is ${ui.code}`, copied ? "success" : "info");
  }
}

async function shareInvitation() {
  if (!ui.code) return;
  const url = new URL(location.href);
  url.searchParams.set("room", ui.code);
  if (navigator.share) {
    try {
      await navigator.share({ title: "Chetan vs Nk — Live Chess", text: `${otherName()}, join my chess room with code ${ui.code}.`, url: url.toString() });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  copyInvitation();
}

function confirmAction(title, message, confirmText = "Confirm") {
  $("#confirm-title").textContent = title;
  $("#confirm-message").textContent = message;
  $("#confirm-accept").textContent = confirmText;
  const dialog = $("#confirm-dialog");
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true }));
}

async function leaveRoom() {
  if (!await confirmAction("Leave this room?", "Your seat will be released. Your opponent can remain in the room, but this live session will end for you.", "Leave room")) return;
  await stopVoice();
  await emitAck("room:leave", {});
  clearActiveSeat();
  ui.code = null;
  ui.name = null;
  ui.token = null;
  ui.state = null;
  ui.knownMessages.clear();
  updateRoomUrl(null);
  $("#game-view").hidden = true;
  $("#lobby-view").hidden = false;
  setSheetOpen(false);
  document.title = "Chetan vs Nk — Live Chess";
  loadRecentMatches();
}

async function loadRecentMatches() {
  try {
    const response = await fetch("/api/matches", { cache: "no-store" });
    if (!response.ok) throw new Error("Archive unavailable");
    const data = await response.json();
    const container = $("#recent-matches");
    container.innerHTML = "";
    if (!data.matches?.length) {
      container.innerHTML = data.archive === false
        ? `<p class="muted-copy">Game archive is off on this deployment. Live play is unaffected.</p>`
        : `<p class="muted-copy">No completed games yet. Your first result will appear here.</p>`;
      return;
    }
    for (const match of data.matches) {
      const row = document.createElement("div");
      row.className = "recent-match";
      const names = document.createElement("strong");
      names.textContent = match.winner ? `${match.winner} won vs ${otherName(match.winner)}` : "Chetan and Nk drew";
      const result = document.createElement("span");
      result.className = "match-result";
      result.textContent = match.result;
      const detail = document.createElement("small");
      detail.textContent = `${match.reason} · ${match.moveCount} plies · ${new Intl.DateTimeFormat([], { month: "short", day: "numeric" }).format(new Date(match.endedAt))}`;
      row.append(names, result, detail);
      container.append(row);
    }
  } catch {
    $("#recent-matches").innerHTML = `<p class="muted-copy">Match archive is temporarily unavailable. Live play is unaffected.</p>`;
  }
}

/* Voice: media is acquired only from the Start voice click handler. */
function voiceError(message) {
  voice.error = message;
  voice.status = voice.wanted ? "disconnected" : "off";
  renderVoice();
}

function closePeer() {
  if (voice.pc) {
    voice.pc.ontrack = null;
    voice.pc.onicecandidate = null;
    voice.pc.close();
  }
  voice.pc = null;
  voice.pendingIce = [];
  const audio = $("#remote-audio");
  audio.pause();
  audio.srcObject = null;
}

function updateTransmission() {
  const enabled = voice.wanted && !voice.muted && (!voice.ptt || voice.talking);
  if (voice.stream) for (const track of voice.stream.getAudioTracks()) track.enabled = enabled;
  if (voice.wanted && socket.connected) socket.emit("voice:mute", { muted: !enabled });
  renderVoice();
}

async function startVoice() {
  if (!socket.connected) return voiceError("Voice needs an active server connection. Wait for reconnect and try again.");
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return voiceError("Microphone access requires HTTPS (or localhost). Open this app through its secure HTTPS URL.");
  }
  voice.wanted = true;
  voice.error = null;
  voice.playbackBlocked = false;
  voice.status = "requesting";
  renderVoice();
  try {
    if (!voice.stream || voice.stream.getAudioTracks().every((track) => track.readyState === "ended")) {
      voice.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      });
      for (const track of voice.stream.getAudioTracks()) {
        track.onended = () => {
          if (voice.wanted) voiceError("Your microphone stopped. Check that no other app is using it, then reconnect voice.");
        };
      }
    }
    voice.status = "waiting";
    updateTransmission();
    const response = await emitAck("voice:join", {});
    if (!response.ok) throw new Error(response.error);
    renderVoice();
  } catch (error) {
    const messages = {
      NotAllowedError: "Microphone permission was denied. Allow it in your browser’s site settings, then tap Start voice again.",
      SecurityError: "The browser blocked microphone access. Use HTTPS and allow microphone permission.",
      NotFoundError: "No microphone was found on this device. Connect one and try again.",
      NotReadableError: "Your microphone is busy or unavailable. Close other calling apps and try again.",
      OverconstrainedError: "This microphone cannot use the requested audio settings. Try another input device.",
    };
    voiceError(messages[error.name] || error.message || "Voice could not start because of a network or device error.");
  }
}

async function stopVoice() {
  const wasWanted = voice.wanted;
  voice.wanted = false;
  voice.talking = false;
  voice.muted = false;
  voice.status = "off";
  voice.error = null;
  closePeer();
  if (voice.stream) for (const track of voice.stream.getTracks()) track.stop();
  voice.stream = null;
  if (wasWanted && socket.connected) await emitAck("voice:leave", {});
  renderVoice();
}

function makePeer(initiator) {
  closePeer();
  voice.status = "connecting";
  voice.error = null;
  let peer;
  try {
    peer = new RTCPeerConnection({ iceServers: voice.iceServers, bundlePolicy: "max-bundle" });
  } catch {
    voiceError("WebRTC could not create a connection. Check your browser and network, then retry.");
    return;
  }
  voice.pc = peer;
  for (const track of voice.stream?.getTracks() || []) peer.addTrack(track, voice.stream);
  peer.onicecandidate = (event) => {
    if (event.candidate) socket.emit("voice:signal", { kind: "ice", data: event.candidate.toJSON() });
  };
  peer.ontrack = async (event) => {
    const stream = event.streams[0] || new MediaStream([event.track]);
    const audio = $("#remote-audio");
    audio.srcObject = stream;
    try {
      await audio.play();
      voice.playbackBlocked = false;
    } catch {
      voice.playbackBlocked = true;
      voice.error = "Your browser blocked remote audio playback. Tap Reconnect voice to retry with a user gesture.";
    }
    renderVoice();
  };
  peer.onconnectionstatechange = () => {
    if (voice.pc !== peer || !voice.wanted) return;
    if (peer.connectionState === "connected") {
      voice.status = "connected";
      voice.error = null;
    } else if (["failed", "closed"].includes(peer.connectionState)) {
      voice.status = "disconnected";
      if (peer.connectionState === "failed") voice.error = "The peer connection failed. A TURN server may be required on this mobile network. Tap Reconnect voice to retry.";
    } else if (peer.connectionState === "disconnected") voice.status = "connecting";
    renderVoice();
  };
  peer.oniceconnectionstatechange = () => {
    if (voice.pc === peer && peer.iceConnectionState === "failed") {
      voice.status = "disconnected";
      voice.error = "No voice route could be found. Check Wi-Fi/mobile data or configure TURN for restrictive networks.";
      renderVoice();
    }
  };
  renderVoice();
  if (initiator) {
    setTimeout(async () => {
      if (voice.pc !== peer || peer.signalingState !== "stable") return;
      try {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        socket.emit("voice:signal", { kind: "offer", data: peer.localDescription.toJSON() });
      } catch {
        voiceError("Voice negotiation failed. Both players should tap Reconnect voice.");
      }
    }, 80);
  }
}

async function flushIce(peer) {
  const queued = voice.pendingIce.splice(0);
  for (const candidate of queued) {
    try { await peer.addIceCandidate(candidate); } catch { /* Stale candidates after renegotiation are safe to discard. */ }
  }
}

async function handleVoiceSignal(payload) {
  if (!voice.wanted || !voice.pc || !payload?.data) return;
  const peer = voice.pc;
  try {
    if (payload.kind === "offer") {
      if (peer.signalingState !== "stable") return;
      await peer.setRemoteDescription(payload.data);
      await flushIce(peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      socket.emit("voice:signal", { kind: "answer", data: peer.localDescription.toJSON() });
    } else if (payload.kind === "answer") {
      if (peer.signalingState === "have-local-offer") {
        await peer.setRemoteDescription(payload.data);
        await flushIce(peer);
      }
    } else if (payload.kind === "ice") {
      if (peer.remoteDescription) await peer.addIceCandidate(payload.data);
      else voice.pendingIce.push(payload.data);
    }
  } catch {
    voiceError("Voice signaling was interrupted. Tap Reconnect voice while your opponent stays on this screen.");
  }
}

function renderVoice() {
  const opponent = otherName();
  const opponentVoice = ui.state?.voice.find((entry) => entry.name === opponent);
  const effectiveMuted = voice.muted || (voice.ptt && !voice.talking);
  const status = voice.status;
  let title = "Voice is off";
  let detail = "Tap start to allow your microphone and call your opponent.";
  if (status === "requesting") { title = "Allow microphone"; detail = "Your browser is asking for microphone permission."; }
  else if (status === "waiting") { title = `Waiting for ${opponent}`; detail = "Your microphone is ready. Your opponent needs to tap Start voice too."; }
  else if (status === "connecting") { title = "Connecting voice"; detail = `Negotiating a secure peer-to-peer call with ${opponent}…`; }
  else if (status === "connected") {
    title = effectiveMuted ? "Microphone muted" : voice.ptt ? "Push to talk ready" : "Voice connected";
    detail = effectiveMuted ? "Your opponent cannot hear you." : `Live, encrypted audio with ${opponent}.`;
  } else if (status === "disconnected") { title = "Voice disconnected"; detail = "The call was interrupted. Your game and text chat are still available."; }
  $("#voice-status").textContent = title;
  $("#voice-detail").textContent = voice.error || detail;
  $("#voice-peer-name").textContent = opponent;
  $("#voice-peer-avatar").textContent = opponent[0];
  $("#voice-peer-avatar").className = `avatar ${opponent === "Chetan" ? "is-chetan" : "is-nk"}`;
  $("#voice-peer-status").textContent = opponentVoice ? opponentVoice.muted ? "In voice · muted" : status === "connected" ? "In voice · live" : "In voice · connecting" : "Not in voice";
  $("#voice-peer-indicator").classList.toggle("is-live", Boolean(opponentVoice && status === "connected"));
  const rings = $("#voice-rings");
  rings.className = `voice-rings ${status === "connected" ? "is-connected" : ""} ${status === "connected" && effectiveMuted ? "is-muted" : ""} ${status === "disconnected" ? "is-error" : ""}`;
  $("#voice-error").hidden = !voice.error;
  $("#voice-error").textContent = voice.error || "";
  const canRetry = voice.wanted && (status === "disconnected" || voice.playbackBlocked);
  $("#start-voice").hidden = voice.wanted && !canRetry;
  $("#start-voice").innerHTML = `<svg><use href="#i-mic"/></svg>${canRetry ? "Reconnect voice" : "Start voice"}`;
  $("#voice-active-controls").hidden = !voice.wanted;
  $("#mute-voice").classList.toggle("is-active", voice.muted);
  $("#mute-voice").innerHTML = `<svg><use href="${voice.muted ? "#i-mic-off" : "#i-mic"}"/></svg><span>${voice.muted ? "Unmute" : "Mute"}</span>`;
  $("#ptt-toggle").checked = voice.ptt;
  $("#ptt-button").hidden = !voice.ptt;
  $("#ptt-button").classList.toggle("is-talking", voice.talking && !voice.muted);
  $("#ptt-button span").textContent = voice.muted ? "Unmute first" : voice.talking ? "Talking…" : "Hold to talk";
  $("#voice-dot").hidden = !voice.wanted;
}

function setTalking(talking) {
  if (!voice.wanted || !voice.ptt || voice.muted || voice.talking === talking) return;
  voice.talking = talking;
  updateTransmission();
}

/* Socket events */
socket.on("connect", () => {
  setConnection(true);
  resumeRoom();
  if (voice.wanted && voice.stream && ui.code) voice.status = "waiting";
  renderVoice();
});
socket.on("disconnect", (reason) => {
  setConnection(false, reason !== "io client disconnect");
  if (voice.wanted) {
    closePeer();
    voice.status = "disconnected";
    voice.error = "Server connection lost. Voice will need to reconnect after the room resumes.";
    renderVoice();
  }
});
socket.io.on("reconnect_attempt", () => setConnection(false, true));
socket.on("connect_error", () => setConnection(false, true));
socket.on("room:joined", (response) => enterRoom(response));
socket.on("room:state", (state) => {
  if (state.code === ui.code) applyRoomState(state);
});
socket.on("chat:message", (message) => {
  if (!ui.state || ui.knownMessages.has(message.id)) return;
  ui.state.messages.push(message);
  ui.knownMessages.add(message.id);
  if (message.name !== ui.name && (ui.activeTab !== "chat" || (innerWidth < 960 && !ui.sheetOpen))) {
    ui.unread += 1;
    renderUnread();
  }
  renderChat(message.name === ui.name);
});
socket.on("chat:typing", ({ name, typing }) => {
  if (name === ui.name) return;
  clearTimeout(ui.remoteTypingTimer);
  $("#typing-indicator").hidden = !typing;
  $("#typing-indicator b").textContent = `${name} is typing`;
  if (typing) ui.remoteTypingTimer = setTimeout(() => { $("#typing-indicator").hidden = true; }, 3500);
});
socket.on("game:rematch", ({ round, whiteName }) => {
  ui.reviewPly = null;
  toast(`Round ${round} started. ${whiteName} has White.`, "success");
});
socket.on("voice:ready", ({ initiator }) => {
  if (voice.wanted && voice.stream) makePeer(initiator);
});
socket.on("voice:signal", handleVoiceSignal);
socket.on("voice:peer-left", () => {
  closePeer();
  if (voice.wanted) {
    voice.status = "waiting";
    voice.error = null;
    renderVoice();
  }
});

/* Lobby and room controls */
$$(".identity-option").forEach((button) => button.addEventListener("click", () => {
  ui.selectedPlayer = button.dataset.player;
  $$(".identity-option").forEach((option) => {
    const selected = option === button;
    option.classList.toggle("is-selected", selected);
    option.setAttribute("aria-pressed", String(selected));
  });
  $("#lobby-error").textContent = "";
}));
$("#create-room").addEventListener("click", createRoom);
$("#join-form").addEventListener("submit", (event) => {
  event.preventDefault();
  joinRoom($("#room-code-input").value.toUpperCase().replace(/[^A-Z2-9]/g, ""));
});
$("#room-code-input").addEventListener("input", (event) => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6);
});
$("#copy-room").addEventListener("click", copyInvitation);
$("#share-room").addEventListener("click", shareInvitation);
$("#leave-room").addEventListener("click", leaveRoom);
$("#flip-board").addEventListener("click", () => { ui.flipped = !ui.flipped; renderBoard(); });
$("#resign-game").addEventListener("click", async () => {
  if (await confirmAction("Resign this game?", `${otherName()} will win immediately. This result will be saved to the match archive.`, "Resign game")) {
    const response = await emitAck("game:resign", {});
    if (!response.ok) toast(response.error, "error");
  }
});
$("#offer-draw").addEventListener("click", async () => {
  const response = await emitAck("game:draw", { action: "offer" });
  if (!response.ok) toast(response.error, "error");
});
$("#accept-draw").addEventListener("click", () => emitAck("game:draw", { action: "accept" }));
$("#decline-draw").addEventListener("click", () => emitAck("game:draw", { action: "decline" }));
$("#rematch-button").addEventListener("click", async () => {
  const response = await emitAck("game:rematch", {});
  if (!response.ok) toast(response.error, "error");
});

/* Board tap, keyboard and drag controls */
$("#chessboard").addEventListener("click", (event) => {
  if (Date.now() < ui.suppressClickUntil) return;
  const square = event.target.closest(".board-square")?.dataset.square;
  if (square) handleSquareTap(square);
});
$("#chessboard").addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !canInteract()) return;
  const square = event.target.closest(".board-square")?.dataset.square;
  if (!square) return;
  const self = ui.state.players.find((player) => player.name === ui.name);
  const piece = ui.chess.get(square);
  if (!piece || piece.color !== self.color) return;
  ui.drag = { pointerId: event.pointerId, from: square, x: event.clientX, y: event.clientY, started: false, ghost: null, target: null };
  $("#chessboard").setPointerCapture(event.pointerId);
});
$("#chessboard").addEventListener("pointermove", (event) => {
  const drag = ui.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (!drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8) {
    drag.started = true;
    selectSquare(drag.from);
    const piece = ui.chess.get(drag.from);
    drag.ghost = document.createElement("div");
    drag.ghost.className = "drag-ghost";
    drag.ghost.innerHTML = pieceSvg(piece.color, piece.type);
    document.body.append(drag.ghost);
  }
  if (!drag.started) return;
  event.preventDefault();
  drag.ghost.style.left = `${event.clientX}px`;
  drag.ghost.style.top = `${event.clientY}px`;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".board-square");
  if (drag.target !== target) {
    drag.target?.classList.remove("is-drag-target");
    target?.classList.add("is-drag-target");
    drag.target = target;
  }
});
function finishDrag(event, cancelled = false) {
  const drag = ui.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (drag.started) {
    ui.suppressClickUntil = Date.now() + 350;
    const target = cancelled ? null : document.elementFromPoint(event.clientX, event.clientY)?.closest(".board-square")?.dataset.square;
    drag.ghost?.remove();
    drag.target?.classList.remove("is-drag-target");
    ui.drag = null;
    if (target && target !== drag.from) attemptMove(drag.from, target);
    else { ui.selected = null; ui.legalMoves = []; renderBoard(); }
  } else ui.drag = null;
}
$("#chessboard").addEventListener("pointerup", (event) => finishDrag(event));
$("#chessboard").addEventListener("pointercancel", (event) => finishDrag(event, true));

$("#promotion-options").addEventListener("click", (event) => {
  const promotion = event.target.closest("[data-promotion]")?.dataset.promotion;
  if (!promotion || !ui.pendingPromotion) return;
  const { from, to } = ui.pendingPromotion;
  ui.pendingPromotion = null;
  $("#promotion-dialog").close();
  attemptMove(from, to, promotion);
});
$("#cancel-promotion").addEventListener("click", () => { ui.pendingPromotion = null; ui.selected = null; ui.legalMoves = []; renderBoard(); });

/* Chat and sheet controls */
$$(".panel-tab").forEach((button) => button.addEventListener("click", () => openTab(button.dataset.tab)));
$("#sheet-handle").addEventListener("click", () => setSheetOpen(!ui.sheetOpen));
$("#open-panel").addEventListener("click", () => setSheetOpen(true));
$("#chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text) return;
  $("#chat-send").disabled = true;
  const response = await emitAck("chat:send", { text });
  $("#chat-send").disabled = false;
  if (!response.ok) return toast(response.error, "error");
  input.value = "";
  socket.emit("chat:typing", { typing: false });
  input.focus();
});
$("#chat-input").addEventListener("input", () => {
  socket.emit("chat:typing", { typing: true });
  clearTimeout(ui.typingTimer);
  ui.typingTimer = setTimeout(() => socket.emit("chat:typing", { typing: false }), 1400);
});
$("#move-list").addEventListener("click", (event) => {
  const ply = Number(event.target.closest("[data-ply]")?.dataset.ply);
  if (ply) setReview(ply);
});
$("#review-start").addEventListener("click", () => setReview(0));
$("#review-prev").addEventListener("click", () => setReview(ui.reviewPly === null ? Math.max(0, ui.state.moves.length - 1) : ui.reviewPly - 1));
$("#review-next").addEventListener("click", () => { if (ui.reviewPly !== null) setReview(ui.reviewPly + 1); });
$("#review-live").addEventListener("click", returnLive);
$("#return-live-top").addEventListener("click", returnLive);

/* Voice controls */
$("#start-voice").addEventListener("click", startVoice);
$("#stop-voice").addEventListener("click", stopVoice);
$("#mute-voice").addEventListener("click", () => {
  voice.muted = !voice.muted;
  if (voice.muted) voice.talking = false;
  updateTransmission();
});
$("#ptt-toggle").addEventListener("change", (event) => {
  voice.ptt = event.target.checked;
  voice.talking = false;
  localStorage.setItem("cn-ptt", String(voice.ptt));
  updateTransmission();
});
const pttButton = $("#ptt-button");
pttButton.addEventListener("pointerdown", (event) => { event.preventDefault(); pttButton.setPointerCapture(event.pointerId); setTalking(true); });
pttButton.addEventListener("pointerup", () => setTalking(false));
pttButton.addEventListener("pointercancel", () => setTalking(false));
pttButton.addEventListener("lostpointercapture", () => setTalking(false));
pttButton.addEventListener("keydown", (event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) { event.preventDefault(); setTalking(true); } });
pttButton.addEventListener("keyup", (event) => { if (event.key === " " || event.key === "Enter") setTalking(false); });

document.addEventListener("visibilitychange", () => {
  if (document.hidden && voice.talking) setTalking(false);
});
window.addEventListener("beforeunload", () => {
  if (voice.stream) for (const track of voice.stream.getTracks()) track.stop();
});

async function initialize() {
  $("#ptt-toggle").checked = voice.ptt;
  renderVoice();
  const invitedCode = new URL(location.href).searchParams.get("room")?.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6);
  if (invitedCode) $("#room-code-input").value = invitedCode;
  loadRecentMatches();
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (response.ok) {
      const config = await response.json();
      if (Array.isArray(config.iceServers) && config.iceServers.length) voice.iceServers = config.iceServers;
    }
  } catch { /* The bundled public STUN fallback remains available. */ }
  resumeRoom();
}

initialize();
