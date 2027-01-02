// Smoke test: two real Socket.IO clients play a full game flow.
// Usage: node scripts/smoke-test.js [baseUrl]
const { io } = require("socket.io-client");

const BASE = process.argv[2] || "http://127.0.0.1:3000";
const log = (...args) => console.log("•", ...args);

function connect() {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, { transports: ["websocket"], forceNew: true });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
    setTimeout(() => reject(new Error("connect timeout")), 8000);
  });
}

const call = (socket, event, payload) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} timed out`)), 8000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });

// Track the latest room snapshot on every socket so no broadcast is missed
// while a later assertion is being set up.
const states = new WeakMap();
const watchers = new WeakMap();

function track(socket) {
  states.set(socket, null);
  watchers.set(socket, []);
  socket.on("room:state", (state) => {
    states.set(socket, state);
    const list = watchers.get(socket);
    watchers.set(socket, list.filter((watcher) => !watcher.check(state)));
  });
}

function waitForState(socket, predicate, label = "room state") {
  return new Promise((resolve, reject) => {
    const current = states.get(socket);
    if (current && predicate(current)) return resolve(current);
    const timer = setTimeout(() => reject(new Error(`${label} never arrived`)), 8000);
    watchers.get(socket).push({
      check(state) {
        if (!predicate(state)) return false;
        clearTimeout(timer);
        resolve(state);
        return true;
      },
    });
  });
}

const waitFor = (socket, event) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} never arrived`)), 8000);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

async function main() {
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  log("health", JSON.stringify(health));
  const config = await fetch(`${BASE}/api/config`).then((r) => r.json());
  log("ice servers", config.iceServers.length, "| voiceSecure", config.voiceSecure);

  const chetan = await connect();
  const nk = await connect();
  track(chetan);
  track(nk);
  log("two clients connected");

  const created = await call(chetan, "room:create", { name: "Chetan" });
  if (!created.ok) throw new Error(`create failed: ${created.error}`);
  log("room created", created.code);

  const joinError = await call(nk, "room:join", { code: created.code, name: "Chetan" });
  log("duplicate seat rejected:", joinError.ok === false, "|", joinError.error);

  const joined = await call(nk, "room:join", { code: created.code, name: "Nk" });
  if (!joined.ok) throw new Error(`join failed: ${joined.error}`);
  log("Nk joined the room");

  const state = await waitForState(chetan, (s) => s.status.kind === "playing", "playing state");
  log("both present:", state.status.label);

  const chatIncoming = waitFor(nk, "chat:message");
  const sent = await call(chetan, "chat:send", { text: "good luck bhai" });
  const chat = await chatIncoming;
  log("chat delivered:", sent.ok, "|", chat.text);

  const illegal = await call(nk, "game:move", { from: "e7", to: "e5" });
  log("out-of-turn move rejected:", illegal.ok === false, "|", illegal.error);

  const moves = [
    [chetan, "e2", "e4"],
    [nk, "e7", "e5"],
    [chetan, "g1", "f3"],
    [nk, "b8", "c6"],
    [chetan, "f1", "b5"],
  ];
  for (const [socket, from, to] of moves) {
    const result = await call(socket, "game:move", { from, to });
    if (!result.ok) throw new Error(`move ${from}${to} rejected: ${result.error}`);
    log("move", result.move.san);
  }

  const resigned = await call(nk, "game:resign", {});
  log("resign accepted:", resigned.ok);
  const afterResign = await waitForState(chetan, (s) => Boolean(s.gameOver), "game over state");
  log("result:", afterResign.gameOver.label, "|", afterResign.gameOver.result);

  const voteA = await call(chetan, "game:rematch", {});
  const voteB = await call(nk, "game:rematch", {});
  log("rematch votes:", voteA.ok, voteB.ok);
  const fresh = await waitForState(chetan, (s) => s.round === 2, "round 2 state");
  log("round 2 board reset:", fresh.moves.length === 0, "| white =", fresh.whiteName);

  const voiceA = await call(chetan, "voice:join", {});
  const voiceB = await call(nk, "voice:join", {});
  log("voice signalling joined:", voiceA.ok, voiceB.ok);

  chetan.close();
  nk.close();
  console.log("\n✅ smoke test passed");
}

main().catch((error) => {
  console.error("\n❌ smoke test failed:", error.message);
  process.exit(1);
});
