import {
  CHARGE_MAX, COMBO_MAX, COMBO_TIME, DASH_COST, GRAZE_WINDOW, MAX_NOVAS,
  SHIELDS, SHIELD_STEP, TYPES, clamp, distance, turn,
} from './config.js';
import { follow, moveEnemy, moveOrb, orb, serpent } from './entities.js';
import { populate, waves } from './waves.js';

export function createGame(w, h, demo = false) {
  const game = {
    w, h, mode: demo ? 'attract' : 'playing', player: serpent(w, h, demo),
    enemies: [], orbs: [], events: [], time: 0, slow: 0, freeze: 0, timeScale: 1,
    score: 0, multiplier: 1, comboTime: 0, fever: false, nextShield: SHIELD_STEP, shieldLevel: 1,
    grazeChain: 0, grazeTime: 0, tension: 0, speedTier: 1,
    wave: 1, waveTime: 0, spawnIn: .8,
    orbIn: 1, pack: 0, pulseIn: 1.6, autoDash: 0.95, autoNova: 6.2,
    stats: { kills: 0, grazes: 0, boosts: 0, novas: 0, enclosures: 0, peak: 1,
      bestChain: 0, bosses: 0, recharges: 0 },
  };
  populate(game);
  if (demo) game.coil = { x: w * .18, y: h * .72, sign: 1, until: 2.7 };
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
  // Shared ring centers must move once, regardless of surviving satellites.
  for (const ring of new Set(g.enemies.map(e => e.ring).filter(Boolean))) {
    ring.x *= sx;
    ring.y *= sy;
  }
  if (g.coil) { g.coil.x *= sx; g.coil.y *= sy; }
  g.w = w;
  g.h = h;
}

function emit(g, type, at, props = {}) {
  g.events.push({ type, x: at.x, y: at.y, ...props });
}

function overdrive(g) {
  const p = g.player;
  p.drive = 0;
  p.overdrive = 5;
  p.arcTimer = 0;
  emit(g, 'overdrive', p, { fever: g.fever, duration: p.overdrive, multiplier: g.multiplier });
}

function combo(g, amount = 1) {
  g.comboTime = COMBO_TIME;
  g.multiplier = Math.min(COMBO_MAX, g.multiplier + amount);
  g.stats.peak = Math.max(g.stats.peak, g.multiplier);
  if (g.multiplier === COMBO_MAX && !g.fever) {
    g.fever = true;
    overdrive(g);
  }
}

function charge(g, amount) {
  const p = g.player;
  p.charge = Math.min(CHARGE_MAX, p.charge + amount);
  if (p.overdrive > 0) return;
  p.drive += amount;
  if (p.drive >= 100) overdrive(g);
}

function award(g, base) {
  const p = g.player;
  const points = base * g.multiplier * (p.overdrive || g.fever ? 2 : 1);
  g.score += points;
  while (g.score >= g.nextShield) {
    if (p.shields > 0 && p.shields < SHIELDS) {
      p.shields++;
      g.stats.recharges++;
      emit(g, 'shield_recharge', p, { shields: p.shields, milestone: g.nextShield });
    }
    // The gaps widen with each milestone, even at full shields.
    g.shieldLevel++;
    g.nextShield += SHIELD_STEP * g.shieldLevel;
  }
  return points;
}

function strike(g, e, cause) {
  const loop = cause === 'loop';
  // A node shares its core's activation tick, even before its own update.
  if (e.dead || (e.core || e).spawn || (!loop && (e.fuse !== null || e.immunity > 0))) return;
  const guard = !loop && e.type === 'sovereign' &&
    g.enemies.find(n => n.core === e && !n.dead && n.fuse === null);
  if (guard) strike(g, guard, cause);
  else e.hp = loop ? 0 : e.hp - 1;
  if (e.hp > 0) {
    e.immunity = .45;
    emit(g, 'armor', e, { enemyType: e.type, hp: e.hp, shielded: !!guard, cause });
    return;
  }
  e.dead = true;
  const def = TYPES[e.type];
  combo(g, cause === 'shield' ? 0 : 1);
  const points = award(g, def.points * (loop ? 4 : 1));
  g.stats.kills++;
  emit(g, 'kill', e, { color: def.color, kind: e.type, enemyType: e.type,
    cause, points, body: e.body, multiplier: g.multiplier, fever: g.fever,
    shieldNode: !!e.core });
  if (cause !== 'shield') charge(g, 5);
  if (e.type === 'sovereign') {
    g.stats.bosses++;
    g.freeze = Math.max(g.freeze, .085);
    g.slow = Math.max(g.slow, .38);
    // Enclosing the core bypasses every layer of armor, collapsing the ring.
    for (const node of g.enemies) {
      if (node.core === e && !node.dead && node.fuse === null) node.fuse = .12;
    }
    g.orbs.push(orb(e.x, e.y, 'drive', 245), orb(e.x, e.y, 'nova', 180));
  }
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
  if (g.coil && g.time > g.coil.until) g.coil = null;
  const probe = { x: p.x + Math.cos(p.angle) * 17, y: p.y + Math.sin(p.angle) * 17 };
  const danger = !p.invulnerable && !p.dash && g.enemies.some(e =>
    !e.spawn && !e.immunity && e.fuse === null && distance(probe, nearestPart(probe, e)) < e.radius + 12);
  const ready = !p.cooldown && (p.overdrive || p.charge >= DASH_COST);
  const evade = danger && ready;
  // Pick a fixed center so a pursuing train crosses into the circle while
  // the head turns. During fever, hunt drops and dash through the next pack.
  if (!g.coil && !p.overdrive && !p.dash && !p.loopCooldown) {
    let best = 0;
    for (const e of g.enemies) {
      if (e.spawn || e.fuse !== null || e.core || distance(p, e) > 235 ||
          Math.min(e.x, g.w - e.x, e.y, g.h - e.y) < 105) continue;
      const d = distance(p, e);
      let value = e.type === 'well' || e.type === 'sovereign' ? 3 : 1;
      value -= Math.abs(d - 82) / 86;
      for (const other of g.enemies) if (other !== e && distance(e, other) < 95) value++;
      if (value <= best) continue;
      best = value;
      const side = Math.cos(p.angle) * (e.y - p.y) - Math.sin(p.angle) * (e.x - p.x);
      g.coil = { x: e.x, y: e.y, sign: side < 0 ? -1 : 1, until: g.time + 3.4 };
    }
  }
  if (g.coil) {
    if (evade) g.autoDash = 1.65;
    const c = g.coil, d = distance(p, c);
    const radial = Math.atan2(p.y - c.y, p.x - c.x);
    const correction = clamp((d - 70) / 55, -1.25, 1.25);
    const angle = radial + c.sign * (Math.PI / 2 + correction);
    return { dx: Math.cos(angle), dy: Math.sin(angle), dash: evade };
  }

  let target = { x: g.w / 2, y: g.h / 2 }, best = Infinity;
  for (const item of [...g.orbs, ...g.enemies]) {
    if (item.spawn || item.dead || item.fuse != null) continue;
    const d = distance(p, item);
    if (d < 48) continue;
    const ahead = ((item.x - p.x) * Math.cos(p.angle) + (item.y - p.y) * Math.sin(p.angle)) / d;
    const cost = d + 100 * (1 - ahead) - (item.type === 'drive' ? 90 : 0);
    if (cost < best) { target = item; best = cost; }
  }
  const dash = evade || (g.autoDash <= 0 && ready);
  const pulse = g.autoNova <= 0 && p.novas && g.enemies.some(e => !e.spawn && distance(p, e) < 240);
  if (dash) g.autoDash = 1.65;
  if (pulse) g.autoNova = 8;
  return { target, dash, nova: pulse };
}

function steer(g, input, dt) {
  const p = g.player;
  for (const key of ['invulnerable', 'dash', 'cooldown', 'loopCooldown', 'overdrive']) {
    p[key] = Math.max(0, p[key] - dt);
  }
  p.charge = Math.min(CHARGE_MAX, p.charge + 11 * dt);
  let a = p.angle;
  const aim = input.target && distance(input.target, p) > 7;
  if (aim) a = Math.atan2(input.target.y - p.y, input.target.x - p.x);
  if (input.dx || input.dy) {
    const axis = Math.atan2(input.dy || 0, input.dx || 0);
    a = aim ? turn(axis, a, .18) : axis;
  }
  p.dashBuffer = input.dash ? .1 : Math.max(0, p.dashBuffer - dt);
  if (p.dashBuffer && !p.cooldown && (p.charge >= DASH_COST || p.overdrive)) {
    p.dashBuffer = 0;
    p.dash = .205;
    p.cooldown = .46;
    if (!p.overdrive) p.charge -= DASH_COST;
    g.stats.boosts++;
    emit(g, 'dash', p, { angle: a });
  }
  if (input.nova) nova(g);
  if (p.x < 22 && Math.cos(a) < 0 || p.x > g.w - 22 && Math.cos(a) > 0) a = Math.PI - a;
  if (p.y < 22 && Math.sin(a) < 0 || p.y > g.h - 22 && Math.sin(a) > 0) a = -a;
  g.speedTier = Math.min(5, 1 + Math.floor(g.multiplier / 8) + Math.floor((g.wave - 1) / 2));
  const bonus = (g.speedTier - 1) * 8;
  const agility = p.dash ? 15 : 9.4 + bonus / 30;
  const delta = turn(p.angle, a, Math.PI) - p.angle;
  const desired = clamp(delta / dt, -agility, agility);
  const accel = (p.dash ? 450 : 205) * dt;
  p.turnRate += clamp(desired - p.turnRate, -accel, accel);
  // Never carry angular momentum past the requested heading.
  if (Math.abs(delta) < Math.abs(p.turnRate * dt)) p.turnRate = delta / dt;
  p.angle += p.turnRate * dt;
  p.speed = (p.dash ? 665 : p.overdrive ? 248 : 215) + bonus;
  p.x += Math.cos(p.angle) * dt * p.speed;
  p.y += Math.sin(p.angle) * dt * p.speed;
  for (const e of g.enemies) {
    if (e.type !== 'well' || e.dead || e.spawn || e.fuse !== null || p.dash) continue;
    const d = distance(p, e);
    if (d < 178) {
      const gravity = 69 * (1 - d / 178) * dt / Math.max(1, d);
      p.x += (e.x - p.x) * gravity;
      p.y += (e.y - p.y) * gravity;
    }
  }
  if (p.x < 12 || p.x > g.w - 12) { p.angle = Math.PI - p.angle; p.turnRate = 0; }
  if (p.y < 12 || p.y > g.h - 12) { p.angle = -p.angle; p.turnRate = 0; }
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

function touchesEdge(point, a, b, radius) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const x = point.x - a.x, y = point.y - a.y;
  const t = clamp((x * dx + y * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return (x - dx * t) ** 2 + (y - dy * t) ** 2 <= radius * radius;
}

function caughtBy(polygon, bounds, point, radius) {
  if (point.x < bounds.left - radius || point.x > bounds.right + radius ||
      point.y < bounds.top - radius || point.y > bounds.bottom + radius) return false;
  if (inside(point, polygon)) return true;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (touchesEdge(point, polygon[j], polygon[i], radius)) return true;
  }
  return false;
}

function checkLoop(g) {
  const p = g.player;
  if (p.loopCooldown) return;
  for (let i = p.body.length - 1; i > 12; i--) {
    if (!touchesEdge(p, p.body[i - 1], p.body[i], 26)) continue;
    const polygon = p.body.slice(0, i + 1);
    // A straight reversal has a seam too. Require a real pocket before
    // granting the magnetic rim, which catches partially enclosed targets.
    let twiceArea = 0;
    const bounds = { left: p.x, right: p.x, top: p.y, bottom: p.y };
    for (let j = 1; j <= i; j++) {
      const a = polygon[j - 1], b = polygon[j];
      twiceArea += (a.x - p.x) * (b.y - p.y) - (b.x - p.x) * (a.y - p.y);
      bounds.left = Math.min(bounds.left, b.x);
      bounds.right = Math.max(bounds.right, b.x);
      bounds.top = Math.min(bounds.top, b.y);
      bounds.bottom = Math.max(bounds.bottom, b.y);
    }
    if (Math.abs(twiceArea) < 2200) continue;
    const caught = g.enemies.filter(e => !e.dead && !e.spawn && e.fuse === null &&
      (caughtBy(polygon, bounds, e, Math.min(11, e.radius * .7)) ||
        e.body?.some(segment => caughtBy(polygon, bounds, segment, 7))));
    if (!caught.length) continue;
    p.loopCooldown = .6;
    p.invulnerable = Math.max(p.invulnerable, .55);
    g.freeze = .055;
    g.slow = .31;
    g.stats.enclosures++;
    g.coil = null;
    combo(g, 3 + caught.length);
    charge(g, 24);
    caught.forEach((e, index) => { e.fuse = Math.min(index * .045, .45); });
    const center = polygon.reduce((c, pt) => ({ x: c.x + pt.x / polygon.length, y: c.y + pt.y / polygon.length }), {x: 0, y: 0});
    emit(g, 'enclosure_detonate', center, {
      polygon: polygon.map(pt => ({ ...pt })), count: caught.length, multiplier: g.multiplier,
      boss: caught.some(e => e.type === 'sovereign'),
    });
    break;
  }
}

function collect(g, dt) {
  const p = g.player;
  g.orbs = g.orbs.filter(o => {
    moveOrb(g, o, dt);
    if (distance(o, p) > 21) return o.age < 26;
    const points = award(g, o.type === 'energy' ? 50 : 200);
    g.comboTime = COMBO_TIME;
    if (o.type === 'nova') p.novas = Math.min(MAX_NOVAS, p.novas + 1);
    charge(g, o.type === 'drive' ? 30 : 3);
    if (p.body.length < 88) p.body.push({ ...p.body.at(-1) });
    emit(g, 'pickup', o, { kind: o.type, points });
    return false;
  });
}

function nearestPart(p, e) {
  if (!e.body) return e;
  let closest = e, d = distance(e, p);
  for (const segment of e.body) {
    const dist = distance(p, segment);
    if (dist < d) { closest = segment; d = dist; }
  }
  return closest;
}

function graze(g, e, closest, gap) {
  const p = g.player;
  if (!e.grazed && !e.graze) {
    e.graze = .9;
    e.grazed = true;
    g.stats.grazes++;
    g.grazeTime = GRAZE_WINDOW;
    g.grazeChain++;
    g.stats.bestChain = Math.max(g.stats.bestChain, g.grazeChain);
    const bonus = Math.min(8, g.grazeChain - 1);
    combo(g);
    charge(g, 18 + bonus);
    const points = award(g, 100 + bonus * 25);
    if (!g.slow) { g.freeze = .012; g.slow = .085; }
    emit(g, 'graze', p, { target: { x: closest.x, y: closest.y },
      enemyType: e.type, enemyX: e.x, enemyY: e.y, gap, points,
      chain: g.grazeChain, multiplier: g.multiplier });
  }
  // A single approach can cross the outer graze band and the lethal edge
  // several ticks apart. Tighten time once, without awarding a second graze.
  if (gap < 5 && !e.nearMiss && !p.invulnerable && !g.tension) {
    e.nearMiss = true;
    g.tension = .72;
    g.slow = Math.max(g.slow, .19);
    emit(g, 'near_miss', p, { target: { x: closest.x, y: closest.y }, enemyType: e.type, gap });
  }
}

function contact(g, e) {
  const p = g.player;
  const closest = nearestPart(p, e);
  const gap = distance(closest, p) - e.radius - 8;
  if (gap > 40) { e.grazed = false; e.nearMiss = false; }
  if (gap < 12 && p.dash > 0) {
    strike(g, e, 'dash');
  } else if (gap < 0 && !p.invulnerable && !e.immunity) {
    // Keep the title alive on a missed dodge, without awarding a free kill.
    if (g.mode === 'attract') { p.invulnerable = .5; return; }
    p.shields--;
    p.invulnerable = 2.25;
    p.grace = .35;
    g.grazeChain = g.grazeTime = 0;
    g.multiplier = 1;
    g.fever = false;
    g.comboTime = 0;
    g.freeze = .085;
    g.slow = .33;
    emit(g, 'player_hit', p, { enemyType: e.type, shields: p.shields });
    for (const nearby of g.enemies) {
      if (distance(p, nearby) < 125 || nearby === e) strike(g, nearby, 'shield');
    }
    if (p.shields <= 0) {
      g.mode = 'gameover';
      emit(g, 'game_over', p);
    }
  } else if (gap >= 0 && gap < 26 && !p.dash && !e.immunity) {
    graze(g, e, closest, gap);
  }
}

function combat(g, dt) {
  const p = g.player;
  p.arcTimer -= dt;
  g.pulseIn -= dt;
  // Don't pop a second shield the instant the halo fades inside a crowd.
  if (!p.invulnerable && p.grace > 0) {
    const blocked = g.enemies.some(e => !e.dead && !e.spawn && e.fuse === null &&
      distance(p, nearestPart(p, e)) < e.radius + 14);
    p.grace = blocked ? Math.max(0, p.grace - dt) : 0;
    if (p.grace) p.invulnerable = dt;
  }
  for (const e of g.enemies) {
    if (e.dead || g.mode === 'gameover') continue;
    if (e.fuse !== null) {
      e.fuse -= dt;
      if (e.fuse <= 0) strike(g, e, 'loop');
      continue;
    }
    if (e.core) {
      e.spawn = e.core.spawn;
      if (e.spawn) continue;
    } else if (e.spawn) {
      // Hold the visible warning ring if the player arrives during the tell.
      // Check the entire rival tail and the boss's initial satellite orbit.
      const unsafe = e.radius + (e.type === 'sovereign' ? 115 : 54);
      if (distance(p, nearestPart(p, e)) < unsafe) {
        e.spawn = Math.max(.18, e.spawn - dt);
      } else e.spawn = Math.max(0, e.spawn - dt);
      if (e.spawn) continue;
    }
    e.graze = Math.max(0, e.graze - dt);
    e.immunity = Math.max(0, e.immunity - dt);
    moveEnemy(g, e, dt);
    if (g.pulseIn <= 0 && e.type === 'well') emit(g, 'gravity_pulse', e, { enemyType: e.type });
    if (p.overdrive && p.arcTimer <= 0 && distance(p, e) < 175 && !e.immunity) {
      emit(g, 'arc', p, { target: { x: e.x, y: e.y }, enemyType: e.type });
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
  if ((g.mode !== 'attract' && g.mode !== 'playing') || !(dt > 0)) return;
  if (g.freeze > 0) {
    g.freeze = Math.max(0, g.freeze - dt);
    g.timeScale = 0;
    return;
  }
  g.timeScale = g.tension > .53 ? .26 : g.slow > 0 ? .48 : 1;
  g.tension = Math.max(0, g.tension - dt);
  g.slow = Math.max(0, g.slow - dt);
  dt *= g.timeScale;
  g.time += dt;
  g.grazeTime = Math.max(0, g.grazeTime - dt);
  if (!g.grazeTime) g.grazeChain = 0;
  g.comboTime = Math.max(0, g.comboTime - dt);
  if (g.comboTime <= 0 && g.multiplier > 1) {
    g.multiplier--;
    g.fever = false;
    g.comboTime = .65;
  }
  steer(g, g.mode === 'attract' ? demoInput(g, dt) : input, dt);
  input.dash = input.nova = false;
  checkLoop(g);
  collect(g, dt);
  combat(g, dt);
  if (g.mode !== 'gameover') waves(g, dt);
}
