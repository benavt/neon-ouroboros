import { TYPES } from '../game/config.js';

export function surface(w, h, opaque = false) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  return canvas.getContext('2d', { alpha: !opaque, willReadFrequently: true });
}

// Compress the peak channel with a soft shoulder, then apply the same gain to
// all three channels. Only this small emission buffer ever needs a readback.
const gain = Float32Array.from({ length: 256 }, (_, p) => {
  const excess = Math.max(0, p - 96);
  return p ? (p - excess + excess / (1 + excess / 212)) / p : 1;
});

export class Bloom {
  constructor(width, height) {
    this.projection = surface(width / 2, height / 2, true);
    this.near = surface(width / 5, height / 5, true);
    this.mid = surface(width / 14, height / 14, true);
    this.far = surface(width / 38, height / 38, true);
    this.haze = surface(width / 84, height / 84, true);
  }

  lights(g, fx) {
    const c = this.near;
    c.setTransform(c.canvas.width / g.w, 0, 0, c.canvas.height / g.h, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, g.w, g.h);
    c.globalAlpha = .32;
    c.fillStyle = '#ff9000';
    for (const o of g.orbs) c.fillRect(o.x - 6, o.y - 6, 12, 12);
    for (const e of g.enemies) {
      c.fillStyle = TYPES[e.type]?.color || e.color || '#3ccaff';
      c.globalAlpha = e.spawn ? .19 : .45;
      if (e.body?.length) {
        for (const s of e.body) c.fillRect(s.x - 8, s.y - 8, 16, 16);
      } else {
        const radius = e.radius || 14;
        c.beginPath();
        c.arc(e.x, e.y, radius * 1.15, 0, Math.PI * 2);
        c.fill();
      }
    }
    const p = g.player;
    c.globalAlpha = .51;
    for (let i = 0; i < p.body.length; i++) {
      const t = i / p.body.length;
      const size = 23 - 12 * t;
      const s = p.body[i];
      c.fillStyle = p.overdrive ? (t > .88 ? '#6938ff' : t > .74 ? '#fc3c1a' : '#ff9e00') : (t > .62 ? '#4c37ff' : '#008eff');
      c.fillRect(s.x - size / 2, s.y - size / 2, size, size);
    }
    c.globalAlpha = .135;
    for (const s of fx.particles) {
      if (s.life < .14 || s.width < 1.7) continue;
      c.fillStyle = s.color;
      c.fillRect(s.x - 4, s.y - 4, 8, 8);
    }
    c.globalAlpha = 1;
    c.resetTransform();
  }

  composite(ctx, g, fx) {
    this.lights(g, fx);
    const { near, mid, far, haze } = this;
    const w = near.canvas.width, h = near.canvas.height;
    mid.drawImage(near.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    far.drawImage(mid.canvas, 0, 0, far.canvas.width, far.canvas.height);
    // Scatter the long-range component before adding the sharp glow. A
    // low exposure keeps unlit regions distinct from active impact sites.
    haze.drawImage(far.canvas, 0, 0, haze.canvas.width, haze.canvas.height);
    mid.save();
    mid.globalCompositeOperation = 'lighter';
    mid.globalAlpha = .72;
    mid.drawImage(far.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    mid.globalAlpha = .28;
    mid.drawImage(haze.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    mid.restore();
    near.save();
    near.globalCompositeOperation = 'lighter';
    near.globalAlpha = .79;
    near.drawImage(mid.canvas, 0, 0, w, h);
    if (fx.fringe > .05) {
      const offset = w * .014 * fx.fringe;
      near.globalAlpha = .55 * fx.fringe;
      for (const sign of [-1, 1]) {
        mid.drawImage(far.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
        mid.globalCompositeOperation = 'multiply';
        mid.fillStyle = sign < 0 ? '#00ceff' : '#ff003c';
        mid.fillRect(0, 0, mid.canvas.width, mid.canvas.height);
        mid.globalCompositeOperation = 'source-over';
        near.drawImage(mid.canvas, sign * offset, 0, w, h);
      }
    }
    near.globalAlpha = 1;
    near.scale(w / g.w, h / g.h);
    fx.illuminate(near, g);
    near.restore();

    const image = near.getImageData(0, 0, w, h);
    const rgb = image.data;
    for (let i = 0; i < rgb.length; i += 4) {
      const peak = Math.max(rgb[i], rgb[i + 1], rgb[i + 2]);
      if (peak <= 96) continue;
      const scale = gain[peak];
      rgb[i] *= scale;
      rgb[i + 1] *= scale;
      rgb[i + 2] *= scale;
    }
    near.putImageData(image, 0, 0);
    // Interpolate to half resolution once, then use a cheap 2x copy.
    const projection = this.projection;
    projection.drawImage(near.canvas, 0, 0, projection.canvas.width, projection.canvas.height);
    this.project(ctx, g);
  }

  project(ctx, g) {
    // Opaque armor and cavity detail will be drawn over this light field.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.projection.canvas, 0, 0, g.w, g.h);
    ctx.restore();
  }
}
