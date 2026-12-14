import { NODE_ORBIT, TAU, WAVE_DURATION, clamp, distance } from './config.js';
import { enemy, orb } from './entities.js';

function add(g, type, x, y, angle, spawning = true) {
  const heading = angle ?? Math.atan2(g.player.y - y, g.player.x - x);
  const e = enemy(type, x, y, heading, spawning);
  g.enemies.push(e);
  return e;
}

export function populate(g) {
  // The opening formation leaves a clean launch lane and two early loop targets.
  const formation = [
    ['well', .79, .26], ['well', .18, .72],
    ['centipede', .265, .30, .32], ['centipede', .78, .68, 3.55],
    ['weaver', .10, .43], ['weaver', .37, .82], ['weaver', .92, .5],
    ['pinwheel', .33, .15], ['pinwheel', .63, .78], ['pinwheel', .89, .83],
    ['pinwheel', .065, .59], ['pinwheel', .68, .39],
    ['hunter', .43, .225], ['hunter', .47, .18], ['hunter', .49, .24],
    ['hunter', .69, .56], ['hunter', .73, .52], ['hunter', .74, .60],
    ['hunter', .29, .61], ['hunter', .25, .55], ['hunter', .26, .65],
  ];
  for (const [type, u, v, a] of formation) add(g, type, u * g.w, v * g.h, a, false);
  for (const [u, v, angle, n] of [
    [.55,.48,-.55,5], [.74,.85,-.3,4], [.075,.27,-.6,4], [.31,.72,-.4,4],
    [.89,.36,1.35,3], [.48,.73,1.9,4], [.18,.43,.45,3],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = angle + i * 0.12;
      g.orbs.push(orb(u * g.w + 28 * i * Math.cos(a), v * g.h + 28 * i * Math.sin(a)));
    }
  }
  g.orbs.push(orb(g.w * .56, g.h * .16, 'drive'), orb(g.w * .09, g.h * .81, 'nova'));
}

// Keep the best separated fallback on crowded boards, never the last roll.
function spawnPoint(g, margin, safe = 295) {
  let best, merit = -Infinity;
  for (let i = 0; i < 18; i++) {
    const spot = { x: margin + Math.random() * (g.w - margin * 2),
      y: margin + Math.random() * (g.h - margin * 2) };
    let clearance = distance(spot, g.player) - safe;
    for (const e of g.enemies) clearance = Math.min(clearance, distance(spot, e) - 78);
    if (clearance >= 0) return spot;
    if (clearance > merit) { best = spot; merit = clearance; }
  }
  return best;
}

function apex(g) {
  const { x, y } = spawnPoint(g, 145, 365);
  const core = add(g, 'sovereign', x, y);
  for (let i = 0; i < 4; i++) {
    const offset = i * TAU / 4;
    const node = add(g, 'pinwheel', x + Math.cos(offset) * NODE_ORBIT, y + Math.sin(offset) * NODE_ORBIT);
    Object.assign(node, { core, offset });
  }
}

function train(g, n) {
  const span = (n - 1) * 17;
  const { x, y } = spawnPoint(g, span + 36, 270 + span);
  const a = Math.atan2(g.player.y - y, g.player.x - x);
  let leader = null;
  for (let i = 0; i < n; i++) {
    const offset = span - i * 34;
    const e = add(g, 'hunter', x + Math.cos(a) * offset, y + Math.sin(a) * offset, a);
    e.leader = leader;
    leader = e;
  }
}

function ring(g, n) {
  const center = spawnPoint(g, 130, 350);
  const ring = { ...center, spin: g.wave % 2 ? 1.28 : -1.28, radius: 85, release: g.time + 3.3 };
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    add(g, 'pinwheel', center.x + Math.cos(a) * ring.radius,
      center.y + Math.sin(a) * ring.radius, a).ring = ring;
  }
}

function pincer(g, n) {
  const p = g.player;
  const horizontal = Math.min(p.x, g.w - p.x) > Math.min(p.y, g.h - p.y);
  const length = horizontal ? g.w : g.h, width = horizontal ? g.h : g.w;
  const middle = clamp(horizontal ? p.y : p.x, 130, width - 130);
  for (const edge of [54, length - 54]) {
    // A player tucked into a corner still gets an escape lane by the wall.
    const close = Math.abs(edge - (horizontal ? p.x : p.y)) < 245;
    const center = close ? (middle < width / 2 ? width - 125 : 125) : middle;
    for (let i = 0; i < n; i++) {
      const flank = center + (i - (n - 1) / 2) * 72;
      const e = add(g, 'weaver', horizontal ? edge : flank, horizontal ? flank : edge);
      e.pincerUntil = g.time + 2.6;
    }
  }
}

export function waves(g, dt) {
  g.waveTime += dt;
  g.spawnIn -= dt;
  g.orbIn -= dt;
  if (g.waveTime >= WAVE_DURATION) {
    g.waveTime -= WAVE_DURATION;
    g.wave++;
    const boss = g.wave % 3 === 0;
    g.events.push({ type: 'wave_start', wave: g.wave, boss });
    // Keep one Apex encounter at a time. An undefeated boss retreats when
    // its successor arrives, without granting kills or dropping loot.
    if (boss) {
      g.enemies = g.enemies.filter(e => e.type !== 'sovereign' && !e.core);
      apex(g);
    } else if (g.enemies.length <= 37) {
      if (g.wave % 3 === 2) pincer(g, 3);
      else ring(g, 6);
    }
    g.spawnIn = boss ? 3.5 : 2;
  }
  if (g.orbIn <= 0 && g.orbs.length < 30) {
    const { x, y } = spawnPoint(g, 100);
    const a = Math.random() * TAU;
    for (let i = 0; i < 4; i++) {
      g.orbs.push(orb(x + 24 * i * Math.cos(a), y + 24 * i * Math.sin(a)));
    }
    g.orbIn = 1.3;
  }
  // Reserve five slots for the next core and its satellites.
  const limit = Math.min(24 + 3 * g.wave, 39);
  if (g.spawnIn > 0 || g.enemies.length >= limit) return;
  const count = type => g.enemies.filter(e => e.type === type).length;
  const pattern = g.pack++ % 6;
  if (pattern === 0 || pattern === 3) train(g, Math.min(5 + g.wave, 8, 43 - g.enemies.length));
  else if (pattern === 1 && count('well') < 2) {
    const { x, y } = spawnPoint(g, 130);
    add(g, 'well', x, y);
  } else if (pattern === 4 && count('centipede') < 2) {
    const { x, y } = spawnPoint(g, 104);
    add(g, 'centipede', x, y);
  } else if (pattern === 2) ring(g, 5);
  else pincer(g, 2);
  // Refill faster after a successful clear, leave space between crowded sets.
  g.spawnIn = Math.max(1.1, 2.1 - .085 * g.wave) * (g.enemies.length < 14 ? .62 : 1);
}
