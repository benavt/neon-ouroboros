import { CHARGE_MAX, COMBO_TIME, MAX_NOVAS, SHIELDS, WAVE_DURATION } from '../game/config.js';

const $ = id => document.getElementById(id);
const format = n => n.toLocaleString('en-US', {minimumIntegerDigits: 6});
function set(id, value) {
  const element = $(id);
  if (element.textContent !== String(value)) element.textContent = value;
}
function meter(id, fraction) {
  $(id).style.transform = 'scaleX(' + Math.max(0, Math.min(1, fraction)).toFixed(3) + ')';
}
function icons(container, icon, n) {
  for (let i = 0; i < n; i++) $(container).insertAdjacentHTML('beforeend', '<svg><use href="#' + icon + '"/></svg>');
}
function charges(container, count) {
  Array.from($(container).children).forEach((node, i) => node.classList.toggle('spent', i >= count));
}
function load(key) {
  try { return localStorage.getItem('ouroboros.' + key); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem('ouroboros.' + key, String(value)); } catch { /* private browsing */ }
}

const directions = {
  KeyW: [0,-1], ArrowUp: [0,-1], KeyS: [0,1], ArrowDown: [0,1],
  KeyA: [-1,0], ArrowLeft: [-1,0], KeyD: [1,0], ArrowRight: [1,0],
};

export class UI {
  constructor(actions) {
    this.input = {};
    this.keys = new Set();
    this.best = Number(load('best')) || 0;
    this.muted = load('mute') === 'true';
    this.actions = actions;
    this.mode = 'attract';
    icons('shields', 'shield', SHIELDS);
    icons('novas', 'star', MAX_NOVAS);
    this.bind();
    this.audio();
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
    $('sound').onclick = () => { this.muted = !this.muted; this.audio(); };
    const full = () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    };
    $('fullscreen').onclick = full;
    $('fullscreen').hidden = !document.fullscreenEnabled;
    $('wave-call').onanimationend = () => { $('wave-call').hidden = true; };
    $('touch-boost').onpointerdown = () => { this.input.dash = true; };
    $('touch-nova').onpointerdown = () => { this.input.nova = true; };

    window.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const code = e.code;
      if (code === 'KeyF') return full();
      if (code === 'KeyM') { this.muted = !this.muted; this.audio(); return; }
      if ((code === 'Enter' || code === 'Space') && e.target instanceof HTMLButtonElement &&
          e.target.matches(':focus-visible') && this.mode !== 'playing') return;
      if (code === 'Escape' || code === 'KeyP') return actions.pause();
      if (this.mode !== 'playing') {
        if (code === 'Enter' || code === 'Space') { e.preventDefault(); start(); }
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
        this.input.target = null;
        stick.style.cssText = 'opacity:.84;bottom:auto;left:' + e.clientX + 'px;top:' + e.clientY + 'px;transform:translate(-50%,-50%)';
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
      const shift = Math.min(1, stick.clientWidth * .32 / Math.max(d, 1));
      stick.firstElementChild.style.transform = 'translate(' + x * shift + 'px,' + y * shift + 'px)';
    };
    arena.onpointerup = arena.onpointercancel = e => {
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

  show(g) {
    this.mode = g.mode;
    this.resetInput();
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    $('cabinet').dataset.mode = g.mode;
    $('menu').hidden = g.mode !== 'attract';
    $('hud').hidden = $('touch').hidden = $('pause').hidden = g.mode !== 'playing';
    $('results').hidden = !['paused', 'gameover'].includes(g.mode);
    $('wave-call').hidden = true;
    if (g.mode === 'paused' || g.mode === 'gameover') {
      const over = g.mode === 'gameover';
      set('result-heading', over ? 'Game over' : 'Paused');
      set('again', over ? 'Retry' : 'Resume');
      set('summary-caption', over ? 'Final score' : 'Score');
      set('total', format(g.score));
      set('best', format(this.best));
      set('peak', '×' + g.stats.peak);
      set('loops', g.stats.enclosures);
      set('grazes', g.stats.grazes);
    }
  }

  update(g, fps) {
    if (g.mode !== 'attract' && g.score > this.best) {
      this.best = g.score;
      save('best', this.best);
    }
    if (g.mode !== this.mode) this.show(g);
    if (g.mode !== 'playing') return;
    const p = g.player;
    set('score', format(g.score));
    set('record', format(this.best));
    set('combo', '×' + g.multiplier);
    set('wave', String(g.wave).padStart(2,'0'));
    set('performance', fps + ' FPS');
    meter('decay', g.multiplier > 1 ? g.comboTime / COMBO_TIME : 0);
    meter('phase', g.waveTime / WAVE_DURATION);
    meter('boost', p.overdrive ? 1 : p.charge / CHARGE_MAX);
    meter('drive', p.overdrive ? p.overdrive / 5 : p.drive / 100);
    $('drive').closest('.weapons').classList.toggle('active', p.overdrive > 0);
    charges('shields', p.shields);
    charges('novas', p.novas);
    for (const event of g.events) {
      if (event.type === 'wave_start') {
        set('wave-call', event.boss ? 'Sovereign' : 'Wave ' + g.wave);
        $('wave-call').hidden = false;
      }
    }
  }
}
