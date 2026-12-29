#!/usr/bin/env node
/**
 * Visual Understanding & Gameplay Capture Harness for NEON OUROBOROS.
 * Launches headless Chromium, actively plays the game with real input,
 * captures high-res 1280x720 keyframes + 2x2 motion contact strips + optional MP4,
 * and outputs structured runtime telemetry (FPS, console errors, pixel metrics).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  const override = process.env.PLAYWRIGHT_CORE_PATH;
  const playwrightCorePath = override
    ? path.resolve(override)
    : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'playwright-core');
  ({ chromium } = require(playwrightCorePath));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

function parseArgs(argv) {
  const out = {
    root: process.cwd(),
    outDir: path.join(process.cwd(), '.gauntlet-artifacts', 'latest'),
    url: null,
    durationMs: 9000,
    recordVideo: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root' && argv[i + 1]) out.root = path.resolve(argv[++i]);
    else if (a === '--out' && argv[i + 1]) out.outDir = path.resolve(argv[++i]);
    else if (a === '--url' && argv[i + 1]) out.url = argv[++i];
    else if (a === '--duration' && argv[i + 1]) out.durationMs = Number(argv[++i]);
    else if (a === '--video') out.recordVideo = true;
  }
  return out;
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(rootDir, safeRel === '/' ? 'index.html' : safeRel);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function findChromium() {
  const candidates = [
    path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
    path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-linux64/headless_shell'),
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Chromium executable not found. Checked: ${candidates.join(', ')}`);
}

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.outDir, { recursive: true });

  let serverHandle = null;
  let targetUrl = args.url;
  if (!targetUrl) {
    serverHandle = await startStaticServer(args.root);
    targetUrl = serverHandle.url;
  }

  const executablePath = findChromium();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const contextOpts = {
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  };
  if (args.recordVideo) {
    contextOpts.recordVideo = { dir: args.outDir, size: { width: 1280, height: 720 } };
  }

  const context = await browser.newContext(contextOpts);
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  // Inject lightweight FPS & frame observer before app scripts run
  await page.addInitScript(() => {
    window.__GAUNTLET__ = {
      frames: 0,
      fpsSamples: [],
      lastTime: performance.now(),
    };
    const tick = (now) => {
      const g = window.__GAUNTLET__;
      g.frames++;
      const dt = now - g.lastTime;
      if (dt >= 500) {
        g.fpsSamples.push(Math.round((g.frames * 1000) / dt));
        g.frames = 0;
        g.lastTime = now;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(900);

  // 1. Capture Title / Attract Mode screen
  const shot1 = path.join(args.outDir, '01_title_attract.png');
  await page.screenshot({ path: shot1 });

  // 2. Start the game (try start button, Enter, Space, canvas click)
  const startBtn = page.locator('#start-btn, [data-action="start"], button:has-text("PLAY"), button:has-text("START")').first();
  if (await startBtn.count()) {
    try {
      await startBtn.click({ timeout: 2000 });
    } catch {
      await page.keyboard.press('Enter');
    }
  } else {
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);

  // 3. Actively play the game with fluid steering, boost, and action maneuvers!
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
  const shot2 = path.join(args.outDir, '02_action_early.png');
  const shot3 = path.join(args.outDir, '03_action_mid.png');
  const shot4 = path.join(args.outDir, '04_action_peak.png');
  const stripFrames = [];

  // Move mouse across arena in sweeping figure-8 + press directional keys & Shift/Space boost
  const cx = 640, cy = 360;
  const playStep = async (tIdx, steps) => {
    const angle = (tIdx / steps) * Math.PI * 4;
    const mx = Math.round(cx + Math.cos(angle) * 340);
    const my = Math.round(cy + Math.sin(angle * 1.5) * 210);
    await page.mouse.move(mx, my);
    const k = keys[tIdx % keys.length];
    await page.keyboard.down(k);
    if (tIdx % 3 === 0) await page.keyboard.down('Shift');
    await page.waitForTimeout(260);
    await page.keyboard.up(k);
    if (tIdx % 3 === 0) await page.keyboard.up('Shift');
    // Pulse bomb / overdrive if available via E or Space occasionally
    if (tIdx === 12) {
      await page.keyboard.press('KeyE').catch(() => {});
    }
  };

  for (let i = 0; i < 6; i++) await playStep(i, 24);
  await page.screenshot({ path: shot2 });

  for (let i = 6; i < 14; i++) await playStep(i, 24);
  await page.screenshot({ path: shot3 });

  // Capture 4 rapid sequential frames (180ms apart) for motion-strip encoding!
  for (let m = 0; m < 4; m++) {
    await playStep(14 + m, 24);
    const fp = path.join(args.outDir, `strip_${m + 1}.png`);
    await page.screenshot({ path: fp });
    stripFrames.push(fp);
  }
  fs.copyFileSync(stripFrames[2], shot4);

  // Collect runtime telemetry + optional game debug state
  const telemetry = await page.evaluate(() => {
    const g = window.__GAUNTLET__ || { fpsSamples: [] };
    const canvas = document.querySelector('canvas');
    const gameDebug = typeof window.__GAME_DEBUG__ === 'function' ? window.__GAME_DEBUG__() : (window.__GAME_STATE__ || null);
    return {
      title: document.title,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      hasCanvas: Boolean(canvas),
      canvasSize: canvas ? { w: canvas.width, h: canvas.height } : null,
      fpsSamples: g.fpsSamples,
      avgFps: g.fpsSamples.length
        ? Math.round(g.fpsSamples.reduce((a, b) => a + b, 0) / g.fpsSamples.length)
        : 0,
      gameDebug,
    };
  });

  await context.close();
  await browser.close();
  if (serverHandle) serverHandle.server.close();

  // Build 2x2 motion contact sheet + compute pixel diagnostics via Python PIL
  const pyCode = `
import json, os, sys
from PIL import Image, ImageStat

out_dir = sys.argv[1]
strip_paths = [os.path.join(out_dir, f"strip_{i}.png") for i in range(1, 5)]
imgs = [Image.open(p).convert("RGB") for p in strip_paths if os.path.exists(p)]
motion_diff = 0.0
if len(imgs) == 4:
    tw, th = 640, 360
    sheet = Image.new("RGB", (tw * 2, th * 2))
    for idx, im in enumerate(imgs):
        r = im.resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(r, ((idx % 2) * tw, (idx // 2) * th))
    sheet.save(os.path.join(out_dir, "05_motion_strip_2x2.png"))
    # Compute pixel delta between frame 1 and frame 4 to prove live animation
    a = imgs[0].resize((160, 90))
    b = imgs[3].resize((160, 90))
    pa, pb = list(a.getdata()), list(b.getdata())
    motion_diff = sum(abs(x[0]-y[0]) + abs(x[1]-y[1]) + abs(x[2]-y[2]) for x, y in zip(pa, pb)) / (len(pa) * 3.0)

peak = Image.open(os.path.join(out_dir, "04_action_peak.png")).convert("RGB")
stat = ImageStat.Stat(peak)
hsv = peak.convert("HSV")
hsv_stat = ImageStat.Stat(hsv)
# Measure non-near-black coverage
small = peak.resize((320, 180))
non_black = sum(1 for r, g, b in small.getdata() if max(r, g, b) > 20) / (320 * 180)
print(json.dumps({
    "meanRgb": [round(x, 1) for x in stat.mean],
    "meanSaturation": round(hsv_stat.mean[1], 1),
    "meanBrightness": round(hsv_stat.mean[2], 1),
    "nonBlackRatio": round(non_black, 3),
    "motionDelta": round(motion_diff, 2),
}))
`;
  const pyRes = spawnSync('python3', ['-c', pyCode, args.outDir], { encoding: 'utf-8' });
  let visualStats = {};
  if (pyRes.status === 0 && pyRes.stdout.trim()) {
    try { visualStats = JSON.parse(pyRes.stdout.trim()); } catch {}
  }

  const report = {
    capturedAt: new Date().toISOString(),
    url: targetUrl,
    consoleErrors,
    pageErrors,
    telemetry,
    visualStats,
    artifacts: {
      title: shot1,
      actionEarly: shot2,
      actionMid: shot3,
      actionPeak: shot4,
      motionStrip: path.join(args.outDir, '05_motion_strip_2x2.png'),
    },
  };
  fs.writeFileSync(path.join(args.outDir, 'telemetry.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
