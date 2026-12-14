import { NODE_ORBIT, TAU, WAVE_DURATION, clamp, distance } from './config.js';
import { enemy, orb } from './entities.js';

// Reserve the entire rotating gate, including its largest tell and camera kick.
// Shift each formation as a unit so telegraphs still match activation points.
function safeY(g, x, y, pad) {
  const rail = x < 280 + pad || x > g.w - 280 - pad;
  return clamp(y, (rail ? 122 : 102) + pad, g.h - (rail ? 95 : 0) - pad);
}

function fitGroup(g, points, pad) {
  let down = -Infinity, up = Infinity;
  for (const { x, y } of points) {
    down = Math.max(down, safeY(g, x, 0, pad) - y);
    up = Math.min(up, safeY(g, x, g.h, pad) - y);
  }
  const dy = clamp(0, down, up);
  for (const p of points) p.y += dy;
}

function add(g, type, x, y, angle, spawning = true) {
  if (!spawning) y = safeY(g, x, y, 34);
  const heading = angle ?? Math.atan2(g.player.y - y, g.player.x - x);
  const e = enemy(type, x, y, heading, spawning);
  if (e.body) {
    // The rival's initial spline can extend well beyond the jaw's gate.
    fitGroup(g, [e, ...e.body, ...e.knots], spawning ? 58 : 34);
  }
  g.enemies.push(e);
  return e;
}

// Walk a curved tangent with a changing stride. Longer ribbons split into
// a small cluster at the bend. Translate the whole path at the walls so
// individual pickups never flatten into a row along the boundary.
function ribbon(g, x, y, angle, n, bend) {
  const points = [];
  const cluster = n >= 5 ? Math.floor(n / 2) : -1;
  for (let i = 0; i < n; i++) {
    if (i === cluster) {
      const offset = 25 * Math.sign(bend);
      points.push({ x: x - Math.sin(angle) * offset, y: y + Math.cos(angle) * offset });
      continue;
    }
    points.push({ x, y });
    const stride = 22 + Math.random() * 17;
    x += Math.cos(angle) * stride;
    y += Math.sin(angle) * stride;
    angle += bend * (.7 + Math.random() * .6);
  }
  const xs = points.map(p => p.x);
  const dx = clamp(0, 38 - Math.min(...xs), g.w - 38 - Math.max(...xs));
  for (const p of points) p.x += dx;
  fitGroup(g, points, 23);
  for (const p of points) g.orbs.push(orb(p.x, p.y));
}

export function populate(g) {
  // The opening formation leaves a clean launch lane and two early loop targets.
  const formation = [
    ['well', .775, .215], ['well', .18, .72],
    ['centipede', .265, .30, .32], ['centipede', .81, .62, 3.92],
    ['weaver', .085, .43], ['weaver', .38, .86], ['weaver', .91, .36],
    ['pinwheel', .33, .15], ['pinwheel', .63, .78], ['pinwheel', .89, .83],
    ['pinwheel', .065, .59], ['pinwheel', .68, .39],
    ['hunter', .43, .225], ['hunter', .47, .18], ['hunter', .49, .24],
    ['hunter', .675, .55], ['hunter', .705, .495], ['hunter', .75, .47],
    ['hunter', .305, .60], ['hunter', .255, .545], ['hunter', .26, .65],
  ];
  for (const [type, u, v, a] of formation) add(g, type, u * g.w, v * g.h, a, false);
  for (const [u, v, angle, n, bend] of [
    [.55,.48,-.82,6,.28], [.71,.86,-.07,4,-.42], [.075,.27,-.92,3,.53],
    [.30,.76,-.87,5,.45], [.905,.45,1.12,3,.46], [.515,.71,1.37,3,.55],
    [.17,.43,.62,3,-.45],
  ]) {
    ribbon(g, u * g.w, v * g.h, angle, n, bend);
  }
  for (const [u, v, kind] of [[.56, .16, 'drive'], [.09, .81, 'nova']]) {
    g.orbs.push(orb(g.w * u, safeY(g, g.w * u, g.h * v, 26), kind));
  }
}

// Keep the best separated fallback on crowded boards, never the last roll.
function spawnPoint(g, margin, safe = 295, separation = 78, pad = 58) {
  let best, merit = -Infinity;
  for (let i = 0; i < 18; i++) {
    const spot = { x: margin + Math.random() * (g.w - margin * 2),
      y: margin + Math.random() * (g.h - margin * 2) };
    spot.y = safeY(g, spot.x, spot.y, pad);
    let clearance = distance(spot, g.player) - safe;
    for (const e of g.enemies) clearance = Math.min(clearance, distance(spot, e) - separation);
    if (clearance >= 0) return spot;
    if (clearance > merit) { best = spot; merit = clearance; }
  }
  return best;
}

function apex(g) {
  const { x, y } = spawnPoint(g, 145, 365, 155, NODE_ORBIT + 66);
  const core = add(g, 'sovereign', x, y);
  core.spawn = 1.15;
  for (let i = 0; i < 4; i++) {
    const offset = i * TAU / 4;
    const node = add(g, 'pinwheel', x + Math.cos(offset) * NODE_ORBIT, y + Math.sin(offset) * NODE_ORBIT);
    Object.assign(node, { core, offset, spawn: core.spawn });
  }
}

function train(g, n, chase) {
  const span = (n - 1) * 17;
  const { x, y } = spawnPoint(g, span + 58, 270 + span, 78, span + 58);
  const a = Math.atan2(g.player.y - y, g.player.x - x);
  const bend = Math.random() < .5 ? -1 : 1;
  let leader = null;
  for (let i = 0; i < n; i++) {
    const offset = span - i * 34;
    const side = bend * 42 * Math.sin(i * Math.PI / (n - 1));
    const type = chase && !leader ? 'weaver' : 'hunter';
    const e = add(g, type, x + Math.cos(a) * offset - Math.sin(a) * side,
      y + Math.sin(a) * offset + Math.cos(a) * side, a);
    e.spawn += i * .055;
    e.leader = leader;
    leader = e;
  }
}

function ring(g, n) {
  const center = spawnPoint(g, 143, 350, 163, 143);
  const ring = { ...center, spin: Math.random() < .5 ? 1.28 : -1.28, radius: 85, release: g.time + 3.3 };
  const phase = Math.random() * TAU;
  for (let i = 0; i < n; i++) {
    const a = phase + TAU * i / n;
    add(g, 'pinwheel', center.x + Math.cos(a) * ring.radius,
      center.y + Math.sin(a) * ring.radius, a).ring = ring;
  }
}

function pincer(g, n) {
  const p = g.player;
  const leadHorizontal = Math.random() < .5;
  // Two adjacent, distant edges leave the near corner open. The smaller
  // wing cuts across the larger wing's path a beat later.
  for (let wing = 0; wing < 2; wing++) {
    const horizontal = wing ? !leadHorizontal : leadHorizontal;
    const length = horizontal ? g.w : g.h, width = horizontal ? g.h : g.w;
    const low = (horizontal ? p.x : p.y) > length / 2;
    const side = Math.random() < .5 ? -1 : 1;
    const count = wing ? n - 1 : n + 1;
    const margin = 70 + (count - 1) * 30;
    const center = clamp((horizontal ? p.y : p.x) + side * (90 + Math.random() * 130),
      margin, width - margin);
    const spots = [];
    for (let i = 0; i < count; i++) {
      const depth = 64 + 7 * i * i;
      const edge = low ? depth : length - depth;
      const flank = center + side * (i - (count - 1) / 2) * 60;
      spots.push(horizontal ? { x: edge, y: flank } : { x: flank, y: edge });
    }
    fitGroup(g, spots, 70);
    for (let i = 0; i < count; i++) {
      const e = add(g, 'weaver', spots[i].x, spots[i].y);
      e.spawn += wing * .32 + i * .085;
      e.pincerTurn = side * (low === horizontal ? 1 : -1) * .47;
      e.angle -= e.pincerTurn * .92;
      e.pincerUntil = g.time + e.spawn + 1.85;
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
      g.enemies = g.enemies.filter(e => e.fuse !== null || (e.type !== 'sovereign' && !e.core));
      apex(g);
    } else if (g.enemies.length <= 37) {
      if (g.wave % 3 === 2) pincer(g, 3);
      else ring(g, 6);
    }
    g.spawnIn = boss ? 4.2 : 2;
  }
  if (g.orbIn <= 0 && g.orbs.length <= 27) {
    const { x, y } = spawnPoint(g, 100);
    const n = Math.min(30 - g.orbs.length, 3 + Math.floor(Math.random() * 5));
    const bend = (Math.random() < .5 ? -1 : 1) * (.26 + Math.random() * .28);
    ribbon(g, x, y, Math.random() * TAU, n, bend);
    g.orbIn = 1.05 + Math.random() * .55;
  }
  // Quiet the reinforcement cadence just before the Apex entrance.
  if (g.wave % 3 === 2 && g.waveTime > WAVE_DURATION - 1.8) return;
  const limit = Math.min(24 + 3 * g.wave, 39);
  if (g.spawnIn > 0 || g.enemies.length >= limit) return;
  const count = type => g.enemies.filter(e => e.type === type).length;
  const pattern = g.pack++ % 6;
  if (pattern === 0 || pattern === 3) train(g, Math.min(5 + g.wave, 8, 43 - g.enemies.length), pattern === 3);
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
