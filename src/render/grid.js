import { surface } from './bloom.js';
import { light } from './vfx.js';

const CELL = 42;
// The first four grades are the ambient plane. Each following triplet
// is a reflected hue at the fringe, penumbra and center of a light.
const PALETTE = [
  '#10305b', '#17538b', '#2377ae', '#4baae1',
  '#167ebc', '#30b8ed', '#70efff',
  '#816349', '#de8b2c', '#ffcf65',
  '#3459bd', '#377aff', '#4bcfff',
  '#954682', '#da51cb', '#ff80eb',
  '#1a7a74', '#35c87c', '#a2ff83',
  '#8f365f', '#dc4759', '#ff9179',
];
const hue = { hunter: 4, swarmer: 4, pinwheel: 3, centipede: 5, train: 5, well: 2, vortex: 2, sovereign: 1, boss: 1 };
const force = { nova: 21, kill: 10, dash: 9, player_hit: 18, enclosure_detonate: 19, gravity_pulse: 7, overdrive: 12 };

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function noiseField(random) {
  const values = Float32Array.from({ length: 16384 }, random);
  const at = (x, y) => values[(x & 127) | ((y & 127) << 7)];
  const mix = (a, b, t) => a + (b - a) * t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    return mix(mix(at(i,j), at(i+1,j), x-i), mix(at(i,j+1), at(i+1,j+1), x-i), y-j);
  };
}

// Bake the slowest depth plane once. Warped ridges and dark absorption lanes
// break up the cloud at three scales, leaving a dark valley behind the action.
function cosmos(w, h, width, height) {
  const random = randomSource(7371);
  const bg = surface(width / 3, height / 3, true);
  const image = bg.createImageData(bg.canvas.width, bg.canvas.height);
  const noise = noiseField(random);
  let offset = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const u = x / image.width, v = y / image.height;
      const X = u * w / 230, Y = v * h / 230;
      const q = noise(X, Y), r = noise(X * 2 + q, Y * 2 - q);
      const f = r * .48 + noise(X * 5 + 2 * q, Y * 5 + r) * .29
        + noise(X * 12 + r * 3, Y * 12) * .16 + random() * .07;
      const lane = v + .64 * u + q * .38 + f * .21;
      const mist = f * f * (1.6 - q) * Math.exp(-Math.abs(lane - .91) * 9);
      const blue = f ** 2 * Math.exp(-Math.abs(lane - 1.5) * 7);
      const rim = Math.max(0, 1 - (u - .5) ** 2 * 2 - (v - .5) ** 2);
      image.data[offset++] = 1 + 8 * mist + 60 * blue;
      image.data[offset++] = 2 + 5 * rim + mist * 90 + blue * 17;
      image.data[offset++] = 8 + 10 * rim + mist * 157 + blue * 135;
      image.data[offset++] = 255;
    }
  }
  bg.putImageData(image, 0, 0);
  const cached = surface(width, height, true);
  cached.drawImage(bg.canvas, 0, 0, width, height);
  cached.scale(width / w, height / h);
  // Distant, sparsely connected star clusters.
  for (let i = 0; i < w * h / 46000; i++) {
    let x = random() * w, y = random() * h;
    const a = random() * 5;
    cached.beginPath();
    cached.moveTo(x, y);
    for (let j = 0; j < 6; j++) {
      cached.fillStyle = j % 2 ? '#6f93e574' : '#61cbff80';
      cached.fillRect(x - 1, y - 1, 1.8, 1.8);
      x += Math.cos(a + random() * 3) * (20 + random() * 42);
      y += Math.sin(a + random() * 3) * (15 + random() * 28);
      cached.lineTo(x, y);
    }
    cached.lineWidth = .65;
    cached.strokeStyle = '#537ad342';
    cached.stroke();
  }
  for (let i = 0; i < w * h / 810; i++) {
    const x = random() * w, y = random() * h;
    const z = random() ** 3, size = .58 + .85 * z;
    cached.fillStyle = i % 3 ? '#90dfff' : '#d1b4ff';
    cached.globalAlpha = .19 + z * .54;
    cached.fillRect(x, y, size, size);
    if (z > .94) light(cached, x, y, 8, '#349cff', .49);
  }
  return cached.canvas;
}

export class Grid {
  constructor(w, h, width = w, height = h, cachedSky = null) {
    this.w = w;
    this.h = h;
    this.bg = cachedSky || cosmos(w, h, width, height);
    this.cols = Math.ceil(w / CELL) + 7;
    this.rows = Math.ceil(h / CELL) + 7;
    const n = this.cols * this.rows;
    const random = randomSource(651);
    this.stars = Array.from({ length: Math.round(w * h / 4600) }, () => ({
      x: random() * w, y: random() * h, z: .23 + random() ** 2,
    }));
    for (const key of ['x', 'y', 'dx', 'dy', 'vx', 'vy', 'heat', 'px', 'py', 'spill', 'glint']) {
      this[key] = new Float32Array(n);
    }
    this.tint = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i % this.cols - 3) * CELL, y = (Math.floor(i / this.cols) - 3) * CELL;
      const u = x / w - .5, v = y / h - .5;
      const bow = 1 - .13 * (u * u + v * v);
      this.px[i] = this.x[i] = w * (.5 + u * bow);
      this.py[i] = this.y[i] = h * (.5 + v * bow);
      this.glint[i] = random() ** 3;
    }
  }

  impulse(x, y, radius, force, swirl = 0, tint = 0, intensity = 1) {
    const { vx, vy, px, py, heat, spill, cols: c } = this;
    for (let i = c + 1; i < px.length - c - 1; i++) {
      if (i % c === 0 || i % c === c - 1) continue;
      const rx = px[i] - x, ry = py[i] - y;
      const d2 = rx * rx + ry * ry;
      if (d2 >= radius * radius) continue;
      // Finite core prevents singular attraction and folded-over grid cells.
      const d = Math.sqrt(d2 + 900);
      const weight = (1 - d2 / (radius * radius)) ** 3;
      vx[i] += (rx * force - ry * swirl) * weight / d;
      vy[i] += (ry * force + rx * swirl) * weight / d;
      heat[i] = Math.min(4, heat[i] + weight * Math.abs(force) * .45);
      if (weight * intensity > spill[i]) {
        spill[i] = weight * intensity;
        this.tint[i] = tint;
      }
    }
  }

  update(g) {
    const { x, y, dx, dy, vx, vy, heat, px, py, spill, cols: c } = this;
    const p = g.player;
    this.impulse(p.x, p.y, p.dash ? 270 : 210, p.dash ? 4 : 1.9, 0, p.overdrive ? 1 : 0);
    for (let i = 6; i < p.body.length; i += 8) {
      const s = p.body[i], f = i / p.body.length;
      this.impulse(s.x, s.y, 139 - f * 38, .24, 0, p.overdrive ? 1 : f > .58 ? 2 : 0, .83 - .38 * f);
    }
    for (const e of g.enemies) {
      if ((e.type === 'well' || e.type === 'vortex') && !e.spawn) {
        this.impulse(e.x, e.y, 288, -2.47, 1.41, 2, 1.16);
      } else if (!e.spawn) {
        this.impulse(e.x, e.y, 111, 0, 0, hue[e.type] || 0, .65);
      }
    }
    for (const e of g.events) {
      const power = force[e.type];
      if (!power) continue;
      const tint = e.type === 'player_hit' ? 5 : e.type === 'enclosure_detonate' || e.type === 'overdrive' ? 1
        : e.type === 'gravity_pulse' ? 2 : hue[e.kind] || 0;
      this.impulse(e.x, e.y, power * 12 + 90, power * .77, 0, tint, 1.85);
    }

    for (let i = c + 1; i < x.length - c - 1; i++) {
      if (i % c === 0 || i % c === c - 1) continue;
      vx[i] = .90 * (vx[i] - .028 * dx[i] + .19 * (dx[i-1] + dx[i+1] + dx[i-c] + dx[i+c] - 4 * dx[i]));
      vy[i] = .90 * (vy[i] - .028 * dy[i] + .19 * (dy[i-1] + dy[i+1] + dy[i-c] + dy[i+c] - 4 * dy[i]));
    }
    for (let i = 0; i < x.length; i++) {
      dx[i] += Math.max(-13, Math.min(13, vx[i]));
      dy[i] += Math.max(-13, Math.min(13, vy[i]));
      px[i] = x[i] + dx[i];
      py[i] = y[i] + dy[i];
      heat[i] = Math.min(4, heat[i] * .92 + .05 * (Math.abs(vx[i]) + Math.abs(vy[i])));
      spill[i] *= .957;
    }
  }

  draw(ctx, g) {
    const { w, h, px, py, heat, spill, cols: c } = this;
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(this.bg, 0, 0);
    ctx.restore();
    const u = g.player.x / w - .5, v = g.player.y / h - .5;
    ctx.fillStyle = '#b1eaff';
    for (const s of this.stars) {
      const x = (s.x - 47 * u * s.z + g.time * 1.9 * s.z + w) % w;
      const y = (s.y - 47 * v * s.z + g.time * (1 + 5 * s.z) + h) % h;
      ctx.globalAlpha = .15 + s.z * (.29 + .21 * Math.sin(s.x + g.time * 2));
      const r = .65 + s.z;
      ctx.fillRect(x, y, r, r);
      if (s.z > 1.1) {
        ctx.globalAlpha *= .48;
        ctx.fillRect(x - 3, y + .4, 8, .7);
        ctx.fillRect(x + .4, y - 3, .7, 8);
      }
    }
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(-u * 12, -v * 12);
    const paths = PALETTE.map(() => new Path2D());
    ctx.fillStyle = '#83cfff';
    for (let i = c + 1; i < px.length - c - 1; i++) {
      if (i % c === c - 1 || i % c === 0) continue;
      const X = px[i], Y = py[i];
      if (X < -58 || X > w + 58 || Y < -58 || Y > h + 58) continue;
      const tone = 1.77 - 4.8 * ((X/w - .5) ** 2 + (Y/h - .5) ** 2);
      const level = spill[i] > .126 ? 4 + this.tint[i] * 3 + Math.min(2, Math.floor(spill[i] * 3.1))
        : Math.min(3, Math.max(0, Math.floor(.62 * heat[i] + tone)));
      const path = paths[level];
      // Spend a curve only where the warp visibly bends a segment.
      path.moveTo(px[i+1], py[i+1]);
      if (Math.abs(py[i+1] + py[i-1] - 2 * Y) > 2) {
        path.quadraticCurveTo((X+px[i+1])/2, Y + (py[i+1]-py[i-1])/4, X, Y);
      } else path.lineTo(X, Y);
      if (Math.abs(px[i+c] + px[i-c] - 2 * X) > 2) {
        path.quadraticCurveTo(X + (px[i+c]-px[i-c])/4, (Y+py[i+c])/2, px[i+c], py[i+c]);
      } else path.lineTo(px[i+c], py[i+c]);
      const glint = this.glint[i] * (.68 + .32 * Math.sin(g.time * 2 + i));
      const r = 1.25 + glint * 1.43 + Math.min(1, spill[i]);
      ctx.globalAlpha = Math.min(.97, .32 + glint * .6 + spill[i] * .39);
      ctx.fillRect(X - r / 2, Y - r / 2, r, r);
      if (glint > .68) light(ctx, X, Y, 9, '#34aaff', .51);
    }
    ctx.globalAlpha = .85;
    for (let i = 0; i < paths.length; i++) {
      ctx.lineWidth = i < 4 ? .81 + .06 * i : .99 + .12 * ((i - 4) % 3);
      ctx.strokeStyle = PALETTE[i];
      ctx.stroke(paths[i]);
    }
    ctx.restore();
  }
}
