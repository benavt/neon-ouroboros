import { surface } from './bloom.js';

const CELL = 42;
const PALETTE = ['#143260', '#155592', '#1570b9', '#2086da', '#3d9cee', '#57bcff', '#79dfff', '#a3faff'];

function noiseField() {
  const values = Float32Array.from({length: 65536}, () => Math.random());
  const at = (x, y) => values[(x & 255) | ((y & 255) << 8)];
  const mix = (a, b, t) => a + (b - a) * t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    return mix(mix(at(i,j), at(i+1,j), x-i), mix(at(i,j+1), at(i+1,j+1), x-i), y-j);
  };
}

// A cached, domain-warped dust cloud. Only the finer star layers move.
function cosmos(w, h, width, height) {
  const bg = surface(w * .5, h * .5, true);
  const image = bg.createImageData(bg.canvas.width, bg.canvas.height);
  const noise = noiseField();
  let offset = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const u = x / image.width, v = y / image.height;
      const q = noise(u * 5, v * 5);
      const f = noise(u * 11 + q * 2, v * 11) * .56 + noise(u * 20, v * 24 + q) * .30
        + noise(u * 54, v * 58) * .11 + Math.random() * .03;
      const lane = v + .55 * u + .35 * q + f * .14;
      const cloud = f * f * Math.exp(-Math.abs(lane - 1.02) * 7);
      const blue = f * Math.exp(-Math.abs(lane - 1.45) * 13);
      const rim = Math.max(0, 1 - (u - .5) ** 2 * 2 - (v - .5) ** 2);
      image.data[offset++] = 1 + 7 * cloud + 10 * blue;
      image.data[offset++] = 2 + 8 * rim + cloud * 68 + blue * 2;
      image.data[offset++] = 8 + 15 * rim + cloud * 118 + blue * 74;
      image.data[offset++] = 255;
    }
  }
  bg.putImageData(image, 0, 0);
  const cached = surface(width, height, true);
  cached.drawImage(bg.canvas, 0, 0, width, height);
  return cached.canvas;
}

export class Grid {
  constructor(w, h, width = w, height = h, cachedSky = null) {
    this.w = w;
    this.h = h;
    this.bg = cachedSky || cosmos(w, h, width, height);
    this.cols = Math.ceil(w / CELL) + 5;
    this.rows = Math.ceil(h / CELL) + 5;
    const n = this.cols * this.rows;
    this.stars = Array.from({length: Math.round(w * h / 1350)}, () => ({
      x: Math.random() * w, y: Math.random() * h, z: Math.random() ** 3,
    }));
    for (const key of ['x', 'y', 'dx', 'dy', 'vx', 'vy', 'heat', 'px', 'py']) this[key] = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i % this.cols - 2) * CELL, y = (Math.floor(i / this.cols) - 2) * CELL;
      const u = x / w - .5, v = y / h - .5;
      const bow = 1 - .16 * (u * u + v * v);
      this.px[i] = this.x[i] = w * (.5 + u * bow);
      this.py[i] = this.y[i] = h * (.5 + v * bow);
    }
  }

  impulse(x, y, radius, force, swirl = 0) {
    const { vx, vy, px, py, heat } = this;
    for (let i = this.cols + 1; i < px.length - this.cols - 1; i++) {
      if (i % this.cols === 0 || i % this.cols === this.cols - 1) continue;
      const rx = px[i] - x, ry = py[i] - y;
      const d2 = rx * rx + ry * ry;
      if (d2 >= radius * radius) continue;
      const d = Math.sqrt(d2) + .001;
      const weight = (1 - d / radius) ** 2;
      vx[i] += (rx * force - ry * swirl) * weight / d;
      vy[i] += (ry * force + rx * swirl) * weight / d;
      heat[i] = Math.min(7, heat[i] + weight * Math.abs(force) * 1.3);
    }
  }

  update(g) {
    const { x, y, dx, dy, vx, vy, heat, px, py, cols: c } = this;
    const p = g.player;
    this.impulse(p.x, p.y, p.dash ? 217 : 167, p.dash ? 6.8 : 2.35);
    for (const e of g.enemies) {
      if (e.type === 'well' && !e.spawn) this.impulse(e.x, e.y, 240, -3.55, 2.15);
    }
    for (const event of g.events) {
      const force = { nova: 21, kill: 10, dash: 9, player_hit: 18, enclosure_detonate: 19, gravity_pulse: 7 }[event.type];
      if (force) this.impulse(event.x, event.y, force * 17, force);
    }

    // Displacement Laplacian couples adjacent masses. A weaker anchor spring
    // returns each displaced node to the curved rest plane.
    for (let i = c + 1; i < x.length - c - 1; i++) {
      if (i % c === 0 || i % c === c - 1) continue;
      vx[i] = .906 * (vx[i] - .033 * dx[i] + .16 * (dx[i-1] + dx[i+1] + dx[i-c] + dx[i+c] - 4 * dx[i]));
      vy[i] = .906 * (vy[i] - .033 * dy[i] + .16 * (dy[i-1] + dy[i+1] + dy[i-c] + dy[i+c] - 4 * dy[i]));
    }
    for (let i = 0; i < x.length; i++) {
      dx[i] += vx[i];
      dy[i] += vy[i];
      px[i] = x[i] + dx[i];
      py[i] = y[i] + dy[i];
      heat[i] = Math.min(7, heat[i] * .9 + .04 * (Math.abs(vx[i]) + Math.abs(vy[i])));
    }
  }

  draw(ctx, g) {
    const { w, h, px, py, heat, cols: c } = this;
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(this.bg, 0, 0);
    ctx.restore();
    const u = (g.player.x / w - .5), v = (g.player.y / h - .5);
    ctx.fillStyle = '#b1eaff';
    for (const s of this.stars) {
      const x = (s.x - 40 * u * s.z + w) % w;
      const y = (s.y - 40 * v * s.z + g.time * (1 + 5 * s.z) + h) % h;
      ctx.globalAlpha = .19 + s.z * (.31 + .21 * Math.sin(s.x + g.time * 3));
      const r = .7 + s.z;
      ctx.fillRect(x, y, r, r);
      if (s.z > .96) {
        ctx.globalAlpha *= .45;
        ctx.fillRect(x - 2, y + .4, 6, .7);
        ctx.fillRect(x + .4, y - 2, .7, 6);
      }
    }
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(-u * 18, -v * 18);
    const paths = PALETTE.map(() => new Path2D());
    ctx.fillStyle = '#4abaff';
    for (let i = 0; i < px.length - c - 1; i++) {
      if (i % c === c - 1) continue;
      const X = px[i], Y = py[i];
      const tone = Math.max(0, 1.45 - 3.4 * ((X/w - .5) ** 2 + (Y/h - .5) ** 2));
      const path = paths[Math.min(7, Math.floor(heat[i] + tone))];
      path.moveTo(px[i + 1], py[i + 1]);
      path.lineTo(X, Y);
      path.lineTo(px[i + c], py[i + c]);
      const r = 1.8 + heat[i] * .21;
      ctx.globalAlpha = .5 + heat[i] * .065;
      ctx.fillRect(X - r / 2, Y - r / 2, r, r);
    }
    ctx.globalAlpha = .84;
    for (let i = 0; i < paths.length; i++) {
      ctx.lineWidth = .85 + .09 * i;
      ctx.strokeStyle = PALETTE[i];
      ctx.stroke(paths[i]);
    }
    ctx.restore();
  }
}
