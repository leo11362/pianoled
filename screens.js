// PianoLED Studio (web) — écrans principaux, calqués sur l'appli PC (pc/screens.py)
"use strict";

const DAYS_FR = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const LED_MODES = ["Couleur unie", "Vélocité (bleu doux → rouge fort)", "Dégradé arc-en-ciel", "Arc-en-ciel qui tourne", "Une couleur par note", "Ondes"];

const ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  path: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5"/>',
  library: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  exercises: '<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/><circle cx="9" cy="14" r="2.2" fill="currentColor"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
};
const NAV = [["home", "Accueil"], ["path", "Parcours"], ["library", "Morceaux"], ["exercises", "Exercices"], ["settings", "Réglages"]];
const svg = (name) => `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`;

function buildNav() {
  const html = NAV.map(([k, label]) => `<a href="#${k}" data-nav="${k}">${svg(k)}<span>${label}</span></a>`).join("");
  $("#nav").innerHTML = html;
  $("#tabbar").innerHTML = html;
  document.querySelectorAll("[data-nav]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); Router.go(a.dataset.nav); }));
}

// ---------------------------------------------------------------- petits morceaux d'interface
const starsHtml = (n, max = 3) => `<span class="stars"><b>${"★".repeat(n)}</b>${"★".repeat(max - n)}</span>`;
const levelHtml = (lvl) => `<span class="lvl">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= lvl ? "on" : ""}"></i>`).join("")}</span>`;
const pill = (label, color) => `<span class="pill" style="background:color-mix(in srgb, ${color} 16%, transparent);color:${color}">${esc(label)}</span>`;
const handColor = (h) => (h === "R" ? "var(--right)" : h === "L" ? "var(--left)" : "var(--accent2)");

function songCard(song, accent = "var(--accent2)", icon = "♪") {
  return `<div class="card click song-card" data-song="${esc(song.key)}">
    <div class="top"><div class="sq" style="background:color-mix(in srgb, ${accent} 15%, transparent);color:${accent}">${icon}</div>
      <div style="min-width:0"><b>${esc(song.title)}</b><span class="small muted">${esc(song.composer || "")}</span></div></div>
    <div class="foot">${song.level ? levelHtml(song.level) : "<span></span>"}${starsHtml(Progress.songStars(song.key))}</div></div>`;
}
function bindSongCards(root) {
  root.querySelectorAll("[data-song]").forEach((el) => el.addEventListener("click", () => songModal(songByKey(el.dataset.song))));
}

function ring(frac, color) {
  const r = 26, c = 2 * Math.PI * r, f = clamp(frac, 0, 1);
  return `<svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--subtle)" stroke-width="8"/>
    <circle cx="32" cy="32" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"
      stroke-dasharray="${c * f} ${c}" transform="rotate(-90 32 32)"/></svg>`;
}

// ---------------------------------------------------------------- lancement
function openLesson(lesson, step) {
  if (step === undefined) step = Progress.nextStep(lesson);
  const ex = lesson.exercises[step];
  if (ex.type === "play") Router.open(new Player(ex.song, [ex], 0, { lesson, exIndex: step }));
  else if (ex.type === "rhythm") Router.open(new Rhythm(ex, lesson, step));
  else Router.open(new Quiz({ exercise: ex, lesson, index: step }));
}
function playSong(song, guided) {
  if (!song || !song.notes || !song.notes.length) { toast("Ce morceau ne contient aucune note jouable."); return; }
  const steps = stepsFor(songHands(song));
  Router.open(new Player(song, steps, guided ? 0 : steps.length - 1, { free: !guided }));
}
function openQuiz(level) { Router.open(new Quiz({ level })); }
const NOTE_NAMES = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
const fmtNote = (n) => `${NOTE_NAMES[n % 12]}${octave(n)}`;
function openReview() {
  const weak = Progress.weakNotes();
  const pool = new Set();
  for (const n of weak) for (let d = -2; d <= 2; d++) if (!BLACK.has((n + d) % 12) && n + d >= 36 && n + d <= 84) pool.add(n + d);
  Router.open(new Quiz({ level: { key: "review", title: "Révisions", desc: "Tes notes difficiles et leurs voisines", pool: [...pool].sort((a, b) => a - b) } }));
}
function exDetail(ex) {
  if (ex.type === "play") return `${exTypeLabel(ex)} · ${HAND_LABEL[ex.hands]} · tempo ${Math.round(ex.tempo * 100)} %`;
  if (ex.type === "rhythm") return `Rythme · ${ex.bpm} à la noire`;
  return `${TYPE_LABEL[ex.type]} · ${ex.questions || 10} questions`;
}

// ---------------------------------------------------------------- fenêtres (modales)
function lessonModal(lesson) {
  const u = lesson.unit;
  const rows = lesson.steps.map((s, i) => {
    const stars = Progress.stepStars(lesson, i);
    const open = i === 0 || Progress.stepStars(lesson, i - 1) > 0;
    const num = stars ? "✓" : open ? i + 1 : "🔒";
    const bg = stars ? u.color : open ? "var(--accent)" : "var(--border)";
    return `<button class="step-row ${open ? "open" : "locked"}" ${open ? `data-step="${i}"` : "disabled"}>
      <span class="step-num" style="background:${bg}">${num}</span>
      <span class="grow"><b>${esc(s.label)}</b><span class="small muted">${esc(exDetail(s))}</span></span>
      ${starsHtml(stars)}</button>`;
  }).join("");
  const nxt = Progress.nextStep(lesson);
  const label = Progress.lessonDone(lesson) ? "Rejouer" : nxt === 0 && !Progress.stepStars(lesson, 0) ? "Commencer" : "Continuer";
  Router.modal(`${pill(u.title.toUpperCase(), u.color)}
    <h2 style="margin-top:12px">${esc(lesson.title)}</h2>
    <div class="tip">${esc(lesson.tip)}</div>
    ${rows}
    <button class="btn block" data-go style="margin-top:8px;height:52px;font-size:17px">▶&nbsp; ${label}</button>`, (card) => {
    card.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => openLesson(lesson, +b.dataset.step)));
    card.querySelector("[data-go]").addEventListener("click", () => openLesson(lesson, nxt));
  });
}

function songModal(song) {
  if (!song) return;
  const hands = songHands(song);
  const isFile = !SONGS[song.key];
  Router.modal(`<h2>${esc(song.title)}</h2><div class="muted" style="margin:4px 0 14px">${esc(song.composer || "")}</div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${pill(HAND_LABEL[hands], handColor(hands))}
      ${pill(fmtTime(songDuration(song)), "var(--muted)")} ${song.level ? levelHtml(song.level) : ""}</div>
    ${song.info ? `<p style="margin:16px 0 4px">${esc(song.info)}</p>` : ""}
    <div style="font-size:24px;margin:12px 0 4px">${starsHtml(Progress.songStars(song.key))}</div>
    <button class="choice primary" data-g><span style="font-size:24px">🧭</span><span><b>Entraînement guidé</b><small>Main par main, au ralenti, puis en rythme. Gagne des étoiles !</small></span></button>
    <button class="choice" data-f><span style="font-size:24px">▶</span><span><b>Jeu libre</b><small class="muted">Choisis la main, le mode, le tempo, et boucle les passages difficiles.</small></span></button>
    ${isFile ? `<button class="btn ghost small" data-del style="margin-top:14px;color:var(--red)">Retirer ce fichier</button>` : ""}`, (card) => {
    card.querySelector("[data-g]").addEventListener("click", () => playSong(song, true));
    card.querySelector("[data-f]").addEventListener("click", () => playSong(song, false));
    const del = card.querySelector("[data-del]");
    if (del) del.addEventListener("click", () => {
      if (!confirm(`Retirer « ${song.title} » de Mes fichiers ?`)) return;
      delete Progress.data.files[song.key];
      Progress.save();
      Router.closeModal();
      Router.refresh();
    });
  });
}

// ---------------------------------------------------------------- morceau du jour, succès, métronome
function songOfTheDay() {
  const d = new Date(), seed = d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();
  const pool = LIBRARY.filter((k) => Progress.songStars(k) < 3);
  const list = pool.length ? pool : LIBRARY;
  return SONGS[list[(seed * 7919) % list.length]];
}

function achievements() {
  const songs = Progress.data.songs, three = Object.values(songs).filter((v) => v === 3).length;
  const played = Object.values(songs).filter((v) => v > 0).length;
  const lessons = ALL_LESSONS.filter((l) => Progress.lessonDone(l)).length;
  const days = Object.values(Progress.data.days).filter((v) => v >= 60).length;
  const totalMin = Object.values(Progress.data.days).reduce((a, b) => a + b, 0) / 60;
  const best = (() => { let b = 0, n = 0; const d = new Date(); for (let k = 0; k < 400; k++) { if ((Progress.data.days[Progress.dayKey(d)] || 0) >= 60) { n++; b = Math.max(b, n); } else n = 0; d.setDate(d.getDate() - 1); } return b; })();
  const catDone = (c) => LIBRARY.filter((k) => songCat(k) === c).every((k) => Progress.songStars(k) > 0);
  const lvl3 = LIBRARY.filter((k) => SONGS[k].level === 3 && Progress.songStars(k) > 0).length;
  const quizzes = Object.values(Progress.data.quiz).filter((v) => v === 3).length;
  const A = (ico, name, desc, v, goal) => ({ ico, name, desc, ok: v >= goal, prog: v / goal });
  return [
    A("🎹", "Premières notes", "Termine ta première leçon", lessons, 1),
    A("📚", "Bon élève", "Termine 10 leçons", lessons, 10),
    A("🎓", "Diplômé", "Termine toutes les leçons", lessons, ALL_LESSONS.length),
    A("🎵", "Premier morceau", "Joue un morceau en entier", played, 1),
    A("🎶", "Répertoire", "Joue 10 morceaux différents", played, 10),
    A("🏆", "Collectionneur", "25 morceaux différents", played, 25),
    A("⭐", "Perfection", "3 étoiles sur un morceau", three, 1),
    A("🌟", "Virtuose", "3 étoiles sur 10 morceaux", three, 10),
    A("🔥", "En feu", "Joue 3 jours de suite", best, 3),
    A("📅", "Une semaine", "Joue 7 jours de suite", best, 7),
    A("💎", "Un mois !", "Joue 30 jours de suite", best, 30),
    A("⏱", "Une heure", "60 minutes de pratique au total", totalMin, 60),
    A("🧠", "Lecteur", "3 étoiles à 3 exercices de lecture", quizzes, 3),
    A("🎄", "Esprit de Noël", "Joue tous les chants de Noël", catDone("noel") ? 1 : 0, 1),
    A("🦁", "Courageux", "Joue 3 morceaux difficiles", lvl3, 3),
    A("✨", "Assidu", "Pratique 20 jours au total", days, 20),
  ];
}

const Metro = { bpm: 80, beats: 4, on: false, timer: 0, next: 0, beat: 0, leds: true };
function metroTick() {
  const ctx = Sound.ensure();
  while (Metro.next < ctx.currentTime + 0.1) {
    const accent = Metro.beat % Metro.beats === 0, t = Metro.next;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = accent ? 1500 : 1000;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.6 : 0.35, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g).connect(Sound.master); o.start(t); o.stop(t + 0.07);
    const b = Metro.beat % Metro.beats, delay = Math.max(0, (t - ctx.currentTime) * 1000);
    setTimeout(() => {
      document.querySelectorAll("[data-mdot]").forEach((el, i) => el.classList.toggle("on", i === b));
      if (Metro.leds && Leds.connected) { const n = accent ? 60 : 72; Leds.send([[NOTE_ON, n, 100]]); setTimeout(() => Leds.send([[NOTE_OFF, n, 0]]), 90); }
    }, delay);
    Metro.beat++; Metro.next += 60 / Metro.bpm;
  }
}
function metroStart() { const ctx = Sound.ensure(); Metro.on = true; Metro.beat = 0; Metro.next = ctx.currentTime + 0.08; clearInterval(Metro.timer); Metro.timer = setInterval(metroTick, 25); }
function metroStop() { Metro.on = false; clearInterval(Metro.timer); document.querySelectorAll("[data-mdot]").forEach((el) => el.classList.remove("on")); }
const TEMPO_NAME = (b) => b < 60 ? "Largo (très lent)" : b < 76 ? "Adagio (lent)" : b < 108 ? "Andante / Moderato" : b < 140 ? "Allegro (rapide)" : "Presto (très rapide)";
let tapTimes = [];
function metronomeModal() {
  const render = (card) => {
    card.querySelector("[data-bpm]").textContent = Metro.bpm;
    card.querySelector("[data-tname]").textContent = TEMPO_NAME(Metro.bpm);
    card.querySelector("[data-range]").value = Metro.bpm;
    card.querySelector("[data-dots]").innerHTML = Array.from({ length: Metro.beats }, (_, i) => `<i data-mdot class="${i === 0 ? "acc" : ""}"></i>`).join("");
    card.querySelectorAll("[data-mb]").forEach((b) => b.classList.toggle("on", +b.dataset.mb === Metro.beats));
    card.querySelector("[data-play]").textContent = Metro.on ? "■ Arrêter" : "▶ Démarrer";
  };
  Router.modal(`<h2>Métronome</h2><p class="muted" style="margin:4px 0 16px">Joue tes gammes et tes morceaux bien en rythme.</p>
    <div style="text-align:center"><div class="num" style="font-size:56px;font-weight:800;line-height:1" data-bpm></div>
      <div class="small muted">battements par minute · <span data-tname></span></div>
      <div class="m-dots" data-dots></div>
      <div style="display:flex;gap:8px;justify-content:center;align-items:center;margin:10px 0">
        <button class="btn sec small" data-d="-5">−5</button><button class="btn sec small" data-d="-1">−1</button>
        <input type="range" min="30" max="220" data-range style="width:180px">
        <button class="btn sec small" data-d="1">+1</button><button class="btn sec small" data-d="5">+5</button></div>
      <div class="seg" style="margin:6px 0 14px">${[2, 3, 4, 6].map((b) => `<button data-mb="${b}">${b} temps</button>`).join("")}</div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn" data-play></button><button class="btn sec" data-tap>Tape le tempo</button></div>
      <label class="small muted" style="display:block;margin-top:14px"><input type="checkbox" data-mleds ${Metro.leds ? "checked" : ""}> Clignoter aussi sur le ruban LED (Do du milieu)</label></div>`, (card) => {
    render(card);
    const set = (v) => { Metro.bpm = clamp(Math.round(v), 30, 220); render(card); };
    card.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => set(Metro.bpm + +b.dataset.d));
    card.querySelector("[data-range]").oninput = (e) => set(+e.target.value);
    card.querySelectorAll("[data-mb]").forEach((b) => b.onclick = () => { Metro.beats = +b.dataset.mb; Metro.beat = 0; render(card); });
    card.querySelector("[data-play]").onclick = () => { Metro.on ? metroStop() : metroStart(); render(card); };
    card.querySelector("[data-mleds]").onchange = (e) => { Metro.leds = e.target.checked; };
    card.querySelector("[data-tap]").onclick = () => {
      const now = performance.now();
      tapTimes = tapTimes.filter((t) => now - t < 3000); tapTimes.push(now);
      if (tapTimes.length >= 2) set(60000 / ((tapTimes[tapTimes.length - 1] - tapTimes[0]) / (tapTimes.length - 1)));
    };
  });
  const bg = $("#modal"), close = bg.onclick;
  bg.onclick = (e) => { if (e.target === bg || e.target.closest("[data-close]")) metroStop(); close(e); };
}

// ---------------------------------------------------------------- écrans
const Screens = {};

Screens.home = (root) => {
  const now = new Date();
  const hello = now.getHours() >= 5 && now.getHours() < 18 ? "Bonjour" : "Bonsoir";
  const streak = Progress.streak();
  const goal = Progress.settings.goal_min, mins = Progress.todayMinutes();
  const lesson = currentLesson(), u = lesson.unit;
  const steps = lesson.steps.length, done = lesson.steps.filter((_, i) => Progress.stepStars(lesson, i)).length;
  const week = Progress.week();
  const mx = Math.max(goal, ...week.map((w) => w[1]));
  const recos = LIBRARY.map((k) => SONGS[k])
    .sort((a, b) => (Progress.songStars(a.key) === 3) - (Progress.songStars(b.key) === 3) || a.level - b.level).slice(0, 3);
  const leds = Leds.connected;
  root.innerHTML = `<div class="page">
    <h1 class="h1">${hello} !</h1>
    <p class="lead">${DAYS_FR[now.getDay()]}. ${now.getDate()} ${MONTHS_FR[now.getMonth()]} — prêt à jouer ?</p>
    <div class="stats">
      <div class="card stat"><span class="ico flame ${streak ? "on" : ""}">🔥</span><div><div class="big">${streak}</div><span class="small muted">${streak === 1 ? "jour de suite" : "jours de suite"}</span></div></div>
      <div class="card stat">${ring(mins / goal, mins >= goal ? "var(--green)" : "var(--accent)")}<div><div style="font-size:19px;font-weight:700"><span class="num">${Math.floor(mins)}</span> / ${goal} min</div>
        <span class="small" style="color:${mins >= goal ? "var(--green)" : "var(--muted)"}">${mins >= goal ? "Objectif atteint !" : "Objectif du jour"}</span></div></div>
      <div class="card stat"><span class="ico" style="color:var(--gold)">★</span><div><div class="big">${Progress.xp}</div><span class="small muted">XP · +${Progress.xpToday()} aujourd'hui</span></div></div>
      <div class="card stat click" data-leds><span class="ico" style="filter:${leds ? "none" : "grayscale(1) opacity(.5)"}">💡</span><div style="min-width:0"><b style="font-size:17px">Ruban LED</b><br>
        <span class="small" style="color:${leds ? "var(--green)" : "var(--muted)"}">${esc(Leds.label)}</span></div></div>
    </div>
    <div class="home-row">
      <div class="continue" data-lesson style="--u:${u.color}">
        <div class="deco">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<i class="${i !== 2 && i !== 6 ? "b" : ""}"></i>`).join("")}</div>
        <div>${pill("CONTINUER", u.color)}</div>
        <h2>${esc(lesson.title)}</h2>
        <div class="unit">${esc(u.title)}</div>
        <p>${esc(lesson.tip)}</p>
        <div class="go"><button class="btn" data-continue>▶&nbsp; Continuer</button>
          <div style="flex:1;max-width:240px;min-width:140px"><div class="bar"><i style="width:${(done / steps) * 100}%"></i></div>
          <span class="small muted">Exercice ${Math.min(done + 1, steps)} sur ${steps}</span></div></div>
      </div>
      <div class="card week"><b class="title-font" style="font-size:16px;font-weight:600">Cette semaine</b>
        <div class="bars">${week.map(([d, m], i) => `<div title="${Math.round(m)} min"><i class="${m >= goal ? "ok" : ""} ${i === 6 ? "today" : ""}" style="height:${Math.max(4, (100 * m) / mx)}%;${m >= 1 && m < goal ? "background:var(--accent)" : ""}"></i></div>`).join("")}</div>
        <div class="days">${week.map(([d], i) => `<span style="${i === 6 ? "color:var(--text);font-weight:600" : ""}">${DAYS_FR[d.getDay()][0]}</span>`).join("")}</div>
      </div>
    </div>
    <div class="section">Morceau du jour</div>
    <div class="grid">${songCard(songOfTheDay(), "var(--gold)", "☀")}</div>
    <div class="section">Morceaux pour toi</div>
    <div class="grid">${recos.map((s) => songCard(s)).join("")}</div>
    <div class="section">Tes succès <span class="small muted" style="font-weight:500">${achievements().filter((a) => a.ok).length} / ${achievements().length}</span></div>
    <div class="badges">${achievements().map((a) => `<div class="badge ${a.ok ? "ok" : ""}" title="${esc(a.desc)}"><span class="b-ico">${a.ico}</span><b>${esc(a.name)}</b><small>${esc(a.desc)}</small>
      ${a.ok ? "" : `<div class="bar"><i style="width:${Math.round(Math.min(1, a.prog) * 100)}%"></i></div>`}</div>`).join("")}</div>
  </div>`;
  root.querySelector("[data-leds]").onclick = () => Router.go("settings");
  root.querySelector("[data-lesson]").onclick = (e) => { if (!e.target.closest("[data-continue]")) lessonModal(lesson); };
  root.querySelector("[data-continue]").onclick = () => openLesson(lesson, Progress.nextStep(lesson));
  bindSongCards(root);
};

Screens.path = (root) => {
  const current = currentLesson();
  let idx = 0;
  const wide = root.clientWidth > 700;
  const amp = wide ? 110 : Math.min(80, root.clientWidth * 0.18);
  let html = `<div class="page"><h1 class="h1">Parcours</h1><p class="lead">Des leçons courtes, dans l'ordre. Chaque leçon débloque la suivante.</p>`;
  CHAPTERS.forEach((c, ci) => {
  html += `<div class="chapter-head">${pill(`CHAPITRE ${ci + 1}`, c.color)}<h2>${esc(c.title)}</h2><p class="muted">${esc(c.subtitle)}</p></div>`;
  for (const u of c.units) {
    const done = u.lessons.filter((l) => Progress.lessonDone(l)).length;
    html += `<div class="unit-band" style="--u:${u.color}"><div><b>${esc(u.title)}</b><small>${esc(u.subtitle)}</small></div>
      <span class="num" style="font-size:18px;font-weight:700">${done}/${u.lessons.length}</span></div>`;
    const H = u.lessons.length * 128 + 10;
    const pts = u.lessons.map((_, j) => [[0, 1, 0, -1][j % 4] * amp, 56 + j * 128]);
    const line = pts.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join(" ");
    html += `<div class="path" style="height:${H}px"><svg style="position:absolute;left:50%;top:0;overflow:visible" width="1" height="${H}">
      <path d="${line}" stroke="var(--border)" stroke-width="6" fill="none" stroke-linejoin="round"/></svg>`;
    u.lessons.forEach((l, j) => {
      const [x, y] = pts[j];
      const unlocked = Progress.unlocked(idx), ldone = Progress.lessonDone(l);
      const cls = ldone ? "" : unlocked ? "" : "locked";
      const col = ldone ? u.color : "var(--accent)";
      const cur = l === current && unlocked ? "current" : "";
      const sym = ldone ? "✓" : unlocked ? "▶" : "🔒";
      const side = x > 0 || (x === 0 && j % 4 === 0) ? "right" : "left";
      const left = side === "right";
      const sub = ldone ? starsHtml(Progress.lessonStars(l)) : `<small>${unlocked ? `${l.exercises.length} exercices` : "Termine la leçon précédente"}</small>`;
      html += `<button class="node ${cls} ${cur}" ${unlocked ? `data-l="${idx}"` : "disabled"} style="left:calc(50% + ${x}px);top:${y}px;background:${col};--edge:color-mix(in srgb, ${col} 65%, #000);--halo:color-mix(in srgb, ${u.color} 45%, transparent)">${sym}</button>
        <div class="node-label ${left ? "" : "left"}" style="top:${y}px;${left ? `left:calc(50% + ${x + 58}px)` : `right:calc(50% - ${x - 58}px)`}">
          <b style="${unlocked ? "" : "color:var(--faint)"}">${esc(l.title)}</b>${sub}</div>`;
      idx++;
    });
    html += `</div>`;
  }
  });
  root.innerHTML = html + `</div>`;
  root.querySelectorAll("[data-l]").forEach((b) => b.addEventListener("click", () => lessonModal(ALL_LESSONS[+b.dataset.l])));
};

let libraryTab = "songs";
const libFilter = { q: "", level: 0, cat: "all" };
const CATEGORIES = [["all", "Tout"], ["kids", "Comptines"], ["classic", "Classique"], ["noel", "Noël"], ["world", "Monde & folk"]];
const SONG_CAT = {
  alouette: "kids", bingo: "kids", oldman: "kids", michael: "world", bonnie: "world", aura_lee: "world", god_save: "world",
  sapin: "noel", god_rest: "noel", kings: "noel",
  clair: "kids", jacques: "kids", twinkle: "kids", marie: "kids", buns: "kids", macdo: "kids", london: "kids", lightly: "kids",
  row: "kids", birthday: "kids", yankee: "world", saints: "world", susanna: "world", marseillaise: "world", auld: "world",
  grace: "world", greensleeves: "world", korobeiniki: "world", scarborough: "world", cucaracha: "world", sakura: "world",
  jingle: "noel", wish: "noel", silent: "noel", carol: "noel", deck: "noel", joy: "noel",
  wenceslas: "noel", adeste: "noel", hark: "noel", itsy: "kids", weasel: "kids", camptown: "world", clementine: "world",
};
const songCat = (k) => SONG_CAT[k] || "classic";
function songMatches(s) {
  const q = libFilter.q.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const hay = `${s.title} ${s.composer}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return (!q || hay.includes(q)) && (!libFilter.level || s.level === libFilter.level) && (libFilter.cat === "all" || songCat(s.key) === libFilter.cat);
}
Screens.library = (root) => {
  const tabs = `<div class="tabs">${[["songs", "Bibliothèque"], ["files", "Mes fichiers"]].map(([k, l]) =>
    `<button class="btn small ${libraryTab === k ? "" : "sec"}" data-tab="${k}">${l}</button>`).join("")}</div>`;
  let body;
  if (libraryTab === "songs") {
    const all = LIBRARY.map((k) => SONGS[k]);
    const items = all.filter(songMatches).sort((a, b) => a.level - b.level || a.title.localeCompare(b.title));
    const done = all.filter((s) => Progress.songStars(s.key) === 3).length;
    body = `<div class="lib-tools">
        <input type="search" class="search" placeholder="🔍 Chercher un morceau ou un compositeur…" value="${esc(libFilter.q)}" data-q>
        <div class="seg">${CATEGORIES.map(([k, l]) => `<button class="${libFilter.cat === k ? "on" : ""}" data-cat="${k}">${l}</button>`).join("")}</div>
        <div class="seg">${[[0, "Tous niveaux"], [1, "Facile"], [2, "Moyen"], [3, "Difficile"]].map(([v, l]) => `<button class="${libFilter.level === v ? "on" : ""}" data-lv="${v}">${l}</button>`).join("")}</div>
        <span class="small muted">${items.length} morceau${items.length > 1 ? "x" : ""} · ${done}/${all.length} maîtrisés ★★★</span></div>
      ${items.length ? `<div class="grid">${items.map((s) => songCard(s)).join("")}</div>` : `<div class="empty">Aucun morceau ne correspond.</div>`}`;
  } else {
    const items = fileSongs();
    body = `<div style="display:flex;gap:10px;margin-bottom:20px;flex-wrap:wrap">
        <label class="btn small">＋ Importer un .mid…<input type="file" accept=".mid,.midi,audio/midi" multiple hidden data-import></label></div>
      ${items.length ? `<div class="grid">${items.map((s) => songCard(s, "var(--right)", "📄")).join("")}</div>`
        : `<div class="empty">Aucun fichier pour l'instant. Importe un fichier .mid (par exemple téléchargé sur un site de partitions libres) : il apparaîtra ici.<br><small>Les fichiers restent dans ce navigateur, sur cet appareil.</small></div>`}`;
  }
  root.innerHTML = `<div class="page"><h1 class="h1">Morceaux</h1><p class="lead">Joue des classiques, ou tes propres fichiers MIDI.</p>${tabs}${body}</div>`;
  root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { libraryTab = b.dataset.tab; Router.refresh(); }));
  root.querySelectorAll("[data-cat]").forEach((b) => b.onclick = () => { libFilter.cat = b.dataset.cat; Router.refresh(); });
  root.querySelectorAll("[data-lv]").forEach((b) => b.onclick = () => { libFilter.level = +b.dataset.lv; Router.refresh(); });
  const q = root.querySelector("[data-q]");
  if (q) q.oninput = () => {
    libFilter.q = q.value;
    const pos = q.selectionStart;
    Router.refresh();
    const q2 = document.querySelector("[data-q]");
    if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); }
  };
  const inp = root.querySelector("[data-import]");
  if (inp) inp.addEventListener("change", () => importMidi(inp.files));
  bindSongCards(root);
};

async function importMidi(files) {
  let ok = 0;
  for (const f of files) {
    try {
      const notes = Midi.parseMidi(await f.arrayBuffer());
      if (!notes.length) throw new Error("aucune note");
      const title = f.name.replace(/\.midi?$/i, "").replace(/[_-]+/g, " ").trim();
      const key = "file:" + f.name;
      Progress.data.files[key] = { key, title, composer: "Mon fichier", level: 0, info: "", notes };
      ok++;
    } catch (e) {
      toast(`Impossible de lire ${f.name} : ${e.message}`);
    }
  }
  Progress.save();
  if (ok) toast(`${ok} fichier${ok > 1 ? "s" : ""} importé${ok > 1 ? "s" : ""}`);
  Router.refresh();
}

Screens.exercises = (root) => {
  const quiz = DATA.quiz.map((q, i) => `<div class="card click song-card" data-q="${i}">
    <div class="top"><div class="sq" style="background:color-mix(in srgb, var(--gold) 16%, transparent);color:var(--gold)">𝄞</div>
      <div><b>${esc(q.title)}</b><span class="small muted">${esc(q.desc)}</span></div></div>
    <div class="foot"><span></span>${starsHtml(Progress.quizStars(q.key))}</div></div>`).join("");
  const ex = PRACTICE.map((k) => songCard(SONGS[k], "var(--right)")).join("");
  const weak = Progress.weakNotes();
  const review = weak.length ? `<div class="section" style="margin-top:8px">Révisions</div>
    <div class="card click song-card" data-review style="max-width:520px"><div class="top"><div class="sq" style="background:color-mix(in srgb, var(--orange) 16%, transparent);color:var(--orange)">↺</div>
      <div><b>Tes notes difficiles</b><span class="small muted">Les notes que tu rates le plus : ${weak.slice(0, 5).map(fmtNote).join(", ")}</span></div></div></div>` : "";
  root.innerHTML = `<div class="page"><h1 class="h1">Exercices</h1><p class="lead">Technique et lecture : quelques minutes par jour suffisent.</p>
    ${review}<div class="section" style="margin-top:8px">Outils</div>
    <div class="grid"><div class="card click song-card" data-metro><div class="top"><div class="sq" style="background:color-mix(in srgb, var(--accent) 16%, transparent);color:var(--accent)">𝅘𝅥</div>
      <div><b>Métronome</b><span class="small muted">Garde le tempo, même sur les LEDs</span></div></div></div></div>
    <div class="section">Lecture de notes</div><div class="grid">${quiz}</div>
    <div class="section">Gammes, accords et arpèges</div><div class="grid">${ex}</div></div>`;
  root.querySelectorAll("[data-q]").forEach((el) => el.addEventListener("click", () => openQuiz(DATA.quiz[+el.dataset.q])));
  root.querySelector("[data-metro]").onclick = metronomeModal;
  const rv = root.querySelector("[data-review]");
  if (rv) rv.onclick = openReview;
  bindSongCards(root);
};

// ---------------------------------------------------------------- réglages
let micTestRaf = 0;
Screens.settings = (root) => {
  const s = Progress.settings;
  const row = (title, sub, ctrl) => `<div class="card set-row"><div class="txt"><b>${title}</b><small>${sub}</small></div>${ctrl}</div>`;
  const toggle = (k) => `<button class="switch ${s[k] ? "on" : ""}" data-toggle="${k}" aria-label="${k}"></button>`;
  const stepper = (k, txt) => `<div class="stepper"><button class="btn sec" data-dec="${k}">−</button><span class="val num">${txt}</span><button class="btn sec" data-inc="${k}">+</button></div>`;
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${s[k] === v ? "on" : ""}" data-seg="${k}" data-v="${v}">${l}</button>`).join("")}</div>`;

  const leds = Leds.connected;
  const ledCtrl = leds
    ? `<button class="btn sec small" data-ledfx>Effets & calibration</button><button class="btn sec small" data-disc>Déconnecter</button>`
    : `${Leds.bleAvailable() ? `<button class="btn small" data-ble>Bluetooth</button>` : ""}${Leds.usbAvailable() ? `<button class="btn sec small" data-usb>Câble USB</button>` : ""}
       ${!Leds.bleAvailable() && !Leds.usbAvailable() ? `<span class="small muted">Ce navigateur ne gère ni Bluetooth ni USB : utilise Chrome (Android / PC) ou Bluefy (iPhone).</span>` : ""}`;
  const pianoSub = Input.midiConnected ? `<span style="color:var(--green)">● Piano MIDI : ${esc(Input.midiName)}</span>` :
    Input.midiError ? `<span style="color:var(--red)">${esc(Input.midiError)}</span>` :
    "Branche le piano en USB (Web MIDI), ou laisse le micro écouter le piano";

  root.innerHTML = `<div class="page set-group"><h1 class="h1">Réglages</h1><p class="lead">Tout est enregistré sur cet appareil.</p>
    <div class="section" style="margin-top:6px">Matériel</div>
    ${row("Ruban LED (ESP32)", leds ? `<span style="color:var(--green)">● ${esc(Leds.label)}</span>` : "Non connecté — Bluetooth « PianoLED » ou câble USB", `<div style="display:flex;gap:8px;flex-wrap:wrap">${ledCtrl}</div>`)}
    ${row("Entrée du piano", pianoSub, `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${Input.midiConnected ? "" : `<button class="btn small" data-midi>Connecter le piano</button>`}${seg("input", [["auto", "Auto"], ["midi", "Piano MIDI"], ["mic", "Micro"]])}</div>`)}
    ${row("Son du piano automatique", "Le piano prend le bon son pour chaque morceau (orgue, flûte…), piano pour les leçons", toggle("piano_voice"))}
    ${row("Sensibilité du micro", Input.micOn ? `Niveau : <span class="meter" style="display:inline-block;vertical-align:middle"><i data-meter></i></span> <b data-heard class="num"></b>` : "Gain appliqué au micro (augmente-le si le piano est loin)",
      `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${stepper("mic_gain", `×${s.mic_gain.toFixed(1)}`)}<button class="btn sec small" data-mictest>${Input.micOn ? "Couper le micro" : "Tester le micro"}</button></div>`)}
    ${row("Son de l'appareil", "Pour entendre les notes jouées à l'écran ou au clavier de l'ordinateur", toggle("sound"))}
    ${row("Accompagnement", "En jeu à une main, l'appareil joue la partie de l'autre main", toggle("accomp"))}
    <div class="section">Apprentissage</div>
    ${row("Objectif quotidien", "Minutes de pratique par jour (compte pour la série)", stepper("goal_min", `${s.goal_min} min`))}
    ${row("LED rouge", "La touche s'allume en rouge quand sa note approche", stepper("red_s", `${s.red_s.toFixed(2)} s`))}
    ${row("LED orange", "Puis orange juste avant… et verte au moment exact de jouer", stepper("orange_s", `${s.orange_s.toFixed(2)} s`))}
    ${row("Octave libre au micro", "Au micro, une note juste dans une autre octave est acceptée", toggle("octave_ok"))}
    ${row("Aide LED en lecture de notes", "Après une erreur, la bonne touche s'allume en vert", toggle("led_help_quiz"))}
    ${row("Partition dans le lecteur", "Affiche la portée qui défile au-dessus des notes", toggle("view_staff"))}
    <div class="section">Apparence</div>
    ${row("Thème", "Automatique = suit le réglage de l'appareil", seg("theme", [["auto", "Auto"], ["light", "Clair"], ["dark", "Sombre"]]))}
    <div class="section">Données</div>
    ${row("Remettre à zéro", "Efface la progression, les étoiles et la série (les réglages restent)", `<button class="btn sec small" data-reset style="color:var(--red)">Effacer la progression</button>`)}
    <p class="small faint" style="margin:24px 0">Clavier de l'ordinateur : rangée Q S D F G H J K L M = Do Ré Mi Fa Sol La Si Do Ré Mi, rangée Z E T Y U O P = dièses, W X C V B N = octave du dessous.</p>
  </div>`;

  const STEP = { goal_min: [5, 5, 60, 0], red_s: [0.25, 0.5, 4, 2], orange_s: [0.25, 0.25, 2, 2], mic_gain: [0.5, 0.5, 6, 1] };
  const bump = (k, dir) => {
    const [st, lo, hi] = STEP[k];
    let v = clamp(+(s[k] + dir * st).toFixed(2), lo, hi);
    if (k === "orange_s") v = Math.min(v, s.red_s);
    if (k === "red_s" && v < s.orange_s) Progress.set("orange_s", v);
    Progress.set(k, v);
    if (k === "mic_gain") Input.setMicGain(v);
    Router.refresh();
  };
  root.querySelectorAll("[data-inc]").forEach((b) => b.onclick = () => bump(b.dataset.inc, 1));
  root.querySelectorAll("[data-dec]").forEach((b) => b.onclick = () => bump(b.dataset.dec, -1));
  root.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = () => { Progress.set(b.dataset.toggle, !s[b.dataset.toggle]); if (b.dataset.toggle === "sound" && !s.sound) Sound.allOff(); if (b.dataset.toggle === "piano_voice") Input.setVoice(0); Router.refresh(); });
  root.querySelectorAll("[data-seg]").forEach((b) => b.onclick = () => {
    Progress.set(b.dataset.seg, b.dataset.v);
    if (b.dataset.seg === "theme") applyTheme(); else Router.refresh();
  });
  const on = (sel, f) => { const el = root.querySelector(sel); if (el) el.onclick = f; };
  on("[data-ble]", () => Leds.connectBle());
  on("[data-usb]", () => Leds.connectUsb());
  on("[data-midi]", () => Input.initMidi(true));
  on("[data-disc]", () => Leds.disconnect());
  on("[data-ledfx]", ledFxModal);
  on("[data-mictest]", () => (Input.micOn ? Input.stopMic() : Input.startMic()));
  on("[data-reset]", () => {
    if (!confirm("Effacer toute la progression (étoiles, leçons, série, temps de pratique) ? C'est définitif.")) return;
    Object.assign(Progress.data, { steps: {}, songs: {}, quiz: {}, days: {} });
    Progress.save();
    Router.refresh();
  });

  cancelAnimationFrame(micTestRaf);
  if (Input.micOn) {
    const meter = root.querySelector("[data-meter]"), heard = root.querySelector("[data-heard]");
    const tick = () => {
      if (!meter.isConnected) return;
      meter.style.width = `${clamp(Input.mic.level * 600, 0, 100)}%`;
      heard.textContent = Input.mic.heard !== null ? `${nameFr(Input.mic.heard)}${octave(Input.mic.heard)}` : "";
      micTestRaf = requestAnimationFrame(tick);
    };
    tick();
  }
};

// ---------------------------------------------------------------- effets LED + calibration (comme la fenêtre Tk du PC)
const KEY_CENTER = [0.5, 0.92, 1.5, 2.08, 2.5, 3.5, 3.88, 4.5, 5.0, 5.5, 6.12, 6.5];
const keyCenter = (n) => Math.floor(n / 12) * 7 + KEY_CENTER[n % 12];
const LED_DEFAULT = { mode: 1, color: "#00ffff", brightness: 100, fade_ms: 300, idle: true,
  cal: { first_led: 116, last_led: 0, low_note: 36, high_note: 96, white_width: 2, black_width: 1 } };   // = calibrage fait sur PC

function ledCfg() {
  const c = Progress.data.leds || {};
  Progress.data.leds = { ...LED_DEFAULT, ...c, cal: { ...LED_DEFAULT.cal, ...(c.cal || {}) } };
  return Progress.data.leds;
}
function hexToHsv(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h * 60 + 360) % 360) / 360, mx ? d / mx : 0];
}
function sendLedEffects() {
  const c = ledCfg(), [h, s] = hexToHsv(c.color);
  Leds.send([[0xe0, c.mode, 0], [0xe1, Math.round(h * 127), Math.round(s * 127)], [0xe2, Math.round(c.brightness * 127 / 100), 0],
    [0xe3, Math.min(127, Math.round(c.fade_ms / 20)), 0], [0xe4, c.idle ? 1 : 0, 0]]);
}
function sendLedMapping() {
  const c = ledCfg().cal, p0 = keyCenter(c.low_note), p1 = keyCenter(c.high_note);
  const pk = [[0xfc, 0, 0]];
  for (let n = c.low_note; n <= c.high_note; n++) {
    const f = p1 !== p0 ? (keyCenter(n) - p0) / (p1 - p0) : 0;
    const idx = Math.round(c.first_led + f * (c.last_led - c.first_led));
    if (idx >= 0 && idx < 16384) pk.push([0xf0 | (idx >> 7), n, idx & 0x7f]);
  }
  pk.push([0xf5, c.white_width, c.black_width]);
  Leds.send(pk);
}

function ledFxModal() {
  const c = ledCfg();
  const num = (k, lo, hi, label, obj = c.cal) => `<div class="opt-row"><span>${label}</span>
    <input type="number" min="${lo}" max="${hi}" value="${obj[k]}" data-cal="${k}" style="width:90px;height:38px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);padding:0 10px;font:inherit"></div>`;
  Router.modal(`<h2>Effets LED et calibration</h2>
    <div class="section" style="margin-top:14px">Effets</div>
    <div class="opt-row"><span>Mode</span><select data-mode style="height:40px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);padding:0 8px;font:inherit">
      ${LED_MODES.map((m, i) => `<option value="${i}" ${i === c.mode ? "selected" : ""}>${m}</option>`).join("")}</select></div>
    <div class="opt-row"><span>Couleur</span><input type="color" value="${c.color}" data-color style="width:60px;height:38px;border:0;background:none"></div>
    <div class="opt-row"><span>Luminosité <b class="num" data-bv>${c.brightness} %</b></span><input type="range" min="5" max="100" value="${c.brightness}" data-bright></div>
    <div class="opt-row"><span>Extinction <b class="num" data-fv>${c.fade_ms} ms</b></span><input type="range" min="0" max="2000" step="20" value="${c.fade_ms}" data-fade></div>
    <div class="opt-row"><span>Animation de veille</span><button class="switch ${c.idle ? "on" : ""}" data-idle></button></div>
    <div class="section">Calibration</div>
    <p class="small muted" style="margin-top:-6px">Indique quelle LED est au-dessus de la touche la plus grave et de la plus aiguë. Le réglage est gardé dans l'ESP32.</p>
    ${num("low_note", 0, 127, "Note la plus grave (MIDI, 36 = Do2)")}${num("high_note", 1, 127, "Note la plus aiguë (MIDI, 96 = Do7)")}
    ${num("first_led", 0, 1000, "LED de la note la plus grave")}${num("last_led", 0, 1000, "LED de la note la plus aiguë")}
    ${num("white_width", 1, 9, "LEDs par touche blanche")}${num("black_width", 1, 9, "LEDs par touche noire")}
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap"><button class="btn" data-apply>Envoyer la calibration</button>
      <button class="btn sec" data-view>Voir les repères</button></div>`, (card) => {
    const save = () => { Progress.save(); sendLedEffects(); };
    card.querySelector("[data-mode]").onchange = (e) => { c.mode = +e.target.value; save(); };
    card.querySelector("[data-color]").oninput = (e) => { c.color = e.target.value; save(); };
    card.querySelector("[data-bright]").oninput = (e) => { c.brightness = +e.target.value; card.querySelector("[data-bv]").textContent = `${c.brightness} %`; save(); };
    card.querySelector("[data-fade]").oninput = (e) => { c.fade_ms = +e.target.value; card.querySelector("[data-fv]").textContent = `${c.fade_ms} ms`; save(); };
    card.querySelector("[data-idle]").onclick = (e) => { c.idle = !c.idle; e.target.classList.toggle("on", c.idle); save(); };
    card.querySelectorAll("[data-cal]").forEach((inp) => inp.onchange = () => { c.cal[inp.dataset.cal] = clamp(Math.round(+inp.value || 0), +inp.min, +inp.max); Progress.save(); });
    card.querySelector("[data-apply]").onclick = () => {
      if (c.cal.low_note >= c.cal.high_note) { toast("La note grave doit être plus basse que la note aiguë."); return; }
      sendLedMapping(); toast("Calibration envoyée au ruban");
    };
    let view = false;
    card.querySelector("[data-view]").onclick = (e) => { view = !view; Leds.send([[0xf6, view ? 1 : 0, 0]]); e.target.textContent = view ? "Cacher les repères" : "Voir les repères"; };
  });
}
window.addEventListener("ledsconnected", () => { if (Progress.data.leds) sendLedEffects(); });
