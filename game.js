"use strict";
// Hadith Chase - game rules. This file decides everything: it deals cards, checks every move,
// runs the computer players and decides who has won. Players never get to change it.

const ALL = [["Blue","--blue",3],["Red","--red",6],["Green","--green",4],["Yellow","--yellow",5],["Purple","--purple",5]];
const ALL2 = [["Orange","--orange",3],["Pink","--pink",5],["Teal","--teal",6],["Lime","--lime",3],["Brown","--brown",5]];
const SETS = [ALL, ALL2];
const FACES = ["A","1","2","3","4","5","6"];
const LET = { Green:"B8", Purple:"B10", Red:"B1", Blue:"B109", Yellow:"B13" };
// name, how many are in the deck
const ACT = { num:["Take any narrator",4], let:["Take any Hadith",3], full:["Take a complete set",2], skip:["Miss a go",3],
  jsn:["Just say no",3], swap:["Switch narrators",3], rev:["Reverse",3], wrong:["Incorrect narrator",4], fix:["Remove incorrect narrator",3] };
const NEED = 2, DRAW = 2, START = 5, PLACE = 3, MAXH = 5;

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = ms => ms > 0 ? new Promise(r => setTimeout(r, ms)) : Promise.resolve();
const pub = c => { const o = { id: c.id, k: c.k }; if (c.c !== undefined) o.c = c.c; if (c.f !== undefined) o.f = c.f; return o; };

class Game {
  constructor(seats, setN, cfg, hooks) {
    this.cols = SETS[setN].slice(); this.setN = setN; this.cfg = cfg; this.hooks = hooks;
    this.seq = 0; this.events = []; this.over = false; this.result = null; this.dir = 1; this.discard = [];
    this.phase = "wait"; this.plays = 0; this.busy = false; this.prompt = null; this.deadline = 0; this.taking = false;
    this.deck = [];
    this.cols.forEach((_, c) => FACES.slice(0, this.size(c)).forEach((_, f) => this.deck.push({ id: `s${c}_${f}`, k: "set", c, f })));
    Object.entries(ACT).forEach(([k, v]) => { for (let i = 0; i < v[1]; i++) this.deck.push({ id: `a_${k}_${i}`, k }); });
    shuffle(this.deck);
    this.players = seats.map((s, i) => ({ seat: i, name: s.name, av: s.av, bot: !!s.bot, connected: true, left: false, skip: false, evSeq: 0, hand: this.deck.splice(0, START), table: [] }));
    this.cur = Math.floor(Math.random() * this.players.length);
    this.say(() => "Cards dealt. Draw 2 to start.");
  }
  // ---------- small helpers ----------
  size(c) { return this.cols[c][2] + 1; }
  has(t, c, f) { return t.some(x => x.c === c && x.f === f); }
  fullc(t) { return this.cols.map((_, c) => FACES.slice(0, this.size(c)).every((_, f) => this.has(t, c, f))); }
  done(t) { return this.fullc(t).map((v, c) => v && !t.some(x => x.k === "wrong" && x.c === c)); }
  count(t) { return this.done(t).filter(Boolean).length; }
  hn(c) { const code = LET[this.cols[c][0]]; return code ? "Hadith " + code : this.cols[c][0] + " set"; }
  nm(x) { if (x.k !== "set") return ACT[x.k][0]; const n = this.cols[x.c][0], code = LET[n]; if (code) return x.f === 0 ? "Hadith " + code : "narrator " + FACES[x.f] + " of Hadith " + code; return n + " " + FACES[x.f]; }
  list(a) { return a.length ? a.map(x => this.nm(x)).join(", ") : "nothing"; }
  nextP(i) { const n = this.players.length; return (i + this.dir + n) % n; }
  prevP(i) { const n = this.players.length; return (i - this.dir + n) % n; }
  score(j) { return this.count(this.players[j].table) * 20 + this.players[j].table.length; }
  wrongCols(j) { const t = this.players[j].table, d = this.done(t); return this.cols.map((_, c) => c).filter(c => t.some(y => y.c === c) && !d[c] && !t.some(y => y.k === "wrong" && y.c === c)); }
  cands(j) { const t = this.players[j].table, d = this.fullc(t); return t.filter(y => !d[y.c]); }
  botControlled(p) { return p.bot || !p.connected; }
  who(v, i) { return i === v ? "You" : this.players[i].name; }
  tgt(v, i) { return i === v ? "you" : this.players[i].name; }
  pos(v, i) { return i === v ? "your" : this.players[i].name + "\u2019s"; }
  // ---------- messages (each player gets their own wording: "You" / "Juno") ----------
  say(fn) { this.events.push({ seq: ++this.seq, fn }); if (this.events.length > 300) this.events.shift(); }
  show(seat, card) { this.events.push({ seq: ++this.seq, show: { seat, card: pub(card) } }); }
  eventsFor(p) { const out = []; for (const e of this.events) if (e.seq > p.evSeq) out.push(e.fn ? e.fn(p.seat) : e); p.evSeq = this.seq; return out; }
  changed() { this.hooks.changed(); }
  pace(n = 1) { return sleep(this.cfg.botDelay * n); }
  // ---------- deck ----------
  reshuffle() { if (this.deck.length || !this.discard.length) return; this.deck = shuffle(this.discard); this.discard = []; this.say(() => "The deck ran out, so the played cards were reshuffled into a new deck."); }
  draw2(h) { const got = []; for (let i = 0; i < DRAW; i++) { this.reshuffle(); if (!this.deck.length) break; const c = this.deck.pop(); h.push(c); got.push(c); } return got; }
  // ---------- the big loop that runs the whole game ----------
  async run() {
    while (!this.over) {
      const i = this.cur, p = this.players[i];
      if (p.skip) { p.skip = false; this.say(v => v === i ? "Your next go is skipped." : p.name + " misses their go."); this.cur = this.nextP(i); this.changed(); await this.pace(); continue; }
      if (this.botControlled(p)) await this.botTurn(i); else await this.humanTurn(i);
      if (this.over) break;
      this.cur = this.nextP(i);
    }
  }
  async humanTurn(i) {
    this.phase = "draw"; this.plays = 0; this.deadline = Date.now() + this.cfg.turnSeconds * 1000; this.changed();
    await new Promise(res => { this.turnDone = res; this.timer = setTimeout(() => this.autoEnd(i), this.cfg.turnSeconds * 1000); });
    clearTimeout(this.timer); this.phase = "wait"; this.deadline = 0;
  }
  endHuman() { clearTimeout(this.timer); this.phase = "wait"; this.deadline = 0; const r = this.turnDone; this.turnDone = null; this.changed(); if (r) r(); }
  async botTurn(i) {
    const p = this.players[i]; this.phase = "wait"; this.deadline = 0;
    const drew = this.draw2(p.hand); this.say(v => v === i ? "You drew " + this.list(drew) + "." : p.name + " drew " + drew.length + "."); this.changed(); await this.pace();
    for (let n = 0; n < PLACE; n++) {
      const m = this.aiMove(i); if (!m) break;
      const { card, ...o } = m; await this.exec(i, card, o); this.changed(); if (this.over) return; await this.pace();
    }
    this.trimBot(i); this.changed(); await this.pace();
  }
  trimBot(i) {
    const p = this.players[i], h = p.hand; if (h.length <= MAXH) return; const gone = [];
    while (h.length > MAXH) { const c = this.discardPick(i); h.splice(h.indexOf(c), 1); this.discard.push(c); gone.push(c); }
    this.say(v => v === i ? "You discarded " + this.list(gone) + " to keep " + MAXH + " cards." : p.name + " discarded " + gone.length + " card" + (gone.length > 1 ? "s" : "") + " to keep " + MAXH + ".");
  }
  // a player went away or ran out of time: a computer finishes their turn
  async takeover(i) {
    if (this.over || this.cur !== i || !this.turnDone || this.taking || this.busy || this.prompt) return;
    this.taking = true;
    try {
      const p = this.players[i];
      if (this.phase === "draw") { this.plays = PLACE; const d = this.draw2(p.hand); this.say(v => v === i ? "You drew " + this.list(d) + "." : p.name + " drew " + d.length + "."); this.phase = "place"; this.changed(); await this.pace(); }
      while (this.plays > 0 && !this.over) { const m = this.aiMove(i); if (!m) break; const { card, ...o } = m; this.busy = true; await this.exec(i, card, o); this.busy = false; this.plays--; this.changed(); await this.pace(); }
      if (!this.over) this.trimBot(i);
    } finally { this.taking = false; this.busy = false; }
    this.endHuman();
  }
  async autoEnd(i) {
    if (this.over || this.cur !== i || !this.turnDone) return;
    if (this.busy || this.prompt || this.taking) { this.timer = setTimeout(() => this.autoEnd(i), 2000); return; }
    const p = this.players[i]; this.taking = true;
    this.say(v => this.who(v, i) + " ran out of time.");
    if (this.phase === "draw") { const d = this.draw2(p.hand); this.say(v => v === i ? "You drew " + this.list(d) + "." : p.name + " drew " + d.length + "."); }
    this.trimBot(i); this.taking = false; this.endHuman();
  }
  // ---------- what the human players can do ----------
  handleDraw(seat) {
    const p = this.players[seat];
    if (this.over || this.cur !== seat || this.phase !== "draw" || this.busy || this.botControlled(p)) return "It is not time to draw.";
    this.plays = PLACE; const d = this.draw2(p.hand);
    this.say(v => v === seat ? "You drew " + this.list(d) + "." : p.name + " drew " + d.length + "."); this.phase = "place"; this.changed(); return null;
  }
  async handlePlay(seat, m) {
    const P = this.players, me = P[seat];
    if (this.over || this.cur !== seat || this.phase !== "place" || this.busy || this.plays <= 0 || this.botControlled(me)) return "You can't play a card right now.";
    const card = me.hand.find(x => x.id === m.card); if (!card) return "That card isn't in your hand.";
    const o = {}, others = P.map((_, j) => j).filter(j => j !== seat);
    const vOK = j => Number.isInteger(j) && others.includes(j);
    if (card.k === "jsn") return "Just Say No is played for you when someone plays an action against you.";
    if (card.k === "num" || card.k === "let" || card.k === "swap") {
      const f0 = y => card.k === "let" ? y.f === 0 : y.f > 0;
      if (!vOK(m.vi)) return "Choose another player."; o.vi = m.vi;
      const t = this.cands(o.vi).filter(f0).find(y => y.id === m.target); if (!t) return "You can't take that card."; o.target = t;
      if (card.k === "swap") { const dm = this.fullc(me.table); const g = me.table.filter(y => !dm[y.c] && y.f > 0).find(y => y.id === m.give); if (!g) return "You can't give that card."; o.give = g; }
    } else if (card.k === "full") {
      if (!vOK(m.vi)) return "Choose another player."; o.vi = m.vi;
      if (!Number.isInteger(m.target) || !this.done(P[o.vi].table)[m.target]) return "That Hadith isn't complete."; o.target = m.target;
    } else if (card.k === "skip") { o.vi = this.nextP(seat); }
    else if (card.k === "rev") { }
    else if (card.k === "wrong") {
      if (!vOK(m.vi)) return "Choose another player."; o.vi = m.vi;
      if (!Number.isInteger(m.target) || !this.wrongCols(o.vi).includes(m.target)) return "You can't put it there."; o.target = m.target;
    } else if (card.k === "fix") {
      if (!Number.isInteger(m.target) || !me.table.some(y => y.k === "wrong" && y.c === m.target)) return "You have no incorrect narrator there."; o.target = m.target;
    }
    this.busy = true; this.changed();
    try { await this.exec(seat, card, o); } finally { this.busy = false; }
    if (!this.over) { this.plays--; }
    this.changed();
    if (!me.connected && !this.over) this.takeover(seat);
    return null;
  }
  handleEnd(seat, ids) {
    const me = this.players[seat], h = me.hand;
    if (this.over || this.cur !== seat || this.phase !== "place" || this.busy || this.botControlled(me)) return "It is not time to end your turn.";
    ids = Array.isArray(ids) ? ids : []; const need = Math.max(0, h.length - MAXH);
    const drop = []; for (const id of ids) { const c = h.find(x => x.id === id); if (c && !drop.includes(c)) drop.push(c); }
    if (drop.length !== need) return "You must discard exactly " + need + " card" + (need === 1 ? "" : "s") + ".";
    if (drop.length) { drop.forEach(c => { h.splice(h.indexOf(c), 1); this.discard.push(c); }); this.say(v => v === seat ? "You discarded " + this.list(drop) + " to keep " + MAXH + " cards." : me.name + " discarded " + drop.length + " card" + (drop.length > 1 ? "s" : "") + " to keep " + MAXH + "."); }
    this.endHuman(); return null;
  }
  // ---------- Just Say No ----------
  ask(idx, prompt) {
    return new Promise(res => {
      const id = Math.random().toString(36).slice(2, 8), deadline = Date.now() + this.cfg.jsnSeconds * 1000;
      const finish = ans => { if (!this.prompt || this.prompt.id !== id) return; clearTimeout(this.prompt.timer); this.prompt = null; this.hooks.push(idx, { t: "promptEnd", id }); this.changed(); res(ans); };
      this.prompt = { id, seat: idx, deadline, answer: finish, timer: setTimeout(() => finish(false), this.cfg.jsnSeconds * 1000) };
      this.hooks.push(idx, { t: "prompt", id, text: prompt.text, show: prompt.show ? prompt.show.map(pub) : null, seconds: this.cfg.jsnSeconds });
      this.changed();
    });
  }
  handleAnswer(seat, id, use) { if (this.prompt && this.prompt.seat === seat && this.prompt.id === id) this.prompt.answer(!!use); }
  async blocked(si, vi, what, showCards, detFn) {
    let cur = vi, cancelled = false, first = true;
    while (true) {
      const pl = this.players[cur], j = pl.hand.find(x => x.k === "jsn"); if (!j) break;
      let use = true;
      if (!this.botControlled(pl)) {
        use = await this.ask(cur, { text: first ? this.players[si].name + " played " + what + " against you" + detFn(cur) + ". Cancel it with Just Say No?" : "Just Say No was played. Counter it with yours?", show: first ? showCards : null });
        if (!pl.connected) use = true;
      }
      if (!use) break;
      pl.hand.splice(pl.hand.indexOf(j), 1); this.discard.push(j); cancelled = !cancelled;
      const c = cur; this.say(v => this.who(v, c) + " played Just Say No."); this.changed(); await this.pace();
      cur = cur === vi ? si : vi; first = false;
    }
    return cancelled;
  }
  // ---------- playing one card ----------
  async exec(si, x, o) {
    const P = this.players, me = P[si], vp = o.vi === undefined ? null : P[o.vi], W = v => this.who(v, si);
    me.hand.splice(me.hand.indexOf(x), 1); if (x.k !== "set" && x.k !== "wrong") this.discard.push(x); this.show(si, x);
    if (x.k === "set") { me.table.push(x); this.say(v => W(v) + " placed " + this.nm(x) + "."); }
    else if (x.k === "rev") {
      if (P.length === 2) { const other = 1 - si; P[other].skip = true; this.say(v => W(v) + " played Reverse. With 2 players, " + (v === other ? "you miss" : P[other].name + " misses") + " a go."); }
      else { this.dir = -this.dir; const d = this.dir; this.say(v => W(v) + " played Reverse. The turn order now goes " + (d > 0 ? "clockwise" : "anticlockwise") + "."); }
      this.changed(); await this.pace(2);
    } else if (x.k === "fix") {
      const w = me.table.findIndex(y => y.k === "wrong" && y.c === o.target); if (w >= 0) this.discard.push(me.table.splice(w, 1)[0]);
      this.say(v => W(v) + " removed the incorrect narrator from " + (v === si ? "your" : "their") + " " + this.hn(o.target) + ".");
    } else {
      const vi = o.vi;
      const det = v => x.k === "num" || x.k === "let" ? ", trying to take " + this.pos(v, vi) + " " + this.nm(o.target)
        : x.k === "full" ? ", trying to take " + this.pos(v, vi) + " complete " + this.hn(o.target)
        : x.k === "swap" ? ", trying to swap " + (v === si ? "your" : me.name + "\u2019s") + " " + this.nm(o.give) + " for " + this.pos(v, vi) + " " + this.nm(o.target)
        : x.k === "wrong" ? ", trying to put an incorrect narrator on " + this.pos(v, vi) + " " + this.hn(o.target) : "";
      const shw = x.k === "num" || x.k === "let" ? [o.target] : x.k === "full" ? vp.table.filter(y => y.c === o.target) : x.k === "swap" ? [o.give, o.target] : x.k === "wrong" ? [x] : null;
      this.say(v => W(v) + " played " + ACT[x.k][0] + " on " + this.tgt(v, vi) + det(v) + "."); this.changed(); await this.pace(2);
      if (await this.blocked(si, vi, ACT[x.k][0], shw, det)) { this.say(() => ACT[x.k][0] + " was cancelled by Just Say No."); if (x.k === "wrong") this.discard.push(x); }
      else if (x.k === "wrong") { x.c = o.target; vp.table.push(x); this.say(v => W(v) + " put an incorrect narrator on " + (v === vi ? "your" : vp.name + "'s") + " " + this.hn(o.target) + "."); }
      else if (x.k === "skip") { vp.skip = true; this.say(v => this.who(v, vi) + " will miss " + (v === vi ? "your" : "their") + " next go."); }
      else if (x.k === "num" || x.k === "let") { vp.table.splice(vp.table.indexOf(o.target), 1); me.table.push(o.target); this.say(v => W(v) + " took " + this.nm(o.target) + " from " + this.tgt(v, vi) + "."); }
      else if (x.k === "full") { vp.table.filter(y => y.c === o.target).forEach(y => { vp.table.splice(vp.table.indexOf(y), 1); me.table.push(y); }); this.say(v => W(v) + " took the complete " + this.hn(o.target) + " from " + this.tgt(v, vi) + "."); }
      else if (x.k === "swap") { vp.table.splice(vp.table.indexOf(o.target), 1); me.table.splice(me.table.indexOf(o.give), 1); me.table.push(o.target); vp.table.push(o.give); this.say(v => W(v) + " swapped " + this.nm(o.give) + " for " + this.nm(o.target) + " with " + this.tgt(v, vi) + "."); }
    }
    this.cleanWrong(); this.checkWin(si); this.changed();
  }
  cleanWrong() {
    this.players.forEach((pl, i) => { for (let k = pl.table.length - 1; k >= 0; k--) { const y = pl.table[k]; if (y.k === "wrong" && !pl.table.some(z => z.k === "set" && z.c === y.c)) { pl.table.splice(k, 1); this.discard.push(y); const c = y.c; this.say(v => "The incorrect narrator on " + (v === i ? "your" : pl.name + "'s") + " " + this.hn(c) + " was discarded because that set is empty."); } } });
  }
  checkWin(si) {
    if (this.over) return true; const P = this.players;
    for (let k = 0; k < P.length; k++) {
      const j = (si + k) % P.length;
      if (this.count(P[j].table) >= NEED) {
        const d = this.done(P[j].table), cs = this.cols.map((_, c) => c).filter(c => d[c]);
        this.over = true; this.phase = "wait"; this.deadline = 0; this.prompt = null;
        this.result = { winner: j, names: cs.map(c => LET[this.cols[c][0]] ? "Hadith Bukhari " + LET[this.cols[c][0]].slice(1) : this.cols[c][0] + " set"), sets: cs.filter(c => LET[this.cols[c][0]]).slice(0, NEED) };
        clearTimeout(this.timer); if (this.turnDone) { const r = this.turnDone; this.turnDone = null; r(); } return true;
      }
    }
    const bl = P.map((p, j) => this.fullc(p.table).filter(Boolean).length >= NEED && this.count(p.table) < NEED ? j : -1).filter(j => j >= 0), key = bl.join(",");
    if (key && key !== this.blKey) this.say(v => bl.map(j => j === v ? "You have" : P[j].name + " has").join(" and ") + " " + NEED + " full sets, but an Incorrect narrator is blocking the win until it is removed.");
    this.blKey = key; return false;
  }
  // ---------- computer players ----------
  discardPick(i) {
    const T = this.players[i].table, H = this.players[i].hand;
    const val = x => x.k === "set" ? (T.some(y => y.c === x.c) ? 3 : 1) : ({ full: 4, jsn: 3, num: 2, let: 2, swap: 2, skip: 1, rev: 1, wrong: 2, fix: 2 })[x.k];
    return H.reduce((m, x) => val(x) < val(m) ? x : m, H[0]);
  }
  aiMove(i) {
    const P = this.players, T = P[i].table, H = P[i].hand, cols = this.cols;
    const prog = cols.map((_, c) => ({ c, n: this.size(c), t: FACES.slice(0, this.size(c)).filter((_, f) => this.has(T, c, f)).length, a: FACES.slice(0, this.size(c)).filter((_, f) => this.has(T, c, f) || this.has(H, c, f)).length }));
    const focus = prog.filter(p => p.t < p.n).sort((x, y) => ((x.n - x.a) - (y.n - y.a)) || (y.t - x.t)).slice(0, NEED - this.count(T) + 1).map(p => p.c);
    const card = k => H.find(x => x.k === k);
    const opp = P.map((_, j) => j).filter(j => j !== i).sort((a, b) => this.score(b) - this.score(a));
    const cands = j => this.cands(j);
    const wantOf = j => cands(j).filter(y => focus.includes(y.c) && !this.has(T, y.c, y.f));
    const cnt = (j, c) => P[j].table.filter(y => y.c === c).length;
    const best = (j, pool) => wantOf(j).find(y => pool.includes(y)) || pool.slice().sort((p, q) => cnt(j, q.c) - cnt(j, p.c))[0];
    if (card("fix")) { const c = cols.findIndex((_, c) => T.some(y => y.k === "wrong" && y.c === c)); if (c >= 0) return { card: card("fix"), target: c }; }
    if (card("wrong")) { const v = opp.find(j => this.wrongCols(j).length); if (v !== undefined) { const cs = this.wrongCols(v).sort((a, b) => P[v].table.filter(y => y.c === b).length - P[v].table.filter(y => y.c === a).length); return { card: card("wrong"), vi: v, target: cs[0] }; } }
    if (card("full")) { const v = opp.find(j => this.done(P[j].table).includes(true)); if (v !== undefined) return { card: card("full"), vi: v, target: this.done(P[v].table).indexOf(true) }; }
    const s = H.find(x => x.k === "set" && focus.includes(x.c) && !this.has(T, x.c, x.f)); if (s) return { card: s };
    for (const [k, f0] of [["num", y => y.f > 0], ["let", y => y.f === 0]]) {
      if (!card(k)) continue; const v = opp.find(j => cands(j).some(f0));
      if (v !== undefined) return { card: card(k), vi: v, target: best(v, cands(v).filter(f0)) };
    }
    const dT = this.fullc(T), give = T.find(y => y.f > 0 && !dT[y.c] && !focus.includes(y.c));
    if (card("swap") && give) { const v = opp.find(j => wantOf(j).some(y => y.f > 0)); if (v !== undefined) return { card: card("swap"), vi: v, target: wantOf(v).find(y => y.f > 0), give }; }
    if (card("skip")) return { card: card("skip"), vi: this.nextP(i) };
    if (card("rev") && (P.length === 2 || this.score(this.nextP(i)) > this.score(this.prevP(i)))) return { card: card("rev") };
    const o = H.find(x => x.k === "set" && !this.has(T, x.c, x.f)); return o ? { card: o } : null;
  }
  // ---------- what each player is allowed to see ----------
  view(seat) {
    const P = this.players, me = P[seat], mine = this.cur === seat;
    return { t: "state", setN: this.setN, you: seat, cur: this.cur, phase: mine ? this.phase : "wait", plays: this.plays, dir: this.dir,
      busy: this.busy || !!this.prompt || this.taking, waiting: this.prompt ? this.prompt.seat : -1,
      remaining: this.deadline ? Math.max(0, this.deadline - Date.now()) : null, deck: this.deck.length, over: this.over, result: this.over ? this.result : null,
      players: P.map(p => ({ name: p.name, av: p.av, bot: p.bot, connected: p.connected, skip: p.skip, handCount: p.hand.length, table: p.table.map(pub) })),
      hand: me.hand.map(pub), ev: this.eventsFor(me) };
  }
}
module.exports = { Game, SETS, ACT, LET, FACES, NEED, DRAW, START, PLACE, MAXH, sleep };
