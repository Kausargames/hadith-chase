"use strict";
// Hadith Chase - online server.
// It serves the game page, keeps the rooms, and runs every game (see game.js).
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { WebSocketServer } = require("ws");
const { Game } = require("./game");

const PORT = process.env.PORT || 3000;
// You can change these three numbers on Render (Environment tab) without touching the code.
const CFG = { turnSeconds: +process.env.TURN_SECONDS || 60, jsnSeconds: +process.env.JSN_SECONDS || 10, botDelay: +process.env.BOT_DELAY_MS || 900 };
const MAX_PLAYERS = 6, AV_COUNT = 12;   // 2 to 6 players
// Update popup settings (change them on Render > Environment, no code needed):
//  MIN_VERSION    = oldest page version allowed to play online (forces an update)
//  LATEST_VERSION = newest page version (shows a polite "update available" popup)
//  MIN_APP_VERSION= oldest Play Store app allowed (needs STORE_URL to be set)
const VERS = { min: +process.env.MIN_VERSION || 1, latest: +process.env.LATEST_VERSION || 1, minApp: +process.env.MIN_APP_VERSION || 0, store: process.env.STORE_URL || "" };
const NAMES = ["SanadKeeper","ChainOfLight","IsnadMaster","RiwayahSeeker","TrueSanad","UnbrokenChain","MatnWalker","PureTransmission","MusnadVault"];
const BOT_NAMES = ["IsnadMaster","MatnWalker","MusnadVault","TrueSanad","ChainOfLight","UnbrokenChain","RiwayahSeeker","PureTransmission","SanadKeeper"];
const BOT_AVS = [7, 8, 11, 5, 1, 0, 2, 3, 4, 6, 9, 10];
const EMOJIS = ["\u{1F602}","\u{1F60E}","\u{1F621}","\u{1F62D}","\u{1F44D}","\u{1F44F}","\u{1F525}","\u{1F914}"];
const ALLOWED = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
const rooms = new Map();
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- web page ----------
const PUB = path.join(__dirname, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".mp3": "audio/mpeg" };
const server = http.createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (url === "/ping" || url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
    return res.end(JSON.stringify(Object.assign({ ok: true, rooms: rooms.size }, VERS)));
  }
  let f = path.normalize(decodeURIComponent(url)).replace(/^(\.\.[\/\\])+/, "");
  if (f === "/" || f === "\\") f = "/index.html";
  const file = path.join(PUB, f);
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end("No"); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
    const ext = path.extname(file), type = MIME[ext] || "application/octet-stream";
    const cache = ext === ".html" ? "no-cache" : "public, max-age=3600";
    const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (rg && (rg[1] || rg[2])) {   // the browser asked for just a piece of the file (audio does this)
      let start = rg[1] ? parseInt(rg[1], 10) : Math.max(0, st.size - parseInt(rg[2], 10)), end = rg[1] && rg[2] ? parseInt(rg[2], 10) : st.size - 1;
      end = Math.min(end, st.size - 1);
      if (start > end || start >= st.size) { res.writeHead(416, { "Content-Range": "bytes */" + st.size }); return res.end(); }
      res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": end - start + 1, "Accept-Ranges": "bytes", "Cache-Control": cache });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Accept-Ranges": "bytes", "Cache-Control": cache });
    fs.createReadStream(file).pipe(res);
  });
});

// ---------- helpers ----------
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const makeCode = () => { const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let c; do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(""); } while (rooms.has(c)); return c; };
const uniqueName = (room, want) => { const used = new Set(room.players.map(p => p.name)); if (NAMES.includes(want) && !used.has(want)) return want; return NAMES.find(n => !used.has(n)) || "Player" + (room.players.length + 1); };
const cleanAv = a => Number.isInteger(a) && a >= 0 && a < AV_COUNT ? a : 0;
function addPlayer(room, name, av, ws) {
  const p = { token: crypto.randomBytes(12).toString("hex"), name: uniqueName(room, name), av: cleanAv(av), ws, connected: true, seat: -1 };
  room.players.push(p); return p;
}
function lobbyFor(room, p) {
  return { t: "lobby", code: room.code, hostIdx: room.players.findIndex(x => x.token === room.hostToken), you: room.players.indexOf(p), settings: room.settings,
    players: room.players.map(x => ({ name: x.name, av: x.av, connected: x.connected })), max: MAX_PLAYERS };
}
function sendLobby(room) { room.players.forEach(p => send(p.ws, lobbyFor(room, p))); }
function sendStates(room) { const g = room.game; if (!g) return; room.players.forEach(p => { if (p.seat >= 0 && p.connected) send(p.ws, g.view(p.seat)); }); }
function scheduleBroadcast(room) { if (room.bc) return; room.bc = setImmediate(() => { room.bc = null; sendStates(room); }); }
function startGame(room) {
  const humans = room.players.filter(p => p.connected), s = room.settings;
  const target = s.bots ? Math.max(humans.length, Math.min(MAX_PLAYERS, s.max)) : humans.length;
  if (target < 2) return "You need at least 2 players. Turn on computers, or wait for a friend to join.";
  const seats = humans.map(p => ({ name: p.name, av: p.av, bot: false }));
  const usedN = new Set(seats.map(x => x.name)), usedA = new Set(seats.map(x => x.av));
  const bn = BOT_NAMES.filter(n => !usedN.has(n)), ba = BOT_AVS.filter(a => !usedA.has(a));
  while (seats.length < target) seats.push({ name: bn.shift(), av: ba.shift(), bot: true });
  room.players.forEach(p => { p.seat = -1; });
  humans.forEach((p, i) => { p.seat = i; });
  const game = new Game(seats, s.pack, CFG, { changed: () => scheduleBroadcast(room), push: (seat, m) => { const p = room.players.find(x => x.seat === seat); if (p) send(p.ws, m); } });
  room.game = game; room.started = Date.now();
  game.players.forEach(gp => { gp.connected = !gp.bot ? true : true; });
  game.run().catch(e => log("game error", room.code, e && e.stack));
  scheduleBroadcast(room); return null;
}
function removeFromRoom(room, p) {
  const i = room.players.indexOf(p); if (i >= 0) room.players.splice(i, 1);
  if (room.game && p.seat >= 0) { const gp = room.game.players[p.seat]; gp.connected = false; gp.left = true; room.game.takeover(p.seat); scheduleBroadcast(room); }
  if (!room.players.some(x => x.connected)) { if (room.game) { room.game.over = true; clearTimeout(room.game.timer); } rooms.delete(room.code); return; }
  if (room.hostToken === p.token) room.hostToken = (room.players.find(x => x.connected) || room.players[0]).token;
  if (!room.game) sendLobby(room);
}

// ---------- web socket ----------
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096, verifyClient: info => !ALLOWED.length || ALLOWED.includes(info.origin) });
wss.on("connection", ws => {
  send(ws, Object.assign({ t: "version" }, VERS));
  ws.isAlive = true; ws.ctx = null; ws.hits = [];
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", async raw => {
    const now = Date.now(); ws.hits = ws.hits.filter(t => now - t < 5000); ws.hits.push(now);
    if (ws.hits.length > 40) return;
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== "string") return;
    try { await handle(ws, m); } catch (e) { log("handler error", e && e.stack); send(ws, { t: "error", msg: "Something went wrong on the server." }); }
  });
  ws.on("close", () => {
    const c = ws.ctx; if (!c || c.player.ws !== ws) return;
    const { room, player } = c; player.connected = false; player.ws = null;
    if (room.game && player.seat >= 0) { const gp = room.game.players[player.seat]; gp.connected = false; room.game.takeover(player.seat); scheduleBroadcast(room); }
    else if (!room.game) { player.drop = setTimeout(() => { if (!player.connected && rooms.has(room.code)) removeFromRoom(room, player); }, 30000); sendLobby(room); }
    if (!room.players.some(p => p.connected)) room.idleSince = Date.now();
  });
});
const hb = setInterval(() => { wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; try { ws.ping(); } catch (e) {} }); }, 25000);
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.players.some(p => p.connected);
    if ((!anyone && room.idleSince && now - room.idleSince > 15 * 60000) || (room.game && room.game.over && now - (room.overAt || (room.overAt = now)) > 60 * 60000)) { if (room.game) clearTimeout(room.game.timer); rooms.delete(code); }
  }
}, 60000);
wss.on("close", () => { clearInterval(hb); clearInterval(sweep); });

async function handle(ws, m) {
  const c = ws.ctx;
  if (m.t === "ping") return send(ws, { t: "pong" });
  const tooOld = (m.t === "create" || m.t === "join") && ((m.v | 0) < VERS.min || (VERS.minApp && (m.av2 | 0) && (m.av2 | 0) < VERS.minApp));
  if (tooOld) { send(ws, { t: "error", msg: "Please update the game to play online." }); return send(ws, Object.assign({ t: "version" }, VERS)); }
  if (m.t === "create") {
    if (c) return;
    const room = { code: makeCode(), players: [], hostToken: null, settings: { bots: true, max: 4, pack: 0 }, game: null };
    const p = addPlayer(room, m.name, m.av, ws); room.hostToken = p.token; rooms.set(room.code, room); ws.ctx = { room, player: p };
    send(ws, { t: "joined", code: room.code, token: p.token, name: p.name }); return sendLobby(room);
  }
  if (m.t === "join") {
    if (c) return;
    const room = rooms.get(String(m.code || "").toUpperCase().trim());
    if (!room) return send(ws, { t: "error", msg: "No game with that code. Check it and try again." });
    if (room.game && !room.game.over) return send(ws, { t: "error", msg: "That game has already started." });
    if (room.players.length >= MAX_PLAYERS) return send(ws, { t: "error", msg: "That game is full." });
    const p = addPlayer(room, m.name, m.av, ws); ws.ctx = { room, player: p };
    send(ws, { t: "joined", code: room.code, token: p.token, name: p.name }); return sendLobby(room);
  }
  if (m.t === "rejoin") {
    const room = rooms.get(String(m.code || "").toUpperCase()); const p = room && room.players.find(x => x.token === m.token);
    if (!p) return send(ws, { t: "gone", msg: "That game is no longer there." });
    if (p.ws && p.ws !== ws) { p.ws.ctx = null; try { p.ws.close(); } catch (e) {} }
    clearTimeout(p.drop); p.ws = ws; p.connected = true; ws.ctx = { room, player: p }; room.idleSince = 0;
    send(ws, { t: "joined", code: room.code, token: p.token, name: p.name });
    if (room.game && p.seat >= 0) { const gp = room.game.players[p.seat]; gp.connected = true; gp.left = false; gp.evSeq = room.game.seq; send(ws, room.game.view(p.seat)); scheduleBroadcast(room); }
    else sendLobby(room);
    return;
  }
  if (!c) return;
  const { room, player } = c, g = room.game, isHost = room.hostToken === player.token;
  switch (m.t) {
    case "settings":
      if (!isHost || g) return;
      room.settings = { bots: !!m.bots, max: Math.min(MAX_PLAYERS, Math.max(2, m.max | 0 || 4)), pack: m.pack === 1 ? 1 : 0 }; return sendLobby(room);
    case "start": {
      if (!isHost || (g && !g.over)) return;
      if (g) room.game = null;
      const err = startGame(room); if (err) send(ws, { t: "error", msg: err }); return;
    }
    case "again": if (isHost && g && g.over) { room.game = null; room.players.forEach(p => { p.seat = -1; }); sendLobby(room); } return;
    case "leave": ws.ctx = null; removeFromRoom(room, player); return;
    case "emoji": if (EMOJIS.includes(m.e)) room.players.forEach(p => send(p.ws, { t: "emoji", seat: player.seat, e: m.e })); return;
  }
  if (!g || player.seat < 0) return;
  let err = null;
  if (m.t === "draw") err = g.handleDraw(player.seat);
  else if (m.t === "play") err = await g.handlePlay(player.seat, { card: m.card, vi: m.vi, target: m.target, give: m.give });
  else if (m.t === "end") err = g.handleEnd(player.seat, m.discard);
  else if (m.t === "answer") g.handleAnswer(player.seat, m.id, m.use);
  if (err) send(ws, { t: "error", msg: err });
  scheduleBroadcast(room);
}
server.listen(PORT, () => log("Hadith Chase server listening on port " + PORT));
