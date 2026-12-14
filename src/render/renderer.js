import { TAU, clamp } from '../game/config.js';
import { Bloom, surface } from './bloom.js';
import { Grid } from './grid.js';
import { VFX, light, drawSnare } from './vfx.js';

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
  const outline = 'M24 0 L10 -9 L-5 -12 L-21 -20 L-14 -6 L-23 0 L-14 6 L-21 20 L-5 12 L10 9 Z';
  vector(c, outline, '#063b72', '#010824', 4.3);
  vector(c, outline, null, '#30f7ff', 1.6);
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

// Light travels along the surface. Bake transverse sections at different
// incident angles so the specular band can slide across a bend without a
// gradient allocation for every link. The trailing lip overlaps the next plate.
function armor() {
  const metals = [
    ['#27148f','#6136ff','#ad90ff','#ff60ec'],
    ['#102793','#256aff','#74ceff','#9b79ff'],
    ['#053782','#00aeff','#7dffff','#4f83ff'],
    ['#005aaa','#00dcff','#bdffff','#00eaff'],
    ['#751468','#ff369c','#ffd6c2','#fa79ff'],
    ['#9a2515','#ff6012','#ffcd86','#ff4c41'],
    ['#9d3b08','#ff9809','#fff095','#ff7310'],
    ['#a74908','#ffbc1c','#fffab1','#ffae16'],
  ];
  return metals.map(([shade, body, gloss, lip]) =>
    Array.from({ length: 11 }, (_, i) => sprite(16, c => {
      const k = .29 + .042 * i;
      const g = c.createLinearGradient(0, -12, 0, 12);
      for (const [u, color] of [
        [0, '#afffff'], [.047, '#57dffb'], [.109, body], [.14, shade],
        [k - .14, body], [k - .069, gloss], [k, '#ffffe4'], [k + .07, gloss],
        [k + .155, body], [.87, shade], [.931, lip], [1, '#ff99be'],
      ]) g.addColorStop(u, color);
      // Local +x points towards the head. The two rim rails are continuous,
      // while the swept seam tapers to a recessed point on the dorsal line.
      const shell = 'M11 -12 Q15 0 11 12 L-6 12 Q-5 6 -10 0 Q-5 -6 -6 -12 Z';
      vector(c, shell, g);
      for (let j = 0; j < 2; j++) {
        c.scale(1,-1);
        vector(c,'M-6 10 Q-3 7 -1 4 L5 5 L-2 8 Z','#23033838');
        vector(c,'M-4 9 L0 7 L7 6 L4 8 Z',gloss + 'aa');
        vector(c,'M-10 0 Q-5 6 -6 12 L-3 8 Q-4 3 -10 0 Z',shade + 'c9');
        vector(c,'M-10 0 Q-5 6 -6 12 Q-6 6 -10 0 Z',lip,gloss,.68);
        vector(c,'M-9 0 L-3 2 L-6 2 Z',gloss);
        light(c,0,10.4,14,j ? '#ff38bd' : '#28ebff', .23 + .4 * (j ? i/10 : 1-i/10),4.6);
      }
      vector(c,'M-10 0 L-3 -1.1 L3 0 L-3 1.1 Z',gloss);
      vector(c,'M-10 0 L-3 -.47 L7 0 L-3 .47 Z','#ffffe9');
    })));
}

// Interrupted, independent lock and aperture layers for incoming enemies.
function gate(color, outer) {
  return sprite(49, c => {
    for (let i = 0; i < (outer ? 4 : 3); i++) {
      c.rotate(TAU / (outer ? 4 : 3));
      if (outer) {
        vector(c,'M-10 -37 L-5 -41 L5 -41 L10 -37 M0 -45 V-34',null,color,1.7);
        vector(c,'M-3 -37 L0 -32 L3 -37 Z','#e8ffff');
        for (let j = 0; j < 5; j++) {
          c.rotate(.095);
          c.fillStyle = color;
          c.fillRect(0,-39,1.2, j ? 2.6 : 4);
        }
        c.rotate(-.475);
      } else {
        vector(c,'M-4 -30 L-2 -2 L2 -6 L5 -30 Z',color+'55');
        vector(c,'M0 -32 L-.6 -12 L.6 -12 Z','#d8ffff');
      }
      c.beginPath();
      c.arc(0,0,outer ? 36 : 29,.24,outer ? 1.25 : 1.88);
      c.strokeStyle = color;
      c.lineWidth = outer ? 1.25 : 2.55;
      c.stroke();
      c.beginPath();
      c.arc(0,0,outer ? 34 : 25,.46,outer ? .96 : 1.39);
      c.strokeStyle = '#daffffc4';
      c.lineWidth = .85;
      c.stroke();
    }
  });
}

function makeSprites() {
  return {
    gas: [gasDisk(0), gasDisk(1)],
    head: sprite(27, paintHead),
    isolation: sprite(68, c => {
      const shade = c.createRadialGradient(0,0,0,0,0,68);
      shade.addColorStop(0,'rgba(3, 6, 16, 0.62)');
      shade.addColorStop(.41,'rgba(3, 6, 16, 0.62)');
      shade.addColorStop(.72,'rgba(3, 6, 16, 0.21)');
      shade.addColorStop(1,'rgba(3, 6, 16, 0)');
      c.fillStyle = shade;
      c.fillRect(-68,-68,136,136);
    }),
    shadow: sprite(29, c => {
      const shade = c.createLinearGradient(0,-24,0,24);
      for (const [u, a] of [[0,'00'],[.21,'50'],[.46,'ab'],[.72,'88'],[1,'00']]) {
        shade.addColorStop(u, '#02051c' + a);
      }
      vector(c, 'M-13 -24 Q-6 0 -13 24 H13 Q18 0 13 -24 Z', shade);
      const feather = c.createLinearGradient(-13,0,16,0);
      feather.addColorStop(0,'#0000');
      feather.addColorStop(.38,'#000');
      feather.addColorStop(.61,'#000');
      feather.addColorStop(1,'#0000');
      c.globalCompositeOperation = 'destination-in';
      c.fillStyle = feather;
      c.fillRect(-29,-29,58,58);
    }),
    gates: Object.fromEntries(Object.entries(enemyLight).map(([name, color]) =>
      [name, [gate(color, true), gate(color, false)]])),
    gyro: sprite(9, c => {
      for (let j = 0; j < 3; j++) {
        c.rotate(TAU / 3);
        vector(c, 'M-5 -4 L-2 -7 L4 -6 L1 -4 Z', '#deffff');
        vector(c, 'M0 -3.9 L3 1 L0 .5 Z', '#a1eeff');
      }
      circle(c,0,0,1.55,'#ffffcf',.7,'#fffbe8');
    }),
    hunter: sprite(22, c => {
      // A split ram with twin green turbines and a recessed glass canopy.
      vector(c,'M20 0 L1 -12 L-13 -10 L-9 0 L-13 10 L1 12 Z','#033632','#66ff32',1.6);
      for (let i = 0; i < 2; i++) {
        c.scale(1,-1);
        vector(c,'M20 0 L-5 15 L-13 12 L-6 6 Z','#31c62b','#a3ff42',1.2);
        vector(c,'M19 0 L-6 6 L-13 12 L2 6 Z','#d9ff9d');
        vector(c,'M6 6 L-6 13 L-9 12 L-2 9 Z','#08743e');
        vector(c,'M-7 6 L-18 7 L-14 3 L-6 2 Z','#48ff6d');
        vector(c,'M-10 4 L-20 5 L-11 6 Z','#ecffd3');
      }
      vector(c,'M13 0 L-1 -7 L-9 -4 L-9 4 L-1 7 Z','#051d30','#87ff55',1.05);
      vector(c,'M11 0 L4 -3 L6 0 L4 3 Z','#85ff26');
    }),
    weaver: sprite(21, c => {
      vector(c,'M0 -19 L18 0 L0 19 L-18 0 Z','#031c4f','#1be5ff',1.6);
      for (let j = 0; j < 4; j++) {
        c.rotate(TAU / 4);
        vector(c,'M0 -19 L8 -11 L4 -7 L-6 -8 Z','#098bc4','#37faff',1);
        vector(c,'M0 -19 L-6 -8 L-8 -11 Z','#cefaff');
        vector(c,'M1 -16 L6 -11 L0 -9 L-3 -10 Z','#00dcff');
        vector(c,'M-4 -8 L2 -8 L7 -11 L4 -6 Z','#63ffff');
      }
    }),
    pinwheel: sprite(24, c => {
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        vector(c,'M-2 -4 Q-6 -18 7 -20 L17 -16 L8 -13 L4 -3 Z','#480d63','#ff3ee5',1.65);
        vector(c,'M-2 -7 Q-4 -19 8 -19 L3 -15 Z','#ff72f4');
        vector(c,'M0 -7 L4 -16 L15 -16 L6 -13 Z','#ff00b4');
        vector(c,'M2 -16 L7 -20 L17 -16 Z','#ffe3fd');
        vector(c,'M-1 -9 L5 -14 L2 -7 Z','#ff78e0');
      }
      circle(c,0,0,7.7,'#ff33e2',1.6,'#330739');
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
    segment: sprite(12, c => {
      vector(c,'M10 0 L-3 -7 L-10 -4 L-8 0 L-10 4 L-3 7 Z','#62042a','#ff4746',1.5);
      for (let i=0; i<2; i++) {
        c.scale(1,-1);
        vector(c,'M9 0 L-8 11 L-4 6 L-10 5 L-3 3 Z','#ef133a','#ff5036',.85);
        vector(c,'M7 0 L-5 7 L-2 3 Z','#ffb783');
      }
      vector(c,'M6 0 L-3 -3 L-8 0 L-3 3 Z','#1c072e','#ff2545',1);
      vector(c,'M3 0 L-6 -1 L-6 1 Z','#ff9263');
    }),
    jaw: sprite(25, c => {
      const jaw = 'M22 -8 L10 0 L22 8 L4 10 L-12 17 L-6 5 L-15 0 L-6 -5 L-12 -17 L4 -10 Z';
      vector(c,jaw,'#490423','#ff604b',1.8);
      for (let i = 0; i < 2; i++) {
        c.scale(1,-1);
        vector(c,'M19 8 L4 9 L-9 15 L-3 6 L8 4 Z','#ea152a');
        vector(c,'M-3 6 L16 8 L7 5 Z','#ffbf72');
        vector(c,'M22 8 L7 4 L12 0 Z','#ff6825');
        vector(c,'M6 9 L0 9 L-8 14 Z','#ffedb1');
      }
      circle(c,-2,0,6,'#ff492c',1.55,'#26061f');
    }),
    sovereign: sprite(49, c => {
      circle(c,0,0,31,'#ff482f',2,'#440c2e');
      for (let i=0; i<8; i++) {
        c.rotate(TAU/8);
        vector(c,'M0 -45 L11 -27 L4 -15 L-8 -17 L-11 -27 Z','#601433','#ff8943',1.65);
        vector(c,'M-9 -27 L0 -44 L-2 -29 L0 -18 Z','#ff4b1d');
        vector(c,'M-2 -31 L0 -43 L9 -27 Z','#ffd067');
        vector(c,'M0 -34 L6 -25 L0 -19 L-5 -25 Z','#260d2a','#ff571e',1.45);
        vector(c,'M0 -30 L3 -25 L0 -22 L-3 -25 Z','#ffb125');
        vector(c,'M-8 -26 L-1 -18 L-6 -19 Z','#fffbb1');
        vector(c,'M-10 -32 L-5 -40',null,'#ff4622',1.35);
      }
      circle(c,0,0,17,'#ff332c',2,'#23042b');
      circle(c,0,0,12,'#ffc768',1.8);
    }),
    energy: [0,1,2].map(kind => sprite(12, c => {
      light(c,0,0,12,kind === 1 ? '#ffb210' : '#ff8306',.89);
      if (kind === 2) {
        vector(c,'M0 -10 L6 -1 L0 10 L-6 1 Z','#ff8700','#ffd64c',.8);
        vector(c,'M-6 1 L0 -10 L0 0 Z M6 -1 L0 10 L0 0 Z','#fff67b');
      } else {
        vector(c,'M0 -10 L3 -2 L8 0 L3 2 L0 10 L-3 2 L-8 0 L-3 -2 Z','#ff9300');
      }
      if (kind === 1) c.scale(.69,1.23);
      vector(c,'M0 -8 L4 0 L0 8 L-4 0 Z','#ffdc43','#ffe991',.78);
      vector(c,'M0 -8 L0 1 L-4 0 Z M0 8 L0 1 L4 0 Z','#fffdeb');
      vector(c,'M0 -5 L1 -1 L8 0 L1 1 L0 5 L-1 1 L-8 0 L-1 -1 Z','#ffffe7');
    })),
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
    armor: armor(),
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
    const [lock, iris] = sprites.gates[type];
    const size = (type === 'hunter' ? .48 : type === 'sovereign' ? 1.52 : .83) * (.84 + .53 * e.spawn);
    c.globalAlpha = type === 'hunter' ? .62 : .84;
    light(c, x, y, 57 * size, color, .73);
    stamp(c, lock, x, y, phase + time * 2.4, size);
    stamp(c, iris, x, y, phase - time * 4.4, size * (1 + .13 * pulse));
    c.globalAlpha = Math.max(.19, 1 - e.spawn);
  }
  if (type === 'well') {
    drawWell(c, e, time, sprites);
  } else if (type === 'centipede') {
    const body = e.body || e.segments || [];
    for (let i = body.length - 1; i > 0; i--) {
      const s = body[i], a = body[i-1];
      stamp(c, sprites.segment, s.x, s.y, Math.atan2(a.y - s.y, a.x - s.x), 1.09 - i / body.length * .41);
      const spark = Math.cos(i * .89 - time * 9);
      if (spark > .44) light(c, s.x, s.y, 6, '#fff676', spark * .89);
    }
    stamp(c, sprites.jaw, x, y, e.angle || 0);
    stamp(c, sprites.gyro, x, y, -time * 6, .71);
  } else {
    const a = type === 'hunter' ? e.angle || 0 : time * (type === 'pinwheel' ? 3.7 : 1.45) + phase;
    stamp(c, sprites[type], x, y, a, 1 + .06 * pulse);
    const boss = type === 'sovereign';
    const spin = phase - time * (boss ? 2.4 : type === 'pinwheel' ? 5.8 : 3.7);
    const r = boss ? 33 : type === 'hunter' ? 9 : type === 'pinwheel' ? 18 : 13;
    stamp(c, sprites.gyro, x, y, spin, boss ? 1.95 : type === 'hunter' ? .65 : .91);
    if (boss) light(c, x, y, 27, color, .51 + .24 * pulse);
    light(c, x + r * Math.cos(spin), y + r * Math.sin(spin), boss ? 14 : 6, '#fffad4', .85);
    if (boss) {
      const bars = Math.min(12, e.hp || 0);
      for (let i = 0; i < bars; i++) {
        const angle = i * TAU / Math.max(4, bars) + time;
        c.beginPath();
        c.arc(x,y,48,angle-.32,angle+.32);
        c.strokeStyle = '#ff6925';
        c.lineWidth = 2.4;
        c.stroke();
        circle(c,x + 48 * Math.cos(angle),y + 48 * Math.sin(angle),3,'#ff8f29',2,'#ffed8b');
      }
      if (e.attack === 'windup') {
        c.save();
        c.translate(x,y);
        c.rotate(e.angle);
        c.globalAlpha = .54 + .26 * pulse;
        light(c, 132, 0, 183, '#ff4124', .85, 12);
        vector(c,'M49 -1 L333 0 L49 1 Z','#ffac50');
        c.restore();
      }
    }
  }
  if (e.immunity || e.fuse != null) {
    circle(c, x, y, (e.radius || 14) + 7 + pulse * 2, '#ffef8f', 1.4);
    light(c, x, y, 32, '#ffba39', .46);
  }
  c.globalAlpha = 1;
}

function drawOrb(c, o, t, sprites) {
  const phase = o.phase ?? o.x * .31 + o.y * .17;
  const seed = Math.sin(phase * 13.7);
  const pulse = Math.sin(t * (4.6 + seed) + phase);
  if (o.type !== 'energy') {
    light(c,o.x,o.y,39,'#ff9209',.77);
    stamp(c, sprites[o.type], o.x, o.y, .14 * pulse, 1 + .19 * pulse);
    return;
  }
  const scale = 1.025 + seed * .15 + pulse * .075;
  const angle = phase + (.6 + seed * .25) * t;
  const kind = Math.floor(Math.abs(phase) * 7.17) % 3;
  stamp(c, sprites.energy[kind], o.x, o.y, angle, scale);
  const orbit = phase * 3 + t * (2.1 + seed);
  const x = o.x + Math.cos(orbit) * 10.5 * scale;
  const y = o.y + Math.sin(orbit) * 8.5 * scale;
  c.fillStyle = '#ffbe368a';
  c.fillRect(x - 1.8, y - 1.8, 3.6, 3.6);
  c.fillStyle = '#fff9bb';
  c.fillRect(x - .85, y - .85, 1.7, 1.7);
}

// Twin fin jets retain some momentum as the nose turns away. Their base
// stays attached to the thruster, while their tips sample older positions.
function exhaust(c, p, t) {
  const a = p.angle, scale = p.dash ? 1.26 : 1.08;
  const dx = Math.cos(a), dy = Math.sin(a);
  const turn = clamp((p.turnRate || 0) / 11, -1, 1);
  const length = (p.dash ? 170 : 94) + 24 * Math.abs(turn);
  const past = p.body[Math.min(p.body.length - 1, Math.round(length / 11))] || p;
  c.save();
  for (const side of [-1, 1]) {
    const x = p.x - (18 * dx + side * 16 * dy) * scale;
    const y = p.y - (18 * dy - side * 16 * dx) * scale;
    const drift = (.24 + .09 * Math.sin(t * 17 + side)) * side;
    const endX = (x - dx * length - dy * length * drift) * .54 + past.x * .46;
    const endY = (y - dy * length + dx * length * drift) * .54 + past.y * .46;
    const cx = x - (dx + dy * side * .11) * length * .52;
    const cy = y - (dy - dx * side * .11) * length * .52;
    const gold = side === 1;
    for (let j = 0; j < 3; j++) {
      const w = (j === 0 ? 7.5 : j === 1 ? 3.3 : 1.19) * scale;
      c.fillStyle = j === 0 ? (gold ? '#ff86144a' : '#00dcff54')
        : j === 1 ? (gold ? '#ffae17' : '#00eaff') : '#fffada';
      c.beginPath();
      c.moveTo(x + dy*w, y - dx*w);
      c.quadraticCurveTo(cx + dy*w*.25, cy - dx*w*.25, endX, endY);
      c.quadraticCurveTo(cx - dy*w*.25, cy + dx*w*.25, x - dy*w, y + dx*w);
      c.fill();
    }
    c.beginPath();
    c.moveTo(x - 4*dy*side, y + 4*dx*side);
    c.quadraticCurveTo(cx - dy * side * 6,cy + dx * side * 6,endX - dy*side * 9,endY + dx*side * 9);
    c.quadraticCurveTo(cx - dy * side * 4,cy + dx * side * 4,x - dy*side * 3,y + dx*side * 3);
    c.fillStyle = gold ? '#ffdf69ca' : '#95faffde';
    c.fill();
    light(c, x, y, p.dash ? 32 : 21, gold ? '#ffac11' : '#00fbff', .91);
    light(c, x, y, 7, '#ffffd5');
  }
  c.restore();
}

function drawSerpent(c, p, t, sprites, lights) {
  const { body, x, y, overdrive } = p;
  // A narrow contact shadow damps crossing grid lines under the armor.
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = '#02051d68';
  c.beginPath();
  for (let i = 0; i < body.length; i++) {
    c.lineTo(body[i].x + 1, body[i].y + 2);
    if (i % 10 === 9 || i === body.length - 1) {
      c.lineWidth = 10 + 19 * Math.sqrt(1 - i / body.length);
      c.stroke();
      c.beginPath();
      c.moveTo(body[i].x + 1, body[i].y + 2);
    }
  }
  c.restore();
  // The strip runs from old to new. Cast an offset penumbra on earlier
  // passes only, leaving the silhouette and adjacent joints unoutlined.
  for (let i = body.length - 1; i >= 1; i--) {
    const s = body[i], prev = body[i - 1], next = body[i + 1] || s;
    const f = 1 - i / body.length;
    const ax = prev.x - s.x, ay = prev.y - s.y, bx = s.x - next.x, by = s.y - next.y;
    const bend = (ax * by - ay * bx) / 121;
    const angle = Math.atan2(ay + by, ax + bx);
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    const pulse = Math.max(0, Math.cos(i * .27 - t * 6.5)) ** 5;
    const variation = Math.sin(i * .61 - t * 2.1) * .043 + Math.sin(i * .21) * .032;
    const spec = -.67 * ny - .32 * nx + .72 * bend + .17 * Math.sin(i * .25 - t * 3.2);
    const index = overdrive
      ? (f < .065 ? 0 : f < .13 ? 4 : f < .32 ? 5 : f < .61 ? 6 : 7)
      : Math.min(3, Math.floor(f * 4.5));
    const scale = .24 + .86 * Math.sqrt(f) + .027 * pulse + variation;
    // Project from four links ahead, before any of the upper coil is
    // visible. This prevents self-shadowing on long parallel passes.
    const caster = body[i - 4];
    if (caster) {
      for (let j = i + 4; j < body.length; j++) {
        const dx = body[j].x - caster.x, dy = body[j].y - caster.y;
        if (dx * dx + dy * dy < 28 * 28) {
          const behind = body[i - 3], ahead = body[i - 5] || p;
          const tangent = Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
          stamp(c, sprites.shadow, caster.x + 3, caster.y + 6, tangent, scale);
          break;
        }
      }
    }
    c.save();
    c.translate(s.x,s.y);
    c.rotate(angle);
    c.scale(1 + variation + .047 * pulse - .055 * Math.min(1, Math.abs(bend)), scale);
    const plate = sprites.armor[index][clamp(Math.round(5 + spec * 5), 0, 10)];
    // Tight 2x texture bounds avoid filtering the transparent corners.
    c.drawImage(plate,10,7,42,50,-11,-12.5,21,25);
    // Blue skylight and magenta under-light are replaced by the strongest
    // incident source on each side, according to the local surface normal.
    let top = .24, bottom = .24, sky, ground;
    for (const l of lights) {
      const dx = l.x - s.x, dy = l.y - s.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= l.range * l.range) continue;
      const d = Math.sqrt(d2 + 64);
      const power = l.power * (1 - d / l.range) * (dx * nx + dy * ny) / d;
      if (-power > top) { top = -power; sky = l.color; }
      if (power > bottom) { bottom = power; ground = l.color; }
    }
    if (sky) light(c,0,-10.2,14,sky,Math.min(.98,top + pulse * .16),6);
    if (ground) light(c,0,10.2,14,ground,Math.min(.98,bottom + pulse * .13),6);
    if (pulse > .14) light(c,0,0,14,overdrive ? '#fff9a7' : '#c2ffff',pulse * .52,6);
    c.restore();
  }
  if (p.snarePreview) drawSnare(c, p.snarePreview, t);
  // All scene emission, including the anamorphic streak, is below this layer.
  stamp(c, sprites.isolation, x, y, 0, p.dash ? 1.16 : 1);
  exhaust(c, p, t);
  if (p.invulnerable > 0 && p.invulnerable < 2.2) {
    for (let j = 0; j < 3; j++) {
      const start = t * 2 + j * TAU / 3;
      c.beginPath();
      c.arc(x,y,31 + Math.sin(t * 10) * 2,start,start + 1.59);
      c.strokeStyle = '#a0faffbd';
      c.lineWidth = 1.45;
      c.stroke();
    }
  }
}

export class Renderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    this.sprites = makeSprites();
    this.generation = 0;
  }

  resize(g, width, height) {
    this.ctx.canvas.width = width;
    this.ctx.canvas.height = height;
    this.bloom = new Bloom(width, height);
    this.field = surface(width, height, true);
    this.painter?.terminate();
    this.painter = null;
    this.painting = false;
    this.reset(g);
    if (typeof document === 'undefined' && typeof Worker !== 'undefined' &&
        typeof this.field.canvas.transferToImageBitmap === 'function') {
      let painter;
      try {
        painter = new Worker(new URL('./grid.js?field', import.meta.url), { type: 'module' });
        // Immutable sky textures can be shared across resets. Avoid baking
        // them again while the title is coming into view.
        const { bg, decks } = this.grid;
        const bitmap = canvas => canvas.transferToImageBitmap?.() || canvas;
        const cache = { bg: bitmap(bg), decks: decks.map(bitmap) };
        Object.assign(this.grid, cache);
        painter.postMessage({ size: [g.w, g.h, width, height], cache });
      } catch {
        painter?.terminate();
        return; // Nested workers or bitmap cloning unavailable.
      }
      this.painter = painter;
      painter.onmessage = ({ data: { frame, generation } }) => {
        this.painting = false;
        if (generation !== this.generation) return frame.close();
        this.backdrop?.close();
        this.backdrop = frame;
      };
      painter.onerror = () => {
        painter.terminate();
        this.painter = null;
        this.backdrop?.close();
        this.backdrop = null;
        this.backgroundPhase = 0;
      };
    }
  }

  reset(g) {
    const { width, height } = this.ctx.canvas;
    const previous = this.grid;
    const sameSize = previous && previous.w === g.w && previous.h === g.h &&
      previous.bg.width === width && previous.bg.height === height;
    this.generation++;
    this.backdrop?.close();
    this.backdrop = null;
    this.grid = new Grid(g.w, g.h, width, height, sameSize ? previous : null);
    this.backgroundPhase = 0;
    this.refreshLights = false;
    this.fx = new VFX(g.mode === 'attract', g.w, g.h);
    for (let i = 0; i < 24; i++) this.grid.update(g);
  }

  update(g, dt) {
    this.fx.update(g, dt);
    this.grid.update(g, this.fx);
    // Request fresh lighting immediately for major impacts.
    if (g.events.some(e => e.type === 'nova' || e.type === 'enclosure_detonate' ||
        e.type === 'player_hit' || e.type === 'overdrive')) this.refreshLights = true;
  }

  paintField(g) {
    const { px, py, heat, spill, tint } = this.grid;
    const { lights, drive, fringe, effects, particles } = this.fx;
    const { w, h, time, wave, player, enemies, orbs } = g;
    this.painting = true;
    this.painter.postMessage({
      generation: this.generation,
      game: { w, h, time, wave, player, enemies, orbs },
      mesh: { px, py, heat, spill, tint },
      emission: {
        lights, drive, fringe,
        effects: effects.map(({ x, y, type, life, duration, phase, lobes, radius, strength, color }) =>
          ({ x, y, type, life, duration, phase, lobes, radius, strength, color })),
        particles: particles.filter(s => s.life >= .14 && s.width >= 1.7)
          .map(({ x, y, life, width, color }) => ({ x, y, life, width, color })),
      },
    });
  }

  draw(g) {
    const c = this.ctx, { fx, sprites } = this;
    const shake = fx.shake;
    c.setTransform(c.canvas.width / g.w, 0, 0, c.canvas.height / g.h, 0, 0);
    c.save();
    if (shake > .15) {
      c.translate(Math.round((Math.random() - .5) * shake * 2), Math.round((Math.random() - .5) * shake * 2));
    }
    // Keep one background in flight at most. The first frame and the
    // non-worker fallback can render both layers directly.
    const phase = this.backgroundPhase;
    if (this.painter && !this.painting && (phase !== 2 || this.refreshLights)) this.paintField(g);
    if (!phase || (!this.painter && phase === 2)) {
      const field = this.field;
      field.setTransform(field.canvas.width / g.w, 0, 0, field.canvas.height / g.h, 0, 0);
      this.grid.draw(field, g, fx.lights);
      if (this.painter) this.bloom.composite(field, g, fx);
    }
    c.save();
    c.resetTransform();
    c.drawImage(this.backdrop || this.field.canvas, 0, 0);
    c.restore();
    if (!this.painter) {
      if (phase !== 2 || this.refreshLights) this.bloom.composite(c, g, fx);
      else this.bloom.project(c, g);
    }
    this.refreshLights = false;
    this.backgroundPhase = phase === 1 ? 2 : 1;
    for (const o of g.orbs) drawOrb(c, o, g.time, sprites);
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
    drawSerpent(c, g.player, g.time, sprites, fx.lights);
    // Keep the steering point legible through chain detonations.
    const p = g.player;
    stamp(c, sprites.head, p.x, p.y, p.angle, p.dash ? 1.26 : 1.08);
    c.restore();
    fx.drawScores(c, g);
  }
}
