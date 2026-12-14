import { STEP, arenaSize } from './game/config.js';
import { createGame, resizeGame, step } from './game/engine.js';
import { Display } from './render/display.js';
import { AudioEngine } from './audio/audio.js';
import { UI } from './ui/ui.js';

const canvas = document.getElementById('arena');
const renderer = new Display(canvas);
const audio = new AudioEngine();
let game, previous = performance.now(), sample = previous, fps = 0, accumulator = 0;

function resize() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const { w, h } = arenaSize(width, height);
  if (!game) game = createGame(w, h, true);
  else resizeGame(game, w, h);
  const scale = Math.min(devicePixelRatio, 1600 / Math.max(width, height), 2);
  renderer.resize(game, Math.round(width * scale), Math.round(height * scale));
  renderer.draw(game);
}

function launch(demo = false) {
  if (!demo) audio.unlock();
  audio.reset();
  game = createGame(game.w, game.h, demo);
  renderer.reset(game);
  ui.show(game);
  ui.update(game, fps);
  renderer.draw(game);
  accumulator = 0;
  previous = performance.now();
}

const ui = new UI({
  start: () => launch(),
  home: () => launch(true),
  mute(value) {
    audio.muted = value;
    audio.level();
  },
  state: () => game,
  pause() {
    if (game.mode !== 'playing' && game.mode !== 'paused') return;
    audio.paused = game.mode === 'playing';
    audio.level();
    game.mode = audio.paused ? 'paused' : 'playing';
    ui.show(game);
    previous = performance.now();
  },
});

window.__GAME_DEBUG__ = () => ({
  mode: game.mode, score: game.score, multiplier: game.multiplier, wave: game.wave,
  enemies: game.enemies.length, orbs: game.orbs.length, serpentLength: game.player.body.length,
  fps, boosts: game.stats.boosts, novas: game.stats.novas,
  grazes: game.stats.grazes, enclosures: game.stats.enclosures, kills: game.stats.kills,
  shields: game.player.shields, charge: Math.round(game.player.charge), novaCharges: game.player.novas,
  muted: audio.muted,
});

function frame(now) {
  const elapsed = Math.max(0, Math.min(.1, (now - previous) / 1000));
  previous = now;

  if (now - sample >= 500) {
    fps = Math.round(renderer.frames * 1000 / (now - sample));
    renderer.frames = 0;
    sample = now;
  }
  if (game.mode === 'playing' || game.mode === 'attract') {
    accumulator += elapsed;
    let dirty = false;
    while (accumulator >= STEP - 0.0012) {
      step(game, ui.input, STEP);
      renderer.update(game, STEP);
      audio.update(game);
      ui.update(game, fps);
      dirty = true;
      accumulator = Math.max(0, accumulator - STEP);
      if (game.mode === 'gameover') break;
    }
    if (dirty) renderer.draw(game);
  }
  requestAnimationFrame(frame);
}

resize();
window.addEventListener('resize', resize);
requestAnimationFrame(frame);
