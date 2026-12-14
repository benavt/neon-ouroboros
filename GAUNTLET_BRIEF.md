# NEON OUROBOROS — Architecture & Gauntlet Loop Contract

## Vision (Destination, Not Route)
**NEON OUROBOROS** is a 2D AAA Neon Arcade masterpiece fusing the electric intensity of *Geometry Wars 3: Dimensions*, the high-speed chain tension of *Pac-Man Championship Edition DX+*, the synesthetic procedural audio of *Rez Infinite*, and the razor-sharp risk-reward steering of hyper-modern arcade Snake.

You pilot a luminous plasma serpent across a living, spring-mass deformable neon gravity grid. Weave through hunter swarms, spinning vector pinwheels, crystalline drones, and rival crimson centipedes; **graze** past enemies to charge Overdrive & slow-motion bullet time; **boost-dash** to slice through vulnerable targets; loop your own luminous tail around enemy clusters (**Ouroboros Encirclement**) to detonate massive chain-reaction shockwaves that warp the entire arena grid in fireworks and anamorphic flares.

## Strict Zero-Conflict Module Ownership (for Parallel Fan-Out)
- `index.html` & `styles.css` — Entry shell, full-bleed responsive 16:9 / viewport canvas, arcade HUD styling.
- `src/main.js` — Thin bootstrapper & fixed-timestep 60Hz loop wiring `game`, `render`, `audio`, and `ui` via clean state/event contracts (`window.__GAME_DEBUG__()` exposed for automated play-capture).
- `src/game/` — **Gameplay Core** (`engine.js`, `entities.js`, `waves.js`, `config.js`):
  - Serpent movement (mouse/touch/keyboard fluid steering + boost/dash + Ouroboros loop-enclosure detection!).
  - Enemy archetypes (Swarmers, Pinwheels, Crystal Weavers, Gravity Wells, Rival Centipedes, Bosses).
  - Graze detection, combo multiplier, hitstop timers, bullet-time slow-mo, pickups (Energy Orbs, Overdrive Shards, EMP Novas), wave escalation, and live AI autopilot for Attract Mode!
  - Emits structured visual/audio events (`events[]`: `pickup`, `kill`, `enclosure_detonate`, `graze`, `dash`, `wave_start`, `gravity_pulse`, `player_hit`, `game_over`) so `render` and `audio` react richly without circular coupling.
- `src/render/` — **AAA Visual Renderer & VFX** (`renderer.js`, `grid.js`, `vfx.js`, `bloom.js`):
  - Real-time spring-mass deformable vector grid (warps dynamically around serpent head, gravity wells, boosts, and explosions!).
  - Multi-pass offscreen glow/bloom compositing + horizontal anamorphic lens flares + deep parallax starfield & nebula dust.
  - Articulated glowing plasma serpent with luminous core, energetic scales/chevron links, afterimage ghost trail, and dynamic encirclement tether glow.
  - High-density directional spark fireworks, shockwave rings, geometric crystalline enemy shaders/strokes, screen shake, chromatic aberration on heavy impacts, and floating kinetic score/multiplier popups.
- `src/audio/` — **Rez-Inspired Procedural Synthwave Audio** (`audio.js`):
  - Pure WebAudio API zero-asset adaptive soundtrack (kick/hat/bassline/arpeggio layers that intensify dynamically with combo multiplier & wave).
  - Beat-quantized harmonic pickup chimes, crunchy sub-bass explosions, electric graze crackle, dash whoosh, boss sirens, and clean mute/volume state.
- `src/ui/` — **Cabinet-Grade HUD, Attract Mode & Controls** (`ui.js`):
  - Crisp translucent geometric HUD (Score, Multiplier with decay bar, Wave, Overdrive/Nova charges, Lives/Shields, Speed/FPS indicator).
  - Sleek Title/Attract overlay running over live AI-played gameplay (never a dull static black screen!).
  - Instant-restart Game Over telemetry card (Peak Multiplier, Enclosures, Grazes, High Score) + responsive mobile touch joystick/boost controls.

## Visual Play-Capture & Verification Tool
Run from the repo root:
```bash
node tools/play_capture.mjs --out .gauntlet-artifacts/check
```
This launches headless Chromium at 1280x720, plays the game with real input, captures:
- `01_title_attract.png`
- `02_action_early.png`
- `03_action_mid.png`
- `04_action_peak.png`
- `05_motion_strip_2x2.png` (4 sequential frames)
- `telemetry.json` (FPS, console errors, nonBlackRatio, motionDelta, gameDebug)

Every builder MUST run `node tools/play_capture.mjs`, inspect the captured PNGs with vision, verify zero console/page errors and active motion/gameplay, and iterate until the frame looks genuinely commercial AAA!
