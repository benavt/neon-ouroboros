import { TAU, WAVE_DURATION, distance } from './config.js';
import { enemy, orb } from './entities.js';

function add(g, type, x, y, angle, spawning = true) {
  const heading = angle ?? Math.atan2(g.player.y - y, g.player.x - x);
  g.enemies.push(enemy(type, x, y, heading, spawning));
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

function spawnPoint(g, margin = 52) {
  let spot;
  for (let i = 0; i < 12; i++) {
    spot = { x: margin + Math.random() * (g.w - margin * 2), y: margin + Math.random() * (g.h - margin * 2) };
    if (distance(spot, g.player) > 300 && g.enemies.every(e => distance(spot, e) > 74)) break;
  }
  return spot;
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
    const spot = spawnPoint(g, 110);
    add(g, boss ? 'sovereign' : 'centipede', spot.x, spot.y);
    g.spawnIn = 0;
  }
  if (g.orbIn <= 0 && g.orbs.length < 30) {
    const { x, y } = spawnPoint(g, 90);
    const a = Math.random() * TAU;
    for (let i = 0; i < 4; i++) {
      g.orbs.push(orb(x + 24 * i * Math.cos(a), y + 24 * i * Math.sin(a)));
    }
    g.orbIn = 1.3;
  }
  if (g.spawnIn > 0 || g.enemies.length >= Math.min(20 + 4 * g.wave, 48)) return;
  const count = type => g.enemies.filter(e => e.type === type).length;
  const type = count('well') < 2 ? 'well' : count('centipede') < 2 ? 'centipede'
    : ['pinwheel', 'weaver', 'hunter', 'hunter', 'pinwheel'][g.pack++ % 5];
  const { x, y } = spawnPoint(g, type === 'well' ? 130 : 66);
  add(g, type, x, y);
  if (type === 'hunter' || type === 'weaver') {
    add(g, type, x + 38, y - 29);
    add(g, type, x - 33, y - 35);
  }
  g.spawnIn = Math.max(0.28, 0.79 - g.wave * 0.045);
}
