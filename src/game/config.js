export const STEP = 1 / 60;
export const TAU = Math.PI * 2;
export const WAVE_DURATION = 17;
export const LINK = 11;
export const SNARE_RANGE = 190;
export const SNARE_RADIUS = 26;
export const SNARE_LINKS = 14;
export const DASH_COST = 30;
export const CHARGE_MAX = 90;
export const COMBO_TIME = 4;
export const COMBO_MAX = 32;
export const GRAZE_WINDOW = 1.65;
export const SHIELD_STEP = 250000;
export const NODE_ORBIT = 76;
export const BOSS_MARGIN = 134;
export const SHIELDS = 3;
export const MAX_NOVAS = 3;

export const TYPES = {
  hunter:    { radius: 11, speed: 83, points: 150, color: '#70ff34' },
  weaver:    { radius: 13, speed: 72, points: 225, color: '#12dbff' },
  pinwheel:  { radius: 14, speed: 53, points: 275, color: '#ff22df' },
  centipede: { radius: 12, speed: 133, points: 800, color: '#ff293c' },
  well:      { radius: 20, speed: 0, points: 650, color: '#217fff' },
  sovereign: { radius: 32, speed: 41, points: 3000, color: '#ff6833' },
};

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const turn = (from, to, limit) => {
  const angle = to - from;
  return from + clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -limit, limit);
};

// World units at a 720p reference resolution. Keep a playable short axis in portrait.
export function arenaSize(width, height) {
  const unit = Math.min(width, height) / 720;
  return { w: width / unit, h: height / unit };
}
