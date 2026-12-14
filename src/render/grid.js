import { Bloom, surface } from './bloom.js';
import { VFX, light, waveRadius } from './vfx.js';

const CELL = 42;
// The first four grades are the ambient plane. Each following triplet
// is a reflected hue at the fringe, penumbra and center of a light.
const PALETTE = [
  '#0d294d', '#154e82', '#2377ae', '#4baae1',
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
  // Bake edge extinction into the sky, before reactive grid and emission.
  cached.scale(w, h);
  const falloff = cached.createRadialGradient(.5,.5,.24,.5,.5,.71);
  falloff.addColorStop(0,'#01031700');
  falloff.addColorStop(.45,'#01021425');
  falloff.addColorStop(.78,'#00010a72');
  falloff.addColorStop(1,'#000108c7');
  cached.fillStyle = falloff;
  cached.fillRect(0,0,1,1);
  return cached.canvas;
}

// Draw the orbital decks once into two narrow, translucent edge strips.
// Different vanishing points and parallax speeds separate the pylons from
// the far rail. Extinction along their shafts keeps the playfield dark.
function orbitalDeck(w, h, width, height, side) {
  const random = randomSource(side ? 765 : 129);
  const span = Math.min(w * .43, h * .89);
  const c = surface((span + 40) * width / w, (h + 66) * height / h);
  c.scale(width / w, height / h);
  if (side) {
    c.translate(span + 40, h + 66);
    c.rotate(Math.PI);
  }
  const color = side ? '#8679ff' : '#109bff';
  const rim = side ? '#adbdff' : '#74dfff';
  const r = span * 1.13;
  c.save();
  c.translate(-r * .33, h * .74);
  c.scale(1, .79);
  c.rotate(-.32);
  for (let i = 0; i < 26; i++) {
    const a = -1.53 + i * .101;
    const end = a + .092;
    if (i === 8 || i === 19 || i === 20) continue;
    for (const [d, alpha, weight] of [[-26,'22',2],[-16,'10',12],[0,'21',21],[13,'52',1.4],[18,'32',2.2],[39,'2c',1]]) {
      c.beginPath();
      c.arc(0,0,r+d,a,end);
      c.strokeStyle = color + alpha;
      c.lineWidth = weight;
      c.stroke();
    }
    if (random() > .55) {
      c.beginPath();
      c.arc(0,0,r+9,a,a+.04);
      c.strokeStyle = rim + '63';
      c.lineWidth = 2.3;
      c.stroke();
    }
  }
  c.restore();
  for (let i = 0; i < 15; i++) {
    const x = (i % 4 === 0 ? .53 : random() * .43) * span;
    const y = random() * h;
    const r = i % 4 === 0 ? 34 + random()*34 : 10 + random()*14;
    const dx = span * .64 - x * .51, dy = .53*h - y;
    c.save();
    c.translate(x,y);
    c.rotate(Math.atan2(dy,dx));
    const len = Math.hypot(dx,dy) * .93;
    c.globalAlpha = .5 + random() * .42;
    for (const sign of [-1,1]) {
      c.scale(1,-1);
      const shaft = c.createLinearGradient(0,0,len,0);
      shaft.addColorStop(0, color + (sign > 0 ? '35' : '16'));
      shaft.addColorStop(.62, side ? '#31358521' : '#073e7724');
      shaft.addColorStop(1, color + '00');
      c.fillStyle = shaft;
      c.beginPath();
      c.moveTo(-r*.36,0);
      c.lineTo(0,r);
      c.lineTo(len,r*.48);
      c.lineTo(len,0);
      c.fill();
      c.fillRect(r*.4,r*.54,len,1.5);
      c.fillRect(r*.4,r*.43,len,3.8);
      if (r > 30) {
        // Receding service decks and a thin lit bevel fade into the haze.
        for (let j = 0; j < 9; j++) {
          const u = 1 - .89 ** j;
          c.fillRect(r*.36 + len*u, 0, 2 - u, r * (.94 - u*.52));
        }
        const edge = c.createLinearGradient(0,0,len,0);
        edge.addColorStop(0, rim + (sign > 0 ? '54' : '23'));
        edge.addColorStop(.72, color + '00');
        c.strokeStyle = edge;
        c.lineWidth = 1.15;
        c.beginPath();
        c.moveTo(0, r);
        c.lineTo(len, r*.48);
        c.stroke();
      }
    }
    c.beginPath();
    for (let k=0; k<6; k++) {
      const a = k * Math.PI / 3;
      c.lineTo(r * .48 * Math.cos(a),r * Math.sin(a));
    }
    c.closePath();
    c.fillStyle = side ? '#0c0e30d1' : '#021127d1';
    c.fill();
    c.strokeStyle = color + '61';
    c.lineWidth = 1.4;
    c.stroke();
    if (r > 30) {
      c.beginPath();
      c.moveTo(-r*.48, 0);
      c.lineTo(-r*.24, -r*.866);
      c.lineTo(r*.24, -r*.866);
      c.lineTo(r*.48, 0);
      c.strokeStyle = rim + '69';
      c.stroke();
      light(c, r*.2, -r*.85, r*.94, color, .26, 8);
      c.fillStyle = rim + '75';
      for (let j = -2; j <= 2; j++) c.fillRect(j*3,-r*.76,1.45,3.5);
    }
    c.restore();
  }
  return c.canvas;
}

// Rasterize the two broad layers together. Only send a snapshot of the
// deformed mesh and its emitters, never any sprite atlases or game events.
if (import.meta.url.endsWith('?field')) {
  let grid, field, bloom;
  let fx;
  self.onmessage = ({ data }) => {
    if (data.size) {
      const [w, h, width, height] = data.size;
      grid = new Grid(w, h, width, height, data.cache);
      fx = new VFX(false, w, h);
      field = surface(width, height, true);
      bloom = new Bloom(width, height);
      return;
    }
    const { game, mesh, emission, generation } = data;
    Object.assign(grid, mesh);
    Object.assign(fx, emission);
    field.setTransform(field.canvas.width/game.w, 0, 0, field.canvas.height/game.h, 0, 0);
    grid.draw(field, game, fx.lights);
    bloom.composite(field, game, fx);
    const frame = field.canvas.transferToImageBitmap();
    self.postMessage({ frame, generation }, [frame]);
  };
}

export class Grid {
  constructor(w, h, width = w, height = h, cached = null) {
    this.w = w;
    this.h = h;
    this.bg = cached?.bg || cosmos(w, h, width, height);
    this.decks = cached?.decks || [0,1].map(side => orbitalDeck(w,h,width,height,side));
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

  // Displace only the band the wave is crossing. Leave spring velocities
  // intact so the pressure front cannot fold the simulation in a nova chain.
  pressure(f) {
    const r = waveRadius(f);
    const life = f.life / f.duration;
    if (life < .12 || r < 15) return;
    const amplitude = (f.type === 'shock' ? 26 : 12) * life;
    for (let i = 0; i < this.x.length; i++) {
      const dx = this.px[i] - f.x, dy = this.py[i] - f.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > (r + 59) ** 2 || d2 < Math.max(1, r - 59) ** 2) continue;
      const d = Math.sqrt(d2), q = (d - r) / 59;
      const scale = (1 - q*q) ** 2 * amplitude / d;
      this.px[i] += dx * scale;
      this.py[i] += dy * scale;
      this.heat[i] = Math.min(4,this.heat[i] + scale * d * .23);
    }
  }

  update(g, fx) {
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
    if (fx) for (const f of fx.effects) {
      if (f.type === 'shock' || f.type === 'ring' || f.type === 'implosion') this.pressure(f);
    }
  }

  draw(ctx, g, lights) {
    const { w, h, px, py, heat, spill, cols: c } = this;
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(this.bg, 0, 0);
    const u = g.player.x / w - .5, v = g.player.y / h - .5;
    for (let i = 0; i < this.decks.length; i++) {
      const deck = this.decks[i], speed = i ? 29 : 18;
      const dx = (i ? this.bg.width - deck.width : 0) - u * speed;
      const dy = (this.bg.height - deck.height) * .5 - v * speed + 6 * Math.sin(g.time*.21+i);
      ctx.drawImage(deck, Math.round(dx), Math.round(dy));
    }
    ctx.restore();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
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
      ctx.globalAlpha = Math.min(.97, .22 + glint * .52 + spill[i] * .49);
      ctx.fillRect(X - r / 2, Y - r / 2, r, r);
      if (glint > .68) light(ctx, X, Y, 9, '#34aaff', .51);
      let source, power = .27;
      for (const l of lights) {
        const dx = l.x - X, dy = l.y - Y;
        const d2 = (dx*dx + dy*dy) / (l.range*l.range);
        if (d2 >= 1) continue;
        const incident = l.power * (1 - d2) ** 2;
        if (incident > power) { source = l; power = incident; }
      }
      if (source && (glint > .07 || power > 1.45)) {
        ctx.globalAlpha = Math.min(1,power);
        const r = 6 + 6 * power;
        light(ctx, X + (source.x-X)*.026, Y + (source.y-Y)*.026,r,source.color,.81);
        ctx.fillRect(X - 1.35, Y - 1.35, 2.7, 2.7);
      }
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
