/* Tabletop — personal board game tracker. Data lives in localStorage on this device. */
(() => {
"use strict";
const KEY = "tabletop.v1";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const uid = () => "p-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DF = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }); const MF = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const fmtDate = d => { const [y, m, dd] = d.split("-").map(Number); return DF.format(new Date(y, m - 1, dd)); };
const daysAgo = d => Math.floor((Date.now() - new Date(d + "T00:00:00").getTime()) / 864e5);
const ago = d => { const n = daysAgo(d); return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 60 ? n + "d ago" : n < 730 ? Math.round(n / 30) + "mo ago" : Math.round(n / 365) + "y ago"; };

// ---------- state ----------
const blank = () => ({ playerColors: {}, plays: [], players: ["Karthik", "Aishu"], houseRules: {}, customGames: [], settings: { me: "Karthik", lastBackup: null, dirty: false }, session: null });
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "null") || {}); } catch { S = blank(); }
let statCache = null;
const save = (dirty = true) => { statCache = null; if (dirty) S.settings.dirty = true; localStorage.setItem(KEY, JSON.stringify(S)); };
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let GAMES = [];
const PALETTE = ["#7cc4f0", "#f0899c", "#a9dc7a", "#c9a3f5", "#f5a25d", "#6fdcc0", "#f2df7a", "#e7e2d4"];
const DEFAULT_PC = { Karthik: "#7cc4f0", Aishu: "#f0899c" };
function pc(name) {
  if (!S.players.includes(name)) return "#8fa398";
  if (!S.playerColors[name]) { const used = Object.values(S.playerColors); S.playerColors[name] = DEFAULT_PC[name] && !used.includes(DEFAULT_PC[name]) ? DEFAULT_PC[name] : (PALETTE.find(c => !used.includes(c)) || PALETTE[S.players.indexOf(name) % PALETTE.length]); save(false); }
  return S.playerColors[name];
}
const gameById = id => GAMES.find(g => String(g.id) === String(id));
const allGames = () => GAMES;

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2200); }

// ---------- derived stats ----------
const me = () => S.settings.me;
const isCoop = p => !!p.coop;
const coopWon = p => p.players.length ? p.players.every(x => x.win) : false;
const myEntry = p => p.players.find(x => x.name === me());
const iWon = p => isCoop(p) ? coopWon(p) : !!(myEntry(p) && myEntry(p).win);
const isSolo = p => p.players.length <= 1 || p.players.filter(x => isHuman(x.name)).length === 1;
function isHuman(name) { return S.players.includes(name); }
function playsFor(id) { return S.plays.filter(p => String(p.gameId) === String(id)); }
function gameStats(id) {
  if (!statCache) { statCache = {};
    S.plays.forEach(p => { const k = String(p.gameId); const c = statCache[k] = statCache[k] || { n: 0, last: null, wins: 0, games: 0 };
      c.n += p.qty || 1; c.games++; if (iWon(p)) c.wins++; if (!c.last || p.date > c.last) c.last = p.date; }); }
  return statCache[String(id)] || { n: 0, last: null, wins: 0, games: 0 };
}
function gameStatsSlow(id) {
  const ps = playsFor(id); const n = ps.reduce((a, p) => a + (p.qty || 1), 0);
  const last = ps.map(p => p.date).sort().pop() || null;
  const wins = ps.filter(iWon).length;
  return { n, last, wins, games: ps.length };
}
function hIndex() {
  const counts = {}; S.plays.forEach(p => counts[p.gameId] = (counts[p.gameId] || 0) + (p.qty || 1));
  const arr = Object.values(counts).sort((a, b) => b - a); let h = 0; arr.forEach((c, i) => { if (c >= i + 1) h = i + 1; }); return h;
}

// ---------- router ----------
const routes = {};
let current = "";
function go(h) { location.hash = h; }
window.addEventListener("hashchange", render);
function setHeader(title, { back = false, actions = "" } = {}) {
  $("#title").textContent = title; $("#back").hidden = !back; $("#topact").innerHTML = actions;
}
$("#back").onclick = () => history.length > 1 ? history.back() : go("#/games");
const scrollMem = {}; let lastHash = null;
function render() {
  if (lastHash) scrollMem[lastHash] = window.scrollY;
  const h = location.hash || "#/games"; lastHash = h;
  const [path, qs] = h.slice(1).split("?");
  const parts = path.split("/").filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ""));
  const name = parts[0] || "games";
  current = name;
  $$("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === name || (name === "game" && a.dataset.tab === "games") || (name === "pick" && a.dataset.tab === "games")));
  const fn = routes[name] || routes.games;
  fn(parts.slice(1), q);
  window.scrollTo(0, name === "log" ? 0 : (scrollMem[h] || 0));
  wake(name === "table");
}

// ---------- GAMES ----------
let gq = { text: "", filter: "owned", sort: "az" };
routes.games = () => {
  setHeader("Games", { actions: `<button class="small" data-go="#/pick">🎯 Pick</button><button class="small" data-go="#/more">⚙︎</button>` });
  const v = $("#view");
  v.innerHTML = `
    <div class="search">
      <input id="gs" type="search" placeholder="Search ${GAMES.filter(g => g.status === "owned").length} games" value="${esc(gq.text)}">
      <div class="row" style="margin-top:8px">
        <div class="seg grow" id="gf">${["owned", "wishlist", "all"].map(f => `<button data-f="${f}" class="${gq.filter === f ? "on" : ""}">${f[0].toUpperCase() + f.slice(1)}</button>`).join("")}</div>
        <select id="gsort" style="width:auto">${[["az", "A–Z"], ["plays", "Most played"], ["recent", "Recent"], ["stale", "Not played lately"], ["weight", "Lightest"]].map(([k, l]) => `<option value="${k}" ${gq.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      </div>
    </div>
    ${S.plays.length ? "" : `<div class="card"><b class="gname">Welcome to Tabletop</b><div class="small dim" style="margin:4px 0 10px">Bring in your play history from a backup file to get stats, last-played dates and head-to-head records.</div><button class="pri" data-go="#/more" style="width:100%">Import a backup</button></div>`}
    <div class="list" id="glist"></div>`;
  const draw = () => {
    const t = gq.text.toLowerCase();
    let gs = allGames().filter(g => (gq.filter === "all" || (gq.filter === "owned" ? g.status === "owned" : g.status !== "owned")) && g.name.toLowerCase().includes(t))
      .map(g => ({ g, s: gameStats(g.id) }));
    const by = { az: (a, b) => a.g.name.localeCompare(b.g.name), plays: (a, b) => b.s.n - a.s.n, recent: (a, b) => (b.s.last || "").localeCompare(a.s.last || ""),
      stale: (a, b) => (a.s.last || "0").localeCompare(b.s.last || "0"), weight: (a, b) => a.g.weight - b.g.weight };
    gs.sort(by[gq.sort]);
    $("#glist").innerHTML = gs.length ? gs.map(({ g, s }) => `
      <a class="item" href="#/game/${g.id}">
        <div class="grow"><div class="ellip"><b>${esc(g.name)}</b></div>
          <div class="small dim">${g.minP === g.maxP ? g.minP : g.minP + "–" + g.maxP}p · ${g.maxT || g.minT}m · ${weightLabel(g.weight)}${g.status !== "owned" ? ` · <span class="badge acc">${g.status}</span>` : ""}</div></div>
        <div class="r small dim num" style="text-align:right">${s.n ? `<b style="color:var(--text)">${s.n}</b> play${s.n === 1 ? "" : "s"}<br>${ago(s.last)}` : "—"}</div>
      </a>`).join("") : `<div class="empty">No games match.</div>`;
  };
  draw();
  $("#gs").oninput = e => { gq.text = e.target.value; draw(); };
  $("#gsort").onchange = e => { gq.sort = e.target.value; draw(); };
  $$("#gf button").forEach(b => b.onclick = () => { gq.filter = b.dataset.f; $$("#gf button").forEach(x => x.classList.toggle("on", x === b)); draw(); });
};
const weightLabel = w => !w ? "?" : w < 1.6 ? "party/light" : w < 2.4 ? "light-mid" : w < 3.2 ? "medium" : "heavy";

// ---------- GAME DETAIL ----------
routes.game = ([id]) => {
  const g = gameById(id); if (!g) return go("#/games");
  setHeader(g.name, { back: true });
  const s = gameStats(g.id); const ps = playsFor(g.id).sort((a, b) => b.date.localeCompare(a.date));
  const r = (window.RULES || {})[g.id];
  const competitive = ps.filter(p => !isCoop(p) && !isSolo(p));
  const coop = ps.filter(isCoop); const solo = ps.filter(p => !isCoop(p) && isSolo(p));
  $("#view").innerHTML = `
    <div class="card">
      <div class="small dim">${g.minP === g.maxP ? g.minP : g.minP + "–" + g.maxP} players${g.best ? ` (best ${esc(g.best)})` : ""} · ${g.minT === g.maxT ? g.maxT : g.minT + "–" + g.maxT} min · weight ${g.weight || "?"}${g.year ? " · " + g.year : ""}</div>
      ${g.expansions ? `<div class="small" style="margin-top:6px">${g.expansions.map(e => `<span class="badge ${e.status === "owned" ? "" : "acc"}">+ ${esc(e.name)}${e.status === "owned" ? "" : " (" + e.status + ")"}</span>`).join("")}</div>` : ""}
      <div class="btnrow" style="margin-top:12px">
        <button class="pri" data-go="#/log?game=${g.id}">＋ Log play</button>
        <button id="totable">🧮 Start at table</button>
      </div>
    </div>
    ${s.n ? `<div class="stats">
      <div class="stat"><b class="num">${s.n}</b><span class="small dim">play${s.n === 1 ? "" : "s"}</span></div>
      ${competitive.length ? `<div class="stat"><b class="num">${pct(competitive.filter(iWon).length, competitive.length)}</b><span class="small dim">vs others</span></div>` : ""}
      ${coop.length ? `<div class="stat"><b class="num">${coop.filter(coopWon).length}–${coop.length - coop.filter(coopWon).length}</b><span class="small dim">co-op W–L</span></div>` : ""}
      ${solo.length ? `<div class="stat"><b class="num">${solo.filter(iWon).length}–${solo.length - solo.filter(iWon).length}</b><span class="small dim">solo W–L</span></div>` : ""}
      <div class="stat"><b style="font-size:16px;line-height:30px">${s.last ? ago(s.last) : "never"}</b><span class="small dim">last played</span></div>
    </div>` : ""}
    ${bestScores(ps)}
    <h2>Rules</h2>
    ${rulesCard(g, r)}
    <h2>House rules & notes</h2>
    <div class="card"><textarea id="hr" placeholder="Your house rules, setup tweaks, things people always forget…">${esc(S.houseRules[g.id] || "")}</textarea></div>
    <h2>Plays</h2>
    <div class="list">${ps.slice(0, 30).map(playItem).join("") || `<div class="empty">No plays yet.</div>`}</div>
    <p class="small dim" style="text-align:center"><a style="color:var(--dim)" href="https://boardgamegeek.com/boardgame/${g.id}" target="_blank" rel="noopener">Open on BoardGameGeek ↗</a></p>`;
  $("#hr").onchange = e => { S.houseRules[g.id] = e.target.value; save(); toast("Saved"); };
  $("#totable").onclick = () => startTable(g.id);
};
const pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
function bestScores(ps) {
  const sc = []; ps.forEach(p => p.players.forEach(x => { const n = parseFloat(x.score); if (!isNaN(n) && x.score !== "" && !/\//.test(x.score)) sc.push({ n, name: x.name, date: p.date }); }));
  if (sc.length < 2) return "";
  sc.sort((a, b) => b.n - a.n); const mine = sc.filter(x => x.name === me()); const avg = mine.length ? (mine.reduce((a, x) => a + x.n, 0) / mine.length).toFixed(0) : null;
  return `<div class="card small"><div class="row"><div class="grow">🏆 High score <b class="num">${sc[0].n}</b> <span class="dim">— ${esc(sc[0].name)}, ${fmtDate(sc[0].date)}</span></div></div>
    ${avg ? `<div class="dim" style="margin-top:4px">Your average <b class="num" style="color:var(--text)">${avg}</b> over ${mine.length}</div>` : ""}</div>`;
}
function rulesCard(g, r) {
  if (!r) return `<div class="card dim">No reference card. Write your own in House rules below.</div>`;
  if (r.tier === "stub") return `<div class="card dim">${esc(r.note || "No card yet.")}</div>`;
  const list = (arr, ordered) => arr && arr.length ? `<${ordered ? "ol" : "ul"}>${arr.map(x => `<li>${esc(x)}</li>`).join("")}</${ordered ? "ol" : "ul"}>` : "";
  return `<div class="card rules">
    ${r.verify ? `<div class="badge acc" style="margin-bottom:6px">Draft — check once against the rulebook</div>` : ""}
    <div><span class="lbl">Goal</span><div>${esc(r.goal)}</div></div>
    ${r.setup && r.setup.length ? `<div class="sec"><span class="lbl">Setup</span>${list(r.setup)}</div>` : ""}
    ${r.turn && r.turn.length ? `<div class="sec"><span class="lbl">${r.tier === "teach" ? "On your turn" : "Turn structure"}</span>${list(r.turn, true)}</div>` : ""}
    ${r.scoring && r.scoring.length ? `<div class="sec"><span class="lbl">Scoring</span>${list(r.scoring)}</div>` : ""}
    ${r.end ? `<div class="sec"><span class="lbl">Game end</span><div>${esc(r.end)}</div></div>` : ""}
    ${r.gotchas && r.gotchas.length ? `<div class="sec"><span class="lbl">Often missed</span>${list(r.gotchas)}</div>` : ""}
  </div>`;
}

// ---------- PLAY ITEMS / HISTORY ----------
function playItem(p) {
  const g = gameById(p.gameId); const name = g ? g.name : p.gameName;
  const coop = isCoop(p);
  const ppl = p.players.map(x => `<span class="pn ${!coop && x.win ? "win" : ""}" style="--pc:${pc(x.name)}">${!coop && x.win && p.players.length > 1 ? "🏆 " : ""}${esc(x.name)}${x.score !== "" && x.score != null ? ` <span class="num dim">${esc(x.score)}</span>` : ""}</span>`).join(" · ");
  const res = coop ? (coopWon(p) ? `<span class="badge good">co-op win</span>` : `<span class="badge bad">co-op loss</span>`)
    : isSolo(p) ? (iWon(p) ? `<span class="badge good">solo win</span>` : `<span class="badge bad">solo loss</span>`) : "";
  return `<a class="item" href="#/log?edit=${encodeURIComponent(p.id)}">
    <div class="grow"><div class="ellip"><b>${esc(name)}</b>${p.qty > 1 ? ` <span class="badge">×${p.qty}</span>` : ""} ${res}</div>
      <div class="small ellip">${ppl}</div>
      ${p.notes ? `<div class="tiny dim ellip">${esc(p.notes)}</div>` : ""}</div>
    <div class="small dim num" style="text-align:right;white-space:nowrap">${fmtDate(p.date)}${p.length ? `<br>${p.length}m` : ""}</div></a>`;
}
let pq = "";
routes.plays = () => {
  setHeader("Plays", { actions: `<button class="small" data-go="#/more">⚙︎</button>` });
  const stale = !S.settings.lastBackup || daysAgo(S.settings.lastBackup) > 14;
  $("#view").innerHTML = `
    ${S.settings.dirty && stale && S.plays.length ? `<div class="card row"><div class="grow small">💾 ${S.settings.lastBackup ? "Last backup " + ago(S.settings.lastBackup) : "No backup yet"}. Your plays only live on this phone.</div><button class="small pri" id="bk">Back up</button></div>` : ""}
    <div class="search"><input id="ps" type="search" placeholder="Filter by game, player, note" value="${esc(pq)}"></div>
    <div id="plist"></div>`;
  const draw = () => {
    const t = pq.toLowerCase();
    const ps = S.plays.filter(p => !t || ((gameById(p.gameId)?.name || p.gameName) + " " + p.players.map(x => x.name).join(" ") + " " + p.notes).toLowerCase().includes(t))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
    let html = "", month = "", parts = [];
    ps.forEach((p, i) => { if (i === 25) { parts.push(html); html = ""; } const m = p.date.slice(0, 7); if (m !== month) { month = m; const [y, mm] = m.split("-"); html += `<h2>${MF.format(new Date(+y, +mm - 1))}</h2>`; } html += playItem(p); });
    parts.push(html);
    $("#plist").innerHTML = `<div class="list" id="plistin">${parts[0] || `<div class="empty">No plays yet. Import your backup from ⚙︎, or log one with ＋.</div>`}</div>`;
    if (parts[1]) { const tok = draw.tok = {}; setTimeout(() => { if (draw.tok === tok && $("#plistin")) $("#plistin").insertAdjacentHTML("beforeend", parts[1]); }, 30); }
  };
  draw();
  $("#ps").oninput = e => { pq = e.target.value; draw(); };
  const bk = $("#bk"); if (bk) bk.onclick = exportData;
};

// ---------- LOG / EDIT ----------
let draft = null;
routes.log = (_, q) => {
  if (q.edit) {
    const p = S.plays.find(x => x.id === q.edit); if (!p) return go("#/plays");
    if (!draft || draft.id !== p.id) draft = JSON.parse(JSON.stringify(p));
  } else if (!draft || draft.id || (q.game && String(draft.gameId) !== String(q.game) && !draft.fromTable)) {
    const last = S.plays.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
    draft = { id: null, gameId: q.game || "", date: today(), qty: 1, length: 0, location: "", notes: "", coop: false,
      players: (last ? last.players.filter(x => isHuman(x.name)).map(x => x.name) : [me()]).map(n => ({ name: n, score: "", win: false, role: "" })) };
  }
  const editing = !!draft.id; const RG = recentGames();
  setHeader(editing ? "Edit play" : "Log play", { back: true });
  const owned = allGames().slice().sort((a, b) => (a.status === "owned" ? 0 : 1) - (b.status === "owned" ? 0 : 1) || a.name.localeCompare(b.name));
  const g = gameById(draft.gameId);
  const v = $("#view");
  v.innerHTML = `
    ${RG.length && !editing ? `<label>Game</label><div class="chips" id="lrecent">${RG.map(x => `<button class="chip ${String(x.id) === String(draft.gameId) ? "on" : ""}" data-rg="${x.id}">${esc(x.name.split(":")[0])}</button>`).join("")}</div><div style="height:8px"></div>` : `<label>Game</label>`}
    <select id="lg"><option value="">${RG.length && !editing ? "Other game…" : "Choose a game…"}</option>${owned.map(x => `<option value="${x.id}" ${String(x.id) === String(draft.gameId) ? "selected" : ""}>${esc(x.name)}${x.status !== "owned" ? " (" + x.status + ")" : ""}</option>`).join("")}</select>
    <div class="row" style="gap:8px">
      <div class="grow"><label>Date</label><input id="ld" type="date" value="${draft.date}"></div>
      <div style="width:90px"><label>Minutes</label><input id="ll" type="number" inputmode="numeric" value="${draft.length || ""}" placeholder="${g ? g.maxT : "min"}"></div>
    </div>
    <label>Type</label>
    <div class="seg" id="lt"><button data-t="comp" class="${!draft.coop ? "on" : ""}">Competitive / solo</button><button data-t="coop" class="${draft.coop ? "on" : ""}">Co-op</button></div>
    <label>Players</label>
    <div class="chips" id="lchips">${S.players.map(n => `<button class="chip ${draft.players.some(x => x.name === n) ? "on" : ""}" data-n="${esc(n)}">${esc(n)}</button>`).join("")}<button class="chip" id="laddp">＋ other</button></div>
    <div id="lplayers" style="margin-top:8px"></div>
    <div id="lcoop"></div>
    <label>Notes</label>
    <textarea id="ln" placeholder="Variant, scenario, characters, funny moments…">${esc(draft.notes)}</textarea>
    <details class="more" ${draft.qty > 1 || draft.location ? "open" : ""}><summary>More details</summary>
      <div class="row" style="gap:8px"><div class="grow"><label>Location</label><input id="lloc" value="${esc(draft.location)}" placeholder="Home"></div>
      <div style="width:96px"><label>Times played</label><input id="lq" type="number" inputmode="numeric" min="1" value="${draft.qty || 1}"></div></div>
    </details>
    <div class="savebar"><button class="pri" id="lsave">${editing ? "Save changes" : "Save play"}</button></div>
    ${editing ? `<div class="btnrow" style="margin-top:10px"><button class="danger" id="ldel">Delete play</button></div>` : ""}`;
  const drawPlayers = () => {
    $("#lplayers").innerHTML = draft.players.map((x, i) => `
      <div class="card row" style="padding:8px 10px;margin-bottom:6px">
        <span class="dot" style="--pc:${pc(x.name)};margin:0"></span>
        <div class="grow"><input data-i="${i}" data-k="name" value="${esc(x.name)}" placeholder="Name" style="padding:8px"></div>
        <div style="width:80px"><input data-i="${i}" data-k="score" value="${esc(x.score)}" placeholder="Score" inputmode="decimal" style="padding:8px"></div>
        ${draft.coop ? "" : `<button class="toggle ${x.win ? "on" : ""}" data-win="${i}">${x.win ? "🏆 Won" : "Won?"}</button>`}
        <button class="small ghost" data-rm="${i}">✕</button>
      </div>
      ${x.role ? `<div class="tiny dim" style="margin:-4px 0 8px 12px">${esc(x.role)}</div>` : ""}`).join("") +
      (!draft.coop && draft.players.length > 1 ? `<div class="btnrow"><button class="small ghost" id="hiwin">Highest score wins</button><button class="small ghost" id="lowin">Lowest wins</button></div>` : "");
    $("#lcoop").innerHTML = draft.coop || draft.players.length === 1 ? `<label>${draft.coop ? "Team result" : "Solo result"}</label>
      <div class="seg" id="lres"><button data-r="1" class="${draft.players.length && draft.players.every(x => x.win) ? "on" : ""}">Won</button><button data-r="0" class="${!draft.players.every(x => x.win) ? "on" : ""}">Lost</button></div>` : "";
    $$("#lplayers input").forEach(inp => inp.oninput = e => { draft.players[+e.target.dataset.i][e.target.dataset.k] = e.target.value; });
    $$("[data-win]").forEach(b => b.onclick = () => { const p = draft.players[+b.dataset.win]; p.win = !p.win; drawPlayers(); });
    $$("[data-rm]").forEach(b => b.onclick = () => { draft.players.splice(+b.dataset.rm, 1); drawAll(); });
    $$("#lres button").forEach(b => b.onclick = () => { draft.players.forEach(x => x.win = b.dataset.r === "1"); drawPlayers(); });
    const autoWin = low => { const sc = draft.players.map(x => parseFloat(x.score)); if (sc.some(isNaN)) return toast("Enter all scores first");
      const best = low ? Math.min(...sc) : Math.max(...sc); draft.players.forEach((x, i) => x.win = sc[i] === best); drawPlayers(); };
    const hi = $("#hiwin"); if (hi) { hi.onclick = () => autoWin(false); $("#lowin").onclick = () => autoWin(true); }
  };
  const drawAll = () => { $$("#lchips .chip[data-n]").forEach(c => c.classList.toggle("on", draft.players.some(x => x.name === c.dataset.n))); drawPlayers(); };
  drawPlayers();
  $$("#lrecent .chip").forEach(c => c.onclick = () => { draft.gameId = c.dataset.rg; $("#lg").value = c.dataset.rg; $$("#lrecent .chip").forEach(x => x.classList.toggle("on", x === c)); const gg = gameById(draft.gameId); $("#ll").placeholder = gg ? gg.maxT : "min"; });
  $("#lg").onchange = e => { $$("#lrecent .chip").forEach(x => x.classList.toggle("on", x.dataset.rg === e.target.value)); draft.gameId = e.target.value; const gg = gameById(draft.gameId); $("#ll").placeholder = gg ? gg.maxT : "min"; };
  $("#ld").onchange = e => draft.date = e.target.value;
  $("#ll").oninput = e => draft.length = parseInt(e.target.value) || 0;
  $("#lq").oninput = e => draft.qty = Math.max(1, parseInt(e.target.value) || 1);
  $("#ln").oninput = e => draft.notes = e.target.value;
  $("#lloc").oninput = e => draft.location = e.target.value;
  $$("#lt button").forEach(b => b.onclick = () => { draft.coop = b.dataset.t === "coop"; $$("#lt button").forEach(x => x.classList.toggle("on", x === b)); drawPlayers(); });
  $$("#lchips .chip[data-n]").forEach(c => c.onclick = () => {
    const n = c.dataset.n; const i = draft.players.findIndex(x => x.name === n);
    if (i >= 0) draft.players.splice(i, 1); else draft.players.push({ name: n, score: "", win: false, role: "" }); drawAll();
  });
  $("#laddp").onclick = () => { draft.players.push({ name: "", score: "", win: false, role: "" }); drawPlayers(); const ins = $$("#lplayers input[data-k=name]"); ins[ins.length - 1].focus(); };
  $("#lsave").onclick = () => {
    if (!draft.gameId) return toast("Choose a game");
    draft.players = draft.players.filter(x => x.name.trim()).map(x => ({ ...x, name: x.name.trim(), score: String(x.score ?? "").trim() }));
    if (!draft.players.length) return toast("Add at least one player");
    const gg = gameById(draft.gameId); draft.gameName = gg ? gg.name : draft.gameName;
    draft.players.forEach(x => { if (!S.players.includes(x.name) && !/\b(AI|bot|automa)\b/i.test(x.name) && x.name !== "Bot") S.players.push(x.name); });
    const rec = { ...draft }; delete rec.fromTable;
    if (rec.id) { const i = S.plays.findIndex(x => x.id === rec.id); S.plays[i] = rec; }
    else { rec.id = uid(); rec.created = Date.now(); rec.source = "app"; S.plays.push(rec); if (draft.fromTable) S.session = null; }
    save(); const gid = rec.gameId; const wasEdit = editing; draft = null; toast("Saved"); if (wasEdit) history.back(); else go("#/game/" + gid);
  };
  const del = $("#ldel"); if (del) del.onclick = () => { if (!confirm("Delete this play? This can't be undone (unless you have a backup).")) return;
    S.plays = S.plays.filter(x => x.id !== draft.id); save(); draft = null; toast("Deleted"); history.back(); };
};

function recentGames() {
  const seen = []; S.plays.slice().sort((a, b) => b.date.localeCompare(a.date)).forEach(p => { if (seen.length < 6 && !seen.includes(String(p.gameId)) && gameById(p.gameId)) seen.push(String(p.gameId)); });
  return seen.map(gameById);
}
const sessionActive = () => S.session && (S.session.players.some(p => p.score !== 0) || S.session.round > 1);
function startTable(gameId) {
  if (sessionActive() && String(S.session.gameId) !== String(gameId)) {
    const cur = gameById(S.session.gameId);
    if (!confirm(`A game is in progress${cur ? " (" + cur.name + ")" : ""}. Clear its scores and start this one?`)) return go("#/table");
  }
  if (!(S.session && String(S.session.gameId) === String(gameId) && sessionActive())) newSession(gameId);
  go("#/table");
}
// ---------- TABLE (live session tools) ----------
function newSession(gameId) {
  const last = S.plays.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const names = S.session?.players?.map(p => p.name) || (last ? last.players.filter(x => isHuman(x.name)).map(x => x.name) : S.players.slice(0, 2));
  S.session = { gameId: gameId || "", startedAt: Date.now(), players: names.map(n => ({ name: n, score: 0 })), step: 1, round: 1, lowWins: false,
    timer: { dur: 60, endAt: null, left: 60 }, sw: { start: null, acc: 0 }, history: [] };
  save(false);
}
let tick = null;
routes.table = () => {
  if (!S.session) newSession("");
  const s = S.session; const g = gameById(s.gameId);
  setHeader("Table", { actions: `<button class="small" id="treset">New</button>` });
  const lead = () => { const sc = s.players.map(p => p.score); if (!sc.length || sc.every(x => x === sc[0])) return -1; const b = s.lowWins ? Math.min(...sc) : Math.max(...sc); return sc.indexOf(b); };
  $("#view").innerHTML = `
    <div class="card row">
      <select id="tg" class="grow"><option value="">No game picked</option>${allGames().filter(x => x.status === "owned").map(x => `<option value="${x.id}" ${String(x.id) === String(s.gameId) ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
      ${g ? `<button class="small" data-go="#/game/${g.id}">Rules</button>` : ""}
    </div>
    <h2>Scores</h2>
    <div class="row" style="margin-bottom:8px"><div class="seg grow" id="tstep">${[1, 5, 10].map(n => `<button data-s="${n}" class="${s.step === n ? "on" : ""}">±${n}</button>`).join("")}</div>
      <button class="toggle ${s.lowWins ? "on" : ""}" id="tlow">Low wins</button></div>
    <div id="tplayers"></div>
    <div class="tiny dim" style="margin:-2px 4px 8px">Tap a score to type it · screen stays on while this tab is open</div>
    <div class="btnrow"><button class="small ghost" id="tadd">＋ Player</button><button class="small ghost" id="tundo">↶ Undo</button><button class="small ghost" id="tzero">Zero all</button></div>
    <h2>Round</h2>
    <div class="card counter"><button class="pm" style="width:56px;height:56px;font-size:24px" id="rdn">−</button><div class="val num" id="rval">${s.round}</div><button class="pm pri" style="width:56px;height:56px;font-size:24px" id="rup">＋</button></div>
    <h2>Timer</h2>
    <div class="card">
      <div class="chips" style="justify-content:center">${[30, 60, 90, 120, 180, 300].map(n => `<button class="chip ${s.timer.dur === n ? "on" : ""}" data-dur="${n}">${n < 60 ? n + "s" : n / 60 + "m"}</button>`).join("")}</div>
      <div class="bigtimer" id="tdisp">0:00</div>
      <div class="btnrow"><button class="pri" id="tgo">Start</button><button id="trs">Reset</button></div>
      <hr><div class="row"><div class="grow small dim">Game clock</div><div class="num" id="swdisp" style="font-size:20px;font-weight:700">0:00</div><button class="small" id="swgo">Start</button></div>
    </div>
    <h2>Randomise</h2>
    <div class="card">
      <div class="btnrow"><button id="rfirst">🎯 First</button><button id="rorder">🔀 Order</button><button id="rteams">👥 Teams</button></div>
      <div id="rout" class="pick" hidden></div>
    </div>
    <div class="btnrow" style="margin-top:14px"><button class="good" id="tfinish">✓ Finish & log play</button></div>`;
  const drawPlayers = () => {
    const L = lead();
    $("#tplayers").innerHTML = s.players.map((p, i) => `
      <div class="player row ${i === L ? "lead" : ""}" style="--pc:${pc(p.name)}">
        <div class="grow"><input data-pn="${i}" value="${esc(p.name)}" style="background:transparent;border:0;padding:4px 0;font-weight:700;font-size:17px;color:var(--pc)"></div>
        <button class="pm" data-d="${i}" data-v="-1">−</button>
        <div class="score num" data-edit="${i}">${p.score}</div>
        <button class="pm pri" data-d="${i}" data-v="1">＋</button>
      </div>`).join("");
    $$("[data-d]").forEach(b => b.onclick = () => { const i = +b.dataset.d; s.history.push([i, s.players[i].score]); s.players[i].score += (+b.dataset.v) * s.step; save(false); drawPlayers(); });
    $$("[data-edit]").forEach(d => d.onclick = () => { const i = +d.dataset.edit; const v = prompt(`Set score for ${s.players[i].name}`, s.players[i].score); if (v === null || isNaN(parseFloat(v))) return;
      s.history.push([i, s.players[i].score]); s.players[i].score = parseFloat(v); save(false); drawPlayers(); });
    $$("[data-pn]").forEach(inp => inp.onchange = e => { const i = +e.target.dataset.pn; if (!e.target.value.trim()) { s.players.splice(i, 1); } else s.players[i].name = e.target.value.trim(); save(false); drawPlayers(); });
  };
  drawPlayers();
  $("#tg").onchange = e => { s.gameId = e.target.value; save(false); routes.table(); };
  $$("#tstep button").forEach(b => b.onclick = () => { s.step = +b.dataset.s; save(false); $$("#tstep button").forEach(x => x.classList.toggle("on", x === b)); });
  $("#tlow").onclick = e => { s.lowWins = !s.lowWins; e.target.classList.toggle("on", s.lowWins); save(false); drawPlayers(); };
  $("#tadd").onclick = () => { const n = prompt("Player name", S.players.find(x => !s.players.some(p => p.name === x)) || ""); if (!n) return; s.players.push({ name: n.trim(), score: 0 }); save(false); drawPlayers(); };
  $("#tundo").onclick = () => { const h = s.history.pop(); if (!h) return toast("Nothing to undo"); if (s.players[h[0]]) s.players[h[0]].score = h[1]; save(false); drawPlayers(); };
  $("#tzero").onclick = () => { if (!confirm("Reset all scores to 0?")) return; s.players.forEach(p => p.score = 0); s.history = []; save(false); drawPlayers(); };
  $("#rup").onclick = () => { s.round++; $("#rval").textContent = s.round; save(false); };
  $("#rdn").onclick = () => { s.round = Math.max(1, s.round - 1); $("#rval").textContent = s.round; save(false); };
  // timer
  const fmt = sec => { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); };
  const tleft = () => s.timer.endAt ? (s.timer.endAt - Date.now()) / 1000 : s.timer.left;
  const drawTimer = () => {
    const d = $("#tdisp"); if (!d) return; const l = tleft(); d.textContent = fmt(l); d.classList.toggle("done", l <= 0 && s.timer.endAt !== null);
    $("#tgo").textContent = s.timer.endAt ? "Pause" : (s.timer.left < s.timer.dur && s.timer.left > 0 ? "Resume" : "Start");
    if (s.timer.endAt && l <= 0 && !s.timer.rang) { s.timer.rang = true; beep(); }
    const swt = (s.sw.acc + (s.sw.start ? Date.now() - s.sw.start : 0)) / 1000;
    $("#swdisp").textContent = swt >= 3600 ? Math.floor(swt / 3600) + ":" + fmt(swt % 3600).padStart(5, "0") : fmt(swt);
    $("#swgo").textContent = s.sw.start ? "Pause" : swt ? "Resume" : "Start";
  };
  $$("[data-dur]").forEach(b => b.onclick = () => { s.timer = { dur: +b.dataset.dur, endAt: null, left: +b.dataset.dur }; $$("[data-dur]").forEach(x => x.classList.toggle("on", x === b)); save(false); drawTimer(); });
  $("#tgo").onclick = () => { unlockAudio();
    if (s.timer.endAt) { s.timer.left = Math.max(0, tleft()); s.timer.endAt = null; }
    else { if (s.timer.left <= 0) s.timer.left = s.timer.dur; s.timer.endAt = Date.now() + s.timer.left * 1000; s.timer.rang = false; }
    save(false); drawTimer(); };
  $("#trs").onclick = () => { s.timer.endAt = null; s.timer.left = s.timer.dur; s.timer.rang = false; save(false); drawTimer(); };
  $("#swgo").onclick = () => { if (s.sw.start) { s.sw.acc += Date.now() - s.sw.start; s.sw.start = null; } else s.sw.start = Date.now(); save(false); drawTimer(); };
  clearInterval(tick); tick = setInterval(() => { if (current === "table") drawTimer(); else clearInterval(tick); }, 250); drawTimer();
  // randomisers
  const names = () => s.players.map(p => p.name);
  const show = html => { const o = $("#rout"); o.hidden = false; o.innerHTML = html; };
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  $("#rfirst").onclick = () => { const n = names(); if (!n.length) return; { const w = n[Math.floor(Math.random() * n.length)]; show(`<span class="pn" style="--pc:${pc(w)}">${esc(w)}</span> goes first`); }; };
  $("#rorder").onclick = () => show(`<div style="font-size:20px;line-height:1.5">${shuffle(names()).map((n, i) => `<span class="dim">${i + 1}.</span> <span class="pn" style="--pc:${pc(n)}">${esc(n)}</span>`).join("<br>")}</div>`);
  $("#rteams").onclick = () => { const a = shuffle(names()); const h = Math.ceil(a.length / 2);
    show(`<div class="row" style="align-items:flex-start;font-size:18px;line-height:1.5"><div class="grow"><span class="dim small">Team A</span><br>${a.slice(0, h).map(n => `<span class="pn" style="--pc:${pc(n)}">${esc(n)}</span>`).join("<br>")}</div><div class="grow"><span class="dim small">Team B</span><br>${a.slice(h).map(n => `<span class="pn" style="--pc:${pc(n)}">${esc(n)}</span>`).join("<br>")}</div></div>`); };
  $("#treset").onclick = () => { if (!confirm("Start a fresh table? Current scores will be cleared.")) return; const gid = s.gameId; S.session = null; newSession(gid); routes.table(); };
  $("#tfinish").onclick = () => {
    const sc = s.players.map(p => p.score); const any = sc.some(x => x !== 0);
    const best = s.lowWins ? Math.min(...sc) : Math.max(...sc);
    const swMin = Math.round((s.sw.acc + (s.sw.start ? Date.now() - s.sw.start : 0)) / 60000) || Math.round((Date.now() - s.startedAt) / 60000);
    draft = { id: null, fromTable: true, gameId: s.gameId, date: today(), qty: 1, length: Math.min(swMin, 600), location: "", coop: false,
      notes: s.round > 1 ? `${s.round} rounds` : "",
      players: s.players.map(p => ({ name: p.name, score: any ? String(p.score) : "", win: any && p.score === best, role: "" })) };
    go("#/log" + (s.gameId ? "?game=" + s.gameId : ""));
  };
};
let actx = null;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch {} }
function beep() {
  try { unlockAudio(); [0, .35, .7].forEach(t => { const o = actx.createOscillator(), gn = actx.createGain(); o.frequency.value = 880; o.connect(gn); gn.connect(actx.destination);
    gn.gain.setValueAtTime(.0001, actx.currentTime + t); gn.gain.exponentialRampToValueAtTime(.5, actx.currentTime + t + .02); gn.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + t + .28);
    o.start(actx.currentTime + t); o.stop(actx.currentTime + t + .3); }); } catch {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
let lock = null;
async function wake(on) {
  try { if (on && !lock && "wakeLock" in navigator) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => lock = null); }
    else if (!on && lock) { await lock.release(); lock = null; } } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && current === "table") wake(true); });

// ---------- PICKER ----------
let pk = { n: 2, t: 0, w: "any" };
routes.pick = () => {
  setHeader("What should we play?", { back: true });
  const v = $("#view");
  v.innerHTML = `
    <label>Players</label><div class="chips" id="pn">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<button class="chip ${pk.n === n ? "on" : ""}" data-n="${n}">${n}${n === 8 ? "+" : ""}</button>`).join("")}</div>
    <label>Time we have (max)</label><div class="chips" id="pt">${[[0, "Any"], [20, "20m"], [30, "30m"], [45, "45m"], [60, "1h"], [90, "90m"]].map(([n, l]) => `<button class="chip ${pk.t === n ? "on" : ""}" data-t="${n}">${l}</button>`).join("")}</div>
    <label>Mood</label><div class="chips" id="pw">${[["any", "Anything"], ["light", "Party / light"], ["mid", "Something to chew"], ["heavy", "Brain burner"]].map(([k, l]) => `<button class="chip ${pk.w === k ? "on" : ""}" data-w="${k}">${l}</button>`).join("")}</div>
    <div class="btnrow" style="margin-top:16px"><button class="pri" id="pgo">🎲 Pick one</button></div>
    <div id="pres"></div>
    <h2 id="pcount"></h2><div class="list" id="plist"></div>`;
  const match = () => allGames().filter(g => g.status === "owned" && g.minP <= pk.n && (pk.n === 8 ? g.maxP >= 8 : g.maxP >= pk.n) && (!pk.t || (g.minT || g.maxT) <= pk.t) &&
    (pk.w === "any" || (pk.w === "light" ? g.weight < 2 : pk.w === "mid" ? g.weight >= 2 && g.weight < 3 : g.weight >= 3)));
  const draw = () => {
    const ms = match().map(g => ({ g, s: gameStats(g.id) })).sort((a, b) => (a.s.last || "0").localeCompare(b.s.last || "0"));
    $("#pcount").textContent = `${ms.length} match · least recently played first`;
    $("#plist").innerHTML = ms.map(({ g, s }) => `<a class="item" href="#/game/${g.id}"><div class="grow ellip"><b>${esc(g.name)}</b><div class="small dim">${g.minP}–${g.maxP}p · ${g.maxT}m${g.best ? " · best " + esc(g.best) : ""}</div></div><div class="small dim">${s.last ? ago(s.last) : "never played"}</div></a>`).join("");
  };
  draw();
  const bind = (sel, key, num) => $$(sel + " .chip").forEach(c => c.onclick = () => { pk[key] = num ? +c.dataset[key] : c.dataset[key]; $$(sel + " .chip").forEach(x => x.classList.toggle("on", x === c)); $("#pres").innerHTML = ""; draw(); });
  bind("#pn", "n", true); bind("#pt", "t", true); bind("#pw", "w", false);
  $("#pgo").onclick = () => {
    const ms = match(); if (!ms.length) return toast("Nothing fits — loosen a filter");
    // weight towards games not played recently
    const ws = ms.map(g => { const l = gameStats(g.id).last; return 1 + Math.min(l ? daysAgo(l) : 999, 999) / 60; });
    let r = Math.random() * ws.reduce((a, b) => a + b, 0), i = 0; while ((r -= ws[i]) > 0) i++;
    const g = ms[i];
    $("#pgo").textContent = "🎲 Pick again";
    $("#pres").innerHTML = `<div class="card" style="margin-top:12px"><div class="pick">${esc(g.name)}</div>
      <div class="btnrow"><button data-go="#/game/${g.id}">Rules</button><button class="pri" id="pplay">Play it</button></div></div>`;
    $("#pplay").onclick = () => startTable(g.id);
  };
};

// ---------- STATS ----------
routes.stats = () => {
  setHeader("Stats", { actions: `<button class="small" data-go="#/more">⚙︎</button>` });
  const P = S.plays; const n = P.reduce((a, p) => a + (p.qty || 1), 0);
  const mins = P.reduce((a, p) => a + (p.length || 0) * (p.qty || 1), 0);
  const per = {}; P.forEach(p => { const k = p.gameId; per[k] = per[k] || { n: 0, w: 0, g: 0, last: "" }; per[k].n += p.qty || 1; per[k].g++; if (iWon(p)) per[k].w++; if (p.date > per[k].last) per[k].last = p.date; });
  const years = {}; P.forEach(p => { const y = p.date.slice(0, 4); years[y] = (years[y] || 0) + (p.qty || 1); });
  const maxY = Math.max(1, ...Object.values(years));
  // head to head: competitive plays with me + exactly one named opponent per pair
  const h2h = {}; P.filter(p => !isCoop(p)).forEach(p => { const m = myEntry(p); if (!m) return;
    p.players.filter(x => x.name !== me() && isHuman(x.name)).forEach(o => { const k = o.name; h2h[k] = h2h[k] || { me: 0, them: 0, games: {} }; const gname = gameById(p.gameId)?.name || p.gameName;
      const gg = h2h[k].games[gname] = h2h[k].games[gname] || { me: 0, them: 0 };
      if (m.win && !o.win) { h2h[k].me++; gg.me++; } else if (o.win && !m.win) { h2h[k].them++; gg.them++; } }); });
  const coop = P.filter(isCoop); const solo = P.filter(p => !isCoop(p) && isSolo(p));
  const rows = Object.entries(per).map(([id, s]) => ({ id, name: gameById(id)?.name || P.find(p => String(p.gameId) === id)?.gameName, ...s })).sort((a, b) => b.n - a.n);
  const neverOwned = allGames().filter(g => g.status === "owned" && !per[g.id]);
  $("#view").innerHTML = `
    <div class="stats"><div class="stat"><b class="num">${n}</b><span class="small dim">plays</span></div><div class="stat"><b class="num">${rows.length}</b><span class="small dim">games</span></div>
      <div class="stat"><b class="num">${hIndex()}</b><span class="small dim">H-index</span></div><div class="stat"><b class="num">${Math.round(mins / 60)}</b><span class="small dim">hours*</span></div></div>
    <div class="stats"><div class="stat"><b class="num">${coop.filter(coopWon).length}–${coop.length - coop.filter(coopWon).length}</b><span class="small dim">co-op W–L</span></div>
      <div class="stat"><b class="num">${solo.filter(iWon).length}–${solo.length - solo.filter(iWon).length}</b><span class="small dim">solo W–L</span></div></div>
    <h2>Head to head</h2>
    ${Object.entries(h2h).filter(([, v]) => v.me + v.them > 0).sort((a, b) => (b[1].me + b[1].them) - (a[1].me + a[1].them)).map(([k, v]) => `
      <div class="card"><div class="row"><b class="grow gname">You vs <span class="pn" style="--pc:${pc(k)}">${esc(k)}</span></b><b class="num">${v.me} – ${v.them}</b></div>
      <table style="margin-top:6px">${Object.entries(v.games).filter(([, x]) => x.me + x.them).sort((a, b) => (b[1].me + b[1].them) - (a[1].me + a[1].them)).map(([gname, x]) =>
        `<tr><td>${esc(gname)}</td><td class="r num" style="color:${x.me > x.them ? "var(--acc2)" : x.me < x.them ? "var(--bad)" : "var(--dim)"}">${x.me}–${x.them}</td></tr>`).join("")}</table></div>`).join("") || `<div class="empty">No competitive plays yet.</div>`}
    <h2>By year</h2>
    <div class="card">${Object.keys(years).sort().reverse().map(y => `<div class="row small" style="margin:5px 0"><div style="width:42px" class="num">${y}</div><div class="grow"><div class="bar" style="width:${100 * years[y] / maxY}%"></div></div><div class="num" style="width:30px;text-align:right">${years[y]}</div></div>`).join("")}</div>
    <h2>By game</h2>
    <div class="card" style="padding:4px 10px"><table><tr><th>Game</th><th class="r">Plays</th><th class="r">Won</th><th class="r">Last</th></tr>
      ${rows.map(r => `<tr data-go="#/game/${r.id}"><td>${esc(r.name)}</td><td class="r num">${r.n}</td><td class="r num">${pct(r.w, r.g)}</td><td class="r small dim">${ago(r.last)}</td></tr>`).join("")}</table></div>
    ${neverOwned.length ? `<h2>Shelf of shame · ${neverOwned.length} never logged</h2><div class="card small">${neverOwned.map(g => `<a href="#/game/${g.id}" class="badge" style="text-decoration:none;margin:3px">${esc(g.name)}</a>`).join("")}</div>` : ""}
    <p class="tiny dim">* Only counts plays with a length logged. Win % includes co-op and solo results.</p>`;
};

// ---------- MORE / SETTINGS / BACKUP ----------
routes.more = () => {
  setHeader("Settings & backup", { back: true });
  $("#view").innerHTML = `
    <h2>Backup</h2>
    <div class="card">
      <div class="small dim">${S.plays.length} plays stored on this device. ${S.settings.lastBackup ? "Last backup " + fmtDate(S.settings.lastBackup) + "." : "Never backed up."}</div>
      <div class="btnrow" style="margin-top:10px"><button class="pri" id="mexp">Export backup</button><button id="mimp">Import…</button></div>
      <input type="file" id="mfile" accept="application/json,.json" hidden>
      <div class="tiny dim" style="margin-top:8px">Import merges: plays with the same id are updated, new ones added. Nothing is deleted.</div>
    </div>
    <h2>Players</h2>
    <div class="card">
      <label style="margin-top:0">That's me</label><select id="mme">${S.players.map(n => `<option ${n === me() ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <label>Regular players (shown as quick chips)</label>
      <div class="chips">${S.players.map((n, i) => `<span class="chip"><a data-pcol="${esc(n)}" class="swatch" style="--pc:${pc(n)}"></a>${esc(n)} <a data-rmp="${i}" style="color:var(--dim);margin-left:4px">✕</a></span>`).join("")}</div>
      <div class="tiny dim" style="margin-top:6px">Tap a colour dot to change that player's colour.</div>
      <div class="row" style="margin-top:8px"><input id="mnewp" placeholder="Add a player"><button class="small" id="maddp">Add</button></div>
    </div>
    <h2>Games</h2>
    <div class="card">
      <div class="small dim">Add a game that isn't in your BGG collection yet.</div>
      <div class="row" style="margin-top:8px"><input id="mng" placeholder="Game name"><input id="mnp" placeholder="2–4" style="width:70px"><button class="small" id="maddg">Add</button></div>
    </div>
    <h2>Danger zone</h2>
    <div class="card"><button class="danger" id="mwipe" style="width:100%">Erase all data on this device</button></div>
    <p class="tiny dim" style="text-align:center">Tabletop · data never leaves your phone unless you export it.</p>`;
  $("#mexp").onclick = exportData;
  $("#mimp").onclick = () => $("#mfile").click();
  $("#mfile").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { importData(JSON.parse(await f.text())); } catch (err) { alert("Couldn't read that file: " + err.message); } };
  $("#mme").onchange = e => { S.settings.me = e.target.value; save(false); toast("Updated"); };
  $$("[data-rmp]").forEach(a => a.onclick = () => { const n = S.players[+a.dataset.rmp]; if (n === me()) return toast("Can't remove yourself"); S.players.splice(+a.dataset.rmp, 1); save(false); routes.more(); });
  $$("[data-pcol]").forEach(a => a.onclick = () => { const n = a.dataset.pcol; const i = PALETTE.indexOf(pc(n)); S.playerColors[n] = PALETTE[(i + 1) % PALETTE.length]; save(false); routes.more(); });
  $("#maddp").onclick = () => { const n = $("#mnewp").value.trim(); if (n && !S.players.includes(n)) { S.players.push(n); save(false); routes.more(); } };
  $("#maddg").onclick = () => { const n = $("#mng").value.trim(); if (!n) return; const [a, b] = ($("#mnp").value || "1-4").split(/[–-]/).map(x => parseInt(x));
    S.customGames.push({ id: "c-" + Date.now().toString(36), name: n, minP: a || 1, maxP: b || a || 4, minT: 30, maxT: 30, weight: 0, status: "owned", custom: true }); save(); mergeGames(); toast("Added " + n); };
  $("#mwipe").onclick = () => { if (prompt('Type ERASE to delete every play, note and setting on this device.') !== "ERASE") return; localStorage.removeItem(KEY); S = blank(); save(false); toast("Erased"); go("#/games"); };
};
function exportData() {
  const data = { app: "tabletop", version: 1, exportedAt: new Date().toISOString(), plays: S.plays, players: S.players, houseRules: S.houseRules, playerColors: S.playerColors, customGames: S.customGames, settings: { me: S.settings.me } };
  const name = `tabletop-backup-${today()}.json`; const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  const done = () => { S.settings.lastBackup = today(); S.settings.dirty = false; save(false); toast("Backup ready"); if (current === "more") routes.more(); };
  const file = new File([blob], name, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: name }).then(done).catch(() => {});
  else { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); done(); }
}
function importData(d) {
  if (!d || !Array.isArray(d.plays)) throw new Error("not a Tabletop backup");
  let added = 0, updated = 0;
  d.plays.forEach(p => { const i = S.plays.findIndex(x => x.id === p.id); if (i >= 0) { S.plays[i] = p; updated++; } else { S.plays.push(p); added++; } });
  (d.players || []).forEach(n => { if (!S.players.includes(n)) S.players.push(n); });
  Object.assign(S.houseRules, d.houseRules || {}); S.playerColors = Object.assign({}, d.playerColors || {}, S.playerColors);
  (d.customGames || []).forEach(g => { if (!S.customGames.some(x => x.id === g.id)) S.customGames.push(g); });
  if (d.settings && d.settings.me && S.players.includes(d.settings.me)) S.settings.me = d.settings.me;
  save(); mergeGames(); toast(`Imported: ${added} new, ${updated} updated`); go("#/plays");
}

// ---------- global clicks + boot ----------
document.addEventListener("click", e => { const t = e.target.closest("[data-go]"); if (t) { e.preventDefault(); go(t.dataset.go); } });
let BASE = [];
function mergeGames() {
  GAMES = BASE.concat(S.customGames || []);
  // plays for games no longer in the collection still show, as "played" entries
  S.plays.forEach(p => { if (!gameById(p.gameId)) GAMES.push({ id: p.gameId, name: p.gameName, minP: 1, maxP: 4, minT: 0, maxT: 0, weight: 0, status: "played" }); });
}
fetch("games.json").then(r => r.json()).then(g => { BASE = g; mergeGames(); render(); })
  .catch(() => { $("#view").innerHTML = `<div class="empty">Couldn't load games.json</div>`; });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
