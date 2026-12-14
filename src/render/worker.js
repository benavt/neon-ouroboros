import { Renderer } from './renderer.js';

let renderer;
self.onmessage = ({ data }) => {
  if (data.surface) {
    renderer = new Renderer(data.surface);
    return;
  }
  const { game, size, restart, ticks } = data;
  game.events = [];
  if (size) renderer.resize(game, ...size);
  else if (restart) renderer.reset(game);
  for (const tick of ticks) {
    game.events = tick.events;
    renderer.update(game, tick.dt);
  }
  renderer.draw(game);
  self.postMessage(null);
};
