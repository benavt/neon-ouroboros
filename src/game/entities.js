import { BOSS_MARGIN, CHARGE_MAX, LINK, NODE_ORBIT, SHIELDS, TAU, TYPES, clamp, distance, turn } from './config.js';

function chain(x, y, angle, count, spacing, bend) {
  const knots = [{ x, y }];
  for (let i = 1; i <= count; i++) {
    const a = angle + bend(i);
    x -= Math.cos(a) * spacing;
    y -= Math.sin(a) * spacing;
    knots.push({ x, y });
  }
  return { knots, spacing, body: knots.slice(0, count).map(p => ({ ...p })) };
}

// Lay down an arc-length history, then interpolate every link between samples.
// This preserves the shape of a fast turn even after the head has left it.
export function follow(entity) {
  const { knots, spacing, body } = entity;
  let d = distance(entity, knots[0]);
  while (d >= spacing) {
    const k = knots[0];
    knots.unshift({
      x: k.x + (entity.x - k.x) * spacing / d,
      y: k.y + (entity.y - k.y) * spacing / d,
    });
    d = distance(entity, knots[0]);
  }
  if (knots.length > body.length + 1) knots.length = body.length + 1;
  const t = d / spacing;
  body[0].x = entity.x;
  body[0].y = entity.y;
  for (let i = 1; i < body.length; i++) {
    const a = knots[i - 1] || knots.at(-1), b = knots[i] || a;
    body[i].x = a.x * t + b.x * (1 - t);
    body[i].y = a.y * t + b.y * (1 - t);
  }
}

export function serpent(w, h, demo) {
  const x = demo ? w * .18 + 70 : w * .51, y = h * (demo ? .72 : .51);
  const angle = demo ? Math.PI / 2 : -.45;
  return {
    x, y, angle, speed: 215, turnRate: 0, dashBuffer: 0, grace: 0,
    ...chain(x, y, angle, 50, LINK, i => demo
      ? -i * 0.038 - 0.42 * Math.sin(i / 5)
      : 1.04 * Math.sin(i / 6) - 0.04),
    charge: CHARGE_MAX, shields: SHIELDS, novas: 2, invulnerable: 2.1,
    dash: 0, cooldown: 0, loopCooldown: 0, snarePreview: null, overdrive: 0, drive: 0, arcTimer: 0,
  };
}

export function enemy(type, x, y, angle, spawning = true) {
  const def = TYPES[type];
  const entity = {
    type, x, y, angle, radius: def.radius, speed: def.speed, phase: Math.random() * TAU,
    spawn: spawning ? 0.75 : 0, graze: 0, grazed: false, nearMiss: false, dead: false, fuse: null,
    hp: type === 'sovereign' ? 4 : 1, immunity: 0,
  };
  if (type === 'sovereign') {
    Object.assign(entity, { attack: 'stalk', attackIn: 2.5, orbit: 0, orbitRadius: NODE_ORBIT });
  }
  if (type === 'centipede') {
    Object.assign(entity, chain(x, y, angle, 19, 13, i => Math.sin(i / 3.4) * 1.2));
  }
  return entity;
}

export function orb(x, y, type = 'energy', speed = 0) {
  const phase = Math.random() * TAU;
  return { x, y, type, phase, vx: Math.cos(phase) * speed, vy: Math.sin(phase) * speed, age: 0 };
}

// The tell locks the trajectory. Shrinking satellites and a pulse give the
// player a full second to leave that line before the core sweeps through.
function moveBoss(g, e, dt, bearing) {
  e.attackIn -= dt;
  if (e.attackIn <= 0) {
    if (e.attack === 'stalk') {
      e.attack = 'windup';
      e.attackIn = 1;
      e.angle = bearing;
      g.events.push({ type: 'gravity_pulse', x: e.x, y: e.y, enemyType: e.type,
        attack: e.attack, angle: e.angle, duration: e.attackIn });
    } else if (e.attack === 'windup') {
      e.attack = 'sweep';
      e.attackIn = .92;
      g.events.push({ type: 'boss_sweep', x: e.x, y: e.y, enemyType: e.type,
        angle: e.angle, duration: e.attackIn });
    } else {
      e.attack = 'stalk';
      e.attackIn = 2.4 + .4 * e.hp;
    }
  }
  const sweep = e.attack === 'sweep', windup = e.attack === 'windup';
  e.orbit += dt * (sweep ? 2.6 : windup ? 3.2 : 1.1);
  const radius = sweep ? 118 : windup ? 54 : NODE_ORBIT;
  e.orbitRadius += clamp(radius - e.orbitRadius, -105 * dt, 105 * dt);
  if (windup) return;
  if (!sweep) {
    const strafe = distance(g.player, e) < 200 ? 1.75 : 0;
    e.angle = turn(e.angle, bearing + strafe, dt * 2.6);
  }
  const travel = (sweep ? 315 : e.speed) * dt;
  e.x = clamp(e.x + Math.cos(e.angle) * travel, BOSS_MARGIN, g.w - BOSS_MARGIN);
  e.y = clamp(e.y + Math.sin(e.angle) * travel, BOSS_MARGIN, g.h - BOSS_MARGIN);
}

export function moveEnemy(g, e, dt) {
  const p = g.player;
  const a = Math.atan2(p.y - e.y, p.x - e.x);
  const phase = e.phase + g.time * 2.6;
  let target = a, agility = 3.5, speed = e.speed * (1 + Math.min(0.8, (g.wave - 1) * 0.085));
  if (e.core) {
    const angle = e.core.orbit + e.offset;
    e.x = e.core.x + Math.cos(angle) * e.core.orbitRadius;
    e.y = e.core.y + Math.sin(angle) * e.core.orbitRadius;
    return;
  }
  if (e.ring && g.time < e.ring.release) {
    e.angle += dt * e.ring.spin;
    e.x = e.ring.x + Math.cos(e.angle) * e.ring.radius;
    e.y = e.ring.y + Math.sin(e.angle) * e.ring.radius;
    return;
  }
  switch (e.type) {
    case 'hunter':
      if (e.leader && !e.leader.dead) {
        // Follow the preceding hunter without bunching up at corners.
        target = Math.atan2(e.leader.y - e.y, e.leader.x - e.x);
        speed *= clamp((distance(e.leader, e) - 18) / 16, 0, 1.65);
        agility = 8;
      } else {
        e.leader = null;
        target += Math.sin(phase) * .28;
      }
      break;
    case 'well':
      e.angle += dt;
      return;
    case 'pinwheel':
      target += Math.sin(phase * 0.45) * 1.25;
      speed *= 1 + Math.max(0, Math.sin(phase * 1.25)) ** 6 * 1.8;
      break;
    case 'weaver':
      if (e.pincerUntil > g.time) {
        target = e.angle + (e.pincerTurn || 0) * dt;
        speed *= 1.55;
      } else {
        target += Math.sin(phase * 1.5) * 1.45;
        agility = 6;
      }
      break;
    case 'centipede':
      target += 1.35 * Math.sin(phase * 1.3);
      agility = 4.6;
      break;
    case 'sovereign':
      return moveBoss(g, e, dt, a);
  }
  e.angle = turn(e.angle, target, dt * agility);
  e.x = clamp(e.x + Math.cos(e.angle) * speed * dt, e.radius, g.w - e.radius);
  e.y = clamp(e.y + Math.sin(e.angle) * speed * dt, e.radius, g.h - e.radius);
  if (e.body) follow(e);
}

export function moveOrb(g, o, dt) {
  o.age += dt;
  const p = g.player;
  const d = distance(o, p);
  const reach = p.overdrive > 0 ? 220 : p.dash > 0 ? 140 : 92;
  const pull = d < reach ? (1 - d / reach) * 920 + 110 : 0;
  o.vx *= 1 - 3 * dt;
  o.vy *= 1 - 3 * dt;
  const approach = Math.min(1, pull * dt / Math.max(1, d));
  o.x = clamp(o.x + o.vx * dt + (p.x - o.x) * approach, 22, g.w - 22);
  o.y = clamp(o.y + o.vy * dt + (p.y - o.y) * approach, 24, g.h - 24);
}
