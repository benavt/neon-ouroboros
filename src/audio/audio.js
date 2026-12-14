// All voices share this clock, including quantized pickup notes.
const BPM = 128;
const TICK = 60 / BPM / 4;
const pitch = note => 440 * 2 ** ((note - 69) / 12);
const ROOTS = [38, 34, 41, 36];
const ARP = [0, 7, 12, 15, 19, 15, 12, 7];

export class AudioEngine {
  constructor() {
    this.muted = false;
    this.paused = false;
  }

  unlock() {
    if (!window.AudioContext) return;
    if (!this.ctx) {
      const c = this.ctx = new AudioContext();
      this.master = c.createGain();
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -15;
      limiter.ratio.value = 5;
      this.master.connect(limiter).connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.echo = c.createDelay();
      this.echo.delayTime.value = TICK * 3;
      const feedback = c.createGain();
      feedback.gain.value = .24;
      this.echo.connect(feedback);
      feedback.connect(this.echo);
      feedback.connect(this.master);
      this.level();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  level() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : .56, this.ctx.currentTime, .019);
  }

  reset() {
    this.paused = false;
    this.level();
    this.beat = 0;
    this.lastExplosion = this.lastNote = -1;
    this.next = (this.ctx?.currentTime || 0) + .025;
  }

  envelope(source, time, length, volume, echo) {
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(.0001, time);
    env.gain.exponentialRampToValueAtTime(volume, time + .005);
    env.gain.exponentialRampToValueAtTime(.0001, time + length);
    source.connect(env).connect(this.master);
    if (echo) env.connect(this.echo);
  }

  tone(time, frequency, end, duration, volume, type = 'sine', echo = false) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, time);
    osc.frequency.exponentialRampToValueAtTime(end, time + duration * .86);
    this.envelope(osc, time, duration, volume, echo);
    osc.start(time);
    osc.stop(time + duration);
  }

  hiss(time, frequency, end, duration, volume) {
    const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter();
    src.buffer = this.noise;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, time);
    filter.frequency.exponentialRampToValueAtTime(end, time + duration);
    src.connect(filter);
    this.envelope(filter, time, duration, volume);
    src.start(time);
    src.stop(time + duration);
  }

  sequence(g, time, i) {
    const root = ROOTS[(i >> 4) % 4];
    const intensity = g.multiplier + g.wave;
    if (i % 4 === 0) {
      this.tone(time, 162, 36, .26, .83);
      this.hiss(time, 2600, 160, .042, .32);
    }
    if (i % 8 === 4) this.hiss(time, 2400, 650, .19, .32);
    if (i % 4 === 2 || (intensity >= 5 && i % 2)) {
      this.hiss(time, 10500, 5300, i % 2 ? .055 : .12, i % 2 ? .08 : .15);
    }
    if ([0, 3, 6, 8, 11, 14].includes(i % 16)) {
      const f = pitch(root + (i % 8 === 6 ? 12 : 0));
      this.tone(time, f * 1.04, f, .29, .4, 'triangle');
      this.tone(time, f / 2, f / 2, .33, .29);
    }
    if (i % (intensity > 9 ? 1 : intensity > 3 ? 2 : 4) === 0) {
      const f = pitch(root + 24 + ARP[(i + Math.floor(i / 8)) % 8]);
      this.tone(time, f, f, .25, .104, 'triangle', true);
      this.tone(time, f * 2.01, f * 2, .135, .036);
    }
    if (intensity >= 7 && i % 16 === 0) {
      for (const note of [0, 7, 15]) {
        const f = pitch(root + 12 + note);
        this.tone(time, f, f * 1.005, 1.65, .055, 'triangle', true);
      }
    }
  }

  update(g) {
    if (!this.ctx || this.paused || this.muted || g.mode === 'attract') return;
    const now = this.ctx.currentTime;
    if (this.next < now) this.next = now;
    while (g.mode === 'playing' && this.next < now + .13) {
      this.sequence(g, this.next, this.beat++);
      this.next += TICK;
    }
    for (const e of g.events) {
      switch (e.type) {
        case 'pickup': {
          const time = Math.max(now, this.next - TICK);
          if (time - this.lastNote < .05) break;
          this.lastNote = time;
          const f = pitch(ROOTS[(this.beat >> 4) % 4] + 36 + ARP[this.beat % 8]);
          this.tone(time, f, f, .28, .16, 'sine', true);
          this.tone(time + .04, f * 1.5, f * 1.5, .19, .09);
          break;
        }
        case 'dash':
          this.hiss(now, 500, 9600, .32, .58);
          this.tone(now, 145, 940, .28, .18, 'triangle', true);
          break;
        case 'graze':
        case 'arc':
          for (let i = 0; i < 5; i++) this.hiss(now + i * .017, 4900 - 740 * i, 580, .03, .38);
          this.tone(now, 1270, 2380, .09, .086, 'square');
          break;
        case 'kill':
        case 'player_hit':
        case 'enclosure_detonate':
        case 'nova': {
          const heavy = e.type !== 'kill';
          if (!heavy && now - this.lastExplosion < .05) break;
          this.lastExplosion = now;
          this.tone(now, 148, 25, heavy ? .88 : .4, .77, 'triangle');
          this.tone(now, 84, 29, heavy ? .94 : .47, .59);
          this.hiss(now, 3600, 90, heavy ? .7 : .31, .72);
          if (heavy) this.tone(now, 1300, 115, .48, .09, 'sawtooth', true);
          break;
        }
        case 'game_over':
        case 'wave_start':
        case 'overdrive':
          for (let i = 0; i < 4; i++) {
            const f = pitch(62 + (e.type === 'game_over' ? -i * 5 : ARP[i]));
            this.tone(now + i * TICK, f, e.boss ? f * 1.49 : f, .52, .24, 'triangle', true);
          }
          break;
      }
    }
  }
}
