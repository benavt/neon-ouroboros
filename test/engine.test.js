import test from 'node:test';
import assert from 'node:assert/strict';
import { LINK, STEP, TAU, WAVE_DURATION } from '../src/game/config.js';
import { createGame, resizeGame, step } from '../src/game/engine.js';
import { enemy, orb } from '../src/game/entities.js';

function arena() {
  const g = createGame(1280, 720);
  g.orbs = [];
  g.enemies = [];
  g.spawnIn = g.orbIn = Infinity;
  g.player.invulnerable = 0;
  return g;
}

test('tail crossing chains only enclosed enemies, once each', () => {
  const g = arena(), p = g.player;
  const n = 36, radius = n * LINK / TAU;
  const center = { x: 540, y: 320 };
  p.knots = Array.from({ length: n + 1 }, (_, i) => ({
    x: center.x + radius * Math.cos(i * TAU / n),
    y: center.y - radius * Math.sin(i * TAU / n),
  }));
  p.body = p.knots.slice(0, n).map(k => ({ ...k }));
  Object.assign(p, p.knots[0], { angle: Math.PI / 2 });
  const outside = enemy('pinwheel', 860, 220, 0, false);
  g.enemies = [enemy('hunter', 555, 321, 0, false), enemy('weaver', 535, 299, 0, false), outside];
  step(g, {}, STEP);
  const loop = g.events.find(e => e.type === 'enclosure_detonate');
  assert.equal(loop.count, 2);
  assert.equal(g.stats.kills, 1);
  const start = loop.polygon[0].x;
  for (let i = 0; i < 18; i++) step(g, {}, STEP);
  assert.equal(loop.polygon[0].x, start);
  assert.equal(g.stats.enclosures, 1);
  assert.equal(g.stats.kills, 2);
  assert.deepEqual(g.enemies, [outside]);
  assert.ok(g.multiplier >= 8);
});

test('large pickup batches can grow the tail faster than its path history', () => {
  const g = arena(), p = g.player;
  g.orbs = Array.from({length: 48}, () => orb(p.x, p.y));
  for (let i = 0; i < 120; i++) step(g, {}, STEP);
  assert.equal(p.body.length, 88);
  assert.ok(p.body.every(s => Number.isFinite(s.x + s.y)));
  assert.ok(g.score > 0);
});

test('a graze grants charge and slow motion without repeating each tick', () => {
  const g = arena(), p = g.player;
  p.charge = 5;
  g.enemies = [enemy('hunter', p.x + 15, p.y + 30, 0, false)];
  step(g, {}, STEP);
  assert.ok(p.charge > 20 && g.slow > 0 && g.freeze > 0);
  for (let i = 0; i < 5; i++) step(g, {}, STEP);
  assert.equal(g.stats.grazes, 1);
  assert.equal(p.shields, 3);
  assert.equal(g.multiplier, 2);
});

test('queued actions survive hitstop and consume resources once', () => {
  const g = arena();
  const controls = { dash: true, nova: true };
  g.freeze = STEP * 2;
  g.enemies = [enemy('hunter', g.player.x + 120, g.player.y, 0, false)];
  for (let i = 0; i < 20; i++) step(g, controls, STEP);
  assert.equal(g.stats.boosts, 1);
  assert.equal(g.stats.novas, 1);
  assert.equal(g.player.novas, 1);
  assert.equal(g.stats.kills, 1);
});

test('dash cuts a centipede segment without shield damage', () => {
  const g = arena(), p = g.player;
  const rival = enemy('centipede', p.x + 155, p.y, 0, false);
  rival.knots[10] = {x: p.x, y: p.y};
  rival.knots[11] = {x: p.x, y: p.y};
  g.enemies.push(rival);
  step(g, { dash: true }, STEP);
  assert.equal(g.stats.kills, 1);
  assert.equal(p.shields, 3);
});

test('final shield ends the run and freezes scoring', () => {
  const g = arena(), p = g.player;
  p.shields = 1;
  g.enemies = [enemy('hunter', p.x, p.y, 0, false)];
  step(g, {}, STEP);
  assert.equal(g.mode, 'gameover');
  assert.ok(g.events.some(e => e.type === 'game_over'));
  const score = g.score;
  step(g, { nova: true }, STEP);
  assert.equal(g.score, score);
  assert.equal(g.stats.novas, 0);
});

test('wave three brings the sovereign and preserves the run on resize', () => {
  const g = arena();
  g.wave = 2;
  g.waveTime = WAVE_DURATION;
  step(g, {}, STEP);
  assert.equal(g.wave, 3);
  assert.ok(g.events.some(e => e.type === 'wave_start' && e.boss));
  assert.ok(g.enemies.some(e => e.type === 'sovereign'));
  resizeGame(g, 720, 1450);
  const [a,b] = g.player.knots;
  assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - LINK) < 1e-6);
  step(g, {dx: 1}, STEP);
  assert.ok(g.player.x < 720 && g.player.y < 1450);
  assert.equal(g.wave, 3);
});
