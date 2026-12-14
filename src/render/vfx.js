import { TAU } from '../game/config.js';
import { surface } from './bloom.js';

const glows = new Map();
// Quantize ribbon angle and length into a small sprite sheet for each hue.
// Unscaled copies keep large, simultaneous chain explosions inexpensive.
const ribbons = new Map();
const TILE = 44;
const MAX_SPARKS = 920;
const LENGTHS = [4, 8, 16, 32];
function sheet(color) {
  if (!ribbons.has(color)) {
    const c = surface(TILE * 24, TILE * 8);
    for (let i = 0; i < 24; i++) {
      for (let j = 0; j < 8; j++) {
        c.save();
        c.translate((i + .5) * TILE, (j + .5) * TILE);
        c.rotate(i * TAU / 24);
        const length = LENGTHS[j % 4], width = j < 4 ? 2 : 4;
        c.fillStyle = color + '52';
        c.fillRect(-length / 2, -width, length, width * 2);
        c.fillStyle = color;
        c.fillRect(-length / 2, -width / 2, length, width);
        c.fillStyle = '#ffffff';
        c.fillRect(-length * .32, -width * .28, length * .82, width * .56);
        c.restore();
      }
    }
    ribbons.set(color, c.canvas);
  }
  return ribbons.get(color);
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
  light(ctx, x, y, r * .73, color, strength, r * .051);
  light(ctx, x, y, r, color, strength * .85, r * .009);
  light(ctx, x, y, r * .44, '#ffffff', strength, 1.85);
  light(ctx, x, y, r * .27, color, strength);
  light(ctx, x, y, r * .095, '#ffffff', strength);
}

const CYAN = '#29eeff', GOLD = '#ffb822', PINK = '#ff47cd';
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const item = (e, life, props) => ({ x: e.x, y: e.y, life, duration: life, ...props });

export class VFX {
  constructor(demo, w, h) {
    this.particles = [];
    this.effects = [];
    this.trail = [];
    this.labels = [];
    this.shake = 0;
    this.fringe = 0;
    this.demo = demo;
    this.age = 0;
    if (demo) {
      this.burst({x: w * .72, y: h * .19}, PINK, 145, 1.2);
      this.burst({x: w * .28, y: h * .8}, GOLD, 110, 1.1);
    }
  }

  burst(pos, color, count, power = 1, angle = 0, spread = TAU) {
    for (let i = 0; i < count; i++) {
      const theta = angle + spread * (Math.random() - .5);
      const speed = (i % 6 === 0 ? rand(440, 710) : rand(55, 390)) * power;
      const life = rand(.28, 1.02) * Math.sqrt(power);
      const width = i % 5 ? rand(1.2, 2.85) : rand(2.5, 4.5);
      this.particles.push(item(pos, life, {
        vx: Math.cos(theta) * speed, vy: Math.sin(theta) * speed,
        width, color, atlas: sheet(color), column: (Math.round(theta * 24 / TAU) % 24 + 24) % 24, drag: rand(1.4, 3.1),
      }));
    }
  }

  ring(e, color, radius, life, strength = 0) {
    this.effects.push(item(e, life, { type: 'ring', color, radius, strength }));
  }

  label(e, text, color, big = false) {
    if (this.demo) return;
    const x = e.x;
    let y = e.y - (big ? 55 : 32);
    // Relocate short labels when they would obscure an enclosure callout.
    this.labels = this.labels.filter(l => l.big || Math.abs(l.x - x) > 78 || Math.abs(l.y - y) > 30);
    for (const other of this.labels) {
      if (Math.abs(other.x - x) < (big || other.big ? 155 : 85) && Math.abs(other.y - y) < 46) {
        if (!big) return;
        y = other.y - 54;
      }
    }
    this.labels.push(item({ x, y }, big ? 1.12 : .81, { text, color, big }));
  }

  handle(e) {
    switch (e.type) {
      case 'pickup':
        this.burst(e, GOLD, 15, .46);
        if (e.kind !== 'energy') this.label(e, e.kind === 'nova' ? '+ NOVA' : '+ DRIVE', GOLD);
        break;
      case 'kill':
        this.burst(e, e.color, e.cause === 'nova' ? 56 : 108, e.cause === 'loop' ? 1.4 : 1);
        this.ring(e, e.color, 105, .55, 1);
        if (e.body) {
          e.body.forEach((point, i) => { if (i % 2 === 0) this.burst(point, e.color, 15, .62); });
        }
        this.label(e, '+' + e.points.toLocaleString('en-US'), e.color);
        this.shake = Math.max(this.shake, 3);
        break;
      case 'graze':
      case 'arc':
        this.effects.push(item(e, .21, { type: 'arc', target: e.target }));
        this.burst(e.target, CYAN, 25, .67);
        if (e.type === 'graze') this.label(e, 'GRAZE ×' + e.multiplier, CYAN);
        break;
      case 'dash':
        this.ring(e, CYAN, 96, .38, .45);
        this.burst(e, CYAN, 87, 1.2, e.angle + Math.PI, 1.35);
        this.shake = Math.max(2.5, this.shake);
        break;
      case 'armor':
      case 'gravity_pulse':
        this.ring(e, e.type === 'armor' ? GOLD : '#208aff', 148, .93);
        break;
      case 'overdrive':
        this.label(e, 'OVERDRIVE', GOLD, true);
        this.ring(e, GOLD, 162, .61, .93);
        this.burst(e, GOLD, 92);
        break;
      case 'enclosure_detonate':
        this.effects.push(item(e, .78, { type: 'cage', points: e.polygon }));
        this.label(e, 'OUROBOROS ×' + e.multiplier, GOLD, true);
        this.impact(e, GOLD, 255);
        break;
      case 'nova':
      case 'player_hit':
        this.impact(e, e.type === 'nova' ? CYAN : '#ff2244', e.radius || 167);
        break;
    }
  }

  impact(e, color, radius) {
    this.ring(e, color, radius, .87, 2.4);
    this.ring(e, '#ffffff', radius * .8, .56);
    this.burst(e, color, 188, 1.55);
    this.shake = 9;
    this.fringe = 1;
  }

  update(g, dt) {
    const p = g.player;
    this.age += dt;
    if (this.demo && this.age >= .92 && this.age - dt < .92) {
      for (const [u,v,color] of [[.75,.17,PINK],[.28,.79,GOLD]]) {
        const pos = { x: g.w * u, y: g.h * v };
        this.burst(pos, color, 100, 1.12);
        this.ring(pos, color, 126, .6, 1);
      }
    }
    this.shake *= .84;
    this.fringe *= .88;
    for (const event of g.events) this.handle(event);
    const t = dt * (.25 + g.timeScale * .75);
    // Thin evenly across the whole blast so every detonation stays visible.
    if (this.particles.length > MAX_SPARKS) {
      const stride = this.particles.length / MAX_SPARKS;
      for (let i = 0; i < MAX_SPARKS; i++) this.particles[i] = this.particles[Math.floor(i * stride)];
      this.particles.length = MAX_SPARKS;
    }
    this.particles = this.particles.filter(s => {
      s.life -= t;
      s.x += s.vx * t;
      s.y += s.vy * t;
      s.vx *= 1 - s.drag * t;
      s.vy *= 1 - s.drag * t;
      return s.life > 0;
    });
    if (p.dash && g.timeScale) this.trail.push(item(p, .21, { angle: p.angle }));
    for (const queue of [this.labels, this.effects, this.trail]) {
      for (let i = queue.length - 1; i >= 0; i--) {
        queue[i].life -= t;
        if (queue[i].life <= 0) queue.splice(i, 1);
      }
    }
    if (g.timeScale) {
      this.burst(p.body[2], p.overdrive ? GOLD : CYAN, p.dash ? 12 : 3, p.dash ? 1.2 : .46, p.angle + Math.PI, 1.5);
      if (Math.random() > .4) this.burst(p.body.at(-1), '#734aff', 2, .33);
    }
  }

  // Low-frequency spill, separate from the hard-edged plasma cores.
  illuminate(ctx, g) {
    const p = g.player;
    ctx.globalCompositeOperation = 'lighter';
    for (const e of g.enemies) {
      if (e.type === 'well') {
        light(ctx, e.x, e.y, 216 + Math.sin(g.time * 3 + e.phase) * 19, '#004bff', .54);
        light(ctx, e.x, e.y, 148, '#00bfff', .38, 91);
      }
    }
    light(ctx, p.x, p.y, 210, p.overdrive ? '#ff8e10' : '#0066ff', .47);
    light(ctx, p.x, p.y, p.dash ? 560 : 310, '#008bff', .54, p.dash ? 36 : 18);
    for (const f of this.effects) {
      if (f.type !== 'ring' || !f.strength) continue;
      const t = f.life / f.duration;
      const r = 181 + f.strength * 38;
      light(ctx, f.x, f.y, r, f.color, t * .52);
      light(ctx, f.x, f.y, r * 2.6, f.color, t * .67, 15);
    }
  }

  draw(ctx, g) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.effects) {
      const life = f.life / f.duration;
      ctx.globalAlpha = life;
      ctx.strokeStyle = '#b6ffff';
      ctx.lineWidth = 1 + life * 2;
      ctx.beginPath();
      if (f.type === 'ring') {
        const radius = f.radius * (1 - life ** 3);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = .6 + life ** 5 * 8;
        ctx.arc(f.x, f.y, radius, 0, TAU);
        if (f.strength) flare(ctx, f.x, f.y, 324 * f.strength, f.color, life ** 2);
      } else if (f.type === 'arc') {
        ctx.moveTo(f.x, f.y);
        for (let i = 1; i < 8; i++) {
          ctx.lineTo(f.x + (f.target.x - f.x) * i / 8 + rand(-8, 8),
            f.y + (f.target.y - f.y) * i / 8 + rand(-8, 8));
        }
        ctx.lineTo(f.target.x, f.target.y);
      } else if (f.type === 'cage') {
        for (const point of f.points) ctx.lineTo(point.x, point.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(32,215,255,.46)';
        ctx.fill();
        ctx.lineWidth = 3 * life;
        const n = f.points.length;
        for (let i = 0; i < n; i += 2) {
          const a = f.points[i], b = f.points[(i + Math.floor(n * .38)) % n];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
      ctx.stroke();
    }
    for (const p of this.particles) {
      const t = p.life / p.duration;
      const length = Math.hypot(p.vx, p.vy) * (.035 + .035 * t);
      const size = length > 22 ? 3 : length > 11 ? 2 : length > 5 ? 1 : 0;
      const row = size + (p.width > 2.7 ? 4 : 0);
      const crop = LENGTHS[size] / 2 + 5;
      ctx.globalAlpha = Math.min(1, t * 2.25);
      ctx.drawImage(p.atlas, (p.column + .5) * TILE - crop, (row + .5) * TILE - crop,
        2 * crop, 2 * crop, Math.round(p.x) - crop, Math.round(p.y) - crop, 2 * crop, 2 * crop);
    }
    ctx.restore();
  }

  drawScores(ctx, g) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const l of this.labels) {
      const t = l.life / l.duration;
      ctx.globalAlpha = Math.min(1, t * 4);
      const margin = l.big ? 136 : 76;
      const x = Math.max(margin, Math.min(g.w - margin, l.x));
      const y = Math.max(99, l.y - 49 * (1 - t));
      ctx.font = 'italic 900 ' + ((l.big ? 22 : 15) * (1 + t ** 10 * .5)).toFixed(1) + 'px Arial, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#020725';
      ctx.strokeText(l.text, x, y);
      ctx.fillStyle = l.big ? l.color : '#ffffff';
      ctx.fillText(l.text, x, y);
    }
    ctx.restore();
  }
}
