/*
 * PianoLED Studio (web) — socle : outils, thème, progression, son, LEDs (Bluetooth / USB), entrées
 * (piano MIDI, micro, clavier de l'ordinateur, touches à l'écran) et navigation.
 */
"use strict";

// ================================================================ outils
const LEFT = 1, RIGHT = 2;
const HINT = 0xa0, HINT_CLEAR = 0xa1, NOTE_ON = 0x90, NOTE_OFF = 0x80, PING = 0xff;
const NOTE_FR = ["Do", "Do", "Ré", "Ré", "Mi", "Fa", "Fa", "Sol", "Sol", "La", "La", "Si"];
const BLACK = new Set([1, 3, 6, 8, 10]);
const HAND_LABEL = { R: "Main droite", L: "Main gauche", RL: "Deux mains" };
const MODE_LABEL = { wait: "Attente", rhythm: "En rythme", listen: "Écoute" };
const $ = (sel, root = document) => root.querySelector(sel);
const nameFr = (n) => NOTE_FR[n % 12] + (BLACK.has(n % 12) ? "#" : "");
const octave = (n) => Math.floor(n / 12) - 1;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const starsFor = (acc) => (acc >= 0.95 ? 3 : acc >= 0.8 ? 2 : acc >= 0.6 ? 1 : 0);

function stepsFor(hands, slow = 0.7) {
  if (hands === "RL") {
    return [{ hands: "R", tempo: slow, mode: "wait", label: "Main droite" },
            { hands: "L", tempo: slow, mode: "wait", label: "Main gauche" },
            { hands: "RL", tempo: slow, mode: "wait", label: "Deux mains" },
            { hands: "RL", tempo: 1.0, mode: "rhythm", label: "En rythme" }];
  }
  return [{ hands, tempo: 0.8, mode: "wait", label: "Apprendre les notes" },
          { hands, tempo: 1.0, mode: "rhythm", label: "En rythme" }];
}

function songHands(song) {
  const h = new Set(song.notes.map((n) => n[3]));
  return h.size > 1 ? "RL" : h.has(RIGHT) ? "R" : "L";
}
const songDuration = (song) => song.notes.reduce((m, n) => Math.max(m, n[0] + n[1]), 0);

let toastTimer = 0;
function toast(msg, ms = 3500) {
  let el = $(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), ms);
}

// ================================================================ progression (localStorage)
const DEFAULT_SETTINGS = {
  goal_min: 10, red_s: 1.5, orange_s: 0.75, led_help_quiz: true, view_staff: true,
  theme: "auto", input: "auto", sound: true, accomp: true, octave_ok: true, mic_gain: 1, piano_voice: true,
};
const Progress = {
  key: "pianoled.progress.v1",
  data: null,
  load() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(this.key) || "{}"); } catch (e) { /* données abîmées */ }
    this.data = { steps: {}, ex: {}, xp: 0, xpDays: {}, errors: {}, songs: {}, quiz: {}, days: {}, files: {}, ...saved };
    this.data.settings = { ...DEFAULT_SETTINGS, ...(saved.settings || {}) };
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (e) { toast("Sauvegarde impossible (mémoire pleine ?)"); } },
  get settings() { return this.data.settings; },
  set(k, v) { this.data.settings[k] = v; this.save(); },
  // une leçon = une suite d'exercices ; étoiles par exercice (clé = id de l'exercice)
  stepStars(lesson, i) { return this.data.ex[lesson.exercises[i].id] || 0; },
  recordStep(lesson, i, s) {          // renvoie les XP gagnés
    const ex = lesson.exercises[i], before = this.data.ex[ex.id] || 0;
    this.data.ex[ex.id] = Math.max(s, before);
    let xp = 0;
    if (s) { xp = Math.round((ex.xpReward * s) / 3 * (before === 3 ? 0.5 : 1)); this.addXp(xp); }
    this.save();
    return xp;
  },
  lessonDone(lesson) { return lesson.exercises.every((_, i) => this.stepStars(lesson, i) > 0); },
  lessonStars(lesson) { return this.lessonDone(lesson) ? Math.min(...lesson.exercises.map((_, i) => this.stepStars(lesson, i))) : 0; },
  nextStep(lesson) { const i = lesson.exercises.findIndex((_, k) => !this.stepStars(lesson, k)); return i < 0 ? lesson.exercises.length - 1 : i; },
  migrate() {                          // ancien parcours (clés « u1l1:0 ») -> nouveau programme
    const old = this.data.steps || {};
    if (this.data.migrated || !Object.keys(old).length) return;
    for (const l of ALL_LESSONS) {
      if (!l.legacy) continue;
      const plays = l.exercises.filter((e) => e.legacyStep !== undefined && e.legacyStep !== null);
      const stars = plays.map((e) => old[`${l.legacy}:${e.legacyStep}`] || 0);
      plays.forEach((e, k) => { if (stars[k]) this.data.ex[e.id] = Math.max(stars[k], this.data.ex[e.id] || 0); });
      if (stars.length && stars.every(Boolean)) for (const e of l.exercises) if (!this.data.ex[e.id]) this.data.ex[e.id] = Math.min(...stars);
    }
    this.data.migrated = true;
    this.save();
  },
  addXp(xp) { const t = this.today(); this.data.xp = (this.data.xp || 0) + xp; this.data.xpDays[t] = (this.data.xpDays[t] || 0) + xp; },
  get xp() { return this.data.xp || 0; },
  xpToday() { return this.data.xpDays[this.today()] || 0; },
  noteError(note, delta = 1) {         // notes ratées (+1) / réussies (-1) : sert aux révisions
    const v = Math.max(0, (this.data.errors[note] || 0) + delta);
    if (v) this.data.errors[note] = v; else delete this.data.errors[note];
  },
  weakNotes(count = 8) { return Object.entries(this.data.errors).sort((a, b) => b[1] - a[1]).slice(0, count).map(([k]) => +k); },
  unlocked(index) { return index === 0 || this.lessonDone(ALL_LESSONS[index - 1]); },
  songStars(k) { return this.data.songs[k] || 0; },
  recordSong(k, s) { this.data.songs[k] = Math.max(s, this.data.songs[k] || 0); this.save(); },
  quizStars(k) { return this.data.quiz[k] || 0; },
  recordQuiz(k, s) { this.data.quiz[k] = Math.max(s, this.data.quiz[k] || 0); this.save(); },
  today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; },
  dayKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; },
  addTime(sec) { const t = this.today(); this.data.days[t] = (this.data.days[t] || 0) + sec; },
  todayMinutes() { return (this.data.days[this.today()] || 0) / 60; },
  streak() {
    const d = new Date();
    if ((this.data.days[this.dayKey(d)] || 0) < 60) d.setDate(d.getDate() - 1);
    let n = 0;
    while ((this.data.days[this.dayKey(d)] || 0) >= 60) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },
  week() {
    const out = [];
    for (let k = 6; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); out.push([d, (this.data.days[this.dayKey(d)] || 0) / 60]); }
    return out;
  },
  totalStars() {
    return ALL_LESSONS.reduce((s, l) => s + this.lessonStars(l), 0) +
      Object.values(this.data.songs).reduce((a, b) => a + b, 0) + Object.values(this.data.quiz).reduce((a, b) => a + b, 0);
  },
};
setInterval(() => Progress.save(), 30000);

// ================================================================ contenu
// programme généré par tools/build_curriculum.py : chapitres -> unités -> leçons -> exercices
const TYPE_LABEL = { note_reading: "Lecture de notes", interval_recognition: "Intervalles", chord_recognition: "Accords", rhythm: "Rythme", play: "Jouer" };
const SONGS = {};
for (const s of [...DATA.library, ...DATA.practice]) SONGS[s.key] = s;
const LIBRARY = DATA.library.map((s) => s.key), PRACTICE = DATA.practice.map((s) => s.key);
const CHAPTERS = DATA.chapters;
for (const ex of Object.values(DATA.exercises)) {
  if (ex.type !== "play") continue;
  Object.assign(ex, { hands: ex.hand, mode: ex.validation.mode, song: { key: ex.id, title: ex.title || ex.label, composer: "Exercice", notes: ex.notes } });
}
const ALL_LESSONS = [];
for (const c of CHAPTERS) for (const u of c.units) {
  Object.assign(u, { key: u.id, color: c.color, chapter: c });
  for (const l of u.lessons) {
    l.exercises = l.exercises.map((id) => (typeof id === "string" ? DATA.exercises[id] : id));
    Object.assign(l, { key: l.id, unit: u, steps: l.exercises });
    ALL_LESSONS.push(l);
  }
}
const UNITS = CHAPTERS.flatMap((c) => c.units);
function exTypeLabel(ex) { return ex.type === "play" ? MODE_LABEL[ex.mode] === "Attente" ? "Jouer" : MODE_LABEL[ex.mode] : TYPE_LABEL[ex.type]; }
function fileSongs() {
  return Object.values(Progress.data.files || {}).sort((a, b) => a.title.localeCompare(b.title));
}
function songByKey(k) { return SONGS[k] || (Progress.data.files || {})[k]; }
function currentLesson() { return ALL_LESSONS.find((l) => !Progress.lessonDone(l)) || ALL_LESSONS[ALL_LESSONS.length - 1]; }
function nextLesson(l) { const i = ALL_LESSONS.indexOf(l); return ALL_LESSONS[i + 1] || null; }

// ================================================================ thème
function applyTheme() {
  const t = Progress.settings.theme;
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0F172A" : "#FFFFFF";
  window.dispatchEvent(new Event("themechange"));
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

// ================================================================ son (synthé de piano simple)
const Sound = {
  ctx: null, master: null, voices: {}, recent: {},
  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  },
  on(note, vel = 90) {
    if (!Progress.settings.sound) return;
    const ctx = this.ensure();
    this.off(note, 0.03);
    const t = ctx.currentTime, f = 440 * Math.pow(2, (note - 69) / 12);
    const g = ctx.createGain();
    const peak = 0.12 + (vel / 127) * 0.22;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(peak * 0.35, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 3.5);
    const filt = ctx.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.setValueAtTime(Math.min(12000, f * 9), t);
    filt.frequency.exponentialRampToValueAtTime(Math.min(8000, f * 3), t + 0.6);
    const oscs = [["triangle", 1, 1], ["sine", 2, 0.35], ["sine", 3, 0.12]].map(([type, h, a]) => {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = type; o.frequency.value = f * h; og.gain.value = a;
      o.connect(og).connect(filt); o.start(t); o.stop(t + 3.6);
      return o;
    });
    filt.connect(g).connect(this.master);
    this.voices[note] = { g, oscs };
    this.recent[note % 12] = performance.now();
  },
  off(note, rel = 0.25) {
    const v = this.voices[note];
    if (!v || !this.ctx) return;
    const t = this.ctx.currentTime;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(v.g.gain.value, t);
    v.g.gain.exponentialRampToValueAtTime(0.0008, t + rel);
    v.oscs.forEach((o) => { try { o.stop(t + rel + 0.05); } catch (e) { /* déjà arrêté */ } });
    delete this.voices[note];
  },
  allOff() { Object.keys(this.voices).forEach((n) => this.off(+n, 0.1)); },
  // le micro ne doit pas prendre pour une note jouée ce que le haut-parleur vient de jouer
  playedRecently(note, ms = 900) { return performance.now() - (this.recent[note % 12] || 0) < ms; },
};

// ================================================================ ruban LED (Bluetooth ou USB)
const UART = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UART_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const UART_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const Leds = {
  kind: null, device: null, rx: null, port: null, writer: null, queue: [], busy: false, info: "",
  get connected() { return this.kind === "ble" ? !!(this.rx && this.device && this.device.gatt.connected) : this.kind === "usb" && !!this.writer; },
  get label() { return this.connected ? (this.kind === "ble" ? "Bluetooth" : "USB") + (this.info ? ` · ${this.info}` : "") : "Non connecté"; },
  bleAvailable: () => !!navigator.bluetooth,
  usbAvailable: () => !!navigator.serial,

  async connectBle() {
    if (!navigator.bluetooth) { toast(window.isSecureContext ? "Bluetooth web indisponible : Chrome (Android/PC) ou Bluefy (iPhone)." : "Ouvre la page en https://"); return; }
    try {
      const device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "PianoLED" }], optionalServices: [UART] });
      await this.disconnect();
      this.device = device;
      device.addEventListener("gattserverdisconnected", () => { if (this.device === device) { this.rx = null; this.kind = null; changed(); toast("LEDs déconnectées"); } });
      const server = await device.gatt.connect();
      const svc = await server.getPrimaryService(UART);
      this.rx = await svc.getCharacteristic(UART_RX);
      this.kind = "ble";
      try {
        const tx = await svc.getCharacteristic(UART_TX);
        await tx.startNotifications();
        tx.addEventListener("characteristicvaluechanged", (e) => this.onReply(new TextDecoder().decode(e.target.value)));
      } catch (e) { /* facultatif */ }
      this.afterConnect();
    } catch (e) {
      if (e.name !== "NotFoundError") toast("Connexion Bluetooth impossible : " + e.message);
    }
    changed();
  },

  async autoUsb() {                 // port déjà autorisé lors d'une visite précédente : connexion sans question
    if (!navigator.serial || this.connected) return;
    try {
      const ports = await navigator.serial.getPorts();
      if (ports.length) await this.connectUsb(ports[0], true);
    } catch (e) { /* rien */ }
  },

  async connectUsb(known = null, quiet = false) {
    if (!navigator.serial) { toast("USB indisponible dans ce navigateur (Chrome ou Edge sur ordinateur)."); return; }
    try {
      const port = known || await navigator.serial.requestPort();
      await this.disconnect();
      await port.open({ baudRate: 921600 });
      this.port = port;
      this.writer = port.writable.getWriter();
      this.kind = "usb";
      this.readLoop(port);
      await new Promise((r) => setTimeout(r, 1500));     // l'ESP32 redémarre à l'ouverture du port
      this.afterConnect();
    } catch (e) {
      if (e.name !== "NotFoundError" && !quiet) toast("Connexion USB impossible : " + e.message + " (port déjà utilisé par l'appli PC ? Ferme-la.)");
      if (quiet) { this.kind = null; this.writer = null; this.port = null; }
    }
    changed();
  },

  async readLoop(port) {
    let buf = "";
    try {
      const reader = port.readable.getReader();
      this.reader = reader;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += new TextDecoder().decode(value);
        if (buf.includes("\n")) { this.onReply(buf); buf = ""; }
      }
    } catch (e) { /* port fermé */ }
  },

  onReply(txt) {
    const m = txt.match(/PIANOLED v(\d+) leds=(\d+)/);
    if (m) { this.info = `v${m[1]}, ${m[2]} LEDs`; changed(); }
  },

  afterConnect() {
    this.queue = [];
    this.send([[PING, 0, 0], [HINT_CLEAR, 0, 0]]);
    window.dispatchEvent(new Event("ledsconnected"));
    toast("Ruban LED connecté");
  },

  async disconnect() {
    try {
      if (this.kind === "ble" && this.device && this.device.gatt.connected) this.device.gatt.disconnect();
      if (this.kind === "usb") {
        if (this.reader) await this.reader.cancel().catch(() => {});
        if (this.writer) { this.writer.releaseLock(); }
        if (this.port) await this.port.close().catch(() => {});
      }
    } catch (e) { /* rien */ }
    this.kind = null; this.rx = null; this.writer = null; this.port = null; this.reader = null; this.info = "";
    changed();
  },

  send(packets) {
    if (!this.connected) return;
    for (const [c, a, b] of packets) this.queue.push(c, a & 0x7f, b & 0x7f);
    this.flush();
  },

  async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && this.connected) {
        const chunk = new Uint8Array(this.queue.splice(0, this.kind === "ble" ? 18 : 3000));
        if (this.kind === "ble") {
          if (this.rx.writeValueWithoutResponse) await this.rx.writeValueWithoutResponse(chunk);
          else await this.rx.writeValue(chunk);
        } else {
          await this.writer.write(chunk);
        }
      }
    } catch (e) { this.queue = []; }
    this.busy = false;
  },
};

// Sons General MIDI choisis pour certains morceaux (piano à queue sinon), comme dans l'appli PC
const ECHO_CH = 4;
const SONG_VOICE = { alouette: 73, bingo: 10, oldman: 10, michael: 24, bonnie: 24, aura_lee: 24, god_save: 56, sapin: 10, god_rest: 19, kings: 19, tell: 56, danube: 48, jesu: 19, wenceslas: 19, adeste: 19, hark: 19, itsy: 10, clementine: 24, camptown: 24, weasel: 73, wedding: 19, grace: 19, silent: 19, greensleeves: 24, pachelbel: 48, morning: 73,
  marseillaise: 56, saints: 56, yankee: 73, twinkle: 10, jingle: 10, menuet: 6, carol: 10,
  toccata: 19, joy: 10, deck: 10, lac_cygnes: 48, nouveau_monde: 48, nachtmusik: 48, symph40: 48, surprise: 48,
  printemps: 48, cinquieme: 48, cucaracha: 56, sakura: 73, scarborough: 24, habanera: 48 };
window.addEventListener("pagehide", () => Input.setLocal(true));   // le piano retrouve son propre son

// ================================================================ entrées : piano MIDI, micro, clavier, écran
const Input = {
  listeners: new Set(),
  midiAccess: null, midiName: "", micOn: false, midiError: "", midiOut: null, localOff: false, voice: null,
  emit(note, vel, on, source) {
    if (source !== "midi" && source !== "mic") { if (on) Sound.on(note, vel); else Sound.off(note); }
    if (source !== "mic") Leds.send([[on ? NOTE_ON : NOTE_OFF, note, on ? vel : 0]]);
    this.listeners.forEach((f) => f(note, vel, on, source));
  },

  // ---- piano en USB (Web MIDI)
  async initMidi(user = false) {
    if (!navigator.requestMIDIAccess) { this.midiError = "Ce navigateur ne gère pas le MIDI : utilise Chrome ou Edge."; changed(); return; }
    try {
      this.midiAccess = await navigator.requestMIDIAccess();
      this.midiError = "";
      this.midiAccess.onstatechange = () => this.bindMidi();
      this.bindMidi();
      if (user) toast(this.midiName ? `Piano connecté : ${this.midiName}` : "Aucun piano MIDI trouvé : câble USB TO HOST branché et piano allumé ?");
    } catch (e) {
      this.midiError = "Chrome a bloqué le MIDI : clique sur le cadenas à gauche de l'adresse → « Appareils MIDI » → Autoriser, puis recharge la page.";
      if (user) toast(this.midiError);
      changed();
    }
  },
  bindMidi() {
    const names = [];
    this.midiAccess.inputs.forEach((inp) => {
      names.push(inp.name);
      inp.onmidimessage = (e) => {
        const [st, n, v] = e.data, type = st & 0xf0;
        if (type === 0x90 && v > 0) this.emit(n, v, true, "midi");
        else if (type === 0x80 || type === 0x90) this.emit(n, 0, false, "midi");
        else if (type === 0xb0 && (n === 64 || n === 123) && !(n === 64 && this.ledsNoPedal)) Leds.send([[0xb0, n, v]]);
        if (this.localOff && this.midiOut && type >= 0x80 && type <= 0xe0) {     // écho avec le son du morceau
          try { this.midiOut.send([type | ECHO_CH, n, v === undefined ? 0 : v].slice(0, e.data.length)); } catch (err) { /* rien */ }
        }
      };
    });
    this.midiName = names[0] || "";
    this.midiOut = null;
    this.midiAccess.outputs.forEach((o) => { if (!this.midiOut && (!this.midiName || o.name === this.midiName)) this.midiOut = o; });
    if (this.voice !== null) { const v = this.voice; this.voice = null; this.setVoice(v); }
    changed();
  },

  // ---- son du piano : le clavier du Yamaha est rendu muet (Local Off) et chaque note lui est renvoyée
  // sur le canal ECHO_CH avec le son choisi pour le morceau (il ignore les changements de son de son clavier).
  setLocal(on) {
    if (!this.midiOut || on === !this.localOff) return;
    try {
      this.midiOut.send([0xb0, 122, on ? 127 : 0]);
      if (on) this.midiOut.send([0xb0 | ECHO_CH, 123, 0]);
      this.localOff = !on;
    } catch (e) { /* rien */ }
  },
  setVoice(prog) {
    if (!Progress.settings.piano_voice) { this.setLocal(true); this.voice = null; return; }
    if (!this.midiOut) { this.voice = prog; return; }
    if (prog !== this.voice) {
      try { this.midiOut.send([0xb0 | ECHO_CH, 0, 0]); this.midiOut.send([0xb0 | ECHO_CH, 32, 0]); this.midiOut.send([0xc0 | ECHO_CH, prog]); } catch (e) { return; }
      this.voice = prog;
    }
    this.setLocal(false);
  },
  voiceForSong(key) { this.setVoice(SONG_VOICE[key] ?? 0); },
  get midiConnected() { return !!this.midiName; },

  // ---- micro
  mic: { ctx: null, stream: null, analyser: null, buf: null, tracker: null, raf: 0, last: null, onset: false, level: 0, heard: null },
  async startMic() {
    const m = this.mic;
    if (this.micOn) return true;
    try {
      m.ctx = Sound.ensure();
      m.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const src = m.ctx.createMediaStreamSource(m.stream);
      const gain = m.ctx.createGain();
      gain.gain.value = Progress.settings.mic_gain;
      m.analyser = m.ctx.createAnalyser();
      m.analyser.fftSize = 4096;
      src.connect(gain).connect(m.analyser);
      m.gainNode = gain;
      m.buf = new Float32Array(m.analyser.fftSize);
      m.tracker = new Pitch.Tracker(m.ctx.sampleRate, { minFreq: 60, maxFreq: 2200 });
      this.micOn = true;
      const loop = () => { m.raf = requestAnimationFrame(loop); this.micFrame(); };
      loop();
      changed();
      return true;
    } catch (e) {
      toast("Micro refusé : autorise le micro pour que l'appli entende ton piano.");
      return false;
    }
  },
  stopMic() {
    const m = this.mic;
    cancelAnimationFrame(m.raf);
    if (m.stream) m.stream.getTracks().forEach((t) => t.stop());
    m.stream = null;
    if (m.last !== null) this.emit(m.last, 0, false, "mic");
    m.last = null;
    this.micOn = false;
    changed();
  },
  micFrame() {
    const m = this.mic;
    m.analyser.getFloatTimeDomainData(m.buf);
    const r = m.tracker.process(m.buf, performance.now());
    m.level = r.rms;
    if (r.onset) m.onset = true;
    if (r.note === null) {
      m.heard = null;
      if (r.rms < m.tracker.gate && m.last !== null) { this.emit(m.last, 0, false, "mic"); m.last = null; }
      return;
    }
    if (!r.stable) return;
    m.heard = r.note;
    // une note « jouée » = nouvelle hauteur, ou même hauteur avec une nouvelle attaque
    if (r.note !== m.last || m.onset) {
      if (Sound.playedRecently(r.note) && !m.onset) return;      // c'est le haut-parleur, pas le piano
      if (m.last !== null) this.emit(m.last, 0, false, "mic");
      m.last = r.note;
      m.onset = false;
      this.emit(r.note, 90, true, "mic");
    }
  },
  setMicGain(v) { if (this.mic.gainNode) this.mic.gainNode.gain.value = v; },

  // ---- clavier de l'ordinateur (AZERTY) : q = Do4
  KEYMAP: { q: 0, z: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, m: 16, "ù": 17,
            w: -12, x: -10, c: -8, v: -7, b: -5, n: -3, ",": -1 },
  pcKeys: {},
};

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k in Input.KEYMAP && !e.repeat && !Input.pcKeys[e.code]) {
    const n = 60 + Input.KEYMAP[k];
    Input.pcKeys[e.code] = n;
    Input.emit(n, 100, true, "pc");
    e.preventDefault();
    return;
  }
  if (Router.overlay && Router.overlay.onKey && Router.overlay.onKey(e)) { e.preventDefault(); return; }
  if (e.key === "Escape") Router.back();
});
document.addEventListener("keyup", (e) => {
  const n = Input.pcKeys[e.code];
  if (n !== undefined) { delete Input.pcKeys[e.code]; Input.emit(n, 0, false, "pc"); }
});

// ================================================================ navigation
let changedTimer = 0;
function changed() {             // état matériel modifié : rafraîchir l'écran
  cancelAnimationFrame(changedTimer);
  changedTimer = requestAnimationFrame(() => Router.refresh());
}

const Router = {
  screen: "home", overlay: null,
  go(name) {
    this.closeOverlay();
    this.closeModal();
    this.screen = name;
    location.hash = name;
    this.refresh();
    $("#content").scrollTop = 0;
    window.scrollTo(0, 0);
  },
  refresh() {
    if (this.overlay) { if (this.overlay.refresh) this.overlay.refresh(); return; }
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === this.screen));
    renderSidebarStatus();
    const keep = $("#content").scrollTop;
    Screens[this.screen]($("#content"));
    $("#content").scrollTop = keep;
  },
  open(overlay) {
    this.closeModal();
    this.closeOverlay();
    this.overlay = overlay;
    document.body.classList.add("in-overlay");
    $("#overlay").innerHTML = "";
    $("#overlay").classList.remove("hidden");
    overlay.mount($("#overlay"));
  },
  closeOverlay() {
    if (!this.overlay) return;
    const o = this.overlay;
    this.overlay = null;
    if (o.leave) o.leave();
    $("#overlay").classList.add("hidden");
    $("#overlay").innerHTML = "";
    document.body.classList.remove("in-overlay");
    Progress.save();
    this.refresh();
  },
  modal(html, setup) {
    const bg = $("#modal");
    bg.innerHTML = `<div class="modal-card"><button class="icon-btn close" data-close aria-label="Fermer">✕</button>${html}</div>`;
    bg.classList.remove("hidden");
    bg.onclick = (e) => { if (e.target === bg || e.target.closest("[data-close]")) this.closeModal(); };
    if (setup) setup(bg.firstElementChild);
  },
  closeModal() { $("#modal").classList.add("hidden"); $("#modal").innerHTML = ""; },
  back() {
    if (!$("#modal").classList.contains("hidden")) this.closeModal();
    else if (this.overlay) this.closeOverlay();
  },
};

function renderSidebarStatus() {
  const streak = Progress.streak();
  const leds = Leds.connected;
  const html = `
    <div class="st-row"><span class="flame ${streak ? "on" : ""}">🔥</span><b class="num">${streak}</b>&nbsp;jour${streak > 1 ? "s" : ""}</div>
    <div class="st-row small"><i class="dot ${leds ? "ok" : ""}"></i>${leds ? "LEDs connectées" : "LEDs non connectées"}</div>
    <div class="st-row small faint"><i class="dot ${Input.midiConnected || Input.micOn ? "ok" : ""}"></i>${Input.midiConnected ? "Piano MIDI" : Input.micOn ? "Micro actif" : "Micro / piano au besoin"}</div>`;
  const box = $("#side-status");
  if (box) box.innerHTML = html;
}
