import { STEP, TAU, TYPES, clamp } from '../game/config.js';
import { surface } from './bloom.js';

const CYAN = '#29eeff', GOLD = '#ffb822', PINK = '#ff37c5', RED = '#ff2041';
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const item = (e, life, props) => ({ x: e.x, y: e.y, life, duration: life, phase: Math.random() * TAU, ...props });

const scoreFormat = new Intl.NumberFormat('en-US');
const glows = new Map(), smallGlows = new Map();
const ribbons = new Map();
// Prepare at most one new atlas per quiet tick. Never pay for five new hues
// on the first simultaneous detonation.
const warmup = [...new Set([RED, GOLD, ...Object.values(TYPES).map(type => type.color)])];
const TILE = 44;
const MAX_SPARKS = 550;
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
    const small = surface(32, 32);
    small.drawImage(sprite.canvas, 0, 0, 32, 32);
    smallGlows.set(color, small.canvas);
  }
  const opacity = ctx.globalAlpha;
  ctx.globalAlpha = opacity * alpha;
  const atlas = Math.max(radius, height) <= 25 ? smallGlows : glows;
  ctx.drawImage(atlas.get(color), x - radius, y - height, radius * 2, height * 2);
  ctx.globalAlpha = opacity;
}

// Residual gas has a mottled rim. Bake the same low-frequency density map
// per hue, then stretch and advect it in the small emission buffer.
const clouds = new Map();
function cloud(color) {
  if (clouds.has(color)) return clouds.get(color);
  const ctx = surface(64, 64);
  const fog = ctx.createImageData(64, 64);
  const rgb = parseInt(color.slice(1), 16);
  for (let j = 0; j < 64; j++) {
    for (let i = 0; i < 64; i++) {
      const x = i / 32 - 1, y = j / 32 - 1;
      const a = 4 * x + 1.3 * Math.sin(7 * y + Math.cos(x * 9));
      const b = 6 * y + Math.sin(5 * x + Math.sin(13 * y));
      const mist = .5 + .5 * Math.cos(2 * a + 1.8 * Math.sin(b) + .7 * Math.sin(a * 3 + b));
      const k = (j * 64 + i) * 4;
      fog.data[k] = (rgb >> 16) & 255;
      fog.data[k+1] = (rgb >> 8) & 255;
      fog.data[k+2] = rgb & 255;
      fog.data[k+3] = 210 * Math.max(0, 1 - x*x - y*y) ** 1.6 * (.13 + .87 * mist);
    }
  }
  ctx.putImageData(fog, 0, 0);
  clouds.set(color, ctx.canvas);
  return ctx.canvas;
}

// Sample a few uneven jets at ignition. Keep their directions fixed through
// hitstop and time dilation, independently of subsequent steering.
function spray(e, player, type, density) {
  const dx = e.x - player.x, dy = e.y - player.y;
  let seed = (e.x * 271 + e.y * 739 + (e.batchId || 0) * 4159) | 0;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const angle = (dx * dx + dy * dy > 64 ? Math.atan2(dy, dx) : player.angle || 0) + (random() - .5) * .47;
  const hand = random() < .5 ? -1 : 1;
  const major = type === 'shock', fan = type === 'fan', jet = type === 'jet';
  const spread = major ? 1.75 : fan || jet ? .64 : 1.11;
  const lobes = [angle, angle + hand * (.57 + random() * .49) * spread,
    angle - hand * (.8 + random() * .67) * spread, angle + hand * (2.21 + random())];
  const count = major ? 23 : jet ? 4 : Math.max(4, Math.round((fan ? 15 : type === 'crystal' ? 11 : 7) * density));
  const rays = [];
  for (let i = 0; i < count; i++) {
    const prism = type === 'crystal' && i % 3 === 0;
    const a = lobes[i % 7 === 6 ? 3 : i % 3] + (random() - .5) * (fan ? .45 : .68);
    const travel = (84 + random() * 133) * (major ? 1.56 : jet ? .51 : 1) * (i % 7 === 6 ? .62 : 1);
    rays.push({ x: Math.cos(a), y: Math.sin(a), travel, prism,
      bend: prism ? 0 : (random() - .5 + (fan ? hand * .46 : 0)) * .32 / travel,
      length: 45 + 50 * random(), delay: i ? random() * (fan ? .27 : .13) : 0,
      speed: 1.02 + random() * .89, width: prism ? 3 + random() * 3 : .45 + random() * .72 });
  }
  return { angle, lobes, rays };
}

// Trace two points on a bent ballistic path. The quadratic control point
// follows the same parabola so the tail tracks the tip through the turn.
function needles(c, f, life) {
  const plume = new Path2D(), tips = new Path2D();
  const faces = f.type === 'crystal' ? new Path2D() : null;
  for (const ray of f.rays) {
    const u = (1 - life - ray.delay) * ray.speed;
    if (u <= 0 || u >= 1) continue;
    const { x, y, bend } = ray;
    const d = ray.travel * u * (2 - u);
    const b = Math.max(0, d - ray.length * Math.min(1, (1 - u) * 1.95));
    const x0 = f.x + b * (x - y * bend * b), y0 = f.y + b * (y + x * bend * b);
    const x1 = f.x + d * (x - y * bend * d), y1 = f.y + d * (y + x * bend * d);
    const mx = f.x + (b + d) * .5 * x - y * bend * b * d;
    const my = f.y + (b + d) * .5 * y + x * bend * b * d;
    const w = ray.width * (1 - u * u);
    plume.moveTo(x0, y0);
    if (ray.prism) {
      const ax = x1 - x * w * 3 - y * w, ay = y1 - y * w * 3 + x * w;
      plume.lineTo(ax, ay);
      plume.lineTo(x1, y1);
      plume.lineTo(mx + y * w, my - x * w);
      faces.moveTo(x0,y0);
      faces.lineTo(ax,ay);
      faces.lineTo(x1,y1);
    } else {
      plume.quadraticCurveTo(mx - y*w, my + x*w, x1 - y*w, y1 + x*w);
      plume.quadraticCurveTo(mx + y*w, my - x*w, x0, y0);
    }
    const l = Math.min(16, (d - b) * .33);
    tips.moveTo(x1 - l * (x - 2*y*bend*d), y1 - l * (y + 2*x*bend*d));
    tips.lineTo(x1 - y, y1 + x);
    tips.lineTo(x1 + x*2, y1 + y*2);
    tips.lineTo(x1 + y, y1 - x);
  }
  c.globalAlpha = Math.min(1, life * 1.65);
  c.fillStyle = f.color;
  c.fill(plume);
  if (f.type === 'shock' || f.type === 'fan') {
    c.strokeStyle = f.color + '45';
    c.lineWidth = 1.6;
    c.stroke(plume);
  }
  if (faces) {
    c.fillStyle = '#beffffc4';
    c.fill(faces);
  }
  c.fillStyle = '#ffffeb';
  c.fill(tips);
  c.globalAlpha = life;
}

function kernel(c, f, life) {
  const heat = Math.min(1, life * 1.36);
  const r = (f.type === 'jet' ? 5 : f.type === 'shock' ? 14 : 8 + 2 * Math.sin(f.phase)) * heat;
  c.save();
  c.globalAlpha = heat;
  c.translate(f.x, f.y);
  c.rotate(f.angle);
  light(c, r, 0, r * 6.7, f.color, .91, r * 3.8);
  light(c, 0, 0, r * 3.2, '#fff6c0', .96, r * 2.25);
  c.fillStyle = '#fffdee';
  c.beginPath();
  // Irregular incandescent splinters embedded in the hot gas.
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + .38 * Math.sin(f.phase + i);
    const d = r * (i === 0 ? 2.4 : .97 + .56 * Math.cos(f.phase + i * 9 + life * 10));
    const x = Math.cos(a), y = Math.sin(a);
    c.moveTo(-y*r*.43, x*r*.43);
    c.lineTo(x*d, y*d);
    c.lineTo(y*r*.43, -x*r*.43);
  }
  c.fill();
  c.restore();
}

// Only enclosures, novas, boss breaks and clustered kills reach this pass.
// Keep the incandescent area tiny. The long, tinted diffraction streaks and
// gradual falloff of the corona carry most of the apparent radiance.
function ignition(c, f) {
  const t = f.life / f.duration;
  const hot = t ** 1.45;
  const r = f.radius * (.8 + .2 * t);
  c.save();
  c.globalAlpha = hot;
  light(c, f.x, f.y, r * .18, f.color, .86);
  light(c, f.x, f.y, r, f.color, .62, 8);
  light(c, f.x - .08 * r, f.y + 4, r * .64, f.color, .7, 2.2);
  const beam = c.createLinearGradient(f.x - r,f.y,f.x + r,f.y);
  for (const [u,color] of [[0,f.color+'00'],[.21,f.color],[.44,'#fffeec'],[.56,'#fffeec'],[.79,f.color],[1,f.color+'00']]) {
    beam.addColorStop(u,color);
  }
  c.fillStyle = beam;
  c.beginPath();
  c.moveTo(f.x-r,f.y);
  c.lineTo(f.x,f.y-1.25);
  c.lineTo(f.x+r,f.y);
  c.lineTo(f.x,f.y+1.25);
  c.fill();
  light(c, f.x, f.y, r * .105, '#fff1ae', .84);
  light(c, f.x, f.y, 17, '#fffff7');
  c.beginPath();
  c.arc(f.x, f.y, 1.5 + 2.4 * hot, 0, TAU);
  c.fillStyle = '#fffef8';
  c.fill();
  c.restore();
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

export function drawSnare(c, gap, t) {
  const { x1, y1, x2, y2, strength, count } = gap;
  const tension = clamp(strength, 0, 1);
  c.save();
  c.globalAlpha = .36 + tension * .64;
  c.lineJoin = 'round';
  c.beginPath();
  bolt(c,x1,y1,x2,y2,4 + (1 - tension) * 6,t * 38);
  plasma(c, CYAN, 1.1 + tension * 1.9, '#fff6ae');
  c.beginPath();
  bolt(c,x2,y2,x1,y1,3,t * 49);
  plasma(c, GOLD, .83);
  const k = (t * (2.5 + tension)) % 1;
  light(c,x2,y2,19 + Math.min(4,count) * 3,GOLD,.79);
  light(c,x1 + (x2 - x1)*k,y1 + (y2 - y1)*k,9,'#fff4aa');
  c.restore();
}

// Share the pressure front with the grid. The wave travels fastest at
// ignition, then slows and frays as individual lobes lose coherence.
export function waveRadius(f) {
  const life = f.life / f.duration;
  return f.type === 'implosion' ? 127 * life ** 1.65 : f.radius * (1 - life ** 2.6);
}

function shock(c, f, life, crowded) {
  const t = 1 - life, r = waveRadius(f);
  if (r < 2 || life < .055) return;
  const major = f.type === 'shock';
  const count = major ? 7 : crowded ? 3 : 4;
  const phase = f.phase + t * (f.type === 'implosion' ? -1.3 : .28);
  const crest = new Path2D(), foam = new Path2D(), wisps = new Path2D();
  const width = Math.min(.13*r, (major ? 8.3 : 3.9) * (.29 + .94 * life));
  c.save();
  c.translate(f.x,f.y);
  if (major) {
    c.rotate(f.angle);
    c.translate(.09*r, 0);
    c.scale(1.04, .92);
  }
  // Everything is a filled, tapered surface. Keep enough samples even on
  // large fronts and dissolve the ends instead of cutting off a stroke.
  const n = Math.max(14, Math.ceil(TAU * r / (count * (crowded ? 7 : 5))));
  for (let j = 0; j < count; j++) {
    const seed = j * 28.7 + f.phase;
    const start = phase + (j + .035 * Math.sin(seed)) * TAU / count;
    const span = TAU / count * (.99 + .07 * Math.sin(seed) - t * (.31 + .25 * Math.cos(seed)));
    const energy = .67 + .3 * Math.cos(seed + 7 * t);
    for (let i = 0; i <= n * 2; i++) {
      const back = i > n;
      const u = (back ? 2 * n - i : i) / n;
      const a = start + u * span;
      const x = Math.cos(a), y = Math.sin(a);
      const taper = Math.sin(Math.PI * u);
      const ripple = Math.sin(a * 13 - 9 * t + f.phase);
      const d = r * (1 + .042 * Math.sin(3 * a + t * 5) + .025 * Math.sin(a * 7 - t * 3) + .009 * ripple);
      const w = width * taper * (energy + .27 * ripple);
      const edge = back ? d - w : d;
      const film = back ? d - w * (3.7 + Math.sin(a * 19 + t * 11)) : d;
      const trail = d - width * (.8 + u * u * (4 + 2 * Math.cos(seed))) - (back ? w * .44 : 0);
      if (i === 0) {
        crest.moveTo(x*d,y*d);
        foam.moveTo(x*d,y*d);
        wisps.moveTo(x*trail,y*trail);
      } else {
        crest.lineTo(x*edge,y*edge);
        foam.lineTo(x*film,y*film);
        wisps.lineTo(x*trail,y*trail);
      }
    }
  }
  c.globalAlpha = life * (major ? .95 : .68);
  c.fillStyle = f.color + '68';
  c.fill(foam);
  c.fillStyle = f.color;
  c.fill(crest);
  if (major || !crowded) {
    c.fillStyle = major ? '#cfffff' : '#dcfaff9c';
    c.fill(wisps);
  }
  c.restore();
}

function filaments(c, f, life, crowded) {
  const t = 1 - life, r = 133 * (1 - life ** 3);
  c.beginPath();
  const arms = crowded ? 3 : 4;
  for (let j = 0; j < arms; j++) {
    const start = f.lobes[j] + t * 3.7;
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
  plasma(c, f.color, .72 + 1.1 * life, '#ffc9f8');
  c.beginPath();
  for (let j = 0; j < 3; j++) {
    const a = f.lobes[j] + .22 * Math.sin(11*t+j);
    const d = r * (1.18 - .19*j);
    bolt(c, f.x, f.y, f.x + d*Math.cos(a), f.y + d*Math.sin(a), 14, j + t*72);
  }
  plasma(c, f.color, .96, '#ffeefc');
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
    const a = f.angle + i * 2.39 + .39 * Math.sin(i), d = (46 + 190 * t) * (1 + .24 * Math.sin(i * 24));
    bolt(c, f.x, f.y, f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, 17, t * 41 + i);
  }
  plasma(c, GOLD, .95 + .85 * life);
}

// Check the whole text box, including its outline, against the animated
// silhouette. Allow for the unshaken UI pass, armor and 11-unit link spacing.
function labelRoom(box, g, placed, shake) {
  const { x, y, half, h } = box;
  for (const other of placed) {
    if (Math.abs(x - other.x) < half + other.half + 6 && Math.abs(y - other.y) < h + other.h + 6) return false;
  }
  const pad = 48 + Math.ceil(shake) * Math.SQRT2;
  for (let i = -1; i < g.player.body.length; i++) {
    const p = i < 0 ? g.player : g.player.body[i];
    const margin = pad + (i < 0 ? 38 : 16);
    const dx = Math.max(0, Math.abs(p.x - x) - half);
    const dy = Math.max(0, Math.abs(p.y - y) - h);
    if (dx * dx + dy * dy < margin * margin) return false;
  }
  return true;
}

function labelPosition(l, g, fx, placed, half, h, target) {
  let best, cost = Infinity;
  const tryPosition = (x, y, travel) => {
    if (travel >= cost) return;
    x = clamp(x, half + 10, g.w - half - 10);
    const rail = x - half < 280 || x + half > g.w - 280;
    y = clamp(y, (rail ? 125 : 102) + h, g.h - (rail ? 95 : 24) - h);
    const box = { x, y, half, h };
    if (!labelRoom(box, g, placed, fx.shake)) return;
    // Prefer a nearby quiet patch over a bright emitter or incoming enemy.
    for (const e of g.enemies) {
      const r = e.spawn ? 55 : (e.radius || 14) + 14;
      if (Math.abs(x-e.x) < half+r && Math.abs(y-e.y) < h+r) travel += 150;
    }
    for (const o of g.orbs) {
      if (Math.abs(x-o.x) < half+14 && Math.abs(y-o.y) < h+14) travel += 44;
    }
    for (const a of fx.lights) {
      const d = Math.max(0, Math.abs(x-a.x)-half) ** 2 + Math.max(0, Math.abs(y-a.y)-h) ** 2;
      travel += Math.max(0, 1 - d / 9800) * 85 * a.power;
    }
    if (travel < cost) { cost = travel; best = box; }
  };
  // Keep a settled popup rising smoothly until its space is occupied.
  if (l.anchorX != null) {
    tryPosition(l.anchorX, target + l.offset, 0);
    if (best && cost < 125) return best;
  }
  tryPosition(l.x, target, 0);
  for (let r = 36; r < Math.min(cost, 390); r += 36) {
    for (let j = 0; j < 12; j++) {
      const a = j * TAU / 12;
      tryPosition(l.x + r * Math.sin(a), target - r * Math.cos(a), r);
    }
  }
  if (!best) {
    // A tightly coiled player in a corner can block the entire local search.
    const step = 2 * h + 8;
    for (let y = 102 + h; y < g.h - h; y += step) {
      for (let x = half + 10; x < g.w - half; x += step) {
        tryPosition(x, y, Math.hypot(x - l.x, y - target));
      }
    }
  }
  if (best) {
    l.anchorX = best.x;
    l.offset = best.y - target;
  }
  return best;
}

export class VFX {
  constructor(demo, w, h) {
    this.particles = [];
    this.pool = [];
    this.cursor = 0;
    this.effects = [];
    this.trail = [];
    this.labels = [];
    this.lights = [];
    this.recentKills = [];
    this.lastFlash = -1;
    this.lastBurst = -1;
    this.shake = 0;
    this.fringe = 0;
    this.demo = demo;
    this.age = 0;
    this.drive = 0;
    this.density = 1;
    this.player = { x: w / 2, y: h / 2, angle: 0 };
    if (demo) {
      for (const [u,v,color] of [[.72,.19,PINK],[.28,.8,GOLD]]) {
        const pos = { x: w * u, y: h * v };
        this.burst({ ...pos, ...spray(pos, this.player, 'fan', 1) }, color, 84, 1.16);
      }
    }
  }

  burst(pos, color, count, power = 1, angle = 0, spread = TAU, shards = false) {
    const atlas = sheet(color);
    const lobes = pos.lobes;
    for (let i = 0; i < count; i++) {
      const lobe = i % 10 < 5 ? 0 : i % 10 < 9 ? 1 + i % 2 : 3;
      const theta = lobes ? lobes[lobe] + rand(-.44, .44)
        : angle + spread * (Math.random() - .5);
      const shard = shards && i % 4 === 0;
      const ember = lobes && !shard && i % 3 !== 0;
      const speed = (ember ? rand(240, 835) : i % 7 === 0 ? rand(450, 790) : rand(100, 412)) * power;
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
      s.ember = ember;
      s.width = ember ? rand(.84, 1.92) : shard ? rand(1, 2.6) : i % 5 ? rand(1.1, 2.8) : rand(2.5, 4);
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
    const label = item(e, big ? 1.15 : .87, { text, color, big, event: e.type, offset: 0 });
    if (big) this.labels.unshift(label);
    else this.labels.push(label);
  }

  scoreKill(e, color) {
    // Batch IDs also cover distant nova kills and staggered enclosure
    // fuses. Keep every point even when the event suppresses its own label.
    // A .27 s arc cooldown rounds up to 17 simulation ticks.
    const mergeWindow = .28 + (e.cause === 'arc' ? STEP : 0);
    const nearby = (e.batchId != null && this.labels.find(l => l.batchId === e.batchId))
      || this.labels.find(l => l.kills && this.age - l.last <= mergeWindow
        && (l.lastX - e.x) ** 2 + (l.lastY - e.y) ** 2 <= 130 ** 2);
    const points = (nearby?.points || 0) + (e.points || 0);
    const text = '+' + scoreFormat.format(points);
    if (!nearby) {
      this.label(e,text,color);
      Object.assign(this.labels.at(-1), { points, last: this.age, lastX: e.x, lastY: e.y, kills: 1, batchId: e.batchId });
      return;
    }
    if (e.batchId != null) nearby.batchId = e.batchId;
    nearby.kills++;
    nearby.x += (e.x - nearby.x) / nearby.kills;
    nearby.y += (e.y - nearby.y) / nearby.kills;
    Object.assign(nearby, { points, text, last: this.age, lastX: e.x, lastY: e.y, color: GOLD, life: .97, duration: .97 });
  }

  destroy(e) {
    const color = e.color || TYPES[e.kind]?.color || CYAN;
    const power = e.cause === 'loop' ? 1.37 : 1;
    const count = Math.max(12, Math.round((e.cause === 'nova' ? 41 : 60) * this.density));
    let type = 'crystal';
    switch (e.kind) {
      case 'hunter':
      case 'swarmer':
        type = 'fan';
        break;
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
    const f = item(e, type === 'chain' ? .97 : .81, {
      type, color, radius: rand(81, 111) * power, strength: 1,
      points: e.body || [], next: 0, ...spray(e, this.player, type, this.density),
    });
    this.effects.push(f);
    this.burst(f, color, count, power, 0, TAU, type === 'crystal');
    if (!this.demo) this.scoreKill(e, color);
    this.recentKills.push(this.age);
    // A nova starts under the head. Give one distant chain reaction its
    // own smaller flash so its ignition stays visible past the silhouette.
    if (this.recentKills.length >= 3 && this.age - this.lastBurst > .28 &&
        (this.age - this.lastFlash > .28 || (e.cause === 'nova' && this.farFromFlash(e)))) {
      this.flash(e, color, 254);
      this.lastBurst = this.age;
    }
    this.shake = Math.max(this.shake, 3);
  }

  handle(e, overdrive) {
    switch (e.type) {
      case 'pickup':
        this.burst(e, GOLD, 9, .46);
        if (e.kind !== 'energy' && !(overdrive && e.kind === 'drive') && !this.labels.some(l => l.event === 'pickup')) {
          this.label(e, e.kind === 'nova' ? '+ NOVA' : '+ DRIVE', GOLD);
        }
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
        if (!e.fever) this.label(e, 'OVERDRIVE', GOLD, true);
        this.ring(e, GOLD, 162, .61, .93);
        this.burst(e, GOLD, 66);
        break;
      case 'enclosure_detonate':
        this.effects.push(item(e, .79, { type: 'cage', points: e.polygon, color: GOLD, angle: this.player.angle }));
        // The HUD already announces large captures.
        if (e.count < 3) this.label(e, 'OUROBOROS ×' + e.multiplier, GOLD, true);
        this.impact(e, GOLD, 255);
        break;
      case 'nova':
      case 'player_hit':
        this.impact(e, e.type === 'nova' ? CYAN : RED, e.radius || 167);
        break;
    }
  }

  farFromFlash(e) {
    return this.effects.every(f => f.type !== 'ignition' || (f.x - e.x) ** 2 + (f.y - e.y) ** 2 > 135 ** 2);
  }

  flash(e, color, radius) {
    this.lastFlash = this.age;
    this.effects.push(item(e, .63, { type: 'ignition', color, radius }));
  }

  impact(e, color, radius) {
    if (e.type !== 'player_hit') this.flash(e, color, 378);
    const f = item(e, .91, { type: 'shock', color, radius, strength: 2.4,
      ...spray(e, this.player, 'shock', this.density) });
    this.effects.push(f);
    this.effects.push(item(e, 1.62, { type: 'vapor', color, radius, lobes: f.lobes }));
    this.burst(f, color, this.density < 1 ? 117 : 141, 1.55, 0, TAU, true);
    this.shake = 9;
    this.fringe = 1;
  }

  update(g, dt) {
    const p = g.player;
    this.player = p;
    this.age += dt;
    while (this.recentKills.length && this.age - this.recentKills[0] > .28) this.recentKills.shift();
    this.drive += ((p.overdrive ? 1 : 0) - this.drive) * .047;
    if (warmup.length && !g.events.length && this.effects.length < 3) {
      const color = warmup.pop();
      if (!ribbons.has(color)) sheet(color).getContext('2d').getImageData(0, 0, 1, 1);
    }
    if (this.demo && this.age >= .92 && this.age - dt < .92) {
      for (const [u,v,color] of [[.75,.17,PINK],[.28,.79,GOLD]]) {
        const pos = { x: g.w * u, y: g.h * v };
        const type = color === GOLD ? 'crystal' : 'filament';
        const f = item(pos, .82, { type, color, radius: 126, strength: 1, ...spray(pos, p, type, 1) });
        this.burst(f, color, 92, 1.12, 0, TAU, color === GOLD);
        this.effects.push(f);
      }
    }
    this.shake *= .84;
    this.fringe *= .88;
    let kills = 0;
    for (const e of g.events) if (e.type === 'kill') kills++;
    this.density = Math.min(1, 6 / Math.max(1, kills));
    for (const event of g.events) this.handle(event, p.overdrive);
    if (this.labels.length && (this.recentKills.length >= 3 || this.effects.length >= 6 ||
        this.labels.length > 4 || this.labels.some(l => l.kills >= 3))) {
      this.labels = this.labels.filter(l => l.kills || l.event === 'enclosure_detonate');
    }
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
            const point = f.points[f.next];
            const prev = f.points[f.next - 1] || this.player;
            const pop = item(point, .31, { type: 'jet', color: RED, ...spray(point, prev, 'jet', 1) });
            this.effects.push(pop);
            this.burst(pop, RED, 11, .78);
            f.next += 2;
          }
        }
        if (f.life <= 0) queue.splice(i, 1);
      }
    }
    if (g.timeScale) {
      const turn = clamp((p.turnRate || 0) / 12, -1, 1);
      const side = Math.floor(this.age * 60) % 2 ? -1 : 1;
      const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
      const jet = { x: p.x - 19 * dx - side * 17 * dy, y: p.y - 19 * dy + side * 17 * dx };
      this.burst(jet, side > 0 ? GOLD : CYAN, p.dash ? 6 : Math.abs(turn) > .55 ? 3 : 1,
        p.dash ? 1.07 : .48, p.angle + Math.PI - turn * .46, .53);
      if (Math.random() > .4) this.burst(p.body.at(-1) || p, '#734aff', 1, .33);
    }
    // Sample the same sources for grid glints and reflected armor light.
    this.lights.length = 0;
    for (const e of g.enemies) {
      if (e.type === 'well' || e.type === 'vortex') {
        this.lights.push({ x: e.x, y: e.y, power: e.spawn ? .6 : 1.7, range: 248, color: '#20cfff' });
      }
    }
    for (const f of this.effects) {
      if (!f.strength) continue;
      this.lights.push({ x: f.x, y: f.y, power: 2.1 * f.life / f.duration,
        range: 120 + f.strength * 94, color: f.color });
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
    // Keep the spinning crystal at full resolution, scatter its larger
    // translucent halo here instead of resampling it at every rotation.
    for (const o of g.orbs) if (o.type === 'energy') light(ctx,o.x,o.y,26,'#ff8306',.91);
    for (const e of g.enemies) {
      if (e.type === 'well' || e.type === 'vortex') {
        light(ctx, e.x, e.y, 223 + Math.sin(g.time * 3 + (e.phase || 0)) * 19, '#004bff', .62);
        light(ctx, e.x, e.y, 148, '#00bfff', .46, 91);
      } else if (!e.body) {
        light(ctx, e.x, e.y, (e.radius || 14) * 5.6, e.color || TYPES[e.type]?.color || CYAN, .76);
      }
    }
    light(ctx, p.x, p.y, 183, p.overdrive ? '#ff8e10' : '#0066ff', .55);
    if (p.dash) light(ctx, p.x, p.y, 128, '#008bff', .59);
    for (let i = 2; i < p.body.length; i += 3) {
      const t = i / p.body.length, s = p.body[i];
      const color = p.overdrive
        ? (t > .89 ? '#734aff' : t > .82 ? '#ed28a7' : t > .74 ? '#ff5622' : '#ffac04')
        : (t > .65 ? '#6742ff' : '#00bdff');
      light(ctx, s.x, s.y, 68 - t * 31, color, .77);
    }
    for (const f of this.effects) {
      const life = f.life / f.duration;
      // Refract the soft pressure band in the low-resolution light field.
      // Only the tapered edges and ion trails need full-resolution raster.
      if (f.type === 'shock' || f.type === 'implosion' || f.type === 'ring') {
        const r = waveRadius(f);
        if (r > 12) {
          const gradient = ctx.createRadialGradient(f.x,f.y,r * .55,f.x,f.y,r * 1.12);
          gradient.addColorStop(0,f.color + '00');
          gradient.addColorStop(.5,'#070d3738');
          gradient.addColorStop(.76,f.color + '65');
          gradient.addColorStop(1,f.color + '00');
          ctx.fillStyle = gradient;
          ctx.globalAlpha = life * (f.type === 'shock' ? 1 : .66);
          ctx.fillRect(f.x - r*1.12,f.y - r*1.12,2.24*r,2.24*r);
          ctx.globalAlpha = 1;
        }
      }
      if (f.type === 'ignition') {
        light(ctx,f.x,f.y,f.radius*1.12,f.color,life*.31,f.radius*.62);
        light(ctx,f.x,f.y,f.radius*1.08,f.color,life*.41,18);
      }
      if (f.lobes && f.type !== 'jet') {
        const major = f.type === 'vapor';
        const scale = major ? f.radius / 130 : 1;
        const mist = cloud(f.color);
        ctx.globalAlpha = life * (major ? .29 : .48);
        for (let i = 0; i < (major ? 10 : 6); i++) {
          const noise = Math.sin(f.phase + i * 17);
          const a = f.lobes[i % 3] + noise * .43 + life * .23;
          const d = scale * (14 + 102 * (1 - life)) * (.77 + .39 * noise);
          const r = scale * (26 + 41 * (1 - life) + 11 * noise);
          const h = r * (.82 + .32 * Math.cos(i * 8));
          ctx.drawImage(mist, f.x + Math.cos(a)*d - r, f.y + Math.sin(a)*d - h, r*2, h*2);
        }
        ctx.globalAlpha = 1;
      }
      if (!f.strength) continue;
      const r = 90 + f.strength * 51;
      light(ctx, f.x, f.y, r, f.color, life * .73);
      if (f.strength > 1) light(ctx, f.x, f.y, r * 1.8, f.color, life * .39);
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
        case 'arc':
          bolt(ctx, f.x, f.y, f.target.x, f.target.y, 12, life * 41);
          plasma(ctx, CYAN, 1.4, '#beffff');
          break;
        case 'cage':
          cage(ctx, f, life);
          break;
        case 'ring':
        case 'implosion':
        case 'shock':
          shock(ctx, f, life, crowded);
          break;
        case 'filament':
          filaments(ctx, f, life, crowded);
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
      if (f.rays) {
        needles(ctx, f, life);
      } else if (f.strength) {
        light(ctx, f.x, f.y, 42, f.color, life);
        light(ctx, f.x, f.y, 5, '#fffbe6', life ** 3);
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
      if (p.ember) {
        ctx.fillStyle = p.width > 1.58 && t > .55 ? '#fffddc' : p.color;
        ctx.fillRect(x, y, p.width, p.width);
      } else if (!row || (row === 1 && t < .4)) {
        ctx.fillStyle = p.color;
        const size = p.width > 2.4 ? 3 : 2;
        ctx.fillRect(x - 1, y - 1, size, size);
      } else {
        if (p.spin) ctx.globalAlpha *= .55 + .45 * Math.cos(p.column) ** 6;
        const col = (Math.round(p.column) % 24 + 24) % 24;
        ctx.drawImage(p.atlas, (col + .5) * TILE - crop, (row + .5) * TILE - crop,
          2 * crop, 2 * crop, x - crop, y - crop, 2 * crop, 2 * crop);
      }
    }
    ctx.imageSmoothingEnabled = true;
    for (const f of this.effects) {
      if (f.type === 'ignition') ignition(ctx, f);
      if (f.rays && f.life > .05) kernel(ctx, f, f.life / f.duration);
    }
    ctx.restore();
  }

  drawScores(ctx, g) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    for (const l of this.labels) {
      const t = l.life / l.duration;
      const size = Math.round((l.big ? 23 : l.kills > 2 ? 22 : l.kills === 2 ? 19 : 16) * (1 + t ** 10 * .19));
      ctx.font = 'italic 900 ' + size + 'px Arial, sans-serif';
      const half = ctx.measureText(l.text).width * .5 + 8;
      const target = l.y - (l.big ? 66 : 38) - 50 * (1 - t);
      const box = labelPosition(l, g, this, placed, half, size * .6 + 4, target);
      if (!box) continue;
      const { x, y } = box;
      placed.push(box);
      ctx.globalAlpha = Math.min(1, t * 4);
      ctx.strokeStyle = '#060923df';
      ctx.lineWidth = l.kills > 1 ? 3.4 : 2.7;
      ctx.lineJoin = 'round';
      ctx.strokeText(l.text,x,y);
      ctx.fillStyle = '#01072acc';
      ctx.fillText(l.text, x + 1.4, y + 2.8);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, x, y + 1.1);
      ctx.fillStyle = l.big || l.kills > 1 ? '#fff0b4' : '#edfbff';
      ctx.fillText(l.text, x, y);
    }
    ctx.restore();
  }
}
