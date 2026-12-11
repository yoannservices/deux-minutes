window.__dzKey = (code) => { for (const t of ['keydown', 'keyup']) setTimeout(() => document.dispatchEvent(new KeyboardEvent(t, { code, key: code, bubbles: true })), t === 'keyup' ? 90 : 0); }; // simule une touche (boutons du panneau)
window.__dzEsc = () => window.__dzKey('Escape'); // bouton Continuer du menu pause : même effet que la touche Échap
const $ = (id) => document.getElementById(id);
const fmtTime = (s) => { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s - m * 60)).padStart(2, '0')}`; };
const pad7 = (n) => String(Math.max(0, Math.round(n))).padStart(7, '0');
const clean = (t) => String(t).replace(/[  ]/g, ' '); // espaces des milliers (fr-FR)
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NAME = 'Deux Minutes';

/** Panneau de chronométreur : accueil, pause, feuille de temps, sous-écrans. HUD : chrono, score, combo, messages. */
class Hud {
  constructor() {
    this.el = { score: $('score'), chain: $('chain'), time: $('time'), speed: $('speed'), angle: $('angle'), popups: $('popups'), overlay: $('overlay'), card: $('card'), hint: $('hint') };
    this.last = {};
    this.main = null;      // 'title' | 'pause' | 'end' : écran principal
    this.subOpen = false;  // vrai quand Réglages, Records ou Commandes est ouvert
    this.sub = null;
    this.best = 0;
    this.endInfo = null;
    this.helpDone = false; // l'aide en haut à gauche n'apparaît qu'une fois, pendant 8 s
    this.onStart = () => {};
    this.sound = null;
    this.Qm = null;        // module assets/quality.js (même URL que celle de perf.js, donc même Q)
    import(new URL('../../assets/quality.js', document.baseURI).href).then((m) => { this.Qm = m; if (this.subOpen && this.sub === 'settings') this.renderSub(); }).catch(() => {});
    this.el.card.addEventListener('click', (e) => {
      const q = e.target.closest('[data-q]');
      if (q) return this.setQ(q.dataset.q, q.dataset.v);
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) this.act(b.dataset.act);
    });
  }

  set(key, text) { // n'écrit dans le DOM que si la valeur change
    if (this.last[key] !== text) { this.last[key] = text; this.el[key].textContent = text; }
  }

  update({ score, car, timeLeft }) {
    this.set('score', pad7(score.banked));
    const t = Math.max(timeLeft, 0);
    this.set('time', fmtTime(t));
    const low = t <= 15 && t > 0;                         // couleur d'alerte pendant les 15 dernières secondes
    if (this.lowState !== low) { this.lowState = low; this.el.time.classList.toggle('low', low); }
    this.set('speed', String(Math.round(car.speed / 10)));
    this.set('angle', String(Math.round(Math.abs(car.driftAngle) * 57.2958)));
    const chain = score.pending >= 1;
    this.el.chain.style.display = chain ? 'block' : 'none';
    if (chain) this.set('chain', clean(`Combo ×${score.combo.toFixed(1)}  +${Math.round(score.pending).toLocaleString('fr-FR')}${score.inGrace ? '  …' : ''}`));
  }

  popup({ text, kind }) { // palier selon le montant : 1 petit, 2 moyen (1 000+), 3 gros (5 000+)
    const msg = clean(text);
    const n = Number(((msg.match(/\+([\d ]+)$/) || [])[1] || '0').replace(/ /g, ''));
    const tier = n >= 5000 ? 3 : n >= 1000 ? 2 : 1;
    const d = document.createElement('div');
    d.className = `popup ${kind} t${tier}`;
    d.textContent = msg;
    this.el.popups.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }

  // ---- panneau ----
  frame(kicker, content, actions, sheet = false) {
    return `<header><p class="kicker">${esc(kicker)}</p><h1><small class="genre" style="display:block;font-size:max(14px,.32em);letter-spacing:.04em;line-height:1.6">Drift chrono</small>${NAME}</h1></header>${content}<div class="actions">${actions}</div>`;
  }
  btn(act, label, main = false) { return `<button type="button" class="btn${main ? ' main' : ''}" data-act="${act}">${label}</button>`; }

  scoreTable() { // tableau des records : seule la ligne « Toi » reçoit le meilleur score enregistré (driftzone.best), lecture seule
    return `<table class="tbl"><thead><tr><th>Rang</th><th>Nom</th><th>Score</th></tr></thead><tbody>
      <tr class="me"><td>1</td><td>Toi</td><td class="sc">${pad7(this.best)}</td></tr>
      ${[2, 3, 4, 5].map((r) => `<tr><td>${r}</td><td>—</td><td class="sc">0000000</td></tr>`).join('')}
      </tbody></table>`;
  }

  renderMain() {
    this.subOpen = false; this.sub = null;
    this.el.card.className = 'cab';
    document.body.classList.add('menu-open'); // HUD masqué derrière le panneau
    if (this.main === 'title') {
      this.el.card.innerHTML = this.frame('Épreuve de gymkhana · 120 s',
        `<p class="lead">Glisse, enchaîne les virages et frôle les cônes sans les toucher avant la fin du chrono.</p>
         <div class="meta-row"><span>Meilleur score</span><b>${pad7(this.best)}</b></div>`,
        this.btn('start', 'Jouer', true) + this.btn('settings', 'Réglages') + this.btn('commands', 'Commandes'));
    } else if (this.main === 'pause') {
      this.el.card.innerHTML = this.frame('Pause · chrono arrêté', `<p class="lead">La partie est suspendue.</p>`,
        this.btn('resume', 'Continuer', true) + this.btn('restart', 'Recommencer') + this.btn('settings', 'Réglages') + this.btn('commands', 'Commandes'));
    } else if (this.main === 'end') {
      const { total, best, isBest, stats } = this.endInfo;
      const sec = (s) => fmtTime(Math.round(s));
      const sheet = `<table class="sheet-tbl">
        <tr><td>Durée</td><td>${sec(stats.time)}</td></tr>
        <tr><td>Temps en dérapage</td><td>${sec(stats.driftTime)}</td></tr>
        <tr><td>Combo maximum</td><td>×${stats.maxCombo.toFixed(1)}</td></tr>
        <tr><td>Angle maximum</td><td>${Math.round(stats.bestAngle)}°</td></tr>
        <tr><td>Passages frôlés</td><td>${stats.nearMisses}</td></tr>
        <tr><td>Chocs</td><td>${stats.collisions}</td></tr>
        <tr class="total"><td>Score validé</td><td>${pad7(total)}</td></tr>
        <tr><td>${isBest ? 'Nouveau record' : 'Meilleur score'}</td><td>${pad7(best)}</td></tr>
      </table>`;
      this.el.card.className = 'cab sheet';
      this.el.card.innerHTML = this.frame('Feuille de temps', sheet,
        this.btn('restart', 'Rejouer', true) + this.btn('scores', 'Records') + this.btn('commands', 'Commandes'));
    }
    this.el.card.querySelector('.btn')?.focus({ preventScroll: true });
  }

  openSub(name) { this.subOpen = true; this.sub = name; this.renderSub(); }

  renderSub() {
    const cur = document.activeElement, keep = cur && cur.dataset ? (cur.dataset.q ? `[data-q="${cur.dataset.q}"][data-v="${cur.dataset.v}"]` : cur.dataset.act ? `[data-act="${cur.dataset.act}"]` : null) : null;
    const back = `<div class="solo">${this.btn('back', 'Retour', true)}</div>`;
    let kicker, body;
    if (this.sub === 'settings') {
      kicker = 'Réglages';
      const Q = this.Qm ? this.Qm.Q : {};
      const opt = (label, k, cur2, list) => `<div class="opt"><span>${label}</span><div class="seg">${list.map(([v, t]) => `<button type="button" data-q="${k}" data-v="${v}" aria-pressed="${String(cur2) === String(v)}">${t}</button>`).join('')}</div></div>`;
      const muted = this.sound ? this.sound.muted : false;
      body = `<div class="opt"><span>Son</span><div class="seg"><button type="button" data-act="sound" aria-pressed="${!muted}">${muted ? 'Coupé' : 'Activé'}</button></div></div>
        ${opt('Image', 'mode', Q.mode, [['auto', 'Auto'], ['haut', 'Haute'], ['moyen', 'Moyenne'], ['bas', 'Basse']])}
        ${opt('Ombres', 'shadows', Q.shadows ? 1 : 0, [[1, 'Oui'], [0, 'Non']])}
        ${opt('Portée', 'dist', Q.dist, [['court', 'Courte'], ['normal', 'Normale'], ['long', 'Longue']])}
        ${opt('Détails', 'small', Q.small ? 1 : 0, [[1, 'Oui'], [0, 'Non']])}
        ${opt('Images/s', 'fps30', Q.fps30 ? 1 : 0, [[0, '60'], [1, '30']])}`;
    } else if (this.sub === 'scores') {
      kicker = 'Records';
      body = `${this.scoreTable()}
        <p class="small">Enregistré sur cet appareil. Pas de classement en ligne.</p>`;
    } else {
      kicker = 'Commandes';
      const keys = [['Z S Q D', 'rouler, tourner'], ['Flèches', 'comme ZQSD'], ['Espace', 'frein à main'], ['R', 'recommencer'], ['C', 'changer de vue'], ['Échap', 'pause'], ['M', 'son']];
      body = `<ul class="keys">${keys.map(([k, t]) => `<li><kbd>${esc(k)}</kbd><span>${esc(t)}</span></li>`).join('')}</ul>
        <p class="small">Manette : RT gaz · LT frein · stick gauche direction · A frein à main · X recommencer · Start pause</p>`;
    }
    this.el.card.className = 'cab';
    this.el.card.innerHTML = `<header><h1>${esc(kicker)}</h1></header>${body}${back}`; // un seul titre : le nom de la page
    if (keep) this.el.card.querySelector(keep)?.focus({ preventScroll: true });
    else this.el.card.querySelector('[data-act="back"]')?.focus({ preventScroll: true });
  }

  setQ(k, v) { // même effet que le panneau ⚙ commun : Q, save(), événement gamesettings
    const m = this.Qm; if (!m) return;
    const Q = m.Q;
    if (k === 'mode' || k === 'dist') Q[k] = v; else if (k === 'fps30') Q.fps30 = v === '1'; else Q[k] = v === '1';
    m.save(); dispatchEvent(new CustomEvent('gamesettings', { detail: { ...Q } }));
    this.renderSub();
  }

  act(name) {
    switch (name) {
      case 'start': return this.onStart();
      case 'resume': return window.__dzEsc();
      case 'restart': return window.__dzKey('KeyR');
      case 'settings': case 'scores': case 'commands': return this.openSub(name);
      case 'back': return this.back();
      case 'sound': if (this.sound) this.sound.toggleMute(); return this.renderSub();
    }
  }

  back() { // Échap dans un sous-écran : retour à l'écran principal
    if (!this.subOpen) return;
    this.subOpen = false; this.sub = null;
    this.renderMain();
  }

  showStart(best) {
    this.best = best; this.main = 'title'; this.helpDone = false;
    document.body.classList.add('home');
    this.renderMain();
    this.el.overlay.classList.remove('hidden');
  }

  showEnd(total, best, isBest, stats) {
    this.best = Math.max(this.best, best);
    this.endInfo = { total, best, isBest, stats }; this.main = 'end';
    this.renderMain();
    this.el.overlay.classList.remove('hidden');
  }

  showPause() {
    this.main = 'pause';
    this.renderMain();
    this.el.overlay.classList.remove('hidden');
  }

  hideOverlay() {
    this.subOpen = false; this.sub = null; this.main = null;
    document.body.classList.remove('home', 'menu-open');
    this.el.overlay.classList.add('hidden');
    if (!this.helpDone) { // aide : 8 s après le départ, puis masquée
      this.helpDone = true;
      this.el.hint.classList.remove('gone');
      setTimeout(() => this.el.hint.classList.add('gone'), 8000);
    }
  }
}
