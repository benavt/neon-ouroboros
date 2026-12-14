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

// Cache a translucent, differentially wound gas disk. Its logarithmic density
// waves have unequal pitch and phase, so the two rotating layers shear apart.
function gasDisk(seed) {
  const size = 224, half = size / 2;
  const c = surface(size, size);
  const image = c.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half, dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r >= 1 || r < .09) continue;
      const theta = Math.atan2(dy, dx);
      const a = theta + Math.log(r) * (2.4 + seed * .33) + .21 * Math.sin(theta * 3 + r * 7);
      const density = .5 + .5 * Math.sin(2 * a + .63 * Math.sin(3 * theta + seed * 4));
      const dust = Math.sin(13 * a + Math.sin(7 * theta + seed)) * .14 + Math.sin(27 * a) * .08;
      const crest = density ** 5 * (.68 + dust) + .35 * (.5 + .5 * Math.sin(a * 5 + seed)) ** 9;
      const hot = Math.min(1, .18 / r + crest * .68);
      const i = 4 * (x + size * y);
      data[i] = 4 + 41 * hot ** 4;
      data[i+1] = 28 + 215 * hot ** 2;
      data[i+2] = 255 - 31 * seed;
      data[i+3] = Math.min(242, (1 - r) ** 1.4 * (84 + 394 * crest) * (1 + .26 * Math.sin(theta + seed)));
    }
  }
  c.putImageData(image, 0, 0);
  return c.canvas;
}

function drawWell(c, e, time, sprites) {
  const seed = e.phase ?? (e.x * .31 + e.y * .57) % TAU;
  const speed = .75 + .21 * Math.sin(4 * seed);
  const spin = time * speed;
  c.save();
  c.translate(e.x, e.y);
  c.rotate(seed * 2.3);
  c.scale(1.13 + .08 * Math.sin(spin * 3), .74 + .16 * Math.cos(seed * 7));
  const opacity = c.globalAlpha;
  // The diffuse layers are already sampled at their displayed size.
  c.imageSmoothingEnabled = false;
  for (let j = 0; j < 2; j++) {
    const r = j ? 104 : 136;
    c.save();
    c.rotate((j ? -1.91 : -.76) * spin + seed * (j + 1));
    c.globalAlpha = opacity * (j ? .79 : 1);
    c.drawImage(sprites.gas[j], -r, -r, r * 2, r * 2);
    c.restore();
  }
  c.beginPath();
  for (let i = 0; i < 46; i++) {
    const t = (i * .618 + spin * .44 + seed) % 1;
    const r = 20 + 95 * (1 - t) ** 1.5;
    const a = i * 9.37 - spin * .48 - t * t * 3.2;
    c.moveTo(r * Math.cos(a), r * Math.sin(a));
    const end = a - (.022 + .25 * t ** 4);
    c.lineTo((r - 2) * Math.cos(end), (r - 2) * Math.sin(end));
  }
  c.strokeStyle = '#72eaffed';
  c.lineWidth = 1.24;
  c.stroke();
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 1.87 - spin * (1.1 + i * .22);
    c.beginPath();
    c.arc(0, 0, 42 + i * 17 + Math.sin(spin + i) * 4, a, a + 1.3);
    c.strokeStyle = i ? '#418dff7d' : '#59ffffbd';
    c.stroke();
  }
  c.restore();
  c.save();
  c.translate(e.x, e.y);
  c.rotate(seed - spin * 1.75);
  light(c, 0, 0, 62, '#00cfff', .96);
  // A bright crescent moves independently of the outer gas.
  const rim = c.createRadialGradient(0, 0, 17, 0, 0, 36);
  rim.addColorStop(0, '#b2ffff');
  rim.addColorStop(.24, '#00eaffb8');
  rim.addColorStop(1, '#008dff00');
  c.beginPath();
  c.arc(0, 0, 36, 0, TAU);
  c.fillStyle = rim;
  c.fill();
  light(c, 2, 20, 47, '#7affff', .8, 3);
  circle(c, 0, 0, 19, '#0c6df6', 3, '#010319');
  circle(c, 1, -.6, 17, '#32dafa', 1.25, '#00010a');
  c.beginPath();
  c.arc(0, 0, 19, .23, 2.38);
  c.strokeStyle = '#93ffff';
  c.lineWidth = 2.45;
  c.stroke();
  c.beginPath();
  c.arc(-1, 0, 15, 3.16, 5.61);
  c.strokeStyle = '#145bdf';
  c.lineWidth = 1.5;
  c.stroke();
  c.restore();
}

function paintHead(c) {
  // Paired swept horns, cobalt eye sockets and a bright bifurcated prow.
  vector(c, 'M24 0 L10 -9 L-5 -12 L-21 -20 L-14 -6 L-23 0 L-14 6 L-21 20 L-5 12 L10 9 Z',
    '#063b72','#30f7ff',1.6);
  for (let side = 0; side < 2; side++) {
    c.scale(1,-1);
    vector(c,'M21 0 L7 8 L-3 9 L-20 18 L-10 4 L-15 0 Z','#84efff');
    vector(c,'M18 1 L4 3 L-8 0 L-17 1 L-3 6 Z','#08d4fa');
    vector(c,'M11 4 L-6 6 L-13 12 L1 8 Z','#03133c');
    vector(c,'M7 5 L-5 7 L-2 8 Z','#ffbf17','#ffe85c',.7);
    vector(c,'M-5 10 L-19 18 L-14 11 Z','#68fbff');
  }
  vector(c,'M24 0 L-1 -3 L-10 0 L-1 3 Z','#e0ffff');
}

function makeSprites() {
  return {
    gas: [gasDisk(0), gasDisk(1)],
    head: sprite(27, paintHead),
    hunter: sprite(23, c => {
      vector(c,'M20 0 L-1 -14 L-16 0 L-1 14 Z','#062a23','#07112599',3.2);
      vector(c,'M20 0 L-1 -14 L-16 0 L-1 14 Z','#062a23','#95ff46',1.75);
      vector(c,'M19 0 L-6 -6 L-1 -13 Z M-1 13 L-6 6 L19 0 Z','#4edf12');
      vector(c,'M-1 -13 L-15 0 L-6 -6 Z','#c7ff9d');
      vector(c,'M-1 13 L-15 0 L-6 6 Z','#189b49');
      vector(c,'M11 0 L-8 -6 L-4 0 L-8 6 Z','#031a2a','#90ff4c',1.2);
      vector(c,'M-3 -2.5 L5 0 L-3 2.5 Z','#deffac');
      vector(c,'M-10 -9 L-19 0 L-10 9',null,'#3fff51',1.45);
    }),
    weaver: sprite(22, c => {
      const shell = 'M0 -18 L16 -5 L10 13 L-10 13 L-16 -5 Z';
      vector(c, shell, '#07417c','#040b2b99',3);
      vector(c, shell, null,'#6bf5ff',1.85);
      vector(c,'M0 -17 L-7 1 L-15 -5 Z M-7 1 L10 12 L-10 12 Z','#1beaff');
      vector(c,'M0 -17 L7 1 L-7 1 Z M7 1 L15 -5 L10 12 Z','#0c2f71','#88faff',1.1);
      vector(c,'M-14 -5 L-6 -3 L0 -16 Z','#acfaff');
      vector(c,'M0 -9 L8 -1 L0 8 L-8 -1 Z','#041330','#0aceff',1.2);
      vector(c,'M0 -5 L4 -1 L0 4 L-4 -1 Z','#9dfcff');
    }),
    pinwheel: sprite(28, c => {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        const blade = 'M0 0 L3 -17 L16 -17 L7 -8 Z';
        vector(c, blade, '#570c75','#10032588',3);
        vector(c, blade, null,'#ff76e9',1.7);
        vector(c,'M1 -2 L4 -16 L9 -13 Z','#ff24be');
        vector(c,'M3 -17 L16 -17 L9 -13 Z','#ffadf4');
        vector(c,'M-1 -20 L12 -20 L15 -19',null,'#ff38fe',1.35);
      }
      vector(c,'M-7 0 L0 7 L7 0 L0 -7 Z','#24072e','#ff42e1',1.4);
      vector(c,'M-3 0 L0 3 L3 0 L0 -3 Z','#ffb5ff');
    }),
    conduit: sprite(23, c => {
      for (let i = 0; i < 3; i++) {
        c.rotate(TAU / 3);
        vector(c, 'M-8 -8 L-5 -17 L5 -17 L8 -8 L0 -4 Z','#10062d','#b286ff',2);
        vector(c, 'M-5 -17 L0 -9 L5 -17 Z','#ef8fff');
      }
      circle(c,0,0,6,'#e579ff',1.8,'#22053a');
      circle(c,0,0,2,'#fff0fe',1,'#fc89fc');
    }),
    segment: sprite(13, c => {
      vector(c,'M10 0 L-5 -8 L-9 -5 L-6 0 L-9 5 L-5 8 Z','#340524','#12062699',2);
      vector(c,'M10 0 L-5 -8 L-9 -5 L-6 0 L-9 5 L-5 8 Z','#340524','#ff4054',1.48);
      vector(c,'M9 0 L-5 -7 L-7 -4 Z','#ff9a6f');
      vector(c,'M8 0 L-5 7 L-7 4 Z','#dc142d');
      vector(c,'M3 0 L-4 -2 L-4 2 Z','#ffce72');
    }),
    jaw: sprite(23, c => {
      const jaw = 'M20 -8 L11 0 L20 8 L4 10 L-11 17 L-6 5 L-13 0 L-6 -5 L-11 -17 L4 -10 Z';
      vector(c,jaw,'#490423','#12062699',3);
      vector(c,jaw,null,'#ff604b',1.8);
      for (let i = 0; i < 2; i++) {
        c.scale(1,-1);
        vector(c,'M17 8 L4 9 L-8 14 L-3 6 L8 4 Z','#ea152a');
        vector(c,'M-3 6 L16 8 L7 5 Z','#ffbf72');
      }
      vector(c,'M9 -4 L4 0 L9 4 L-8 0 Z','#ff572d','#ffb677',1.1);
    }),
    sovereign: sprite(48, c => {
      for (let i=0; i<8; i++) {
        c.rotate(TAU/8);
        vector(c,'M0 -42 L10 -23 L0 -10 L-10 -23 Z','#360f27','#ff8943',2);
        vector(c,'M-8 -23 L0 -40 L-1 -26 L0 -14 Z','#ff4b1d');
        vector(c,'M-2 -28 L0 -39 L8 -23 Z','#ffd067');
        vector(c,'M-3 -22 L0 -26 L3 -22 L0 -18 Z','#ff7938');
      }
      circle(c,0,0,15,'#ffc768',2,'#250522');
      circle(c,0,0,9,'#ee3920',3);
      vector(c,'M-6 0 L0 -6 L6 0 L0 6 Z','#ffcf5c');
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
    scales: [
      ['#6442ff', '#291374', '#b694ff'], ['#3561ff', '#111c71', '#84adff'],
      ['#098dff', '#033570', '#8deaff'], ['#00ceff', '#01508b', '#8dfcff'],
      ['#17edff', '#006899', '#beffff'], ['#ff4e22', '#7a1927', '#ffa663'],
      ['#ff8a0c', '#81310d', '#ffd971'], ['#ffbf11', '#904507', '#ffec86'],
      ['#ffdb48', '#ae630b', '#fff9b1'], ['#e72d98', '#530f57', '#ff9cc1'],
      ['#a733f0', '#381369', '#f88fff'],
    ].map(([edge, shade, spec]) => [-1, 1].map(side => sprite(19, c => {
      c.scale(1, side);
      // Overlapping lamella, recessed trailing joint and two beveled rails.
      const plate = 'M10 0 Q10 -8 3 -11 L-6 -12 L-14 -7 Q-9 -5 -11 0 Q-9 5 -14 7 L-6 12 L3 11 Q10 8 10 0';
      vector(c, plate, shade, '#070e29', 1.15);
      vector(c, 'M9 0 Q8 -8 3 -10 L-6 -11 L-13 -7 Q-5 -5 -9 0 Q-5 5 -13 7 L-6 11 L3 10 Q8 8 9 0', edge);
      vector(c, 'M9 0 L3 10 L-6 11 L-13 7 Q-6 6 -9 0 Z', '#0916384a');
      vector(c, 'M7 -4 L3 -10 L-6 -11 L-13 -7 L-5 -8 Z', spec);
      vector(c, 'M-9 -5 Q0 -5 2 0 Q0 5 -9 5 L-6 3 L-10 0 L-6 -3 Z', shade);
      vector(c, 'M-10 -4 Q-4 -3 -2 0 Q-4 3 -10 4 L-8 0 Z', '#051032');
      vector(c, 'M-11 0 Q-6 -3 0 0 Q-6 3 -11 0', spec);
      vector(c, 'M-12 7 L-5 6 L2 8 L-6 10 Z', edge);
    }))),
  };
}

const families = { boss: 'sovereign', vortex: 'well', train: 'centipede', swarmer: 'hunter', diamond: 'weaver' };
const enemyLight = {
  well: '#074cff', hunter: '#42ff13', pinwheel: '#eb09ff', weaver: '#00ccff',
  centipede: '#ff0b25', sovereign: '#ff5100', conduit: '#c950ff',
};

function drawEnemy(c, e, time, sprites) {
  const key = families[e.type] || e.type;
  const type = Object.hasOwn(enemyLight, key) ? key : 'weaver';
  const color = enemyLight[type];
  const { x, y } = e;
  const phase = e.phase || 0;
  const pulse = Math.sin(phase + time * 5);
  if (e.spawn > 0) {
    c.globalAlpha = .5;
    circle(c, x, y, 20 + e.spawn * 34, color, 1.6);
    c.globalAlpha = Math.max(.15, .95 - e.spawn);
  }
  if (type === 'well') {
    drawWell(c, e, time, sprites);
  } else if (type === 'centipede') {
    const body = e.body || e.segments || [];
    for (let i = body.length - 1; i > 0; i--) {
      const s = body[i], a = body[i-1];
      stamp(c, sprites.segment, s.x, s.y, Math.atan2(a.y - s.y, a.x - s.x), 1.09 - i / body.length * .41);
    }
    stamp(c, sprites.jaw, x, y, e.angle || 0);
  } else {
    const a = type === 'hunter' ? e.angle || 0 : time * (type === 'pinwheel' ? 3.7 : 1.45) + phase;
    stamp(c, sprites[type], x, y, a, 1 + .06 * pulse);
    if (type === 'sovereign') {
      const bars = Math.min(12, e.hp || 0);
      for (let i = 0; i < bars; i++) {
        const angle = i * TAU / Math.max(4, bars) + time;
        circle(c,x + 48 * Math.cos(angle),y + 48 * Math.sin(angle),3,'#ff8f29',2,'#ffed8b');
      }
    }
  }
  if (e.immunity || e.fuse != null) {
    circle(c, x, y, (e.radius || 14) + 7 + pulse * 2, '#ffef8f', 1.4);
    light(c, x, y, 32, '#ffba39', .46);
  }
  c.globalAlpha = 1;
}

function drawSerpent(c, p, t, sprites) {
  const { body, x, y, dash, overdrive } = p;
  const color = overdrive ? '#ffac17' : '#00dbff';
  c.save();
  c.beginPath();
  for (let i = 0; i < body.length; i++) {
    const s = body[i];
    c.lineTo(s.x, s.y);
    if (i > 16 && !p.loopCooldown && distance(s, p) < 69) {
      c.save();
      c.strokeStyle = '#9bffff';
      c.lineWidth = 1.6;
      c.setLineDash([3,4]);
      const tether = new Path2D();
      tether.moveTo(x,y);
      tether.lineTo(s.x,s.y);
      c.stroke(tether);
      c.restore();
    }
  }
  c.strokeStyle = overdrive ? '#b9420b' : '#1463e7';
  c.lineWidth = dash ? 9 : 5;
  c.stroke();
  c.restore();
  for (let i = body.length - 1; i >= 1; i--) {
    const s = body[i], prev = body[i - 1], next = body[i + 1] || s;
    const f = 1 - i / body.length;
    const ax = prev.x - s.x, ay = prev.y - s.y, bx = s.x - next.x, by = s.y - next.y;
    const bend = (ax * by - ay * bx) / 121;
    const angle = Math.atan2(ay + by, ax + bx);
    const spec = Math.sin(angle + 1.1) + bend * 1.6;
    const pulse = Math.max(0, .74 * Math.cos(i * .38 - t * 7.5) + .26 * Math.cos(i * .19 - t * 3.75)) ** 3;
    let index = Math.min(4, Math.floor(f * 5 + pulse));
    if (overdrive) {
      index = 5 + Math.min(3, Math.floor(f * 3.65 + pulse * .95));
      if (f < .18) index = f < .065 ? 0 : f < .115 ? 10 : 9;
    }
    const scale = .36 + .78 * Math.sqrt(f) + .09 * pulse + (i % 5 === 0 ? .055 * f : 0);
    // At a crossing, put the shadow on the older coil, just before laying
    // down the younger one. Adjacent links never darken one another.
    for (let j = i + 9; j < body.length; j++) {
      const dx = body[j].x - s.x, dy = body[j].y - s.y;
      if (dx * dx + dy * dy < 31 * 31) {
        light(c, s.x + 3, s.y + 5, 31 * scale, '#01021b', .94);
        break;
      }
    }
    stamp(c, sprites.scales[index][spec > 0 ? 1 : 0], s.x, s.y, angle, scale);
    if (pulse > .11) {
      light(c, s.x, s.y, 18 * scale, overdrive ? '#ffe074' : '#96faff', pulse * .95);
      if (pulse > .68) light(c, s.x, s.y, 6 * scale, '#fffad5', pulse);
    }
  }
  flare(c,x,y,dash ? 284 : 118,color,dash ? .89 : .64);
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
    this.field = surface(width, height, true);
    this.reset(g);
  }

  reset(g) {
    const { width, height } = this.ctx.canvas;
    const previous = this.grid;
    const sameSize = previous && previous.w === g.w && previous.h === g.h &&
      previous.bg.width === width && previous.bg.height === height;
    this.grid = new Grid(g.w, g.h, width, height, sameSize ? previous.bg : null);
    this.backgroundPhase = 0;
    this.refreshLights = false;
    this.fx = new VFX(g.mode === 'attract', g.w, g.h);
    for (let i = 0; i < 24; i++) this.grid.update(g);
  }

  update(g, dt) {
    this.grid.update(g);
    this.fx.update(g, dt);
    // Give the first frame of a large impact its matching colored flash.
    if (g.events.some(e => e.type === 'nova' || e.type === 'enclosure_detonate' ||
        e.type === 'player_hit' || e.type === 'overdrive')) this.refreshLights = true;
  }

  draw(g) {
    const c = this.ctx, { fx, sprites } = this;
    const shake = fx.shake;
    c.setTransform(c.canvas.width / g.w, 0, 0, c.canvas.height / g.h, 0, 0);
    c.save();
    if (shake > .15) {
      c.translate(Math.round((Math.random() - .5) * shake * 2), Math.round((Math.random() - .5) * shake * 2));
    }
    // Stagger the two slow-moving layers after the first complete frame.
    // Spring physics, entities, lightning and particle motion still run every tick.
    const phase = this.backgroundPhase;
    if (phase !== 1) {
      const field = this.field;
      field.setTransform(field.canvas.width / g.w, 0, 0, field.canvas.height / g.h, 0, 0);
      this.grid.draw(field, g);
    }
    c.save();
    c.resetTransform();
    c.drawImage(this.field.canvas, 0, 0);
    c.restore();
    if (phase !== 2 || this.refreshLights) this.bloom.composite(c, g, fx);
    else this.bloom.project(c, g);
    this.refreshLights = false;
    this.backgroundPhase = phase === 1 ? 2 : 1;
    for (const o of g.orbs) {
      const pulse = Math.sin(g.time * 4.6 + o.phase);
      if (o.type !== 'energy') light(c,o.x,o.y,39,'#ff9209',.77);
      stamp(c, sprites[o.type], o.x, o.y, .14 * pulse, 1 + .19 * pulse);
    }
    // Pulse energy toward shielded bosses along the surviving satellite links.
    for (const e of g.enemies) {
      if (!e.core || e.core.dead || e.spawn) continue;
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(e.core.x, e.core.y);
      c.lineWidth = 1.65;
      c.strokeStyle = '#ff61baaa';
      c.stroke();
      const t = (g.time * 1.63 + e.phase) % 1;
      light(c, e.x + (e.core.x - e.x) * t, e.y + (e.core.y - e.y) * t, 11, '#ff89be', .9);
    }
    for (const e of g.enemies) drawEnemy(c, e, g.time, sprites);
    fx.draw(c, g);
    for (const ghost of fx.trail) {
      c.globalAlpha = .32 * ghost.life / ghost.duration;
      stamp(c, sprites.head, ghost.x, ghost.y, ghost.angle, 1.33);
    }
    c.globalAlpha = 1;
    drawSerpent(c, g.player, g.time, sprites);
    // Keep the steering point legible through chain detonations.
    const p = g.player;
    stamp(c, sprites.head, p.x, p.y, p.angle, p.dash ? 1.26 : 1.08);
    c.restore();
    fx.drawScores(c, g);
  }
}
