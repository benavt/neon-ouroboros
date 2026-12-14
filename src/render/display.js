import { Renderer } from './renderer.js';

// Keep input, audio scheduling and the simulation independent of raster time.
// Queue a single pending frame, preserving every event during a slow draw.
export class Display {
  constructor(canvas) {
    this.frames = 0;
    this.ticks = [];
    if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      const surface = canvas.transferControlToOffscreen();
      this.worker.postMessage({ surface }, [surface]);
      this.worker.onmessage = () => {
        this.frames++;
        this.busy = false;
        if (this.pending) this.draw(this.pending);
      };
    } else {
      this.renderer = new Renderer(canvas);
    }
  }

  resize(game, w, h) {
    if (this.renderer) this.renderer.resize(game, w, h);
    else this.size = [w, h];
    this.ticks.length = 0;
  }

  reset(game) {
    if (this.renderer) this.renderer.reset(game);
    else this.restart = true;
    this.ticks.length = 0;
  }

  update(game, dt) {
    if (this.renderer) this.renderer.update(game, dt);
    else this.ticks.push({ dt, events: game.events.slice() });
  }

  draw(game) {
    if (this.renderer) {
      this.renderer.draw(game);
      this.frames++;
      return;
    }
    if (this.busy) {
      this.pending = game;
      return;
    }
    this.busy = true;
    this.pending = null;
    this.worker.postMessage({ game, ticks: this.ticks, size: this.size, restart: this.restart });
    this.ticks.length = 0;
    this.restart = false;
    this.size = null;
  }
}
