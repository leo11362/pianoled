// Lecture de notes : une note s'affiche sur la portée, l'élève la joue (ou touche son nom) — port de pc/quiz.py
"use strict";

const QUESTIONS = 20;
const NAMES = ["Do", "Ré", "Mi", "Fa", "Sol", "La", "Si"];
const NAME_PC = [0, 2, 4, 5, 7, 9, 11];

class Quiz {
  constructor(level) {
    this.level = level;
    this.pool = level.pool;
    this.staff = new Staff();
    this.onNote = (note, vel, on) => { if (on) this.answer(note % 12, note); };
    this.restart();
  }

  restart() {
    this.index = this.score = this.streak = this.best = 0;
    this.errors = 0;
    this.feedback = null;
    this.result = null;
    this.history = [];
    this.t0 = performance.now();
    this.note = null;
    this.next();
    if (this.root) this.render();
  }
  next() {
    const choices = this.pool.filter((n) => n !== this.note);
    this.note = (choices.length ? choices : this.pool)[Math.floor(Math.random() * (choices.length || this.pool.length))];
    this.errors = 0;
    this.led(null);
  }
  led(note) {
    const p = [[HINT_CLEAR, 0, 0]];
    if (note !== null) p.push([HINT, note, RIGHT | (3 << 2)]);     // vert = la bonne touche
    Leds.send(p);
  }

  answer(pc, exact) {
    if (this.result || this.note === null) return;
    const now = performance.now();
    if (pc === this.note % 12) {
      const first = this.errors === 0;
      if (first) { this.score++; this.streak++; this.best = Math.max(this.best, this.streak); }
      const oct = exact === undefined || exact === this.note ? "" : " (autre octave)";
      this.feedback = [`Oui, c'est ${nameFr(this.note)}${oct} !`, "var(--green)", now + 900];
      this.history.push(first);
      this.index++;
      if (this.index >= QUESTIONS) this.finish(); else this.next();
    } else {
      this.errors++;
      this.streak = 0;
      const help = Progress.settings.led_help_quiz;
      this.feedback = ["Pas tout à fait…" + (help ? " regarde la LED verte" : ""), "var(--red)", now + 1400];
      if (help) this.led(this.note);
    }
    this.render();
  }

  finish() {
    const acc = this.score / QUESTIONS, stars = starsFor(acc);
    Progress.recordQuiz(this.level.key, stars);
    Progress.addTime((performance.now() - this.t0) / 1000);
    Progress.save();
    this.result = { stars, acc };
    this.led(null);
  }

  mount(root) {
    this.root = root;
    Input.listeners.add(this.onNote);
    this.onResize = () => this.drawStaff();
    window.addEventListener("resize", this.onResize);
    if (Progress.settings.input === "mic") Input.startMic();
    this.render();
    this.timer = setInterval(() => { if (this.feedback && performance.now() > this.feedback[2]) { this.feedback = null; this.render(); } }, 200);
  }
  leave() {
    clearInterval(this.timer);
    Input.listeners.delete(this.onNote);
    window.removeEventListener("resize", this.onResize);
    this.led(null);
    this.root = null;
  }
  refresh() { this.render(); }
  onKey() { return false; }

  render() {
    const r = this.root;
    if (!r) return;
    const fb = this.feedback && performance.now() < this.feedback[2] ? this.feedback : null;
    const touch = matchMedia("(pointer: coarse)").matches;
    r.innerHTML = `<div class="p-head" style="padding-bottom:10px"><div class="p-row">
        <button class="icon-btn" data-back aria-label="Retour">←</button>
        <div class="p-title"><b>Lecture de notes · ${esc(this.level.title)}</b><small>${esc(this.level.desc)}</small></div>
        <button class="mic-chip ${Input.micOn ? "on" : ""}" data-mic>🎤 ${Input.micOn ? "Micro actif" : "Micro"}</button>
        <div style="text-align:right"><b>Question ${Math.min(this.index + 1, QUESTIONS)}/${QUESTIONS}</b><br><small class="muted">Score ${this.score} · Série ${this.streak}</small></div>
      </div></div>
      <div class="qbar"><i style="width:${(this.index / QUESTIONS) * 100}%"></i></div>
      <div class="quiz-body">
        <canvas class="quiz-staff"></canvas>
        <div class="feedback" style="color:${fb ? fb[1] : "var(--muted)"};font-size:${fb ? 20 : 16}px">${fb ? esc(fb[0]) : touch ? "Joue la note sur ton piano, ou touche son nom" : "Joue la note sur ton piano, ou clique son nom"}</div>
        <div class="names">${NAMES.map((n, i) => `<button class="btn sec" data-pc="${NAME_PC[i]}" ${this.result ? "disabled" : ""}>${n}</button>`).join("")}</div>
        <div class="dots">${Array.from({ length: QUESTIONS }, (_, i) => `<i class="${i < this.history.length ? (this.history[i] ? "ok" : "ko") : ""}"></i>`).join("")}</div>
        ${this.result ? this.resultHtml() : ""}
      </div>`;
    r.querySelector("[data-back]").onclick = () => Router.closeOverlay();
    r.querySelector("[data-mic]").onclick = async () => { if (Input.micOn) Input.stopMic(); else await Input.startMic(); this.render(); };
    r.querySelectorAll("[data-pc]").forEach((b) => b.onclick = () => { Sound.ensure(); this.answer(+b.dataset.pc); });
    if (this.result) {
      r.querySelector("[data-again]").onclick = () => this.restart();
      r.querySelector("[data-ret]").onclick = () => Router.closeOverlay();
    }
    this.drawStaff();
  }

  resultHtml() {
    const s = this.result.stars;
    return `<div class="result-bg" style="position:fixed"><div class="result">
      <h2>${["Continue à t'entraîner", "Réussi !", "Très bien !", "Parfait !"][s]}</h2>
      <div class="big-stars">${[0, 1, 2].map((i) => (i < s ? `<b style="animation-delay:${0.25 * i}s">★</b>` : "★")).join("")}</div>
      <div style="font-size:22px;font-weight:600">${this.score}/${QUESTIONS} du premier coup</div>
      <div class="small muted" style="margin-top:6px">Meilleure série : ${this.best}</div>
      <div class="acts"><button class="btn" data-again>Recommencer</button><button class="btn ghost" data-ret>Retour</button></div></div></div>`;
  }

  drawStaff() {
    const cv = this.root && this.root.querySelector(".quiz-staff");
    if (!cv) return;
    const box = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = box.width, H = box.height;
    const s = Math.max(8, Math.min(22, H / 15));
    this.staff.layout(0, 0, W, H, s);
    const ink = css("--staff-ink");
    const pad = Math.min(40, W * 0.06);
    this.staff.drawFrame(g, pad, W - pad, ink);
    if (this.note !== null && !this.result) {
      const clef = Staff.clefFor(this.note);
      const fb = this.feedback && performance.now() < this.feedback[2] ? this.feedback : null;
      const col = fb && fb[1] === "var(--red)" ? css("--red") : ink;
      this.staff.drawNote(g, W / 2 + Math.min(40, W * 0.06), this.note, clef, col, ink, 1.25);
    }
  }
}
