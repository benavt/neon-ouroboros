// D Dorian. The progression and every melodic response use scale degrees,
// so even a burst of pickups across a bar line belongs to the same key.
const SCALE = [0, 2, 3, 5, 7, 9, 10];
const ROOTS = [0, 2, 3, 4, 0, 6, 3, 4];
const BASS = [0, 0, 7, 0, 4, 0, 6, 7, 0, 7, 0, 2, 4, 0, 7, 4];
const ARP = [0, 4, 7, 2, 6, 4, 9, 7, 4, 7, 11, 9, 6, 4, 2, 4];
function pitch(degree, octave) {
  const midi = 26 + SCALE[degree % 7] + 12 * (octave + Math.floor(degree / 7));
  return 440 * 2 ** ((midi - 69) / 12);
}

const LOOKAHEAD = .145;
const MAX_VOICES = 64;
const CHAIN_LIMIT = 40;
const POWER_DOWN = [147, 220, 294, 440];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export class AudioEngine {
  constructor() {
    this.muted = false;
    this.voices = new Map();
    this.cooldowns = new Map();
    this.reset();
  }

  unlock() {
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        const host = globalThis.window || globalThis;
        const Context = host.AudioContext || host.webkitAudioContext;
        if (!Context) return;
        this.ctx = new Context();
        this.buildMixer();
        this.reset();
      }
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
        this.ctx.resume()?.catch(() => {});
      }
    } catch {
      // Unsupported hardware or a denied gesture must never block launch.
      this.ctx?.close?.()?.catch(() => {});
      this.ctx = null;
    }
  }

  buildMixer() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(c.destination);

    const compressor = c.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 9;
    compressor.ratio.value = 5;
    compressor.attack.value = .002;
    compressor.release.value = .16;
    const warmth = c.createWaveShaper();
    warmth.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(1.35 * (i / 1024 - 1)));
    warmth.oversample = '2x';
    this.mix = c.createBiquadFilter();
    this.mix.type = 'lowpass';
    this.mix.Q.value = -.7;
    this.mix.connect(compressor).connect(warmth).connect(this.master);

    this.music = c.createGain();
    this.music.connect(this.mix);
    this.duck = c.createGain();
    this.duck.connect(this.music);
    this.layers = [this.music, this.duck, this.duck, this.duck].map(bus => {
      const layer = c.createGain();
      layer.connect(bus);
      return layer;
    });
    this.send = c.createGain();
    this.send.gain.value = .32;
    this.send.channelCount = 1;
    this.send.channelCountMode = 'explicit';
    this.layers[2].connect(this.send);

    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  // A dotted eighth per hop. Regenerate the two delay lines on restart so
  // neither an old fanfare nor its feedback can bleed into the next run.
  resetEcho() {
    const c = this.ctx;
    this.send.disconnect();
    for (const delay of this.delays || []) delay.disconnect();
    this.delays = [c.createDelay(), c.createDelay()];
    this.send.connect(this.delays[0]);
    this.delays.forEach((delay, i) => {
      delay.delayTime.value = 3 * this.tick;
      const damp = c.createBiquadFilter();
      damp.frequency.value = 4200;
      const feedback = c.createGain();
      feedback.gain.value = .48;
      delay.connect(damp).connect(feedback).connect(this.delays[1 - i]);
      this.route(damp, this.mix, i ? .68 : -.68);
    });
  }

  route(node, bus, pan) {
    if (pan && this.ctx.createStereoPanner) {
      const stereo = this.ctx.createStereoPanner();
      stereo.pan.value = pan;
      node.connect(stereo);
      node = stereo;
    }
    node.connect(bus);
    return node;
  }

  level() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : .8, now,
      this.muted ? .008 : this.paused ? .055 : .016);
    this.sweep(now);
    if (this.paused || this.muted) this.quiet = true;
  }

  sweep(now, slow = false) {
    const cutoff = this.paused ? 340 : now < this.shockUntil ? 680 : slow ? 2800 : 18500;
    if (cutoff === this.cutoff) return;
    this.mix.frequency.setTargetAtTime(cutoff, now, cutoff < this.cutoff ? .018 : .075);
    this.cutoff = cutoff;
  }

  reset() {
    this.paused = this.quiet = false;
    this.beat = this.next = this.streak = this.shockUntil = 0;
    // The last frame of play can include a full explosion chain.
    this.voiceLimit = MAX_VOICES - POWER_DOWN.length - 1;
    this.grid = [];
    this.bpm = 128;
    this.tick = 15 / this.bpm;
    this.cooldowns.clear();
    this.enabled = [false, false, false, false];
    this.cutoff = 0;
    this.lastChime = -Infinity;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const source of this.voices.keys()) source.stop(now);
    this.voices.clear();
    for (const bus of [this.music, this.duck, ...this.layers]) {
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus === this.music || bus === this.duck ? 1 : 0, now);
    }
    this.resetEcho();
    this.level();
  }

  start(source, time, stop) {
    this.voices.set(source, stop);
    if (source.buffer) source.start(time, Math.random() * .9);
    else source.start(time);
    source.stop(stop);
  }

  // One common click-free envelope for oscillators, FM carriers and filtered
  // noise. Count scheduled sources too, including the FM modulator.
  voice(t, hz, length, volume, {
    type = 'sine', end = hz, bend = length * .8, attack = .003, hold = 0,
    bus = this.mix, pan = 0, echo = false, filter, fm = false,
  } = {}) {
    if (this.voices.size + (fm ? 2 : 1) > this.voiceLimit) return;
    const c = this.ctx, stop = t + length;
    const noise = type === 'noise';
    const source = noise ? c.createBufferSource() : c.createOscillator();
    if (noise) {
      source.buffer = this.noise;
      source.loop = true;
      filter = [hz, end, 1.2];
    } else {
      source.type = type;
      source.frequency.setValueAtTime(hz, t);
      if (end !== hz) source.frequency.exponentialRampToValueAtTime(end, t + bend);
      if (fm) {
        const mod = c.createOscillator(), depth = c.createGain();
        mod.frequency.setValueAtTime(hz * 2.37, t);
        mod.frequency.exponentialRampToValueAtTime(end * 1.7, stop);
        depth.gain.setValueAtTime(hz * 2, t);
        depth.gain.exponentialRampToValueAtTime(4, stop);
        mod.connect(depth).connect(source.frequency);
        this.start(mod, t, stop);
      }
    }
    let node = source;
    if (filter) {
      const [from, to, q] = filter;
      const cutoff = c.createBiquadFilter();
      cutoff.type = noise ? 'bandpass' : 'lowpass';
      cutoff.Q.value = q;
      cutoff.frequency.setValueAtTime(from, t);
      cutoff.frequency.exponentialRampToValueAtTime(to, t + bend);
      node = node.connect(cutoff);
    }
    const env = c.createGain(), release = t + attack + hold;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(volume, t + attack);
    if (hold) env.gain.setValueAtTime(volume, release);
    env.gain.exponentialRampToValueAtTime(volume * .1, release + (stop - release) * .8);
    env.gain.linearRampToValueAtTime(0, stop);
    node.connect(env);
    const output = this.route(env, bus, pan);
    if (echo) output.connect(this.send);
    this.start(source, t, stop);
  }

  sequence(g, t, i) {
    const combo = g.multiplier || 1, wave = g.wave || 1;
    const drive = g.player?.overdrive > 0 || g.fever > 0;
    const target = Math.min(140, 128 + 2 * (wave - 1) + 2 * Math.floor(Math.log2(combo)) + (drive ? 4 : 0));
    if (target !== this.bpm) {
      this.bpm += clamp(target - this.bpm, -.5, .5);
      this.tick = 15 / this.bpm;
      for (const delay of this.delays) delay.delayTime.setTargetAtTime(3 * this.tick, t, .25);
    }
    const tick = this.tick, step = i % 16, bar = Math.floor(i / 16);
    const root = ROOTS[bar % ROOTS.length];
    const active = [combo >= 2, combo >= 4, combo >= 7, drive || wave >= 3];
    const padEntry = active[3] && !this.enabled[3];
    const [drums, acid, arp, pad] = this.layers;
    for (let j = 0; j < active.length; j++) {
      if (active[j] !== this.enabled[j]) {
        this.layers[j].gain.setTargetAtTime(active[j] ? 1 : 0, t, active[j] ? .07 : .12);
      }
    }
    this.enabled = active;

    if (step % 4 === 0) {
      // The kick bypasses the pump. Dip the entire harmonic bed on its transient.
      const gain = this.duck.gain;
      gain.setValueAtTime(1, t);
      gain.linearRampToValueAtTime(.16, t + .007);
      gain.exponentialRampToValueAtTime(1, t + 1.85 * tick);
      this.voice(t, 167, .3, .46, { end: 46, bend: .065, bus: this.music });
      this.voice(t, 5200, .028, .21, { type: 'noise', end: 850, bus: this.music });
      this.voice(t, pitch(root, 0), 4 * tick, .28, { attack: .025, hold: 1.85 * tick, bus: this.duck });
    }
    // A syncopated upper partial keeps the pulse audible on small speakers.
    if (step % 4 === 2 || step === 15) {
      const note = step === 15 ? ROOTS[(bar + 1) % ROOTS.length] : root;
      this.voice(t, pitch(note, 1), 1.6 * tick, step === 15 ? .085 : .13, {
        type: 'triangle', bus: this.duck, end: pitch(note, 1) * .991,
      });
    }

    if (active[0]) {
      const offbeat = step % 4 === 2;
      this.voice(t + (i % 2 ? .009 : 0), 11300, offbeat ? .14 : .053, offbeat ? .185 : .104,
        { type: 'noise', end: 7100, pan: i % 2 ? -.24 : .24, bus: drums });
      if (step % 8 === 4) {
        this.voice(t, 245, .14, .25, { end: 155, bend: .037, type: 'triangle', bus: drums });
        this.voice(t, 3400, .18, .32, { type: 'noise', end: 1300, bus: drums });
        this.voice(t + .017, 5200, .102, .2, { type: 'noise', end: 2200, pan: -.27, bus: drums });
      }
    }

    if (active[1]) {
      const accent = step % 3 === 0;
      this.voice(t, pitch(root + BASS[step], 1), tick * 1.09, accent ? .18 : .135, {
        type: 'sawtooth', filter: [accent ? 2600 : 1150, 210, 8], bus: acid,
      });
    }
    if (active[2]) {
      const note = root + ARP[bar % 2 ? 15 - step : step];
      const pan = i % 2 ? .49 : -.49;
      this.voice(t, pitch(note, 3), tick * 2.45, .13, { type: 'triangle', pan, bus: arp });
      if (i % 2 === 0) this.voice(t, pitch(note + 2, 3), tick * 2.9, .065, { pan: -pan, bus: arp });
    }
    if (active[3] && (padEntry || step === 0)) {
      const duration = (16 - step) * tick;
      for (const degree of [0, 4, 9]) {
        for (const side of [-1, 1]) {
          this.voice(t, pitch(root + degree, 2) * (1 + side * .004), duration + .26, .056, {
            type: 'sawtooth', attack: duration * .24, hold: duration * .53,
            filter: [650, 3600, 1], pan: side * .65, bus: pad,
          });
        }
      }
      if (padEntry || bar % 4 === 3) {
        this.voice(t, 430, duration, .13, { type: 'noise', end: 11000, attack: duration * .87, bus: pad });
      }
    }
  }

  chime(e, combo, t, pan) {
    const graze = e.type === 'graze';
    // Only one response per lane per sixteenth. A line of energy orbs can
    // make a run even when collecting them doesn't raise the multiplier.
    if (t - this.lastChime > 1.4 || combo < this.lastCombo) this.streak = 0;
    const run = graze && e.chain ? e.chain - 1 : this.streak;
    const degree = Math.min(7, combo - 1) + run % 8;
    this.streak++;
    this.lastCombo = combo;
    this.lastChime = t;
    this.voice(t, pitch(degree, 3), .36, .158, { type: graze ? 'triangle' : 'sine', pan, echo: true });
    this.voice(t, pitch(degree, 4), .15, .066, { pan });
    if (graze) {
      this.voice(t, 8400, .078, .19, { type: 'noise', end: 2400, pan });
    } else if (e.kind === 'drive' || e.kind === 'nova') {
      this.voice(t + this.tick, pitch(degree + 4, 3), .4, .12, { pan, echo: true });
    }
  }

  impact(t, pan) {
    this.voice(t, 136, .88, .56, { end: 29, bend: .32, pan });
    this.voice(t, 4200, .48, .24, { type: 'noise', end: 170, pan });
    for (const degree of [0, 4, 7, 9, 13]) {
      this.voice(t, pitch(degree, 2), .84, .102, {
        type: 'sawtooth', attack: .038, filter: [3600, 580, 3], pan, echo: true,
      });
    }
  }

  kill(kind, now, t, pan) {
    switch (kind) {
      case 'sovereign':
        this.impact(now, pan);
        break;
      case 'well':
        this.voice(now, 198, .57, .41, { end: 28, bend: .24, pan });
        this.voice(now, 1900, .34, .24, { type: 'noise', end: 95, pan });
        break;
      case 'pinwheel':
        this.voice(now, 680, .185, .148, { fm: true, end: 65, pan });
        break;
      case 'centipede':
        for (let i = 0; i < 5; i++) {
          const f = pitch(2 * i, 2);
          this.voice(now + .029 * i, f, .083, .164, { type: 'triangle', end: f * 2, pan });
        }
        break;
      default: {
        // Diamond hunters ring immediately, crystal weavers scatter upward.
        const lag = kind === 'weaver' ? .024 : 0;
        const f = pitch(kind === 'weaver' ? 4 : 0, 4);
        this.voice(t, f, .32, .128, { pan, echo: true });
        this.voice(t + lag, f * 2.01, .22, .066, { pan });
        this.voice(t + 2 * lag, f * 3.96, .12, .035, { pan });
        break;
      }
    }
  }

  event(e, g, now, t) {
    const pan = Number.isFinite(e.x) && g.w > 0 ? clamp(1.5 * e.x / g.w - .75, -.75, .75) : 0;
    const key = e.type === 'kill' ? e.kind : e.attack || e.type;
    const quantized = e.type === 'pickup' || e.type === 'graze' || key === 'hunter' || key === 'weaver';
    const when = quantized ? t : now;
    // Collapse mass kills by family before allocating audio nodes. Reserve
    // headroom for the beat, shield, nova and boss cues during a chain.
    if (this.cooldowns.get(key) > when) return;
    const chain = (e.type === 'kill' && key !== 'sovereign') || quantized ||
      e.type === 'gravity_pulse' || e.type === 'arc';
    if (chain && this.voices.size >= CHAIN_LIMIT) return;
    this.cooldowns.set(key, when + (e.type === 'gravity_pulse' ? .25 : .065));

    switch (e.type) {
      case 'pickup':
      case 'graze':
        this.chime(e, e.multiplier || g.multiplier || 1, t, pan);
        break;
      case 'kill':
        this.kill(e.kind, now, t, pan);
        break;
      case 'enclosure_detonate':
        this.impact(now, pan);
        break;
      case 'near_miss':
        // A heartbeat doublet in the narrowest part of the dodge window.
        this.voice(now, 103, .18, .25, { end: 53, pan });
        this.voice(now + .115, 126, .14, .19, { end: 72, pan });
        this.voice(now, 6500, .21, .17, { type: 'noise', end: 400, pan });
        break;
      case 'dash':
        this.voice(now, 420, .31, .37, { type: 'noise', end: 10500, attack: .086, pan });
        this.voice(now, 115, .225, .17, { type: 'triangle', end: 950, pan, echo: true });
        break;
      case 'nova':
        this.voice(now, 178, .94, .63, { end: 26, bend: .35, pan });
        this.voice(now, 450, .69, .4, { type: 'noise', end: 13100, attack: .18, pan });
        this.voice(now, 970, .58, .095, { end: 6400, attack: .075, pan, echo: true });
        break;
      case 'player_hit':
        this.shockUntil = now + .19;
        this.voice(now, 132, .52, .46, { end: 39, type: 'triangle', pan });
        for (let i = 0; i < 4; i++) {
          this.voice(now + i * .045, 480 - i * 85, .035, .23, { type: 'square', end: 77, pan });
          this.voice(now + i * .045, 4900, .037, .36, { type: 'noise', end: 190, pan });
        }
        break;
      case 'armor':
        this.voice(now, 380, .18, .155, { fm: true, end: 195, pan });
        this.voice(now, 3100, .105, .18, { type: 'noise', end: 460, pan });
        break;
      case 'shield_recharge':
        this.voice(t, pitch(4, 3), .45, .15, { pan, echo: true });
        this.voice(t + this.tick, pitch(7, 3), .6, .14, { pan, echo: true });
        break;
      case 'boss_sweep':
        this.voice(now, 7900, .49, .28, { type: 'noise', end: 240, pan });
        this.voice(now, 310, .4, .14, { type: 'sawtooth', end: 46, pan });
        break;
      case 'gravity_pulse':
        if (e.attack === 'windup') {
          this.voice(now, 147, .98, .14, { type: 'sawtooth', end: 588, attack: .65, filter: [470, 2600, 3], pan });
        } else {
          this.voice(now, 56, .52, .145, { end: 115, attack: .16, type: 'triangle', pan });
        }
        break;
      case 'arc':
        this.voice(now, 2410, .105, .096, { fm: true, end: 430, pan });
        this.voice(now, 7800, .09, .19, { type: 'noise', end: 1900, pan });
        break;
      case 'overdrive':
      case 'wave_start': {
        const drive = e.type === 'overdrive';
        const notes = drive ? [0, 2, 4, 6, 7, 11] : [0, 4, 7, 9, 11];
        notes.forEach((note, i) => {
          this.voice(t + i * this.tick * (drive ? .5 : 1), pitch(note, 3), .42, .15, {
            type: 'triangle', pan, echo: true,
          });
        });
        this.voice(now, 390, .72, .23, { type: 'noise', end: 10400, attack: .52, pan });
        if (e.boss) this.voice(t, 110, .73, .18, { type: 'sawtooth', end: 440, filter: [480, 2100, 2], pan });
        break;
      }
      case 'game_over':
        this.voiceLimit = MAX_VOICES;
        this.music.gain.setTargetAtTime(0, now, .047);
        for (const f of POWER_DOWN) {
          this.voice(now, f, 1.68, .143, {
            type: 'sawtooth', end: f / 6, attack: .067, hold: .34, filter: [3200, 125, 3], pan,
          });
        }
        this.voice(now, 7200, 1.2, .25, { type: 'noise', end: 85, pan });
        break;
    }
  }

  update(g) {
    if (!this.ctx || this.paused || this.muted || (g.mode !== 'playing' && g.mode !== 'gameover')) return;
    if (this.ctx.state && this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.voices.forEach((stop, source) => {
      if (stop <= now) this.voices.delete(source);
    });

    // Use the audio clock, not simulation time (which stops during hitstop).
    // Retain the upcoming timestamps for chimes, even across tempo changes.
    const earliest = now + .005;
    while (this.grid.length && this.grid[0] < earliest) this.grid.shift();
    // Preserve tiny mute toggles. After a longer silence, come back on a
    // downbeat instead of waiting for the next audible kick or pad.
    if (this.quiet && this.next < earliest) {
      this.beat = Math.ceil(this.beat / 16) * 16;
      this.next = 0;
    }
    this.quiet = false;
    if (!this.next) this.next = earliest + .015;
    if (this.next < earliest) {
      const missed = Math.ceil((earliest - this.next) / this.tick);
      this.beat += missed;
      this.next += missed * this.tick;
    }
    while (g.mode === 'playing' && this.next < now + LOOKAHEAD) {
      this.grid.push(this.next);
      this.sequence(g, this.next, this.beat++);
      this.next += this.tick;
    }
    for (const e of g.events || []) this.event(e, g, earliest, this.grid[0] ?? earliest);
    this.sweep(now, g.slow > 0 || g.freeze > 0 || g.timeScale < 1);
  }
}
