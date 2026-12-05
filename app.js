/*
 * PianoLED — appli téléphone.
 * Bluetooth (Web Bluetooth) vers l'ESP32 + micro : on passe à la note suivante quand on l'entend.
 */
"use strict";

const UART = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UART_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const UART_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const HINT = 0xa0, HINT_CLEAR = 0xa1, NOTE_ON = 0x90, NOTE_OFF = 0x80, PING = 0xff;
const LEFT = 1, RIGHT = 2;
const CHORD_WINDOW = 0.06;
const NOTE_FR = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
const BLACK = new Set([1, 3, 6, 8, 10]);
const HAND_NAME = { R: "Main droite", L: "Main gauche", RL: "Deux mains" };
const $ = (id) => document.getElementById(id);
const noteName = (n) => NOTE_FR[n % 12];
const octave = (n) => Math.floor(n / 12) - 1;

// ======================================================= Bluetooth
const ble = {
  device: null, rx: null, queue: [], busy: false,

  get connected() { return !!(this.rx && this.device && this.device.gatt.connected); },

  async connect() {
    if (!navigator.bluetooth) { toast(btMissingText()); return; }
    try {
      this.device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "PianoLED" }], optionalServices: [UART],
      });
      this.device.addEventListener("gattserverdisconnected", () => { this.rx = null; updateBt(); toast("LEDs déconnectées"); });
      await this.open();
    } catch (e) {
      if (e.name !== "NotFoundError") toast("Connexion impossible : " + e.message);
    }
    updateBt();
  },

  async open() {
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(UART);
    this.rx = await svc.getCharacteristic(UART_RX);
    try {
      const tx = await svc.getCharacteristic(UART_TX);
      await tx.startNotifications();
      tx.addEventListener("characteristicvaluechanged", (e) => {
        const txt = new TextDecoder().decode(e.target.value).trim();
        if (txt.startsWith("PIANOLED")) toast("Connecté au ruban : " + txt.replace("PIANOLED ", ""));
      });
    } catch (e) { /* pas grave : la réponse au ping est seulement informative */ }
    sentHints = {};
    this.send([[PING, 0, 0]]);
    if (play.active) updateHints();
  },

  disconnect() {
    if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
    this.rx = null;
    updateBt();
  },

  send(packets) {
    if (!this.rx) return;
    for (const [c, a, b] of packets) this.queue.push(c, a & 0x7f, b & 0x7f);
    this.flush();
  },

  async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && this.rx) {
        const chunk = new Uint8Array(this.queue.splice(0, 18));   // 6 paquets par écriture (MTU minimal)
        if (this.rx.writeValueWithoutResponse) await this.rx.writeValueWithoutResponse(chunk);
        else await this.rx.writeValue(chunk);
      }
    } catch (e) {
      this.queue = [];
    }
    this.busy = false;
  },
};

function btMissingText() {
  if (!window.isSecureContext) return "Ouvre cette page en https:// (le Bluetooth et le micro l'exigent).";
  return "Ce navigateur ne gère pas le Bluetooth web. Android : utilise Chrome. iPhone : utilise l'appli gratuite « Bluefy ».";
}

function updateBt() {
  const on = ble.connected;
  $("btBtn").classList.toggle("on", on);
  $("btLabel").textContent = on ? "LEDs connectées" : "Connecter";
  $("btMini").classList.toggle("on", on);
  $("btMini").querySelector(".dot").style.background = on ? "var(--green)" : "";
}

// ======================================================= Accueil
function renderHome() {
  const groups = {};
  for (const s of SONGS) (groups[s.group] = groups[s.group] || []).push(s);
  const box = $("lists");
  box.innerHTML = "";
  for (const [name, songs] of Object.entries(groups)) {
    const h = document.createElement("h2");
    h.textContent = name;
    box.appendChild(h);
    const list = document.createElement("div");
    list.className = "list";
    for (const s of songs) list.appendChild(songButton(s, name === "Exercices"));
    box.appendChild(list);
  }
  if (!navigator.bluetooth || !window.isSecureContext) {
    $("noBt").innerHTML = "<b>Bluetooth indisponible ici.</b> " + btMissingText() +
      " Le micro fonctionne quand même : tu peux t'entraîner sans les LEDs.";
    $("noBt").classList.remove("hidden");
  }
}

function songButton(s, ex) {
  const b = document.createElement("button");
  b.className = "song" + (ex ? " ex" : "");
  const lvl = s.level ? `<span class="lvl">${[1, 2, 3].map((i) => `<i class="${i <= s.level ? "on" : ""}"></i>`).join("")}</span>` : "";
  b.innerHTML = `<span class="ico">${ex ? "♬" : "♪"}</span><span><b></b><small></small></span>${lvl}`;
  b.querySelector("b").textContent = s.title;
  b.querySelector("small").textContent = s.composer;
  b.onclick = () => openSheet(s);
  return b;
}

// ======================================================= Choix de la main
let chosen = null, chosenHands = "R", octaveOk = true;

function handsOf(song) {
  const h = new Set(song.notes.map((n) => n[3]));
  return h.size > 1 ? "RL" : h.has(RIGHT) ? "R" : "L";
}

function openSheet(song) {
  chosen = song;
  const avail = handsOf(song);
  chosenHands = avail === "RL" ? "R" : avail;
  $("sTitle").textContent = song.title;
  $("sInfo").textContent = song.info || song.composer;
  for (const b of $("handSeg").children) {
    const h = b.dataset.h;
    b.disabled = avail !== "RL" && h !== avail;
    b.style.opacity = b.disabled ? 0.35 : 1;
  }
  paintSeg();
  $("sheetBg").classList.remove("hidden");
}

function paintSeg() {
  for (const b of $("handSeg").children) b.classList.toggle("on", b.dataset.h === chosenHands);
}

$("handSeg").onclick = (e) => {
  const b = e.target.closest("button");
  if (b && !b.disabled) { chosenHands = b.dataset.h; paintSeg(); }
};
$("octSw").onclick = () => { octaveOk = !octaveOk; $("octSw").classList.toggle("on", octaveOk); };
$("cancelBtn").onclick = () => $("sheetBg").classList.add("hidden");
$("sheetBg").onclick = (e) => { if (e.target === $("sheetBg")) $("sheetBg").classList.add("hidden"); };
$("startBtn").onclick = () => { $("sheetBg").classList.add("hidden"); startSong(chosen, chosenHands); };
$("btBtn").onclick = () => (ble.connected ? ble.disconnect() : ble.connect());
$("btMini").onclick = () => (ble.connected ? null : ble.connect());

$("midiFile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const notes = Midi.parseMidi(await f.arrayBuffer());
    const song = { key: "file", title: f.name.replace(/\.midi?$/i, ""), composer: "Ton fichier", level: 0, info: `${notes.length} notes`, notes };
    openSheet(song);
  } catch (err) {
    toast("Fichier illisible : " + err.message);
  }
};

// ======================================================= Lecteur
const play = {
  active: false, song: null, hands: "R", groups: [], idx: 0,
  onsetSince: false, wrong: 0, wrongLatched: false, t0: 0, muteUntil: 0, keys: {}, lo: 48, hi: 72,
};
let sentHints = {};

function buildGroups(notes, hands) {
  const want = hands === "RL" ? [LEFT, RIGHT] : [hands === "R" ? RIGHT : LEFT];
  const groups = [];
  for (const [start, , note, hand] of notes) {
    if (!want.includes(hand)) continue;
    const g = groups[groups.length - 1];
    if (g && start - g.t <= CHORD_WINDOW) {
      if (!g.notes.some((x) => x.note === note)) g.notes.push({ note, hand });
    } else {
      groups.push({ t: start, notes: [{ note, hand }] });
    }
  }
  return groups;
}

async function startSong(song, hands) {
  play.song = song;
  play.hands = hands;
  play.groups = buildGroups(song.notes, hands);
  if (!play.groups.length) { toast("Aucune note pour cette main"); return; }
  const all = play.groups.flatMap((g) => g.notes.map((n) => n.note));
  play.lo = Math.min(...all);
  play.hi = Math.max(...all);
  $("home").classList.add("hidden");
  $("play").classList.remove("hidden");
  $("pTitle").textContent = song.title;
  buildKeyboard();
  restart();
  play.active = true;
  try {
    await startMic();
  } catch (e) {
    toast("Micro refusé : autorise le micro pour que l'appli entende ton piano.");
  }
  requestWakeLock();
}

function restart() {
  play.idx = 0;
  play.wrong = 0;
  play.t0 = performance.now();
  play.onsetSince = false;
  $("doneBox").classList.add("hidden");
  $("stage").classList.remove("hidden");
  $("controls").classList.remove("hidden");
  showTarget();
}

function leave() {
  play.active = false;
  ble.send([[HINT_CLEAR, 0, 0]]);
  sentHints = {};
  stopMic();
  releaseWakeLock();
  $("play").classList.add("hidden");
  $("home").classList.remove("hidden");
}

function advance(heardNote) {
  const g = play.groups[play.idx];
  ble.send([[NOTE_ON, heardNote, 100]]);                       // la touche flashe en blanc
  setTimeout(() => ble.send([[NOTE_OFF, heardNote, 0]]), 250);
  $("target").classList.add("hit");
  setTimeout(() => $("target").classList.remove("hit"), 160);
  play.prevPcs = new Set(g.notes.map((n) => n.note % 12));
  play.idx++;
  play.onsetSince = false;
  play.wrongLatched = false;
  if (play.idx >= play.groups.length) finish();
  else showTarget();
}

function finish() {
  const total = play.groups.length;
  const acc = total / (total + play.wrong);
  const stars = acc >= 0.95 ? 3 : acc >= 0.8 ? 2 : acc >= 0.6 ? 1 : 0;
  const secs = Math.round((performance.now() - play.t0) / 1000);
  $("dStars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  $("dTitle").textContent = ["Continue comme ça !", "Réussi !", "Très bien !", "Parfait !"][stars];
  $("dSub").textContent = `${total} notes en ${Math.floor(secs / 60)} min ${secs % 60} s · ${play.wrong} fausse${play.wrong > 1 ? "s" : ""} note${play.wrong > 1 ? "s" : ""}`;
  $("stage").classList.add("hidden");
  $("controls").classList.add("hidden");
  $("doneBox").classList.remove("hidden");
  ble.send([[HINT_CLEAR, 0, 0]]);
  sentHints = {};
  paintKeys({});
}

function showTarget() {
  const g = play.groups[play.idx];
  const notes = g.notes.slice().sort((a, b) => a.note - b.note);
  $("tName").textContent = notes.map((n) => noteName(n.note)).join(" + ");
  $("tName").style.fontSize = notes.length > 1 ? "clamp(34px, 11vw, 56px)" : "";
  $("tOct").textContent = notes.length === 1 ? `octave ${octave(notes[0].note)}` : `accord · ${notes.length} notes`;
  const hand = notes[0].hand;
  $("tHand").textContent = (hand === RIGHT ? "MAIN DROITE" : "MAIN GAUCHE");
  $("tHand").style.color = hand === RIGHT ? "var(--right)" : "var(--left)";
  $("pSub").textContent = `${HAND_NAME[play.hands]} · note ${play.idx + 1} / ${play.groups.length}`;
  $("pBar").style.width = `${(100 * play.idx) / play.groups.length}%`;

  const next = $("next");
  next.innerHTML = "";
  for (let k = 1; k <= 5 && play.idx + k < play.groups.length; k++) {
    const c = document.createElement("span");
    c.className = "chip" + (k === 1 ? " o" : k === 2 ? " r" : "");
    c.textContent = play.groups[play.idx + k].notes.map((n) => noteName(n.note)).join("+");
    next.appendChild(c);
  }
  updateHints();
}

// LEDs : vert = à jouer maintenant, orange = la suivante, rouge = celle d'après
function currentPhases() {
  const out = {};
  [3, 2, 1].forEach((phase, k) => {
    const g = play.groups[play.idx + k];
    if (!g) return;
    for (const n of g.notes) if (!out[n.note] || out[n.note].phase < phase) out[n.note] = { phase, hand: n.hand };
  });
  return out;
}

function updateHints() {
  const ph = currentPhases();
  const want = {};
  for (const [note, v] of Object.entries(ph)) want[note] = v.hand | (v.phase << 2);
  const packets = [];
  for (const note of new Set([...Object.keys(sentHints), ...Object.keys(want)])) {
    if ((sentHints[note] || 0) !== (want[note] || 0)) packets.push([HINT, +note, want[note] || 0]);
  }
  ble.send(packets);
  sentHints = want;
  paintKeys(ph);
}

// ---- petit clavier à l'écran
function buildKeyboard() {
  let lo = play.lo - 2, hi = play.hi + 2;
  while (BLACK.has(lo % 12)) lo--;
  while (BLACK.has(hi % 12)) hi++;
  while (hi - lo < 24) { lo = Math.max(21, lo - 6); hi += 6; while (BLACK.has(lo % 12)) lo--; while (BLACK.has(hi % 12)) hi++; }
  const whites = [];
  for (let n = lo; n <= hi; n++) if (!BLACK.has(n % 12)) whites.push(n);
  const kb = $("kb");
  kb.innerHTML = "";
  play.keys = {};
  const w = 100 / whites.length;
  whites.forEach((n, i) => {
    const d = document.createElement("div");
    d.className = "w";
    d.style.left = `${i * w}%`;
    d.style.width = `${w}%`;
    kb.appendChild(d);
    play.keys[n] = d;
    if (BLACK.has((n + 1) % 12) && n + 1 <= hi) {
      const b = document.createElement("div");
      b.className = "b";
      b.style.left = `${(i + 1) * w - w * 0.3}%`;
      b.style.width = `${w * 0.6}%`;
      kb.appendChild(b);
      play.keys[n + 1] = b;
    }
  });
}

function paintKeys(ph) {
  for (const [n, el] of Object.entries(play.keys)) {
    el.classList.remove("p1", "p2", "p3");
    if (ph[n]) el.classList.add("p" + ph[n].phase);
  }
}

// ======================================================= Micro
const mic = { ctx: null, stream: null, analyser: null, buf: null, tracker: null, raf: 0 };

async function startMic() {
  if (!mic.ctx) mic.ctx = new (window.AudioContext || window.webkitAudioContext)();
  await mic.ctx.resume();
  if (!mic.stream) {
    mic.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  }
  const src = mic.ctx.createMediaStreamSource(mic.stream);
  mic.analyser = mic.ctx.createAnalyser();
  mic.analyser.fftSize = 4096;
  src.connect(mic.analyser);
  mic.buf = new Float32Array(mic.analyser.fftSize);
  const f = (n) => 440 * Math.pow(2, (n - 69) / 12);
  mic.tracker = new Pitch.Tracker(mic.ctx.sampleRate, {
    minFreq: Math.max(55, f(Math.min(play.lo, 48)) * 0.9), maxFreq: Math.min(4200, f(play.hi) * 2.1),
  });
  cancelAnimationFrame(mic.raf);
  mic.raf = requestAnimationFrame(listen);
}

function stopMic() {
  cancelAnimationFrame(mic.raf);
  if (mic.stream) mic.stream.getTracks().forEach((t) => t.stop());
  mic.stream = null;
}

function listen() {
  mic.raf = requestAnimationFrame(listen);
  if (!play.active || !mic.analyser) return;
  mic.analyser.getFloatTimeDomainData(mic.buf);
  const r = mic.tracker.process(mic.buf);
  $("meter").style.width = `${Math.min(100, r.rms * 900)}%`;
  for (const el of Object.values(play.keys)) el.classList.remove("heard");
  if (r.note !== null && r.stable) {
    $("heard").textContent = `${noteName(r.note)}${octave(r.note)}`;
    if (play.keys[r.note]) play.keys[r.note].classList.add("heard");
  } else if (r.note === null) {
    $("heard").textContent = "—";
  }
  if (performance.now() < play.muteUntil || play.idx >= play.groups.length) return;
  if (r.onset) { play.onsetSince = true; play.wrongLatched = false; }
  if (r.note === null || !r.stable) return;

  const g = play.groups[play.idx];
  const ok = g.notes.some((n) => n.note === r.note || (octaveOk && n.note % 12 === r.note % 12));
  // note répétée (Do puis Do) : il faut une nouvelle attaque, sinon le son qui résonne encore suffirait
  const repeated = play.prevPcs && g.notes.some((n) => play.prevPcs.has(n.note % 12));
  if (ok && (play.onsetSince || !repeated)) {
    advance(r.note);
  } else if (!ok && play.onsetSince && !play.wrongLatched && !(play.prevPcs && play.prevPcs.has(r.note % 12))) {
    play.wrong++;
    play.wrongLatched = true;
    $("target").classList.add("miss");
    setTimeout(() => $("target").classList.remove("miss"), 350);
  }
}

// ---- écouter la note (le micro est coupé pendant ce temps)
function listenTarget() {
  const g = play.groups[play.idx];
  if (!g || !mic.ctx) return;
  const t = mic.ctx.currentTime;
  for (const n of g.notes) {
    const o = mic.ctx.createOscillator(), v = mic.ctx.createGain();
    o.type = "triangle";
    o.frequency.value = 440 * Math.pow(2, (n.note - 69) / 12);
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(0.25 / g.notes.length, t + 0.02);
    v.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(v).connect(mic.ctx.destination);
    o.start(t);
    o.stop(t + 0.95);
  }
  play.muteUntil = performance.now() + 1300;
}

$("backBtn").onclick = leave;
$("doneBack").onclick = leave;
$("againBtn").onclick = () => restart();
$("prevBtn").onclick = () => { if (play.idx > 0) { play.idx--; play.prevPcs = null; showTarget(); } };
$("skipBtn").onclick = () => { if (play.idx < play.groups.length - 1) { play.idx++; play.prevPcs = null; showTarget(); } else finish(); };
$("listenBtn").onclick = listenTarget;

// ======================================================= Divers
let wakeLock = null;
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { /* facultatif */ }
}
function releaseWakeLock() { if (wakeLock) wakeLock.release().catch(() => {}); wakeLock = null; }
document.addEventListener("visibilitychange", () => { if (play.active && document.visibilityState === "visible") requestWakeLock(); });

let toastTimer = 0;
function toast(msg) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

renderHome();
updateBt();
