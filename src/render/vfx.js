import { TAU, TYPES, clamp } from '../game/config.js';
import { surface } from './bloom.js';

const CYAN = '#29eeff', GOLD = '#ffb822', PINK = '#ff37c5', RED = '#ff2041';
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const item = (e, life, props) => ({ x: e.x, y: e.y, life, duration: life, phase: Math.random() * TAU, ...props });

const scoreFormat = new Intl.NumberFormat('en-US');
const glows = new Map();
const ribbons = new Map();
// Prepare at most one new atlas per quiet tick. Never pay for five new hues
// on the first simultaneous detonation.
const warmup = [...new Set([RED, GOLD, ...Object.values(TYPES).map(type => type.color)])];
const TILE = 44;
const MAX_SPARKS = 624;
const LENGTHS = [4, 9, 18, 34, 7, 12, 16, 20];

// Quantized velocity tails and folded crystal facets. Tight source rectangles
// keep each hot-path blit close to the size of its visible footprint.
function sheet(color) {
  if (ribbons.has(color)) return ribbons.get(color);
  const c = surface(TILE * 24, TILE * 8);
  const streak = new Path2D('M-1 0 L.74 -1 L1 0 L.74 1 Z');
  const shard = new Path2D('M-1 -.72 L1 -.18 L-.22 1 Z');
  const core = new Path2D('M-.45 0 L.72 -.48 L.94 0 L.72 .48 Z');
  const bevel = new Path2D('M-.96 -.68 L-.11 .03 L-.22 .97 Z');
  const facet = new Path2D('M-1 -.72 L1 -.18 L-.11 .03 Z');
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 8; j++) {
      c.save();
      c.translate((i + .5) * TILE, (j + .5) * TILE);
      c.rotate(i * TAU / 24);
      const r = LENGTHS[j] / 2;
      const width = j < 4 ? 1.28 + j * .36 : r * .49;
      c.scale(r, width);
      const path = j < 4 ? streak : shard;
      c.fillStyle = color + '62';
      c.save();
      c.scale(1.18, 2.25);
      c.fill(path);
      c.restore();
      c.fillStyle = color;
      c.fill(path);
      if (j < 4) {
        c.fillStyle = '#fff9dcda';
        c.fill(core);
      } else {
        c.fillStyle = '#080b38a8';
        c.fill(bevel);
        c.fillStyle = '#eaffffce';
        c.fill(facet);
      }
      c.restore();
    }
  }
  ribbons.set(color, c.canvas);
  return c.canvas;
}

export function light(ctx, x, y, radius, color, alpha = 1, height = radius) {
  if (!glows.has(color)) {
    const sprite = surface(128, 128);
    const fill = sprite.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [stop, opacity] of [[0,'ff'], [.12,'b0'], [.25,'68'], [.48,'29'], [.72,'0d'], [1,'00']]) {
      fill.addColorStop(stop, color + opacity);
    }
    sprite.fillStyle = fill;
    sprite.fillRect(0, 0, 128, 128);
    glows.set(color, sprite.canvas);
  }
  const opacity = ctx.globalAlpha;
  ctx.globalAlpha = opacity * alpha;
  ctx.drawImage(glows.get(color), x - radius, y - height, radius * 2, height * 2);
  ctx.globalAlpha = opacity;
}

export function flare(ctx, x, y, r, color, strength) {
  light(ctx, x, y, r * .78, color, strength * .58, r * .037);
  light(ctx, x, y, r, color, strength * .82, 1.65);
  light(ctx, x, y, r * .19, color, strength);
  light(ctx, x, y, Math.min(6, r * .052), '#ffffff', strength);
}

// Two strokes share one path, including its branches, for a colored corona
// with an independently controlled hot filament.
function plasma(c, color, width, core = '#ffecce', crowded = false) {
  // In dense chains, use one emissive stroke over the shared glow.
  if (crowded) {
    c.strokeStyle = color;
    c.lineWidth = width * 1.55;
    c.stroke();
    return;
  }
  const opacity = c.globalAlpha;
  c.lineWidth = width * 3.6;
  c.strokeStyle = color;
  c.globalAlpha = opacity * .23;
  c.stroke();
  c.lineWidth = width * 1.65;
  c.globalAlpha = opacity;
  c.stroke();
  c.lineWidth = width * .64;
  c.strokeStyle = core;
  c.globalAlpha = opacity * .86;
  c.stroke();
  c.globalAlpha = opacity;
}

function bolt(c, x, y, endX, endY, bend, phase) {
  const dx = endX - x, dy = endY - y;
  const n = Math.max(5, Math.min(21, Math.ceil(Math.hypot(dx, dy) / 9)));
  c.moveTo(x, y);
  for (let i = 1; i < n; i++) {
    const u = i / n, h = bend * Math.sin(u * Math.PI);
    const X = x + dx * u + h * Math.sin(i * 37.5 + phase + Math.sin(i * 10));
    const Y = y + dy * u + h * Math.sin(i * 17.1 - phase);
    c.lineTo(X, Y);
    if (i === (n >> 1) && n > 6) {
      const dir = Math.sin(phase) > 0 ? 1 : -1;
      c.lineTo(X + dx * .08 - dy * .09 * dir, Y + dy * .08 + dx * .09 * dir);
      c.lineTo(X + dx * .11 - dy * .07 * dir, Y + dy * .11 + dx * .07 * dir);
      c.lineTo(X + dx * .21 - dy * .19 * dir, Y + dy * .21 + dx * .19 * dir);
      c.moveTo(X, Y);
    }
  }
  c.lineTo(endX, endY);
}

function shock(c, f, life, crowded) {
  const t = 1 - life, r = f.radius * (1 - life ** 2.6);
  c.save();
  c.translate(f.x, f.y);
  c.rotate(f.phase + t * .26);
  c.beginPath();
  // Separate, eroding shell fragments with different wave speeds.
  const n = f.type === 'crystal' ? f.sides : 72;
  for (let i = 0; i <= n; i++) {
    const a = i * TAU / n;
    const d = r * (1 + .07 * Math.sin(a * 3 + f.phase) + .039 * Math.sin(a * 7 - t * 8) +
      .026 * Math.sin(a * 17 + 7 * t));
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (!i || (n > 8 && Math.sin(a * 6 + f.phase) + Math.sin(i * 4) < t * 1.75 - 1.37)) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.globalAlpha = life * .85;
  plasma(c, f.color, .7 + life ** 4 * (n > 8 ? 3.7 : 1.7), undefined, crowded);
  c.beginPath();
  for (let i = 0; i < (n > 8 ? 11 : n); i++) {
    const a = i * TAU / (n > 8 ? 11 : n), d = r * (.84 + .29 * Math.sin(29 * i + f.phase));
    const x = d * Math.cos(a), y = d * Math.sin(a);
    c.moveTo(x, y);
    c.lineTo(d * Math.cos(a + .32), d * Math.sin(a + .32));
    c.lineTo(x * (1.09 + t * .32), y * (1.09 + t * .32));
  }
  c.globalAlpha = .34 * life;
  c.fillStyle = f.color;
  c.fill();
  c.restore();
}

function filaments(c, f, life, crowded) {
  const t = 1 - life, r = 133 * (1 - life ** 3);
  c.beginPath();
  const arms = crowded ? 4 : 5;
  for (let j = 0; j < arms; j++) {
    const start = f.phase + j * TAU / arms + t * 3.7;
    const length = r * (.72 + .29 * Math.cos(j * 19.5 + f.phase));
    for (let i = 0; i <= 17; i++) {
      const u = i / 17, d = length * (.16 + .84 * u);
      const a = start - (1.16 + t) * u + .068 * Math.sin(9 * u + 15 * t);
      const x = f.x + Math.cos(a) * d, y = f.y + Math.sin(a) * d;
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
      if (i === 13 && j % 2 === 0) {
        bolt(c, x, y, x + Math.cos(a - 1.7) * r * .55, y + Math.sin(a - 1.7) * r * .55, 9, j + t * 56);
        c.moveTo(x, y);
      }
    }
  }
  plasma(c, f.color, .72 + 1.1 * life, '#ffc9f8', crowded);
}

function implosion(c, f, life, crowded) {
  c.save();
  c.translate(f.x, f.y);
  c.rotate(f.phase + life * 3);
  c.scale(1, .72);
  const radius = 114 * life ** 1.65 + 1;
  c.beginPath();
  c.arc(0, 0, radius, 0, TAU);
  const arms = crowded ? 2 : 4;
  for (let i = 0; i < arms; i++) {
    const a = i * TAU / arms + life * 2;
    c.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
    for (let j = 1; j <= 20; j++) {
      const d = radius + j * 4 * life, theta = a + j * .099;
      c.lineTo(Math.cos(theta) * d, Math.sin(theta) * d);
    }
  }
  plasma(c, '#10b7ff', 1.3 + 2 * (1 - life), '#8afffb', crowded);
  c.restore();
  flare(c, f.x, f.y, 178, '#00ffdb', Math.min(1, 2 - 2 * life));
}

function cage(c, f, life) {
  const n = f.points.length, t = 1 - life;
  c.beginPath();
  for (const p of f.points) c.lineTo(p.x, p.y);
  c.closePath();
  c.fillStyle = '#ffab185a';
  c.fill();
  plasma(c, GOLD, 1 + 3 * life);
  c.beginPath();
  const stride = Math.ceil(n / 12);
  for (let i = 0; i < n; i += stride) {
    const a = f.points[i], b = f.points[(i + Math.floor(n * .39)) % n];
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
  }
  c.globalAlpha = life ** 2 * .75;
  plasma(c, CYAN, 1.3);
  c.globalAlpha = life;
  c.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = i * TAU / 7 + f.phase, d = (46 + 190 * t) * (1 + .24 * Math.sin(i * 24));
    bolt(c, f.x, f.y, f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, 17, t * 41 + i);
  }
  plasma(c, GOLD, .95 + .85 * life);
}

export class VFX {
  constructor(demo, w, h) {
    this.particles = [];
    this.pool = [];
    this.cursor = 0;
    this.effects = [];
    this.trail = [];
    this.labels = [];
    this.shake = 0;
    this.fringe = 0;
    this.demo = demo;
    this.age = 0;
    this.drive = 0;
    this.density = 1;
    if (demo) {
      this.burst({x: w * .72, y: h * .19}, PINK, 90, 1.2);
      this.burst({x: w * .28, y: h * .8}, GOLD, 80, 1.1);
    }
  }

  burst(pos, color, count, power = 1, angle = 0, spread = TAU, shards = false) {
    const atlas = sheet(color);
    const cluster = rand(0, TAU);
    for (let i = 0; i < count; i++) {
      const theta = spread === TAU && i % 3 ? cluster + (i % 7) * TAU / 7 + rand(-.23, .23)
        : angle + spread * (Math.random() - .5);
      const shard = shards && i % 3 === 0;
      const speed = (i % 7 === 0 ? rand(450, 790) : rand(100, 412)) * power;
      let s;
      if (this.particles.length < MAX_SPARKS) {
        s = this.pool.pop() || {};
        this.particles.push(s);
      } else {
        // Distribute displaced sparks around the arena, even for one-tick novas.
        this.cursor = (this.cursor + 151) % MAX_SPARKS;
        s = this.particles[this.cursor];
      }
      s.x = pos.x;
      s.y = pos.y;
      s.life = s.duration = rand(.32, 1.03) * Math.sqrt(power);
      s.vx = Math.cos(theta) * speed;
      s.vy = Math.sin(theta) * speed;
      s.width = i % 5 ? rand(1.1, 2.8) : rand(2.5, 4);
      s.color = color;
      s.atlas = atlas;
      s.column = (Math.round(theta * 24 / TAU) % 24 + 24) % 24;
      s.spin = shard ? rand(-37, 37) : 0;
      s.drag = rand(1.54, 3.67);
    }
  }

  ring(e, color, radius, life, strength = 0) {
    this.effects.push(item(e, life, { type: 'ring', color, radius, strength }));
  }

  label(e, text, color, big = false) {
    if (this.demo) return;
    const label = item(e, big ? 1.15 : .87, { text, color, big, offset: 0 });
    if (big) this.labels.unshift(label);
    else this.labels.push(label);
  }

  destroy(e) {
    const color = e.color || TYPES[e.kind]?.color || CYAN;
    const power = e.cause === 'loop' ? 1.37 : 1;
    const count = Math.max(12, Math.round((e.cause === 'nova' ? 43 : 68) * this.density));
    let type = 'crystal';
    switch (e.kind) {
      case 'pinwheel':
      case 'conduit':
        type = 'filament';
        break;
      case 'vortex':
      case 'well':
        type = 'implosion';
        break;
      case 'centipede':
      case 'train':
        type = 'chain';
        break;
      case 'boss':
      case 'sovereign':
        this.impact(e, color, 227);
        break;
    }
    this.effects.push(item(e, type === 'chain' ? .97 : .72, {
      type, color, radius: rand(81, 111) * power, strength: 1,
      sides: e.kind === 'hunter' || e.kind === 'swarmer' ? 4 : 5,
      points: e.body || [], next: 0,
    }));
    this.burst(e, color, count, power, 0, TAU, type === 'crystal');
    // Coalesce simultaneous, neighboring kills without dropping their score.
    if (!this.demo) {
      const group = this.labels.find(l => l.points && l.color === color && l.life > .76
        && Math.abs(l.x - e.x) < 113 && Math.abs(l.y - e.y) < 95);
      const points = (group?.points || 0) + (e.points || 0);
      const text = '+' + scoreFormat.format(points);
      if (group) {
        group.text = text;
        group.points = points;
      } else {
        this.label(e, text, color);
        this.labels.at(-1).points = points;
      }
    }
    this.shake = Math.max(this.shake, 3);
  }

  handle(e) {
    switch (e.type) {
      case 'pickup':
        this.burst(e, GOLD, 9, .46);
        if (e.kind !== 'energy') this.label(e, e.kind === 'nova' ? '+ NOVA' : '+ DRIVE', GOLD);
        break;
      case 'kill':
        this.destroy(e);
        break;
      case 'graze':
      case 'arc':
        this.effects.push(item(e, .24, { type: 'arc', target: e.target, color: CYAN }));
        this.burst(e.target, CYAN, 16, .67);
        if (e.type === 'graze') this.label(e, 'GRAZE ×' + e.multiplier, CYAN);
        break;
      case 'dash':
        this.ring(e, CYAN, 96, .38, .45);
        this.burst(e, CYAN, 59, 1.2, e.angle + Math.PI, 1.35);
        this.shake = Math.max(2.5, this.shake);
        break;
      case 'shield_recharge':
        this.ring(e, CYAN, 73, .64, .54);
        this.label(e, '+ SHIELD', CYAN);
        break;
      case 'near_miss':
        this.burst(e.target, GOLD, 13, .57);
        break;
      case 'armor':
      case 'gravity_pulse':
        this.ring(e, e.type === 'armor' ? GOLD : '#208aff', 148, .93);
        break;
      case 'overdrive':
        this.label(e, 'OVERDRIVE', GOLD, true);
        this.ring(e, GOLD, 162, .61, .93);
        this.burst(e, GOLD, 66);
        break;
      case 'enclosure_detonate':
        this.effects.push(item(e, .79, { type: 'cage', points: e.polygon, color: GOLD }));
        this.label(e, 'OUROBOROS ×' + e.multiplier, GOLD, true);
        this.impact(e, GOLD, 255);
        break;
      case 'nova':
      case 'player_hit':
        this.impact(e, e.type === 'nova' ? CYAN : RED, e.radius || 167);
        break;
    }
  }

  impact(e, color, radius) {
    this.effects.push(item(e, .91, { type: 'shock', color, radius, strength: 2.4 }));
    this.effects.push(item(e, 1.62, { type: 'vapor', color, radius }));
    this.burst(e, color, this.density < 1 ? 117 : 141, 1.55, 0, TAU, true);
    this.shake = 9;
    this.fringe = 1;
  }

  update(g, dt) {
    const p = g.player;
    this.age += dt;
    this.drive += ((p.overdrive ? 1 : 0) - this.drive) * .047;
    if (warmup.length && !g.events.length && this.effects.length < 3) {
      const color = warmup.pop();
      if (!ribbons.has(color)) sheet(color).getContext('2d').getImageData(0, 0, 1, 1);
    }
    if (this.demo && this.age >= .92 && this.age - dt < .92) {
      for (const [u,v,color] of [[.75,.17,PINK],[.28,.79,GOLD]]) {
        const pos = { x: g.w * u, y: g.h * v };
        this.burst(pos, color, 92, 1.12, 0, TAU, color === GOLD);
        this.effects.push(item(pos, .75, { type: color === GOLD ? 'crystal' : 'filament', sides: 5, color, radius: 126, strength: 1 }));
      }
    }
    this.shake *= .84;
    this.fringe *= .88;
    let kills = 0;
    for (const e of g.events) if (e.type === 'kill') kills++;
    this.density = Math.min(1, 7.5 / Math.max(1, kills));
    for (const event of g.events) this.handle(event);
    const t = dt * (.25 + g.timeScale * .75);
    let live = 0;
    for (const s of this.particles) {
      s.life -= t;
      if (s.life <= 0) {
        this.pool.push(s);
        continue;
      }
      s.x += s.vx * t;
      s.y += s.vy * t;
      s.vx *= 1 - s.drag * t;
      s.vy *= 1 - s.drag * t;
      s.column += s.spin * t;
      this.particles[live++] = s;
    }
    this.particles.length = live;
    if (p.dash && g.timeScale) this.trail.push(item(p, .21, { angle: p.angle }));
    for (const queue of [this.labels, this.effects, this.trail]) {
      for (let i = queue.length - 1; i >= 0; i--) {
        const f = queue[i];
        f.life -= t;
        if (f.type === 'chain') {
          const last = Math.min(f.points.length, (1 - f.life / f.duration) * f.points.length * 1.57);
          while (f.next < last) {
            this.burst(f.points[f.next], RED, 7, .57);
            f.next += 2;
          }
        }
        if (f.life <= 0) queue.splice(i, 1);
      }
    }
    if (g.timeScale) {
      this.burst(p.body[2] || p, p.overdrive ? GOLD : CYAN, p.dash ? 9 : 2, p.dash ? 1.2 : .46, p.angle + Math.PI, 1.5);
      if (Math.random() > .4) this.burst(p.body.at(-1) || p, '#734aff', 1, .33);
    }
  }

  illuminate(ctx, g) {
    const p = g.player;
    const { w, h } = g, u = p.x / w - .5;
    const breath = .5 + .5 * Math.sin(g.time * .83);
    const fog = .11 + .05 * breath + this.drive * .09 + Math.min(.08, (g.wave || 1) * .009);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    light(ctx, w * .18 - u * 24, h * .27 + breath * 33, 465, '#007cca', fog, 235);
    light(ctx, w * .83 - u * 24, h * .61 - breath * 22, 410, '#7636d1', fog, 310);
    ctx.restore();
    // Broad, alpha-composited spill avoids stacking several full-intensity
    // emitters at the origin of a chain reaction.
    ctx.globalCompositeOperation = 'source-over';
    for (const e of g.enemies) {
      if (e.type === 'well' || e.type === 'vortex') {
        light(ctx, e.x, e.y, 223 + Math.sin(g.time * 3 + (e.phase || 0)) * 19, '#004bff', .62);
        light(ctx, e.x, e.y, 148, '#00bfff', .46, 91);
      } else if (!e.body) {
        light(ctx, e.x, e.y, (e.radius || 14) * 5.6, e.color || TYPES[e.type]?.color || CYAN, .76);
      }
    }
    light(ctx, p.x, p.y, 183, p.overdrive ? '#ff8e10' : '#0066ff', .55);
    if (p.dash) light(ctx, p.x, p.y, 433, '#008bff', .54, 16);
    for (let i = 2; i < p.body.length; i += 3) {
      const t = i / p.body.length, s = p.body[i];
      const color = p.overdrive
        ? (t > .89 ? '#734aff' : t > .82 ? '#ed28a7' : t > .74 ? '#ff5622' : '#ffac04')
        : (t > .65 ? '#6742ff' : '#00bdff');
      light(ctx, s.x, s.y, 68 - t * 31, color, .77);
    }
    for (const f of this.effects) {
      const life = f.life / f.duration;
      if (f.type === 'vapor') {
        for (let i = 0; i < 11; i++) {
          const a = f.phase + i * 2.4 + life * .74, d = f.radius * (.92 - .64 * life) * (.72 + .28 * Math.sin(i * 9));
          light(ctx, f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, 97 + i * 7, f.color, life * .29, 59 + 47 * life);
        }
      }
      if (!f.strength) continue;
      const r = 123 + f.strength * 52;
      light(ctx, f.x, f.y, r, f.color, life * .87);
      if (f.strength > 1) light(ctx, f.x, f.y, r * 2.1, f.color, life * .5, 15);
    }
  }

  draw(ctx, g) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.lineJoin = 'round';
    const crowded = this.effects.length > 7;
    for (const f of this.effects) {
      const life = f.life / f.duration;
      if (crowded && life < .13) continue;
      ctx.globalAlpha = life;
      ctx.beginPath();
      switch (f.type) {
        case 'ring':
          ctx.strokeStyle = f.color;
          ctx.lineWidth = .65 + life ** 5 * 4;
          ctx.arc(f.x, f.y, f.radius * (1 - life ** 3), 0, TAU);
          ctx.stroke();
          break;
        case 'arc':
          bolt(ctx, f.x, f.y, f.target.x, f.target.y, 12, life * 41);
          plasma(ctx, CYAN, 1.4, '#beffff');
          break;
        case 'cage':
          cage(ctx, f, life);
          break;
        case 'shock':
        case 'crystal':
          shock(ctx, f, life, crowded);
          break;
        case 'filament':
          filaments(ctx, f, life, crowded);
          break;
        case 'implosion':
          implosion(ctx, f, life, crowded);
          break;
        case 'chain': {
          const end = Math.min(f.points.length, f.next + 1);
          for (let i = Math.max(1, end - 7); i < end; i++) {
            const a = f.points[i - 1], b = f.points[i];
            bolt(ctx, a.x, a.y, b.x, b.y, 6, life * 52 + i);
          }
          plasma(ctx, RED, 1.78, undefined, crowded);
          const point = f.points[end - 1];
          if (point) {
            light(ctx, point.x, point.y, 26, RED, life);
            light(ctx, point.x, point.y, 5, '#fff6b4', life);
          }
          break;
        }
      }
      if (f.strength) {
        if (f.strength > 1) flare(ctx, f.x, f.y, crowded ? 248 : 382, f.color, life ** 2);
        else light(ctx, f.x, f.y, 42, f.color, life);
        light(ctx, f.x, f.y, 6, '#fffbe6', life ** 3);
      }
    }
    for (const p of this.particles) {
      const t = p.life / p.duration;
      const length = (p.vx * p.vx + p.vy * p.vy) * (.034 + .019 * t) ** 2;
      const row = p.spin ? 4 + Math.min(3, Math.floor(p.width * Math.sqrt(t)))
        : length > 520 ? 3 : length > 108 ? 2 : length > 26 ? 1 : 0;
      const crop = (LENGTHS[row] >> 1) + (p.spin ? 3 : 4);
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.globalAlpha = Math.min(1, t * 2.1);
      if (!row && p.width < 1.9) {
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 2, 2);
      } else {
        const col = (Math.round(p.column) % 24 + 24) % 24;
        ctx.drawImage(p.atlas, (col + .5) * TILE - crop, (row + .5) * TILE - crop,
          2 * crop, 2 * crop, x - crop, y - crop, 2 * crop, 2 * crop);
      }
    }
    ctx.restore();
  }

  drawScores(ctx, g) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [{ x: g.player.x, y: g.player.y, half: 28, h: 18 }];
    for (const l of this.labels) {
      const t = l.life / l.duration;
      const size = Math.round((l.big ? 23 : 16) * (1 + t ** 10 * .3));
      ctx.font = 'italic 900 ' + size + 'px Arial, sans-serif';
      const half = ctx.measureText(l.text).width * .5 + 8;
      const x = clamp(l.x, half + 10, g.w - half - 10);
      const target = l.y - (l.big ? 66 : 38) - 50 * (1 - t);
      const h = size * .6 + 3;
      let y, free = false;
      for (let i = 0; i <= placed.length * 2 + 2; i++) {
        const shift = i ? Math.ceil(i / 2) * (h * 2 + 5) * (i % 2 ? -1 : 1) : l.offset;
        y = clamp(target + shift, 89 + h, g.h - 74 - h);
        if (placed.some(b => Math.abs(x - b.x) < b.half + half && Math.abs(y - b.y) < b.h + h)) continue;
        l.offset = shift;
        free = true;
        break;
      }
      if (!free) continue;
      placed.push({ x, y, h, half });
      ctx.globalAlpha = Math.min(1, t * 4);
      ctx.fillStyle = '#01072acc';
      ctx.fillText(l.text, x + 1.4, y + 2.8);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, x, y + 1.1);
      ctx.fillStyle = l.big ? '#fff0b4' : '#edfbff';
      ctx.fillText(l.text, x, y);
    }
    ctx.restore();
  }
}
