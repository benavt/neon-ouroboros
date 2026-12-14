import { CHARGE_MAX, COMBO_TIME, DASH_COST, MAX_NOVAS, SHIELDS, WAVE_DURATION } from '../game/config.js';

const $ = id => document.getElementById(id);
const scoreFormat = new Intl.NumberFormat('en-US', { minimumIntegerDigits: 6 });
const format = n => scoreFormat.format(n);
const two = n => String(n).padStart(2, '0');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const FEVER = 32;
const SVG = 'http://www.w3.org/2000/svg';

function set(id, value) {
  const element = $(id);
  if (element.textContent !== String(value)) element.textContent = value;
}

// Keep the plain text for assistive technology. Reuse the glyphs across ticks.
function digits(id, value) {
  const label = $(id);
  let strip = label.nextElementSibling;
  if (!strip) {
    strip = document.createElementNS(SVG, 'svg');
    strip.setAttribute('aria-hidden', 'true');
    label.after(strip);
  } else if (label.textContent === value) return;
  label.textContent = value;
  let x = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    const glyph = strip.children[i] || strip.appendChild(document.createElementNS(SVG, 'use'));
    glyph.setAttribute('href', '#d' + (char === ',' ? 'comma' : char === '×' ? 'times' : char));
    glyph.setAttribute('transform', 'translate(' + (x + 2.5) + ' 0) skewX(-10)');
    x += char === ',' ? 10 : 24;
  }
  while (strip.childElementCount > value.length) strip.lastElementChild.remove();
  strip.setAttribute('viewBox', '0 0 ' + (x - 4) + ' 28');
}

function meter(id, fraction) {
  const bar = $(id);
  const scale = 'scaleX(' + Number(Math.max(0, Math.min(1, fraction)).toFixed(3)) + ')';
  if (bar.style.transform !== scale) bar.style.transform = scale;
}

function cells(id, fraction, full) {
  const fill = $(id);
  const empty = ((1 - Math.max(0, Math.min(1, fraction))) * 100).toFixed(2) + '%';
  if (fill.style.getPropertyValue('--empty') !== empty) fill.style.setProperty('--empty', empty);
  fill.parentElement.classList.toggle('full', full);
}

function icons(container, icon, n) {
  for (let i = 0; i < n; i++) $(container).insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#' + icon + '"/></svg>');
}
function charges(container, count) {
  const row = $(container);
  if (row.dataset.count === String(count)) return;
  row.dataset.count = count;
  row.setAttribute('aria-label', count + ' of ' + row.childElementCount);
  for (let i = 0; i < row.childElementCount; i++) row.children[i].classList.toggle('spent', i >= count);
}
function load(key) {
  try { return localStorage.getItem('ouroboros.' + key); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem('ouroboros.' + key, String(value)); } catch { /* private browsing */ }
}

function loadRuns(best) {
  try {
    const runs = JSON.parse(load('runs'));
    if (Array.isArray(runs)) {
      return runs.filter(r => Number.isSafeInteger(r?.score) && r.score >= 0 &&
        (r.wave === null || (Number.isSafeInteger(r.wave) && r.wave > 0)))
        .sort((a, b) => b.score - a.score).slice(0, 5);
    }
  } catch { /* Fall back to the original single-score save. */ }
  const runs = best ? [{ score: best, wave: null }] : [];
  save('runs', JSON.stringify(runs));
  return runs;
}

const directions = {
  KeyW: [0,-1], ArrowUp: [0,-1], KeyS: [0,1], ArrowDown: [0,1],
  KeyA: [-1,0], ArrowLeft: [-1,0], KeyD: [1,0], ArrowRight: [1,0],
};

export class UI {
  constructor(actions) {
    this.keys = new Set();
    const best = Number(load('best'));
    this.best = Number.isSafeInteger(best) && best > 0 ? best : 0;
    this.runs = loadRuns(this.best);
    this.best = Math.max(this.best, this.runs[0]?.score || 0);
    this.muted = load('mute') === 'true';
    this.actions = actions;
    this.mode = 'attract';
    this.resetInput();
    icons('shields', 'shield', SHIELDS);
    icons('novas', 'star', MAX_NOVAS);
    $('performance').hidden = new URLSearchParams(location.search).get('debug') !== '1';
    $('best-run').setAttribute('aria-expanded', load('collapsed') !== 'true');
    this.bestBadge();
    this.bind();
    this.audio();
  }

  bestBadge() {
    $('best-run').hidden = !this.best;
    set('best', format(this.best));
    $('best-run').setAttribute('aria-label', 'Best run ' + format(this.best));
  }

  audio() {
    this.actions.mute(this.muted);
    $('sound').classList.toggle('muted', this.muted);
    $('sound').setAttribute('aria-label', this.muted ? 'Enable audio' : 'Mute audio');
    save('mute', this.muted);
  }

  resetInput() {
    this.keys.clear();
    this.stickId = null;
    this.input = { dx: 0, dy: 0, dash: false, nova: false, target: null };
    $('stick').removeAttribute('style');
    $('stick').firstElementChild.removeAttribute('style');
  }

  keyDirection() {
    this.input.dx = this.input.dy = 0;
    for (const code of this.keys) {
      this.input.dx += directions[code][0];
      this.input.dy += directions[code][1];
    }
  }

  bind() {
    const actions = this.actions;
    const start = () => this.mode === 'paused' ? actions.pause() : actions.start();
    $('start-btn').onclick = $('again').onclick = start;
    $('pause').onclick = actions.pause;
    $('home').onclick = actions.home;
    $('best-run').onclick = () => {
      const collapse = $('best-run').getAttribute('aria-expanded') === 'true';
      $('best-run').setAttribute('aria-expanded', !collapse);
      save('collapsed', collapse);
    };
    $('sound').onclick = () => { this.muted = !this.muted; this.audio(); };
    const full = () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    };
    $('fullscreen').onclick = full;
    $('fullscreen').hidden = !document.fullscreenEnabled;
    document.addEventListener('fullscreenchange', () => {
      $('fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen');
    });
    $('wave-call').onanimationend = () => { $('wave-call').hidden = true; };
    $('touch-boost').onpointerdown = () => { this.input.dash = true; };
    $('touch-nova').onpointerdown = () => { this.input.nova = true; };

    window.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const code = e.code;
      if (code === 'F3') {
        e.preventDefault();
        $('performance').hidden = !$('performance').hidden;
        return;
      }
      if (code === 'KeyF') return full();
      if (code === 'KeyM') return $('sound').click();
      if (code === 'Escape' || code === 'KeyP') return actions.pause();
      if (this.mode !== 'playing') {
        if (code === 'Enter' || code === 'Space') {
          if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return;
          e.preventDefault();
          start();
        }
        return;
      }
      if (code in directions) {
        this.keys.add(code);
        this.input.target = null;
        this.keyDirection();
      } else if (code.startsWith('Shift')) this.input.dash = true;
      else if (code === 'KeyE' || code === 'Space') this.input.nova = true;
      else return;
      e.preventDefault();
    });
    window.addEventListener('keyup', e => {
      if (this.keys.delete(e.code)) this.keyDirection();
    });
    const arena = $('arena');
    arena.oncontextmenu = e => e.preventDefault();
    const aim = e => {
      const g = actions.state();
      this.input.target = { x: e.clientX / arena.clientWidth * g.w, y: e.clientY / arena.clientHeight * g.h };
    };
    const stick = $('stick');
    arena.onpointerdown = e => {
      if (this.mode !== 'playing') return;
      if (e.pointerType === 'touch') {
        if (this.stickId != null) return;
        this.stickId = e.pointerId;
        this.origin = { x: e.clientX, y: e.clientY };
        this.radius = stick.clientWidth * .32;
        this.input.target = null;
        stick.style.cssText = 'opacity:.95;bottom:auto;left:' + e.clientX + 'px;top:' + e.clientY + 'px;transform:translate(-50%,-50%)';
        arena.setPointerCapture(e.pointerId);
      } else {
        aim(e);
        if (e.button === 0) this.input.dash = true;
        if (e.button === 2) this.input.nova = true;
      }
    };
    arena.onpointermove = e => {
      if (this.mode !== 'playing') return;
      if (e.pointerType !== 'touch') return aim(e);
      if (e.pointerId !== this.stickId) return;
      const x = e.clientX - this.origin.x, y = e.clientY - this.origin.y;
      const d = Math.hypot(x, y);
      if (d > 4) { this.input.dx = x; this.input.dy = y; }
      else this.input.dx = this.input.dy = 0;
      // Follow long drags so reversing never requires retracing the entire swipe.
      const shift = Math.min(1, this.radius / Math.max(d, 1));
      if (d > this.radius) {
        this.origin.x = e.clientX - x * shift;
        this.origin.y = e.clientY - y * shift;
        stick.style.left = this.origin.x + 'px';
        stick.style.top = this.origin.y + 'px';
      }
      stick.firstElementChild.style.transform = 'translate(' + x * shift + 'px,' + y * shift + 'px)';
    };
    arena.onpointerup = arena.onpointercancel = arena.onlostpointercapture = e => {
      if (this.stickId !== e.pointerId) return;
      this.stickId = null;
      stick.removeAttribute('style');
      stick.firstElementChild.removeAttribute('style');
      this.keyDirection();
    };
    window.addEventListener('blur', () => {
      if (this.mode === 'playing') actions.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'playing') actions.pause();
    });
  }

  results(g) {
    const over = g.mode === 'gameover';
    if (over && !this.entry) {
      this.entry = { score: g.score, wave: g.wave };
      this.runs.unshift(this.entry);
      this.runs.sort((a, b) => b.score - a.score);
      this.runs.length = Math.min(5, this.runs.length);
      save('runs', JSON.stringify(this.runs));
    }
    set('result-heading', over ? 'Game over' : 'Paused');
    set('again-text', over ? 'Play again' : 'Resume');
    set('summary-wave', 'Wave ' + two(g.wave));
    set('summary-caption', over ? 'Final score' : 'Score');
    $('new-record').hidden = g.score <= this.priorBest;
    digits('total', format(g.score));
    set('peak', '×' + g.stats.peak);
    set('loops', g.stats.enclosures);
    set('grazes', g.stats.grazes);
    set('kills', g.stats.kills);
    const table = $('ranks');
    table.replaceChildren();
    for (let i = 0; i < 5; i++) {
      const row = table.insertRow();
      const run = this.runs[i];
      if (over && run === this.entry) row.className = 'current';
      row.insertCell().textContent = two(i + 1);
      row.insertCell().textContent = run?.wave ? two(run.wave) : '—';
      row.insertCell().textContent = run ? format(run.score) : '—';
    }
  }

  show(g) {
    if (g.mode === 'playing' && this.mode !== 'paused') {
      this.priorBest = this.best;
      this.lastCombo = 1;
      this.entry = null;
    }
    this.pulse?.cancel();
    this.mode = g.mode;
    this.resetInput();
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    $('cabinet').dataset.mode = g.mode;
    $('menu').hidden = g.mode !== 'attract';
    $('hud').hidden = $('touch').hidden = $('pause').hidden = g.mode !== 'playing';
    $('results').hidden = !['paused', 'gameover'].includes(g.mode);
    $('wave-call').hidden = true;
    if (g.mode === 'attract') this.bestBadge();
    if (g.mode === 'paused' || g.mode === 'gameover') this.results(g);
  }

  callout(kind, text) {
    const call = $('wave-call');
    if (!call.hidden && (call.dataset.kind === 'boss' || (kind === 'chain' && call.dataset.kind !== 'chain'))) return;
    set('wave-call', text);
    call.dataset.kind = kind;
    call.hidden = false;
    for (const animation of call.getAnimations()) animation.currentTime = 0;
  }

  update(g, fps) {
    if (g.mode !== 'attract' && g.score > this.best) {
      this.best = g.score;
      save('best', this.best);
    }
    if (g.mode !== this.mode) this.show(g);
    if (g.mode !== 'playing') return;
    const p = g.player;
    const driving = p.overdrive > 0;
    digits('score', format(g.score));
    digits('record', format(this.best));
    digits('wave', two(g.wave));
    if (!$('performance').hidden) set('performance', fps + ' FPS');
    meter('decay', g.multiplier > 1 ? g.comboTime / COMBO_TIME : 0);
    meter('phase', g.waveTime / WAVE_DURATION);
    cells('boost', driving ? 1 : p.charge / CHARGE_MAX, driving || p.charge >= CHARGE_MAX);
    cells('drive', driving ? p.overdrive / 5 : p.drive / 100, driving || p.drive >= 100);
    $('drive').closest('.weapons').classList.toggle('active', driving);
    $('touch-boost').classList.toggle('depleted', p.cooldown > 0 || (!driving && p.charge < DASH_COST));
    $('touch-nova').classList.toggle('depleted', !p.novas);
    charges('shields', p.shields);
    charges('novas', p.novas);

    const combo = $('combo').parentElement;
    digits('combo', '×' + g.multiplier);
    combo.parentElement.classList.toggle('hot', g.multiplier >= 10);
    combo.parentElement.classList.toggle('fever', g.multiplier >= FEVER);
    if (g.multiplier > this.lastCombo && !reducedMotion.matches) {
      this.pulse?.cancel();
      this.pulse = combo.animate([
        { transform: 'scale(1.18)', color: 'white' },
        { transform: 'scale(1)' },
      ], { duration: 230, easing: 'ease-out' });
    }
    if (g.multiplier >= FEVER && this.lastCombo < FEVER) this.callout('fever', '×' + g.multiplier + ' Fever');
    this.lastCombo = g.multiplier;
    for (const event of g.events) {
      if (event.type === 'wave_start') {
        if (event.boss) this.callout('boss', 'Boss · Sovereign');
        else this.callout('wave', 'Wave ' + two(g.wave));
      } else if (event.type === 'enclosure_detonate' && event.count >= 3) {
        this.callout('chain', 'Ouroboros · ' + event.count + ' caught');
      }
    }
  }
}
