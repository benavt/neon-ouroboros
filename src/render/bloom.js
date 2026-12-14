import { TYPES } from '../game/config.js';

export function surface(w, h, opaque = false) {
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  return canvas.getContext('2d', { alpha: !opaque, willReadFrequently: true });
}

// Draw just the emitters to a low-resolution light map. Reading back the
// full canvas here would stall rasterization, especially on mobile GPUs.
export class Bloom {
  constructor(width, height) {
    this.near = surface(width / 5, height / 5, true);
    this.mid = surface(width / 13, height / 13, true);
    this.far = surface(width / 40, height / 40, true);
  }

  lights(g, fx) {
    const c = this.near;
    c.setTransform(c.canvas.width / g.w, 0, 0, c.canvas.height / g.h, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, g.w, g.h);
    c.globalAlpha = .32;
    for (const o of g.orbs) {
      c.fillStyle = '#ffae12';
      c.fillRect(o.x - 5, o.y - 5, 10, 10);
    }
    for (const e of g.enemies) {
      c.fillStyle = TYPES[e.type].color;
      if (e.body) {
        for (const s of e.body) c.fillRect(s.x - 6, s.y - 6, 12, 12);
      } else {
        c.beginPath();
        c.arc(e.x, e.y, e.type === 'well' ? 41 : e.radius, 0, Math.PI * 2);
        c.fill();
      }
    }
    const p = g.player;
    c.fillStyle = p.overdrive ? '#ffaf17' : '#00aaff';
    for (let i = 0; i < p.body.length; i++) {
      const size = 18 - 10 * i / p.body.length;
      const s = p.body[i];
      c.fillRect(s.x - size / 2, s.y - size / 2, size, size);
    }
    for (const s of fx.particles) {
      c.fillStyle = s.color;
      const size = Math.min(9, s.life * 14);
      c.fillRect(s.x - 3, s.y - 3, size, size);
    }
    c.globalAlpha = 1;
    c.resetTransform();
  }

  composite(ctx, g, fx) {
    this.lights(g, fx);
    const { near, mid, far } = this;
    mid.drawImage(near.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    far.drawImage(mid.canvas, 0, 0, far.canvas.width, far.canvas.height);
    for (const [dst, src] of [[mid, far], [near, mid]]) {
      dst.globalCompositeOperation = 'lighter';
      dst.globalAlpha = .72;
      dst.drawImage(src.canvas, 0, 0, dst.canvas.width, dst.canvas.height);
      dst.globalAlpha = 1;
      dst.globalCompositeOperation = 'source-over';
    }
    if (fx.fringe > .04) {
      const ghost = far;
      ghost.drawImage(near.canvas, 0, 0, ghost.canvas.width, ghost.canvas.height);
      near.globalCompositeOperation = 'lighter';
      near.globalAlpha = .9 * fx.fringe;
      const offset = near.canvas.width * .013 * fx.fringe;
      for (const sign of [-1, 1]) {
        mid.drawImage(ghost.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
        mid.globalCompositeOperation = 'multiply';
        mid.fillStyle = sign < 0 ? '#00ceff' : '#ff003c';
        mid.fillRect(0, 0, mid.canvas.width, mid.canvas.height);
        mid.globalCompositeOperation = 'source-over';
        near.drawImage(mid.canvas, sign * offset, 0, near.canvas.width, near.canvas.height);
      }
      near.globalAlpha = 1;
      near.globalCompositeOperation = 'source-over';
    }
    near.save();
    near.scale(near.canvas.width / g.w, near.canvas.height / g.h);
    fx.illuminate(near, g);
    near.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(near.canvas, 0, 0, g.w, g.h);
    ctx.restore();
  }
}
