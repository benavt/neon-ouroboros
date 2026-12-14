import { TAU, distance } from '../game/config.js';
import { Bloom, surface } from './bloom.js';
import { Grid } from './grid.js';
import { VFX, light, flare } from './vfx.js';

function vector(c, path, fill, stroke, width = 1) {
  const shape = new Path2D(path);
  if (fill) { c.fillStyle = fill; c.fill(shape); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(shape); }
}

function circle(c, x, y, radius, stroke, width = 1, fill = '') {
  c.beginPath();
  c.arc(x, y, radius, 0, TAU);
  if (fill) { c.fillStyle = fill; c.fill(); }
  c.strokeStyle = stroke;
  c.lineWidth = width;
  c.stroke();
}

function sprite(radius, paint) {
  const c = surface(radius * 4, radius * 4);
  c.scale(2, 2);
  c.translate(radius, radius);
  c.lineJoin = 'round';
  paint(c);
  return c.canvas;
}

function stamp(c, image, x, y, angle = 0, scale = 1) {
  const r = image.width * .25 * scale;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.drawImage(image, -r, -r, 2 * r, 2 * r);
  c.restore();
}

function vortex(c) {
  light(c, 0, 0, 116, '#063fff', .86);
  c.globalCompositeOperation = 'lighter';
  for (let arm = 0; arm < 4; arm++) {
    c.rotate(TAU / 4);
    const path = new Path2D();
    for (let i = 0; i <= 100; i++) {
      const t = i / 100, r = 14 + 91 * t * t, a = 5.4 * t;
      path.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    for (let i = 100; i >= 0; i--) {
      const t = i / 100, r = 14 + 91 * t * t, a = 5.4 * t + Math.sin(t * Math.PI) * .97;
      path.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    const grad = c.createRadialGradient(0,0,16,0,0,107);
    grad.addColorStop(0,'#38f5ff');
    grad.addColorStop(.27,'#008dff86');
    grad.addColorStop(.55,'#0058ff42');
    grad.addColorStop(1,'#065aff00');
    c.fillStyle = grad;
    c.fill(path);
    c.strokeStyle = grad;
    c.lineWidth = 1.25;
    c.stroke(path);
    for (let i = 0; i < 35; i++) {
      const t = Math.random(), r = 20 + 83 * t, a = Math.random() * TAU;
      c.strokeStyle = i % 4 ? '#008fffaa' : '#a5ffffef';
      c.lineWidth = Math.random() * 1.4;
      c.beginPath();
      c.arc(0, 0, r, a, a + Math.random() ** 4 * .42 + .02);
      c.stroke();
    }
  }
}

function paintHead(c) {
  // Paired swept horns, cobalt eye sockets and a bright bifurcated prow.
  vector(c, 'M24 0 L10 -9 L-5 -12 L-21 -20 L-14 -6 L-23 0 L-14 6 L-21 20 L-5 12 L10 9 Z',
    '#036bb6','#30f7ff',1.6);
  for (let side = 0; side < 2; side++) {
    c.scale(1,-1);
    vector(c,'M21 0 L7 8 L-3 9 L-20 18 L-10 4 L-15 0 Z','#dfffff');
    vector(c,'M18 1 L4 3 L-8 0 L-17 1 L-3 6 Z','#08d4fa');
    vector(c,'M11 4 L-6 6 L-13 12 L1 8 Z','#03133c');
    vector(c,'M7 5 L-5 7 L-2 8 Z','#ffbf17','#ffe85c',.7);
    vector(c,'M-5 10 L-19 18 L-14 11 Z','#68fbff');
  }
  vector(c,'M24 0 L-1 -3 L-10 0 L-1 3 Z','#ffffff');
}

function makeSprites() {
  return {
    well: sprite(118, vortex),
    head: sprite(27, paintHead),
    hunter: sprite(22, c => {
      vector(c, 'M19 0 L-1 -13 L-15 0 L-1 13 Z', '#036340', '#c1ff64', 1.6);
      vector(c, 'M19 0 L-7 -5 L-1 -13 Z M-1 13 L-7 5 L19 0 Z', '#60ff13');
      vector(c,'M11 0 L-8 -6 L-4 0 L-8 6 Z','#091b39','#baff80',1.3);
      vector(c,'M-4 -2 L5 0 L-4 2 Z','#ffffff');
      vector(c,'M-10 -9 L-19 0 L-10 9',null,'#3fff51',1.2);
    }),
    weaver: sprite(22, c => {
      vector(c, 'M0 -18 L16 -5 L10 13 L-10 13 L-16 -5 Z', '#0977c7','#69ffff',1.7);
      vector(c, 'M0 -18 L-7 1 L-16 -5 Z M-7 1 L10 13 L-10 13 Z', '#19faff');
      vector(c, 'M0 -18 L7 1 L-7 1 Z M7 1 L16 -5 L10 13 Z', '#0d246d','#c1ffff',1.1);
      vector(c, 'M0 -6 L4 0 L0 4 L-4 0 Z', '#ffffff');
    }),
    pinwheel: sprite(25, c => {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        vector(c,'M0 0 L3 -17 L15 -17 L7 -8 Z','#b013e7','#ff94ff',1.6);
        vector(c,'M0 0 L3 -17 L8 -13 Z','#ffa0fa');
        vector(c,'M2 -21 L17 -21 L18 -20',null,'#ff38fe');
      }
      vector(c,'M-5 0 L0 5 L5 0 L0 -5 Z','#ffffff');
    }),
    segment: sprite(12, c => {
      vector(c,'M9 0 L-7 -7 L-4 0 L-7 7 Z','#b70017','#ff735c',1.35);
      vector(c,'M9 0 L-6 -6 L-2 -1 Z','#ffe3b5');
      vector(c,'M8 0 L-6 6 L-2 1 Z','#ff373a');
    }),
    jaw: sprite(23, c => {
      vector(c,'M20 -8 L11 0 L20 8 L4 10 L-11 17 L-6 5 L-13 0 L-6 -5 L-11 -17 L4 -10 Z','#ca0824','#ff705b',1.6);
      vector(c,'M12 -5 L5 0 L12 5 L-8 0 Z','#ffbb42','#ffffff',1);
      vector(c,'M-3 -6 L8 -8 L-8 -13 Z M-3 6 L8 8 L-8 13 Z','#350221');
    }),
    sovereign: sprite(47, c => {
      for (let i=0; i<8; i++) {
        c.rotate(TAU/8);
        vector(c,'M0 -42 L10 -23 L0 -10 L-10 -23 Z','#d42c12','#ffac54',2);
        vector(c,'M-7 -23 L0 -31 L7 -23 L0 -14 Z','#ffcb43');
      }
      circle(c,0,0,14,'#ffffff',2,'#ff5f10');
      circle(c,0,0,9,'#65151d',3);
    }),
    energy: sprite(22, c => {
      light(c,0,0,21,'#ff9300');
      vector(c,'M0 -9 L2 -2 L7 0 L2 2 L0 9 L-2 2 L-7 0 L-2 -2 Z','#fff292');
      circle(c,0,0,2,'#fffa6d',1,'#ffffff');
    }),
    nova: sprite(18, c => {
      circle(c,0,0,12,'#ffcc44',1.4,'#48290b');
      for (let i=0; i<6; i++) {
        vector(c,'M-2 0 L0 -9 L2 0 Z','#fff3ad');
        c.rotate(TAU/6);
      }
    }),
    drive: sprite(18,c => {
      vector(c,'M3 -14 L-10 2 L-2 2 L-5 14 L10 -3 L2 -3 Z','#ffd041','#ffffff',1.2);
    }),
    scales: ['#7836ff','#454eff','#1277ff','#009bff','#00d8ff','#24ffff','#ff9e18'].map(color => sprite(18,c => {
      vector(c,'M10 0 L3 -10 L-11 -12 L-4 0 L-11 12 L3 10 Z', '#021555',color,1.8);
      vector(c,'M9 0 L3 -10 L-10 -11 L-2 -4 L-4 0 L-2 4 L-10 11 L3 10 Z', color);
      vector(c,'M9 0 L-3 -3 L-8 -10 L2 -8 Z','#ffffffad');
      vector(c,'M9 0 L2 8 L-8 10 L-3 3 Z','#04154b65');
      vector(c,'M-6 -9 L3 0 L-6 9 L-1 0 Z','#051846');
      vector(c,'M8 0 L-3 -2 L-6 0 L-3 2 Z','#ffffff');
    })),
  };
}

const enemyLight = {
  well: '#074cff', hunter: '#42ff13', pinwheel: '#eb09ff', weaver: '#00ccff',
  centipede: '#ff0b25', sovereign: '#ff5100',
};

function drawEnemy(c, e, time, sprites) {
  const color = enemyLight[e.type];
  const { x, y } = e;
  const pulse = Math.sin(e.phase + time * 5);
  if (e.spawn > 0) {
    c.globalAlpha = .5;
    circle(c, x, y, 20 + e.spawn * 34, color, 1.6);
    c.globalAlpha = .2 + (.75 - e.spawn);
  }
  if (e.type === 'well') {
    stamp(c, sprites.well, x, y, -time * 1.7 + e.phase, 1.24 + .11 * pulse);
    c.save();
    c.translate(x, y);
    c.rotate(-time * 2.1);
    circle(c,0,0,20,'#49dfff',2,'#010218');
    for (let i = 0; i < 7; i++) {
      circle(c, i * 1.45 - 3, 0, 4 + i * i * .76, i < 4 ? '#267eff' : '#42eaff', 1.2);
    }
    c.restore();
  } else if (e.type === 'centipede') {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.imageSmoothingEnabled = false;
    e.body.forEach(s => light(c, s.x, s.y, 36, color, .64));
    c.restore();
    for (let i = e.body.length - 1; i > 0; i--) {
      const s = e.body[i], a = e.body[i-1];
      stamp(c, sprites.segment, s.x, s.y, Math.atan2(a.y - s.y, a.x - s.x), 1.1 - i * .023);
    }
    stamp(c, sprites.jaw, x, y, e.angle);
  } else {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.imageSmoothingEnabled = false;
    light(c, x, y, e.radius * 4.2, color, .65 + .1 * pulse);
    c.restore();
    const a = e.type === 'hunter' ? e.angle : time * (e.type === 'pinwheel' ? 3.7 : 1.45) + e.phase;
    stamp(c, sprites[e.type], x, y, a, 1 + .06 * pulse);
    if (e.type === 'sovereign') {
      for (let i = 0; i < e.hp; i++) {
        const angle = i * TAU / 4 + time;
        circle(c,x + 48 * Math.cos(angle),y + 48 * Math.sin(angle),3,'#ff8f29',2,'#fff');
      }
    }
  }
  if (e.immunity || e.fuse !== null) light(c, x, y, 38, '#ffffff', .93);
  c.globalAlpha = 1;
}

function drawSerpent(c, p, t, sprites) {
  const { body, x, y, dash, overdrive } = p;
  const color = overdrive ? '#ffac17' : '#00dbff';
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.imageSmoothingEnabled = false;
  c.beginPath();
  for (let i = 0; i < body.length; i++) {
    const s = body[i], f = 1 - i / body.length;
    c.lineTo(s.x, s.y);
    if (i % 2 === 0) light(c, s.x, s.y, (dash ? 72 : 46) * (.56 + f * .62), overdrive ? color : f > .55 ? '#009aff' : '#4a25ff', .6);
    if (i > 16 && !p.loopCooldown && distance(s, p) < 69) {
      c.save();
      c.strokeStyle = '#9bffff';
      c.lineWidth = 2;
      c.setLineDash([3,4]);
      const tether = new Path2D();
      tether.moveTo(x,y);
      tether.lineTo(s.x,s.y);
      c.stroke(tether);
      c.restore();
    }
  }
  c.strokeStyle = overdrive ? '#ff8c27' : '#007dff';
  c.lineWidth = dash ? 16 : 6;
  c.stroke();
  c.restore();
  for (let i = body.length - 1; i >= 1; i--) {
    const s = body[i], prev = body[i - 1], f = 1 - i / body.length;
    const index = overdrive ? 6 : Math.floor(f * 5.9);
    const scale = .27 + .83 * Math.sqrt(f);
    stamp(c,sprites.scales[index],s.x,s.y,Math.atan2(prev.y - s.y,prev.x - s.x),scale);
  }
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 2; i < body.length; i++) {
    const pulse = Math.max(0, Math.cos(i * .48 - t * 8)) ** 4;
    if (pulse > .02) light(c,body[i].x,body[i].y,19,'#c5ffff',pulse * .6);
  }
  flare(c,x,y,dash ? 335 : 143,color,dash ? .91 : .72);
  c.restore();
  if (p.invulnerable > 0 && p.invulnerable < 2.2) {
    circle(c, x, y, 31 + Math.sin(t * 10) * 2, '#a0faffaa', 1.2);
  }
}

export class Renderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    this.sprites = makeSprites();
  }

  resize(g, width, height) {
    this.ctx.canvas.width = width;
    this.ctx.canvas.height = height;
    this.bloom = new Bloom(width, height);
    this.reset(g);
  }

  reset(g) {
    const { width, height } = this.ctx.canvas;
    const previous = this.grid;
    const sameSize = previous && previous.w === g.w && previous.h === g.h &&
      previous.bg.width === width && previous.bg.height === height;
    this.grid = new Grid(g.w, g.h, width, height, sameSize ? previous.bg : null);
    this.fx = new VFX(g.mode === 'attract', g.w, g.h);
    for (let i = 0; i < 24; i++) this.grid.update(g);
  }

  update(g, dt) {
    this.grid.update(g);
    this.fx.update(g, dt);
  }

  draw(g) {
    const c = this.ctx, { fx, sprites } = this;
    const shake = fx.shake;
    c.setTransform(c.canvas.width / g.w, 0, 0, c.canvas.height / g.h, 0, 0);
    c.save();
    if (shake > .15) {
      c.translate(Math.round((Math.random() - .5) * shake * 2), Math.round((Math.random() - .5) * shake * 2));
    }
    this.grid.draw(c, g);
    for (const o of g.orbs) {
      const pulse = Math.sin(g.time * 4.6 + o.phase);
      if (o.type !== 'energy') light(c,o.x,o.y,39,'#ff9209',.77);
      stamp(c, sprites[o.type], o.x, o.y, .14 * pulse, 1 + .19 * pulse);
    }
    for (const e of g.enemies) drawEnemy(c, e, g.time, sprites);
    fx.draw(c, g);
    for (const ghost of fx.trail) {
      c.globalAlpha = .32 * ghost.life / ghost.duration;
      stamp(c, sprites.head, ghost.x, ghost.y, ghost.angle, 1.33);
    }
    c.globalAlpha = 1;
    drawSerpent(c, g.player, g.time, sprites);
    this.bloom.composite(c, g, fx);
    // Keep the steering point legible even inside a white-hot chain detonation.
    const p = g.player;
    stamp(c, sprites.head, p.x, p.y, p.angle, p.dash ? 1.26 : 1.08);
    c.restore();
    fx.drawScores(c, g);
  }
}
