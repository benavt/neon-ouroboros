import { CHARGE_MAX, COMBO_TIME, DASH_COST, MAX_NOVAS, TYPES, clamp, distance, turn } from './config.js';
import { follow, moveEnemy, moveOrb, orb, serpent } from './entities.js';
import { populate, waves } from './waves.js';

export function createGame(w, h, demo = false) {
  const game = {
    w, h, mode: demo ? 'attract' : 'playing', player: serpent(w, h, demo),
    enemies: [], orbs: [], events: [], time: 0, slow: 0, freeze: 0, timeScale: 1,
    score: 0, multiplier: 1, comboTime: 0, wave: 1, waveTime: 0, spawnIn: 0.8,
    orbIn: 1, pack: 0, pulseIn: 1.6, autoDash: 0.95, autoNova: 6.2,
    stats: { kills: 0, grazes: 0, boosts: 0, novas: 0, enclosures: 0, peak: 1 },
  };
  populate(game);
  return game;
}

export function resizeGame(g, w, h) {
  const sx = w / g.w, sy = h / g.h;
  for (const e of [g.player, ...g.enemies, ...g.orbs]) {
    // Translate articulated histories with the head. Scaling their offsets
    // would stretch links and change loop geometry on device rotation.
    const dx = e.x * (sx - 1), dy = e.y * (sy - 1);
    e.x += dx;
    e.y += dy;
    if (e.body) {
      for (const point of [...e.body, ...e.knots]) {
        point.x += dx;
        point.y += dy;
      }
    }
  }
  g.w = w;
  g.h = h;
}

function emit(g, type, at, props = {}) {
  g.events.push({ type, x: at.x, y: at.y, ...props });
}

function combo(g, amount = 1) {
  g.comboTime = COMBO_TIME;
  g.multiplier = Math.min(99, g.multiplier + amount);
  g.stats.peak = Math.max(g.stats.peak, g.multiplier);
}

function charge(g, amount) {
  const p = g.player;
  p.charge = Math.min(CHARGE_MAX, p.charge + amount);
  if (p.overdrive > 0) return;
  p.drive += amount;
  if (p.drive >= 100) {
    p.drive = 0;
    p.overdrive = 5;
    p.arcTimer = 0;
    emit(g, 'overdrive', p);
  }
}

function strike(g, e, cause) {
  if (e.dead || (e.fuse !== null && cause !== 'loop')) return;
  if (cause !== 'loop' && e.immunity > 0) return;
  if (cause !== 'loop' && --e.hp > 0) {
    e.immunity = 0.45;
    emit(g, 'armor', e);
    return;
  }
  e.dead = true;
  const def = TYPES[e.type];
  combo(g, cause === 'shield' ? 0 : 1);
  const points = def.points * g.multiplier * (cause === 'loop' ? 4 : 1);
  g.score += points;
  g.stats.kills++;
  emit(g, 'kill', e, { color: def.color, kind: e.type, cause, points, body: e.body });
  if (cause !== 'shield') charge(g, 5);
  const drop = g.stats.kills % 12 === 0 ? 'nova' : g.stats.kills % 5 === 0 ? 'drive' : 'energy';
  g.orbs.push(orb(e.x, e.y, drop, 105), orb(e.x, e.y, 'energy', 175));
}

function nova(g) {
  const p = g.player;
  if (p.novas === 0) return;
  p.novas--;
  g.stats.novas++;
  emit(g, 'nova', p, { radius: 340 });
  g.freeze = .045;
  g.slow = .24;
  p.invulnerable = Math.max(p.invulnerable, .65);
  for (const e of g.enemies) {
    if (distance(p, e) < 340) strike(g, e, 'nova');
  }
}

function demoInput(g, dt) {
  const p = g.player;
  g.autoDash -= dt;
  g.autoNova -= dt;
  // Follow a moving point on the outer oval, cutting in toward nearby prey.
  const a = Math.atan2((p.y / g.h - .5) / .36, (p.x / g.w - .5) / .396) + .43;
  let x = g.w * (.5 + .396 * Math.cos(a)), y = g.h * (.5 + .36 * Math.sin(a));
  const prey = g.enemies.find(e => !e.spawn && distance(e, { x, y }) < 110);
  if (prey && distance(p, prey) > 38 && g.autoDash < .42) {
    x = prey.x;
    y = prey.y;
  }
  const dash = g.autoDash <= 0, pulse = g.autoNova <= 0;
  if (dash) g.autoDash = 1.85;
  if (pulse) {
    p.novas = 1;
    g.autoNova = 7;
  }
  return { target: { x, y }, dash, nova: pulse };
}

function steer(g, input, dt) {
  const p = g.player;
  for (const key of ['invulnerable', 'dash', 'cooldown', 'loopCooldown', 'overdrive']) {
    p[key] = Math.max(0, p[key] - dt);
  }
  p.charge = Math.min(CHARGE_MAX, p.charge + 11 * dt);
  let a = p.angle;
  if (input.dx || input.dy) a = Math.atan2(input.dy || 0, input.dx || 0);
  else if (input.target && distance(input.target, p) > 7) {
    a = Math.atan2(input.target.y - p.y, input.target.x - p.x);
  }
  if (input.dash && !p.cooldown && (p.charge >= DASH_COST || p.overdrive)) {
    p.dash = .205;
    p.cooldown = .46;
    if (!p.overdrive) p.charge -= DASH_COST;
    g.stats.boosts++;
    emit(g, 'dash', p, { angle: a });
  }
  if (input.nova) nova(g);
  if (p.x < 22 && Math.cos(a) < 0 || p.x > g.w - 22 && Math.cos(a) > 0) a = Math.PI - a;
  if (p.y < 22 && Math.sin(a) < 0 || p.y > g.h - 22 && Math.sin(a) > 0) a = -a;
  p.angle = turn(p.angle, a, dt * (p.dash ? 14 : 8.6));
  p.speed = p.dash ? 665 : p.overdrive ? 248 : 215;
  p.x += Math.cos(p.angle) * dt * p.speed;
  p.y += Math.sin(p.angle) * dt * p.speed;
  for (const e of g.enemies) {
    if (e.type !== 'well' || e.dead || e.spawn || p.dash) continue;
    const d = distance(p, e);
    if (d < 178) {
      const gravity = 69 * (1 - d / 178) * dt / Math.max(1, d);
      p.x += (e.x - p.x) * gravity;
      p.y += (e.y - p.y) * gravity;
    }
  }
  if (p.x < 12 || p.x > g.w - 12) p.angle = Math.PI - p.angle;
  if (p.y < 12 || p.y > g.h - 12) p.angle = -p.angle;
  p.x = clamp(p.x, 12, g.w - 12);
  p.y = clamp(p.y, 12, g.h - 12);
  follow(p);
}

export function inside(point, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

function checkLoop(g) {
  const p = g.player;
  if (p.loopCooldown) return;
  for (let i = p.body.length - 1; i > 12; i--) {
    if (distance(p, p.body[i]) > 21) continue;
    const polygon = p.body.slice(0, i + 1);
    const caught = g.enemies.filter(e => !e.dead && e.fuse === null &&
      (inside(e, polygon) || e.body?.some(segment => inside(segment, polygon))));
    if (!caught.length) continue;
    p.loopCooldown = .6;
    p.invulnerable = Math.max(p.invulnerable, .55);
    g.freeze = .055;
    g.slow = .31;
    g.stats.enclosures++;
    combo(g, 3 + caught.length);
    charge(g, 24);
    caught.forEach((e, index) => { e.fuse = Math.min(index * .045, .45); });
    const center = polygon.reduce((c, pt) => ({ x: c.x + pt.x / polygon.length, y: c.y + pt.y / polygon.length }), {x: 0, y: 0});
    emit(g, 'enclosure_detonate', center, {
      polygon: polygon.map(pt => ({ ...pt })), count: caught.length, multiplier: g.multiplier,
    });
    break;
  }
}

function collect(g, dt) {
  const p = g.player;
  g.orbs = g.orbs.filter(o => {
    moveOrb(g, o, dt);
    if (distance(o, p) > 21) return o.age < 26;
    const points = (o.type === 'energy' ? 50 : 200) * g.multiplier;
    g.score += points;
    g.comboTime = COMBO_TIME;
    if (o.type === 'nova') p.novas = Math.min(MAX_NOVAS, p.novas + 1);
    charge(g, o.type === 'drive' ? 30 : 3);
    if (p.body.length < 88) p.body.push({ ...p.body.at(-1) });
    emit(g, 'pickup', o, { kind: o.type, points });
    return false;
  });
}

function contact(g, e) {
  const p = g.player;
  let closest = e, d = distance(e, p);
  if (e.body) {
    for (const segment of e.body) {
      const dist = distance(p, segment);
      if (dist < d) { closest = segment; d = dist; }
    }
  }
  const gap = d - e.radius - 8;
  if (gap < 12 && p.dash > 0) {
    strike(g, e, 'dash');
  } else if (gap < 0 && !p.invulnerable && !e.immunity) {
    if (g.mode === 'attract') { strike(g, e, 'demo'); return; }
    p.shields--;
    p.invulnerable = 2.25;
    g.multiplier = 1;
    g.comboTime = 0;
    g.freeze = .085;
    g.slow = .33;
    emit(g, 'player_hit', p);
    for (const nearby of g.enemies) {
      if (distance(p, nearby) < 125 || nearby === e) strike(g, nearby, 'shield');
    }
    if (p.shields <= 0) {
      g.mode = 'gameover';
      emit(g, 'game_over', p);
    }
  } else if (gap > 0 && gap < 26 && !e.graze && !p.dash) {
    e.graze = 2.5;
    g.stats.grazes++;
    charge(g, 17);
    combo(g);
    g.score += 100 * g.multiplier;
    if (!g.slow) { g.freeze = .018; g.slow = .145; }
    emit(g, 'graze', p, { target: { x: closest.x, y: closest.y }, multiplier: g.multiplier });
  }
}

function combat(g, dt) {
  const p = g.player;
  p.arcTimer -= dt;
  g.pulseIn -= dt;
  for (const e of g.enemies) {
    if (e.dead || g.mode === 'gameover') continue;
    if (e.fuse !== null) {
      e.fuse -= dt;
      if (e.fuse <= 0) strike(g, e, 'loop');
      continue;
    }
    e.spawn = Math.max(0, e.spawn - dt);
    if (e.spawn) continue;
    e.graze = Math.max(0, e.graze - dt);
    e.immunity = Math.max(0, e.immunity - dt);
    moveEnemy(g, e, dt);
    if (g.pulseIn <= 0 && (e.type === 'well' || e.type === 'sovereign')) emit(g, 'gravity_pulse', e);
    if (p.overdrive && p.arcTimer <= 0 && distance(p, e) < 175 && !e.immunity) {
      emit(g, 'arc', p, { target: { x: e.x, y: e.y } });
      strike(g, e, 'arc');
      p.arcTimer = .27;
    }
    if (!e.dead) contact(g, e);
  }
  if (g.pulseIn <= 0) g.pulseIn = 2.8;
  g.enemies = g.enemies.filter(e => !e.dead);
}

// Consume events after each fixed update. Dash and nova are edge-triggered,
// so keep them queued during the few frozen ticks of an impact.
export function step(g, input, dt) {
  g.events.length = 0;
  if (g.mode !== 'attract' && g.mode !== 'playing') return;
  if (g.freeze > 0) {
    g.freeze -= dt;
    g.timeScale = 0;
    return;
  }
  g.timeScale = g.slow > 0 ? .48 : 1;
  g.slow = Math.max(0, g.slow - dt);
  dt *= g.timeScale;
  g.time += dt;
  g.comboTime -= dt;
  if (g.comboTime <= 0 && g.multiplier > 1) {
    g.multiplier--;
    g.comboTime = .65;
  }
  steer(g, g.mode === 'attract' ? demoInput(g, dt) : input, dt);
  input.dash = input.nova = false;
  checkLoop(g);
  collect(g, dt);
  combat(g, dt);
  if (g.mode !== 'gameover') waves(g, dt);
}
