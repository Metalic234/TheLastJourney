// THE LAST JOURNEY — game loop, player, guardians, atmosphere, cinematics.

import {
  W, H, TAU, clamp, lerp, damp, rgba, mix, vgrad, glow, disc, makeCanvas, hash1,
} from './util.js';
import { drawText, wrapText, textWidth } from './font.js';
import { GIRL, GIRL_SIT, drawGuardian, drawWisp, drawTeen, drawShield, drawDog, drawCrab, drawScorpion, drawSpider, drawSnowGiant, drawDolphin,
  drawTiger, drawWaterDragon, drawRat, drawElf, drawForestFairy, drawLoveGoddess, drawOceanGod } from './sprites.js';
import {
  buildLevel, buildCityScene, buildTopdownScene, groundAt, TOTAL_MEMORIES, LEVEL_COUNT, LEVEL_LIST,
} from './levels.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { SHOP_ITEMS, drawShopOverlay } from './shop.js';

const SPEED = 78;
const GRAV = 330;
const JUMP = 114;
const MAXFALL = 300;
const PW = 6; // player body width
const PH = 18; // player body height
const DASH_SPEED = 250;
const DASH_TIME = 0.18;
const DASH_COOLDOWN = 0.75;
// The peddler's ward: a bar of its own above her life, spent before her body.
const SHIELD_MAX = 26;
// How fast an ice-marked foe still moves.
const foeSpeed = (foe) => (foe && foe.ice > 0 ? 0.55 : 1);
// The peddler's three X powers, and how much harder each one bites.
const POWER_BITE = { fire: 0.15, ice: 0.14, elec: 0.18 };

// The road she saved, and the code that opens the developer's room.
const SAVE_KEY = 'thelastjourney.save.v1';
const DEV_CODE = '234';

function readSave() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.v !== 1 || typeof data.stage !== 'number') return null;
    return data;
  } catch (e) {
    return null;
  }
}

// The quality setting: AUTO lets the game decide, LOW and HIGH are chosen by
// hand. It is kept apart from a road, so it survives a new journey.
const QUALITY_KEY = 'thelastjourney.quality.v1';
function readQuality() {
  try {
    const q = localStorage.getItem(QUALITY_KEY);
    if (q === 'low' || q === 'high' || q === 'auto') return q;
  } catch (e) { /* no store: the default is fine */ }
  return 'auto';
}
function saveQuality(q) {
  try { localStorage.setItem(QUALITY_KEY, q); } catch (e) { /* ignore */ }
}

// Her bar runs purple at full, then down through blue, green, yellow and
// orange to red. At nothing there is no colour left at all: it is black.
function healthColor(frac) {
  if (frac <= 0) return '#000000';
  if (frac >= 0.999) return '#b06cff';
  if (frac > 0.75) return '#4f8dff';
  if (frac > 0.5) return '#4fd06a';
  if (frac > 0.3) return '#ffd84f';
  if (frac > 0.15) return '#ff9838';
  return '#ff4a3c';
}

const SKY = {
  forest: [[0, '#04070e'], [0.35, '#0a1420'], [0.7, '#152838'], [1, '#1e3843']],
  desert: [[0, '#1d2038'], [0.4, '#4a4054'], [0.72, '#8b7280'], [1, '#c9ac93']],
  mountain: [[0, '#050a16'], [0.4, '#101d33'], [0.75, '#1b2c46'], [1, '#2b4059']],
  village: [[0, '#05040a'], [0.35, '#140c14'], [0.65, '#2a1116'], [1, '#4a1a14']],
  city: [[0, '#03040a'], [0.4, '#0a0f1c'], [0.72, '#161d2e'], [1, '#2c2c3e']],
  port: [[0, '#03060c'], [0.42, '#0a1521'], [0.74, '#152534'], [1, '#28394a']],
  mainland: [[0, '#18192d'], [0.38, '#4b3546'], [0.72, '#8b5c55'], [1, '#d99a68']],
  cliffs: [[0, '#0a1c23'], [0.4, '#2f5853'], [0.72, '#6d9581'], [1, '#b3cba9']],
};

const MIST = {
  forest: { color: '#7fb6b6', alpha: 0.055, y: 150, h: 100 },
  desert: { color: '#ffe6c4', alpha: 0.06, y: 160, h: 90 },
  mountain: { color: '#cfe2f4', alpha: 0.075, y: 120, h: 130 },
  village: { color: '#a06a58', alpha: 0.05, y: 140, h: 120 },
  city: { color: '#8fa6c8', alpha: 0.045, y: 150, h: 110 },
  port: { color: '#a8c4dc', alpha: 0.055, y: 132, h: 120 },
  mainland: { color: '#f4c28e', alpha: 0.065, y: 138, h: 112 },
  cliffs: { color: '#b9dcc4', alpha: 0.07, y: 126, h: 126 },
};

// The three powers the road gives her back: Blue and Brown leave her the
// second step and the dash, and the snow giant leaves her the glide.
const POWERS = [
  { id: 'leap', name: 'LEAP', color: '#7fe0a4' },
  { id: 'glide', name: 'GLIDE', color: '#bfe6ff' },
  { id: 'dash', name: 'DASH', color: '#ffb066' },
];
// A phone with little RAM gets the cheaper effects from the first frame. The
// frame-time check in start() catches the rest.
function detectWeakPhone() {
  try {
    if (!/Android/i.test(navigator.userAgent)) return false;
    const mem = navigator.deviceMemory;
    if (typeof mem === 'number' && mem <= 3) return true;
  } catch (e) {
    /* ignore */
  }
  return false;
}

function makeVignette() {
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(W * 0.5, H * 0.52, H * 0.3, W * 0.5, H * 0.52, H * 0.92);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.26)');
  grad.addColorStop(1, 'rgba(0,0,0,0.88)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  return c;
}

// What her X looks like once the peddler's elements are in it: a fireball, a
// purple bolt, or the same bright ice shard she started with — and, when two or
// three elements are in it, a look of its own for the mix.
function drawShardSprite(g, x, y, vx, vy, spin, look) {
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.rotate(Math.atan2(vy, vx) + spin);
  g.globalCompositeOperation = 'lighter';
  if (look === 'fire') {
    // a small ball of flame with its tail behind it
    g.globalAlpha = 0.4;
    g.fillStyle = '#ff6a2c';
    g.fillRect(-21, -3, 19, 6);
    glow(g, 0, 0, 15, '#ffb066', 0.85);
    g.fillStyle = '#ff7a3c';
    g.beginPath();
    g.arc(0, 0, 4.5, 0, TAU);
    g.fill();
    g.fillStyle = '#ffd166';
    g.beginPath();
    g.arc(0.5, 0, 2.6, 0, TAU);
    g.fill();
    g.fillStyle = '#fff6d8';
    g.fillRect(-1, -1, 2, 2);
  } else if (look === 'elec') {
    // a violet bolt, jagged end to end
    glow(g, 0, 0, 13, '#c9a6ff', 0.8);
    g.strokeStyle = '#c9a6ff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-8, 0);
    g.lineTo(-4, -3);
    g.lineTo(0, 1);
    g.lineTo(4, -2);
    g.lineTo(8, 0);
    g.stroke();
    g.strokeStyle = '#f3e8ff';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-7, 0);
    g.lineTo(-4, -2.6);
    g.lineTo(0, 1);
    g.lineTo(4, -1.6);
    g.lineTo(7, 0);
    g.stroke();
  } else if (look === 'mist') {
    // fire and ice at once: a scalding cloud, warm at the core, cold at the
    // edges, with the ember still glowing inside it
    g.globalAlpha = 0.3;
    g.fillStyle = '#cfe4ff';
    g.beginPath();
    g.arc(-12, 1.4, 3.4, 0, TAU);
    g.arc(-16, -1, 2.4, 0, TAU);
    g.arc(-20, 1, 1.8, 0, TAU);
    g.fill();
    g.globalAlpha = 0.82;
    g.fillStyle = '#cde2f4';
    g.beginPath();
    g.arc(-3.4, -1.6, 3.6, 0, TAU);
    g.arc(1.8, 0.6, 3.2, 0, TAU);
    g.arc(-1, 2.8, 2.6, 0, TAU);
    g.arc(-5.4, 1.8, 2.4, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
    glow(g, 0, 0, 14, '#ffdcc8', 0.72);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-0.2, -0.4, 2.0, 0, TAU);
    g.fill();
    g.fillStyle = '#ff9a4c';
    g.beginPath();
    g.arc(1.6, 1.8, 1.7, 0, TAU);
    g.fill();
    g.fillStyle = '#ffe6a8';
    g.fillRect(1.2, 1.2, 1.6, 1.6);
  } else if (look === 'plasma') {
    // the charge sheathed in flame: an orange tail running into a violet bolt
    g.globalAlpha = 0.38;
    g.fillStyle = '#ff6a2c';
    g.fillRect(-23, -2, 18, 4);
    g.globalAlpha = 1;
    glow(g, 0, 0, 16, '#ffb066', 0.62);
    glow(g, 0, 0, 10, '#c9a6ff', 0.72);
    g.strokeStyle = '#ff7a3c';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(-4, -3);
    g.lineTo(0, 1);
    g.lineTo(4, -2);
    g.lineTo(10, 0);
    g.stroke();
    g.strokeStyle = '#c9a6ff';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(-9.5, 0);
    g.lineTo(-4, -2.8);
    g.lineTo(0, 1);
    g.lineTo(4, -1.8);
    g.lineTo(9.5, 0);
    g.stroke();
    g.strokeStyle = '#f3e8ff';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-8, 0);
    g.lineTo(-4, -2.4);
    g.lineTo(0, 1);
    g.lineTo(4, -1.4);
    g.lineTo(8, 0);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fillRect(9, -1.4, 2.4, 2.4);
  } else if (look === 'storm') {
    // ice carrying the charge: a cold blue bolt with crystals riding on it
    glow(g, 0, 0, 14, '#8fd0ff', 0.82);
    g.strokeStyle = '#5cc0ff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-9, 0);
    g.lineTo(-5, -3);
    g.lineTo(-1, 1);
    g.lineTo(3, -2);
    g.lineTo(9, 0);
    g.stroke();
    g.strokeStyle = '#eafaff';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(-8, 0);
    g.lineTo(-5, -2.6);
    g.lineTo(-1, 1);
    g.lineTo(3, -1.6);
    g.lineTo(8, 0);
    g.stroke();
    g.fillStyle = '#dff3ff';
    g.beginPath();
    g.moveTo(1, -9);
    g.lineTo(3.8, -5.8);
    g.lineTo(1, -2.8);
    g.lineTo(-1.6, -5.8);
    g.closePath();
    g.fill();
    g.fillStyle = '#bfe6ff';
    g.beginPath();
    g.moveTo(-13, 2);
    g.lineTo(-11, 4.6);
    g.lineTo(-9, 2);
    g.lineTo(-11, -0.4);
    g.closePath();
    g.fill();
  } else if (look === 'vapour') {
    // all three at once: the flame tail, the violet charge, the cold head
    g.globalAlpha = 0.4;
    g.fillStyle = '#ff6a2c';
    g.fillRect(-26, -2, 15, 4);
    g.globalAlpha = 0.5;
    g.fillStyle = '#d6e9ff';
    g.beginPath();
    g.arc(-17, 0.6, 5, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
    glow(g, 0, 0, 19, '#e8d8ff', 0.9);
    g.strokeStyle = '#e3d0ff';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-11, 0);
    g.lineTo(-5, -3.2);
    g.lineTo(0, 1);
    g.lineTo(5, -2.4);
    g.lineTo(9, 0);
    g.stroke();
    g.fillStyle = '#c9a6ff';
    g.beginPath();
    g.moveTo(-8, -2.2);
    g.lineTo(-5.4, -4.4);
    g.lineTo(-3, -2.4);
    g.lineTo(-5.4, -0.4);
    g.closePath();
    g.fill();
    g.fillStyle = '#eaf7ff';
    g.beginPath();
    g.moveTo(11, 0);
    g.lineTo(8.4, -3);
    g.lineTo(5.6, 0);
    g.lineTo(8.4, 3);
    g.closePath();
    g.fill();
    g.fillStyle = '#8fd0ff';
    g.fillRect(7, -0.8, 2, 1.8);
  } else {
    // the ice shard: cold, white, and unchanged
    glow(g, 0, 0, 12, '#dff3ff', 0.6);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(6, 0);
    g.lineTo(0, -3);
    g.lineTo(-5, 0);
    g.lineTo(0, 3);
    g.closePath();
    g.fill();
    g.fillStyle = '#bdeaff';
    g.fillRect(-3, -1, 5, 2);
  }
  g.restore();
}

function makeGrain(seed) {
  const c = makeCanvas(180, 150);
  const g = c.getContext('2d');
  const img = g.createImageData(180, 150);
  let s = seed;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const v = (s >> 16) & 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 26 + ((s >> 8) & 15);
  }
  g.putImageData(img, 0, 0);
  return c;
}

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.input = new Input();
    this.audio = new AudioEngine();

    this.mode = 'menu';
    this.time = 0;
    this.titleT = 0;
    // The menu that greets her: its page, the row under the cursor, and the
    // two things kept for the session rather than the road.
    this.menuPage = 'root';
    this.menuIndex = 0;
    this.menuNotice = null;
    this.menuNoticeT = 0;
    this.devMode = false;
    this.devDigits = ['', '', ''];
    this.devSlot = 0;
    this.devWrong = false;
    this.devShake = 0;
    this.saveData = readSave();
    this.savedFlash = 0;
    this.level = null;
    this.levelIndex = 0;
    this.found = new Set();
    this.nearby = null;
    this.note = null;
    this.card = null;
    this.hintT = 0;
    this.paused = false;
    this.pauseIndex = 0;
    this.fade = 0;
    this.fadeTarget = 0;
    this.frozen = true;
    this.finale = null;
    this.bossBattle = null;
    this.ending = null;
    this.powers = new Set();
    this.souls = 0;
    this.stamina = 100;
    this.staminaMax = 100;
    this.winded = false;
    this.lifeHP = null;
    this.lifeMax = 100;
    this.soulPops = [];
    this.bought = new Map();
    this.shop = null;
    this.shopNear = false;
    this.shopGiven = false;
    // The brown and blue pickups of the first road, and the ride they unlock.
    this.stageItems = [];
    this.rideTokens = { ride: false, fly: false };
    this.ride = null;
    this.pickup = null;
    this.dashT = 0;
    this.dashCd = 0;
    this.memorySurge = null;
    this.timeline = null;
    this.mutedNotice = 0;
    this.cityScene = null;
    this.lookout = null;
    this.lookedOut = false;
    this.climbEpilogue = false;
    this.voyage = null;
    this.combat = null;
    this.whale = null;
    this.whaleDone = false;
    this.dolphins = [];
    this.dolphinBridgesDone = new Set();
    this.bob = 0;
    this.topdown = null;
    this.gardenKeepers = [];
    this.gardenFight = null;

    this.cam = { x: 0, y: 0 };
    this.player = { x: 0, y: 0, vx: 0, vy: 0, facing: 1, onGround: true, anim: 0, stepT: 0 };
    this.guardians = [];
    this.particles = [];
    this.vignette = makeVignette();
    this.grain = [makeGrain(12345), makeGrain(98765)];
    // The grain used to be drawn as twelve shifted tiles on every frame. Two
    // screen-sized copies cost one draw call each and look the same.
    this.grainFull = this.grain.map((tile) => {
      const c = makeCanvas(W, H);
      const gg = c.getContext('2d');
      for (let ty = 0; ty < Math.ceil(H / 150); ty++) {
        for (let tx = 0; tx < Math.ceil(W / 180); tx++) gg.drawImage(tile, tx * 180, ty * 150);
      }
      return c;
    });
    this.skyCache = null;
    this.fogCache = null;
    // Weak phones (small RAM, or a measured slow frame time) get fewer
    // full-screen effects and a steady 30 frames a second.
    this.quality = readQuality();
    this.autoLow = false;
    this.lowFx = this.quality === 'low'
      || (this.quality === 'auto' && detectWeakPhone());
    this.slowRun = 0;
    this.loopErrorLogged = false;
    this.lastStepAt = 0;

    this.loadTitleScene();
  }

  // ---------------------------------------------------------------- setup
  loadTitleScene() {
    this.level = buildLevel(0);
    const px = 940;
    this.player = {
      x: px, y: groundAt(this.level, px), vx: 0, vy: 0, facing: 1, onGround: true, anim: 0, stepT: 0,
    };
    this.cam.x = clamp(px - W * 0.44, 0, this.level.width - W);
    this.guardians = this.makeGuardians(px);
    this.particles.length = 0;
    this.titleT = 0;
  }

  makeGuardians(px) {
    const gy = (x) => groundAt(this.level, x);
    return [
      {
        x: px - 52, y: gy(px - 52) - 22, off: 52, hover: 22, hoverCur: 22,
        phase: 0.7, ember: 0, lean: 0, sweepCd: 0,
      },
      {
        x: px - 104, y: gy(px - 104) - 36, off: 104, hover: 36, hoverCur: 36,
        phase: 2.4, ember: 0, lean: 0, sweepCd: 0,
      },
    ];
  }

  loadLevel(index) {
    this.levelIndex = index;
    this.level = buildLevel(index);
    const p = this.level.spawnX;
    this.player = {
      x: p,
      y: groundAt(this.level, p),
      vx: 0,
      vy: 0,
      facing: 1,
      onGround: true,
      anim: 0,
      stepT: 0,
    };
    this.cam.x = clamp(p - W * 0.4, 0, Math.max(0, this.level.width - W));
    this.checkpointX = p;
    this.guardians = this.makeGuardians(p);
    this.particles.length = 0;
    this.nearby = null;
    this.shop = null;
    this.shopNear = false;
    this.stamina = this.staminaMax;
    this.winded = false;
    this.finale = null;
    this.bossBattle = null;
    this.dashT = 0;
    this.dashCd = 0;
    this.lookout = null;
    this.lookedOut = false;
    this.climbEpilogue = false;
    this.voyage = null;
    this.combat = null;
    this.whale = null;
    this.whaleDone = false;
    this.dolphins = [];
    this.dolphinBridgesDone = new Set();
    this.hintT = 0;
    this.audio.applyBiome(this.moodBiome());
    this.showCard(this.level);
    if (this.level.hostile) this.initWilds();
    // The first road has no stall: the peddler waits where the road splits.
    this.openStallIfLater(index);
    this.openSoulPurse(this.level);
    // A gift she has not used yet stays in her hand: a new road does not take
    // the SIT or FLY button away.
    this.ride = null;
    this.pickup = null;
    // The first road hides three gifts: brown and blue open the ghost ride,
    // and green fills her whole life bar.
    this.stageItems = index === 0 ? [
      { id: 'brown', x: 1180, color: '#b07a4a' },
      { id: 'blue', x: 1224, color: '#7fb8ff' },
      { id: 'green', x: 2480, color: '#7fe0a4' },
    ].map((it) => ({ ...it, y: groundAt(this.level, it.x) - 16, taken: false })) : [];
  }

  showCard(level) {
    this.card = { numeral: level.numeral, title: level.name, t: 0, dur: 5.4 };
  }

  async startGame() {
    this.found.clear();
    this.powers.clear();
    this.souls = 0;
    this.soulPurse = null;
    this.soulEvents = 0;
    this.stamina = this.staminaMax;
    this.winded = false;
    this.lifeHP = null;
    this.shieldHP = null;
    this.soulPops = [];
    this.bought.clear();
    this.shop = null;
    this.shopNear = false;
    this.shopGiven = false;
    this.mode = 'play';
    this.ending = null;
    this.finale = null;
    this.bossBattle = null;
    this.topdown = null;
    this.gardenKeepers = [];
    this.gardenFight = null;
    this.note = null;
    this.paused = false;
    this.fade = 1;
    this.fadeTarget = 0;
    this.frozen = false;
    this.hintT = 0;
    this.storyMetal = false;
    this.loadLevel(0);
    try {
      await this.audio.start();
      this.audio.applyBiome(this.moodBiome());
    } catch (e) {
      /* audio is optional */
    }
  }

  // A death returns her to the beginning of the stage she died in, not the
  // beginning of the journey. Memories and powers already found stay found.
  retryStage() {
    const index = this.levelIndex;
    this.mode = 'play';
    this.ending = null;
    this.finale = null;
    this.bossBattle = null;
    this.note = null;
    this.paused = false;
    this.fade = 1;
    this.fadeTarget = 0;
    this.frozen = false;
    this.lifeHP = null;
    this.shieldHP = null;
    this.stamina = this.staminaMax;
    this.winded = false;
    this.loadLevel(index);
    this.audio.applyBiome(this.moodBiome());
    this.audio.play('transition');
  }

  // The last street works the same way: retry the fight, not the journey.
  retryFinale() {
    this.mode = 'play';
    this.ending = null;
    this.finale = null;
    this.bossBattle = null;
    this.note = null;
    this.paused = false;
    this.fade = 1;
    this.fadeTarget = 0;
    this.frozen = false;
    // Her last breath stopped at nothing. Going back to the street gives it
    // back whole, or the retry would start her at zero and die on the first
    // frame — which is what left her X with nowhere to go.
    this.lifeHP = null;
    this.beginFinale();
  }

  // ------------------------------------------------------------- the menu
  // The pause screen is a real menu. The one that matters is RESTART THIS
  // ROAD: a dragon fight that has gone wrong used to cost the whole stage,
  // and there is no way back to the title short of reloading the page.
  // The row list lives in one place so the draw and the input agree.
  pauseRows() {
    return [
      { id: 'resume', label: 'RESUME' },
      { id: 'save', label: 'SAVE GAME', value: this.savedFlash > 0 ? 'SAVED' : 'PRESS E' },
      { id: 'restart', label: 'RESTART THIS ROAD' },
      { id: 'sound', label: 'SOUND', value: this.audio.muted ? 'OFF' : 'ON' },
      { id: 'menu', label: 'QUIT TO THE MENU' },
    ];
  }

  openPause() {
    this.paused = true;
    this.pauseIndex = 0;
    this.saveData = readSave();
    this.savedFlash = 0;
    this.audio.setBeam(false);
    this.audio.play('whisper');
  }

  resumeRoad() {
    this.paused = false;
    this.audio.play('whisper');
  }

  qualityLabel() {
    return this.quality === 'low' ? 'LOW' : this.quality === 'high' ? 'HIGH' : 'AUTO';
  }

  // AUTO -> LOW -> HIGH -> AUTO. LOW removes the heavy effects and holds about
  // 30 frames a second; HIGH always draws everything.
  cycleQuality() {
    const order = ['auto', 'low', 'high'];
    this.quality = order[(order.indexOf(this.quality) + 1) % order.length];
    saveQuality(this.quality);
    this.lowFx = this.quality === 'low'
      || (this.quality === 'auto' && (this.autoLow || detectWeakPhone()));
    this.notice(`QUALITY ${this.qualityLabel()}`);
    this.audio.play('step');
  }

  toggleSound() {
    const m = this.audio.toggleMute();
    this.mutedNotice = 2.2;
    if (!m) this.audio.play('whisper');
    return m;
  }

  updatePause() {
    const rows = this.pauseRows();
    const n = rows.length;
    this.pauseIndex = clamp(this.pauseIndex || 0, 0, n - 1);

    if (this.input.pressed('up') || this.input.pressed('left')) {
      this.pauseIndex = (this.pauseIndex + n - 1) % n;
      this.audio.play('step');
    }
    if (this.input.pressed('down') || this.input.pressed('right')) {
      this.pauseIndex = (this.pauseIndex + 1) % n;
      this.audio.play('step');
    }

    // R used to begin the whole journey again. It restarts this road now,
    // because that is the thing she actually wants out of a bad fight.
    if (this.input.consume('restart')) {
      this.restartRoad();
      return;
    }
    if (!this.input.consume('interact')) return;

    switch (rows[this.pauseIndex].id) {
      case 'resume':
        this.resumeRoad();
        break;
      case 'restart':
        this.restartRoad();
        break;
      case 'save': {
        const ok = this.saveNow();
        this.savedFlash = 2.2;
        this.menuNotice = ok ? 'THE ROAD IS KEPT' : 'THE ROAD COULD NOT BE KEPT';
        this.menuNoticeT = 2.2;
        this.audio.play(ok ? 'memory' : 'whisper');
        break;
      }
      case 'sound':
        this.toggleSound();
        break;
      default:
        this.quitToTitle();
        break;
    }
  }

  // Back to the start of the road she is standing on, with her breath whole
  // and everything else — souls, powers, ward — left exactly as it was.
  restartRoad() {
    this.paused = false;
    this.pauseIndex = 0;
    // The garden is its own place, so a pause there begins it again rather
    // than sending her back to the end of the green road.
    if (this.topdown) { this.restartGarden(); return; }
    // The last street is a scene, not a road: there the fight is retried.
    // The finale flag lives on the village road that leads to it, so asking
    // the level alone answers the wrong question — it sent a pause on the last
    // street back to the village, and a pause on the village into the fight.
    const inLastStreet = !!this.bossBattle || !!this.finale
      || (!!this.cityScene && this.level === this.cityScene);
    if (inLastStreet) this.retryFinale();
    else this.retryStage();
  }

  // Out of the run entirely. startGame() resets the journey itself; this
  // clears what belongs to it so the title screen is honest about the state.
  quitToTitle() {
    this.paused = false;
    this.pauseIndex = 0;
    this.mode = 'menu';
    this.menuPage = 'root';
    this.menuIndex = 0;
    this.menuNotice = null;
    this.menuNoticeT = 0;
    this.savedFlash = 0;
    this.saveData = readSave();
    this.titleT = 0;
    this.ending = null;
    this.finale = null;
    this.bossBattle = null;
    this.combat = null;
    this.voyage = null;
    this.shop = null;
    this.shopNear = false;
    this.shopGiven = false;
    this.note = null;
    this.card = null;
    this.lookout = null;
    this.cityScene = null;
    this.timeline = null;
    this.memorySurge = null;
    this.whale = null;
    this.whaleDone = false;
    this.dolphins = [];
    this.dolphinBridgesDone.clear();
    this.topdown = null;
    this.gardenKeepers = [];
    this.gardenFight = null;
    this.lookedOut = false;
    this.climbEpilogue = false;
    this.storyMetal = false;
    this.frozen = true;
    this.fade = 1;
    this.fadeTarget = 0;
    this.loadTitleScene();
    this.audio.setBeam(false);
    this.audio.applyBiome('forest');
    this.audio.play('whisper');
  }

  // ------------------------------------------------------------ main menu
  // The game opens here now. A new journey, the road she saved, the options
  // behind which the developer's room waits, or the way out.
  menuRows() {
    if (this.menuPage === 'options') {
      return [
        { id: 'sound', label: 'SOUND', value: this.audio.muted ? 'OFF' : 'ON' },
        { id: 'quality', label: 'QUALITY', value: this.qualityLabel() },
        { id: 'dev', label: 'DEVELOPER MODE', value: this.devMode ? 'ON' : 'OFF' },
        ...(this.devMode ? [{ id: 'stages', label: 'STAGE SELECT', value: 'OPEN' }] : []),
        { id: 'back', label: 'BACK' },
      ];
    }
    return [
      { id: 'new', label: 'START NEW' },
      { id: 'load', label: 'LOAD', value: this.saveData ? this.saveLabel() : 'EMPTY' },
      { id: 'options', label: 'OPTIONS' },
      { id: 'exit', label: 'EXIT' },
    ];
  }

  saveLabel() {
    const d = this.saveData;
    if (!d) return 'EMPTY';
    if (d.garden) return 'X';
    return LEVEL_LIST[d.stage] ? LEVEL_LIST[d.stage].numeral : 'I';
  }

  notice(text) {
    this.menuNotice = text;
    this.menuNoticeT = 2.4;
  }

  startNew() {
    this.menuPage = 'root';
    this.menuIndex = 0;
    this.savedFlash = 0;
    this.startGame();
  }

  exitGame() {
    // On the desktop build this closes the window; a browser refuses, so it
    // leaves a plain farewell rather than pretending.
    const neu = typeof window !== 'undefined' ? window.Neutralino : null;
    try {
      if (neu && neu.app && typeof neu.app.exit === 'function') neu.app.exit();
    } catch (e) { /* the browser has no window to close */ }
    try {
      if (typeof window !== 'undefined') window.close();
    } catch (e) { /* not ours to close */ }
    this.mode = 'closed';
  }

  // Every road, and the garden at the end of them, open from the first press.
  devStages() {
    const list = LEVEL_LIST.map((l, i) => ({ index: i, numeral: l.numeral, name: l.name }));
    list.push({ garden: true, numeral: 'X', name: 'THE STONE GARDEN' });
    return list;
  }

  devStart(entry) {
    this.devMode = true;
    this.menuPage = 'root';
    this.menuIndex = 0;
    this.devWrong = false;
    this.devShake = 0;
    this.startGame();
    this.devMode = true;
    if (entry.garden) {
      this.loadLevel(LEVEL_COUNT - 1);
      this.beginTopdown();
    } else {
      this.loadLevel(clamp(entry.index, 0, LEVEL_COUNT - 1));
    }
    this.souls = 9999;
    this.mode = 'play';
    this.paused = false;
  }

  openPassword() {
    this.menuPage = 'password';
    this.menuIndex = 0;
    this.devDigits = ['', '', ''];
    this.devSlot = 0;
    this.devWrong = false;
    this.devShake = 0;
    this.notice('');
    this.audio.play('power');
  }

  devDigit(d) {
    this.devDigits[this.devSlot] = d;
    this.devSlot = Math.min(2, this.devSlot + 1);
    this.audio.play('step');
  }

  devNudge(dir) {
    const cur = this.devDigits[this.devSlot] === '' ? 0 : Number(this.devDigits[this.devSlot]);
    this.devDigits[this.devSlot] = String((cur + dir + 10) % 10);
    this.audio.play('step');
  }

  submitDevCode() {
    if (this.devDigits.join('') === DEV_CODE) {
      this.devMode = true;
      this.menuPage = 'stages';
      this.menuIndex = 0;
      this.devWrong = false;
      this.audio.play('power');
      return;
    }
    this.devWrong = true;
    this.devShake = 1;
    this.notice('THAT IS NOT THE CODE');
    this.audio.play('whisper');
  }

  updateMenu(dt) {
    if (this.menuNoticeT > 0) this.menuNoticeT -= dt;
    this.devShake = Math.max(0, this.devShake - dt * 3);
    if (this.menuPage === 'password') {
      this.updatePassword(dt);
      return;
    }

    const staging = this.menuPage === 'stages';
    const rows = staging ? this.devStages() : this.menuRows();
    const total = staging ? rows.length + 1 : rows.length;
    this.menuIndex = clamp(this.menuIndex || 0, 0, total - 1);

    if (staging) {
      if (this.input.pressed('up')) this.menuIndex = Math.max(0, this.menuIndex - 3);
      if (this.input.pressed('down')) this.menuIndex = Math.min(total - 1, this.menuIndex + 3);
      if (this.input.pressed('left')) this.menuIndex = (this.menuIndex + total - 1) % total;
      if (this.input.pressed('right')) this.menuIndex = (this.menuIndex + 1) % total;
      if (this.input.pressed('up') || this.input.pressed('down')
        || this.input.pressed('left') || this.input.pressed('right')) this.audio.play('step');
    } else {
      if (this.input.pressed('up') || this.input.pressed('left')) {
        this.menuIndex = (this.menuIndex + total - 1) % total;
        this.audio.play('step');
      }
      if (this.input.pressed('down') || this.input.pressed('right')) {
        this.menuIndex = (this.menuIndex + 1) % total;
        this.audio.play('step');
      }
    }

    if (this.input.consume('pause') && this.menuPage !== 'root') {
      this.menuPage = 'root';
      this.menuIndex = 0;
      this.devWrong = false;
      this.audio.play('whisper');
      return;
    }
    if (!this.input.consume('interact')) return;

    if (staging) {
      if (this.menuIndex >= rows.length) {
        this.menuPage = 'options';
        this.menuIndex = 0;
        this.audio.play('whisper');
        return;
      }
      this.devStart(rows[this.menuIndex]);
      return;
    }

    const row = rows[this.menuIndex];
    switch (row.id) {
      case 'new':
        this.startNew();
        break;
      case 'load':
        this.loadFromSave();
        break;
      case 'options':
        this.menuPage = 'options';
        this.menuIndex = 0;
        this.audio.play('power');
        break;
      case 'exit':
        this.exitGame();
        break;
      case 'sound':
        this.toggleSound();
        break;
      case 'quality':
        this.cycleQuality();
        break;
      case 'dev':
        if (this.devMode) {
          this.devMode = false;
          this.notice('DEVELOPER MODE OFF');
          this.menuIndex = 0;
          this.audio.play('whisper');
        } else {
          this.openPassword();
        }
        break;
      case 'stages':
        this.menuPage = 'stages';
        this.menuIndex = 0;
        this.audio.play('power');
        break;
      default:
        this.menuPage = 'root';
        this.menuIndex = 0;
        this.audio.play('whisper');
        break;
    }
  }

  updatePassword(dt) {
    for (const code of this.input.takeRaw()) {
      if (code.startsWith('Digit') || code.startsWith('Numpad')) {
        const d = code.slice(-1);
        if (/^[0-9]$/.test(d)) this.devDigit(d);
      } else if (code === 'Backspace') {
        this.devSlot = Math.max(0, this.devSlot - 1);
        this.devDigits[this.devSlot] = '';
        this.audio.play('step');
      }
    }
    if (this.input.pressed('left')) this.devSlot = (this.devSlot + 2) % 3;
    if (this.input.pressed('right')) this.devSlot = (this.devSlot + 1) % 3;
    if (this.input.pressed('left') || this.input.pressed('right')) this.audio.play('step');
    if (this.input.pressed('up')) this.devNudge(1);
    if (this.input.pressed('down')) this.devNudge(-1);

    if (this.input.consume('pause')) {
      this.menuPage = 'options';
      this.menuIndex = 0;
      this.devWrong = false;
      this.audio.play('whisper');
      return;
    }
    if (this.input.consume('interact')) this.submitDevCode();
  }

  // ---------------------------------------------------------- saving a road
  // The purse, the memories, the wares and the place she stands, kept in the
  // browser's own store so the journey can be picked up cold.
  heroHPNow() {
    if (this.bossBattle) return this.bossBattle.hero.hp;
    if (this.combat) return this.combat.hp;
    if (this.lifeHP != null) return this.lifeHP;
    return null;
  }

  // The road's living things, kept where they stand: what is already down
  // stays down, and what she has already hurt does not come back whole. A
  // glade's keeper is stored by its place in the queue, so a road that holds
  // three of them resumes on the one she was fighting rather than on the first.
  wildsSave() {
    const c = this.combat;
    if (!c) return null;
    const pack = (foes) => foes.map((foe) => ({
      alive: !!foe.alive,
      hp: Math.max(0, foe.hp),
    }));
    const b = c.boss;
    return {
      dogs: pack(c.dogs),
      spiders: pack(c.spiders),
      crabs: pack(c.crabs),
      rats: pack(c.rats),
      elves: pack(c.elves),
      boss: b ? {
        index: Math.max(0, (c.bossTotal || 1) - 1 - (c.bossQueue ? c.bossQueue.length : 0)),
        hp: Math.max(0, b.hp),
        alive: !!b.alive,
        active: !!b.active,
        started: !!c.bossStarted,
        defeated: !!c.bossDefeated,
      } : null,
    };
  }

  restoreWilds(data) {
    const c = this.combat;
    if (!c || !data) return;
    const unpack = (foes, saved) => {
      if (!Array.isArray(saved)) return;
      for (let i = 0; i < foes.length && i < saved.length; i++) {
        const s = saved[i];
        const foe = foes[i];
        if (!s || !foe) continue;
        foe.alive = !!s.alive;
        if (typeof s.hp === 'number') foe.hp = clamp(s.hp, 0, foe.maxHp);
      }
    };
    unpack(c.dogs, data.dogs);
    unpack(c.spiders, data.spiders);
    unpack(c.crabs, data.crabs);
    unpack(c.rats, data.rats);
    unpack(c.elves, data.elves);

    const saved = data.boss;
    if (!saved) return;
    const L = this.level;
    const queue = L.bosses && L.bosses.length ? L.bosses : (L.boss ? [L.boss] : []);
    if (!queue.length) return;
    const index = clamp(Math.round(saved.index) || 0, 0, queue.length - 1);
    const current = Math.max(0, (c.bossTotal || 1) - 1 - (c.bossQueue ? c.bossQueue.length : 0));
    // Only rebuild the queue when the save came from a later keeper; a fight
    // that had not begun yet keeps the boss the level just made.
    if (index !== current || !c.boss) {
      c.bossQueue = queue.slice(index + 1);
      c.bossTotal = queue.length;
      c.boss = this.makeBoss(queue[index]);
    }
    const b = c.boss;
    if (!b) return;
    c.bossStarted = !!saved.started;
    c.bossDefeated = !!saved.defeated;
    if (c.bossDefeated) {
      // The way on stays open: a keeper already put down is not raised again.
      b.alive = false;
      b.active = false;
      b.hp = 0;
      return;
    }
    if (typeof saved.hp === 'number') b.hp = clamp(saved.hp, 0, b.maxHp);
    b.alive = !!saved.alive;
    b.active = b.alive && !!saved.active;
    if (b.active) {
      // She lands back in the arena with a breath before the next blow.
      b.intro = Math.max(b.intro || 0, 0.5);
      b.attackCd = Math.max(b.attackCd || 0, 1.1);
      b.spellCd = Math.max(b.spellCd || 0, 1.1);
    }
  }

  // The last gate, kept as it stands: red and yellow keep the breath she had
  // already taken from them, and a gate that opened stays open.
  gardenSave() {
    const gf = this.gardenFight;
    if (!this.topdown || !gf) return null;
    return {
      started: !!gf.started,
      cleared: !!gf.cleared,
      bosses: gf.bosses.map((b) => ({ alive: !!b.alive, hp: Math.max(0, b.hp) })),
    };
  }

  restoreGarden(data) {
    const gf = this.gardenFight;
    if (!gf || !data) return;
    gf.started = !!data.started;
    gf.cleared = !!data.cleared;
    if (Array.isArray(data.bosses)) {
      for (let i = 0; i < gf.bosses.length && i < data.bosses.length; i++) {
        const s = data.bosses[i];
        const b = gf.bosses[i];
        if (!s || !b) continue;
        b.alive = !!s.alive;
        if (typeof s.hp === 'number') b.hp = clamp(s.hp, 0, b.maxHp);
      }
    }
    if (gf.cleared) {
      for (const b of gf.bosses) b.alive = false;
      gf.banner = 0;
    }
    // A begun fight resumes with the breath the save holds, not a fresh one.
    // A save taken at her last breath resumes the fall instead of leaving her
    // standing in the gate with nothing left to lose.
    if (gf.started) {
      gf.hero = this.heroVitals();
      gf.hero.invuln = 0;
      if (gf.hero.hp <= 0) gf.down = 1.7;
    }
  }

  // The last street is a scene of its own: the walk to her place, then the
  // duel with Blue and Brown. A save made there keeps the fight where it stood
  // instead of putting her back on the road before it.
  streetSave() {
    if (this.bossBattle) {
      const battle = this.bossBattle;
      return {
        x: this.player.x,
        phase: battle.phase,
        defeated: battle.defeated,
        brownEngaged: !!battle.brownEngaged,
        finish: !!battle.finish,
        bosses: battle.bosses.map((b) => ({
          kind: b.kind, hp: Math.max(0, b.hp), alive: !!b.alive, escaped: !!b.escaped, x: b.x,
        })),
      };
    }
    if (this.finale) return { cinematic: true };
    return null;
  }

  restoreLastStreet(data) {
    if (!this.cityScene) this.cityScene = buildCityScene();
    this.level = this.cityScene;
    this.combat = null;
    this.shop = null;
    this.shopNear = false;
    this.nearby = null;
    this.card = null;
    const x = typeof data.x === 'number'
      ? clamp(data.x, 24, this.level.width - 24)
      : this.level.arenaX - 74;
    this.player.x = x;
    this.player.y = groundAt(this.level, x);
    this.guardians = this.makeGuardians(x);
    this.beginBossBattle(x);
    const battle = this.bossBattle;
    battle.phase = data.phase === 'brown' ? 'brown' : 'blue';
    battle.defeated = Math.max(0, Math.round(data.defeated) || 0);
    if (Array.isArray(data.bosses)) {
      for (const saved of data.bosses) {
        const b = battle.bosses.find((entry) => entry.kind === saved.kind);
        if (!b) continue;
        if (typeof saved.hp === 'number') b.hp = clamp(saved.hp, 0, b.maxHp);
        b.alive = !!saved.alive;
        b.escaped = !!saved.escaped;
        if (typeof saved.x === 'number') {
          b.x = clamp(saved.x, 24, this.level.width - 24);
          b.y = groundAt(this.level, b.x);
        }
      }
    }
    battle.brownEngaged = !!data.brownEngaged;
    if (battle.brownEngaged) {
      const brown = battle.bosses.find((entry) => entry.kind === 'brown');
      if (brown) {
        brown.slamClock = 1.9;
        brown.slamRecover = 0;
      }
    }
    if (data.finish) {
      const brown = battle.bosses.find((entry) => entry.kind === 'brown');
      if (brown) {
        brown.hp = 0;
        brown.alive = false;
        this.beginBrownFinish(brown);
      }
    }
    this.cam.x = clamp(x - W * 0.24 + 28, 0, Math.max(0, this.level.width - W));
  }

  // The purse a road pays out of, and what is left of it. Loading without
  // this would give the stage a new purse, and every fallen foe could be
  // killed a second time for souls it had already paid.
  restoreSoulPurse(data) {
    if (!data) return;
    if (typeof data.soulPurse === 'number') this.soulPurse = Math.max(0, data.soulPurse);
    if (typeof data.soulPurseStart === 'number') {
      this.soulPurseStart = Math.max(0, data.soulPurseStart);
    }
    if (typeof data.soulEvents === 'number') this.soulEvents = Math.max(0, data.soulEvents);
  }

  saveNow() {
    if (!this.level) return false;
    const hp = this.heroHPNow();
    const data = {
      v: 1,
      at: Date.now(),
      stage: this.levelIndex,
      dev: this.devMode,
      souls: this.souls,
      found: [...this.found],
      powers: [...this.powers],
      bought: [...this.bought.entries()],
      lifeHP: typeof hp === 'number' ? hp : null,
      shieldHP: typeof this.shieldHP === 'number' ? this.shieldHP : null,
      // The road itself, not only her: what is still standing on it, and
      // what is left in the purse it pays out of.
      soulPurse: this.soulPurse,
      soulPurseStart: this.soulPurseStart,
      soulEvents: this.soulEvents,
      wilds: this.wildsSave(),
      gardenFight: this.gardenSave(),
      street: this.streetSave(),
    };
    if (this.topdown) {
      data.garden = true;
      data.x = this.player.x;
      data.y = this.player.y;
    } else {
      data.x = this.player.x;
    }
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.saveData = data;
      return true;
    } catch (e) {
      return false;
    }
  }

  async loadFromSave() {
    const data = readSave();
    if (!data) {
      this.notice('NO SAVED ROAD');
      this.audio.play('whisper');
      return;
    }
    this.saveData = data;
    const hp = data.lifeHP;
    const shield = data.shieldHP;
    await this.startGame();
    this.mode = 'play';
    this.found = new Set(Array.isArray(data.found) ? data.found : []);
    this.powers = new Set(Array.isArray(data.powers) ? data.powers : []);
    this.bought = new Map(Array.isArray(data.bought) ? data.bought : []);
    this.souls = data.souls || 0;
    this.devMode = !!data.dev;
    this.stamina = this.staminaMax;
    this.winded = false;
    this.lifeHP = typeof hp === 'number' ? hp : null;
    this.shieldHP = typeof shield === 'number' ? shield : null;
    this.savedFlash = 0;

    if (data.street) {
      // The last street, either the walk to her place or the duel itself.
      // The road's fight is left behind here, as it is in beginFinale, and
      // the road she came by is kept for the save label.
      this.levelIndex = clamp(Math.round(data.stage) || 0, 0, LEVEL_COUNT - 1);
      this.combat = null;
      this.shop = null;
      this.shopNear = false;
      if (data.street.cinematic) this.beginFinale();
      else this.restoreLastStreet(data.street);
    } else if (data.garden) {
      this.loadLevel(LEVEL_COUNT - 1);
      this.beginTopdown();
      // beginTopdown gives her a whole breath; the saved one is put back.
      this.lifeHP = typeof hp === 'number' ? hp : this.lifeMax;
      this.shieldHP = typeof shield === 'number' ? shield : null;
      if (typeof data.x === 'number') this.player.x = clamp(data.x, 16, this.topdown.w - 16);
      if (typeof data.y === 'number') this.player.y = clamp(data.y, 16, this.topdown.h - 16);
      this.cam.x = clamp(this.player.x - W / 2, 0, Math.max(0, this.topdown.w - W));
      this.cam.y = clamp(this.player.y - H * 0.58, 0, Math.max(0, this.topdown.h - H));
      this.restoreGarden(data.gardenFight);
      this.restoreSoulPurse(data);
    } else {
      this.loadLevel(clamp(Math.round(data.stage) || 0, 0, LEVEL_COUNT - 1));
      if (typeof data.x === 'number') {
        const x = clamp(data.x, 8, this.level.width - 8);
        this.player.x = x;
        this.player.y = groundAt(this.level, x);
        this.checkpointX = x;
        this.cam.x = clamp(x - W * 0.4, 0, Math.max(0, this.level.width - W));
      }
      this.restoreWilds(data.wilds);
      this.restoreSoulPurse(data);
    }
    this.mode = 'play';
    this.paused = false;
    this.menuPage = 'root';
    this.hintT = 0;
    this.card = {
      numeral: this.level ? this.level.numeral : 'I',
      title: 'THE ROAD RESUMES',
      t: 0,
      dur: 3.2,
    };
    this.audio.applyBiome(this.moodBiome());
    this.audio.play('power');
  }

  // ---------------------------------------------------------------- loop
  start() {
    this.last = performance.now();
    const step = (now) => {
      requestAnimationFrame(step);
      const elapsedMs = now - this.last;
      // In low-FX mode hold about 30 frames a second: a slow phone renders
      // half the frames instead of falling behind on every one.
      if (this.lowFx && elapsedMs < 28) return;
      this.last = now;
      const dt = Math.min(0.05, Math.max(0, elapsedMs / 1000));
      try {
        this.update(dt);
        this.render();
      } catch (err) {
        // One bad frame must never stop the journey.
        if (!this.loopErrorLogged) {
          this.loopErrorLogged = true;
          console.error('frame skipped:', err);
        }
      }
      this.input.endFrame();
      // Adapt to a phone that cannot keep up, instead of stuttering forever.
      // Only AUTO does this: a hand-picked LOW or HIGH stays where it is put.
      if (this.quality === 'auto' && !this.lowFx) {
        this.slowRun = elapsedMs > 22 ? this.slowRun + 1 : Math.max(0, this.slowRun - 1);
        if (this.slowRun > 45) {
          this.lowFx = true;
          this.autoLow = true;
        }
      }
    };
    requestAnimationFrame(step);
  }

  update(dt) {
    this.time += dt;
    if (this.memorySurge) {
      this.memorySurge.t += dt;
      if (this.memorySurge.t > 1.6) this.memorySurge = null;
    }
    if (this.pickup) {
      this.pickup.t += dt;
      if (this.pickup.t > 3.4) this.pickup = null;
    }
    for (const pop of this.soulPops) pop.t += dt;
    this.soulPops = this.soulPops.filter((pop) => pop.t < 1.1);
    this.audio.update();
    this.fade = this.approach(this.fade, this.fadeTarget, dt * 1.7);
    if (this.mutedNotice > 0) this.mutedNotice -= dt;
    if (this.card) {
      this.card.t += dt;
      if (this.card.t > this.card.dur) this.card = null;
    }
    this.updateTimeline(dt);

    if (this.input.consume('mute')) this.toggleSound();
    if (this.savedFlash > 0) this.savedFlash -= dt;
    // The developer keeps their purse: it is topped up, never spent away.
    if (this.mode === 'play' && this.devMode) this.souls = Math.max(this.souls, 9999);

    if (this.mode === 'closed') {
      // A browser will not close its own tab: the farewell screen is a door
      // back for anyone who did not mean to leave.
      if (this.input.consume('pause') || this.input.consume('interact')) this.quitToTitle();
      return;
    }

    if (this.mode === 'menu' || this.mode === 'title') {
      this.mode = 'menu';
      this.titleT += dt;
      this.emitAmbient(dt);
      this.updateParticles(dt);
      this.updateGuardians(dt, true);
      this.updateMenu(dt);
      return;
    }

    if (this.mode === 'ending') {
      this.emitAmbient(dt);
      this.updateParticles(dt);
      this.ending.t += dt;
      if (this.ending.t > 3 && (this.input.pressed('restart') || this.input.pressed('interact'))) {
        if (this.ending.retryFinale) this.retryFinale();
        else if (this.ending.retry) this.retryStage();
        else this.startGame();
      }
      return;
    }

    if (this.voyage) {
      this.updateVoyage(dt);
      this.updateParticles(dt);
      return;
    }

    // An open shop window owns the frame: no pause, no walking, no fighting.
    if (this.shop && this.shop.open) {
      this.updateShop(dt);
      this.updateParticles(dt);
      return;
    }

    // ESC / P is the door in and out of the menu, and the touch overlay's
    // pause button drives the same action.
    if (this.input.consume('pause')) {
      if (this.paused) this.resumeRoad();
      else this.openPause();
    }
    if (this.paused) {
      this.updatePause();
      return;
    }

    if (this.note) {
      this.note.t += dt;
      this.note.typed += dt * 46;
      if (this.input.consume('interact')) {
        if (this.note.typed < this.note.text.length) {
          this.note.typed = this.note.text.length;
        } else {
          this.note = null;
          this.audio.play('whisper');
        }
      }
      this.updateParticles(dt);
      this.updateGuardians(dt);
      this.updateCamera(dt);
      return;
    }

    if (this.lookout) {
      this.updateLookout(dt);
      this.updateParticles(dt);
      return;
    }
    // The garden has its own walking: four ways across a plane instead of
    // running along a road with a jump. Nothing below applies there.
    if (this.topdown) {
      this.updateTopdown(dt);
      this.updateParticles(dt);
      return;
    }
    if (this.input.consume('ride')) this.startGhostRide('ride');
    if (this.input.consume('fly')) this.startGhostRide('fly');
    if (this.ride) {
      this.updateGhostRide(dt);
      // The bots must still tick, or the ghosts' beams never land and nothing
      // dies. She cannot be hurt while a ride runs, so this is safe.
      if (this.combat) {
        this.updateWilds(dt);
        if (this.mode === 'ending') return;
      }
      this.updateParticles(dt);
      return;
    }
    this.updatePlayer(dt);
    if (this.combat) {
      this.updateWilds(dt);
      if (this.mode === 'ending') return;
    }
    this.updateSeaLife(dt);
    if (this.level.lookoutX && !this.lookedOut && this.player.x >= this.level.lookoutX) {
      this.beginLookout();
      return;
    }
    if (this.finale) {
      this.updateFinale(dt);
      this.emitAmbient(dt);
      this.updateParticles(dt);
      return;
    }
    if (this.bossBattle) {
      this.updateBossBattle(dt);
      this.updateCamera(dt);
      this.emitAmbient(dt);
      this.updateParticles(dt);
      return;
    }
    this.updateGuardians(dt);
    this.updateCamera(dt);
    this.updateInteraction();
    this.emitAmbient(dt);
    this.updateParticles(dt);
    this.hintT += dt;

    if (this.frozen) return;

    if (this.level.arenaX !== null && this.player.x >= this.level.arenaX) {
      this.beginFinale();
      return;
    }
    if (this.player.x >= this.level.exitX) {
      // The scorpion's arena is a gate until the old keeper is finished.
      if (this.combat && this.combat.boss && !this.combat.bossDefeated) {
        this.player.x = this.level.exitX - 10;
        return;
      }
      // The last street does not lead anywhere: it leads to them.
      if (this.level.finale) this.beginFinale();
      else if (this.level.ship) this.beginVoyage();
      else if (this.levelIndex < LEVEL_COUNT - 1) this.beginTransition();
      else { this.beginTopdown(); return; }
    }
  }

  approach(v, target, step) {
    if (v < target) return Math.min(target, v + step);
    if (v > target) return Math.max(target, v - step);
    return v;
  }

  // ---------------------------------------------------------------- physics
  updatePlayer(dt) {
    const p = this.player;
    const level = this.level;
    let move = 0;
    const canControl = !this.frozen && !this.finale;

    this.dashCd = Math.max(0, this.dashCd - dt);
    // Running is hers from the first step: hold Shift and she sprints until
    // her breath runs out. The dash spends none of it.
    const wantsRun = canControl && this.input.down('dash') && p.onGround && !this.winded;
    let running = false;

    if (canControl) {
      move = (this.input.down('right') ? 1 : 0) - (this.input.down('left') ? 1 : 0);
      if (move !== 0) p.facing = move > 0 ? 1 : -1;
      if (this.input.pressed('up')) {
        if (p.onGround) {
          p.vy = -JUMP;
          p.onGround = false;
          p.airJump = true;
          this.audio.play('jump');
          this.puff(p.x, p.y, 3, 0.6);
        } else if ((this.devMode || this.powers.has('leap')) && p.airJump) {
          // VERDANT LEAP — a second step taken on nothing at all
          p.vy = -JUMP * 0.94;
          p.airJump = false;
          this.audio.play('jump');
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * TAU;
            this.spawn({
              type: 'spark',
              x: p.x,
              y: p.y - 6,
              vx: Math.cos(a) * 30,
              vy: Math.sin(a) * 18 + 10,
              size: 1,
              color: i % 3 ? '#7fe0a4' : '#e8fff2',
              max: 0.6 + Math.random() * 0.5,
              grav: 20,
              drag: 0.95,
            });
          }
        }
      }
      if ((this.devMode || this.powers.has('dash')) && this.dashCd <= 0 && this.input.consume('dash')) {
        // EMBER DASH — a short burst forward, on the ground or in the air
        this.dashT = DASH_TIME;
        this.dashCd = DASH_COOLDOWN;
        p.vx = p.facing * DASH_SPEED;
        this.audio.play('whisper');
        for (let i = 0; i < 10; i++) {
          this.spawn({
            type: 'ember',
            x: p.x - p.facing * 4,
            y: p.y - 4 - Math.random() * 10,
            vx: -p.facing * (20 + Math.random() * 40),
            vy: (Math.random() - 0.5) * 12,
            size: 1,
            color: i % 2 ? '#ffb066' : '#ff7a3c',
            max: 0.4 + Math.random() * 0.5,
            drag: 0.93,
          });
        }
      }
    }

    running = wantsRun && move !== 0 && this.stamina > 0;
    if (running) {
      this.stamina = Math.max(0, this.stamina - dt * 30);
      if (this.stamina <= 0) this.winded = true;
    } else {
      this.stamina = Math.min(this.staminaMax, this.stamina + dt * 20);
      if (this.winded && this.stamina >= 35) this.winded = false;
    }

    if (this.dashT > 0) {
      this.dashT -= dt;
      p.vx = p.facing * DASH_SPEED;
    } else {
      const gait = running ? SPEED * 1.62 : SPEED;
      p.vx = damp(p.vx, move * gait, 13, dt);
    }

    const nx = p.x + p.vx * dt;
    if (!this.blockedAt(nx, p.y)) p.x = nx;
    else p.vx = 0;
    p.x = clamp(p.x, 8, level.width - 8);

    const glides = this.devMode || this.powers.has('glide');
    p.vy = glides && !p.onGround && p.vy > 0 && this.input.down('up') && canControl
      ? Math.min(p.vy + GRAV * 0.2 * dt, 62)
      : Math.min(p.vy + GRAV * dt, MAXFALL);
    if (glides && !p.onGround && p.vy > 0 && p.vy < 64 && canControl && Math.random() < dt * 22) {
      this.spawn({
        type: 'mote',
        x: p.x + (Math.random() - 0.5) * 10,
        y: p.y - 8,
        vx: (Math.random() - 0.5) * 8,
        vy: 12 + Math.random() * 10,
        size: 1,
        color: '#dff2ff',
        max: 0.7,
        alpha: 0.5,
        sway: 2,
      });
    }
    p.y += p.vy * dt;

    // land on solids
    let onSolid = false;
    for (const s of level.solids) {
      if (p.x + PW / 2 > s.x && p.x - PW / 2 < s.x + s.w) {
        if (p.vy >= 0 && p.y >= s.y && p.y <= s.y + 12) {
          p.y = s.y;
          p.vy = 0;
          p.onGround = true;
          p.airJump = true;
          onSolid = true;
        }
      }
    }

    const gy = groundAt(level, p.x);
    if (p.y >= gy) {
      p.y = gy;
      p.vy = 0;
      p.onGround = true;
      p.airJump = true;
      if (gy < H - 40) this.checkpointX = p.x;
    } else if (onSolid) {
      // A bridge or rock holds her even when the chasm floor is far below.
      p.onGround = true;
    } else if (p.onGround && p.vy >= 0 && gy - p.y < 6) {
      p.y = gy;
      p.vy = 0;
    } else {
      p.onGround = false;
    }

    // animation + footsteps
    const moving = Math.abs(p.vx) > 8;
    if (moving) p.anim += dt * (5.4 + Math.abs(p.vx) * 0.022);
    if (moving && p.onGround) {
      p.stepT += dt * (4.2 + Math.abs(p.vx) * 0.03);
      if (p.stepT >= 1) {
        p.stepT = 0;
        this.audio.play('step');
        this.puff(p.x - p.facing * 3, p.y, 2, 0.4);
      }
    }
    if (p.y > H + 20) {
      p.x = this.checkpointX ?? level.spawnX;
      p.y = groundAt(level, p.x);
      p.vx = 0;
      p.vy = 0;
    }
  }

  blockedAt(x, y) {
    const gy = groundAt(this.level, x);
    if (gy < y - 8) return true;
    for (const s of this.level.solids) {
      if (x + PW / 2 > s.x && x - PW / 2 < s.x + s.w && y > s.y + 2 && y - PH < s.y + s.h) return true;
    }
    return false;
  }

  updateGuardians(dt, idle = false) {
    const p = this.player;

    // They follow in formation and nothing else. No road-blocks, no warnings,
    // no little displays of concern: only the escort and the fight.
    for (let i = 0; i < this.guardians.length; i++) {
      const gd = this.guardians[i];
      const target = idle ? gd.x : p.x - p.facing * gd.off;
      const dist = target - gd.x;
      const ad = Math.abs(dist);
      const speed = ad > 150 ? 170 : ad > 60 ? 104 : 54;
      if (ad < 6) gd.x = damp(gd.x, target, 3.4, dt);
      else gd.x += Math.sign(dist) * speed * dt;
      gd.x = clamp(gd.x, 4, this.level.width - 4);
      const gy = groundAt(this.level, gd.x);
      gd.hoverCur = damp(gd.hoverCur, gd.hover, 4, dt);
      const targetY = gy - gd.hoverCur + Math.sin(this.time * 0.9 + gd.phase) * 2.2;
      gd.y = damp(gd.y, targetY, 3.2, dt);
      // While a boss is on its feet both knights keep their eyes on it,
      // whichever way the girl runs.
      const focusBoss = this.combat && this.combat.boss
        && this.combat.boss.active && this.combat.boss.alive ? this.combat.boss : null;
      const leanTo = focusBoss ? (focusBoss.x > gd.x ? 8 : -8) : 0;
      gd.lean = damp(gd.lean, leanTo, 5, dt);

      // shadow wisps trailing off the guardians
      gd.ember -= dt;
      if (gd.ember <= 0) {
        gd.ember = 0.16 + Math.random() * 0.2;
        this.spawn({
          type: 'smoke',
          x: gd.x + (Math.random() - 0.5) * 12,
          y: gd.y - 18 - Math.random() * 18,
          vx: (Math.random() - 0.5) * 6,
          vy: -6 - Math.random() * 8,
          size: 1 + Math.floor(Math.random() * 2),
          color: '#0a0710',
          max: 1.6 + Math.random() * 1.4,
          alpha: 0.5,
          drag: 0.985,
        });
      }
    }
  }

  updateCamera(dt) {
    const p = this.player;
    const look = p.facing * 34;
    const wildBoss = this.combat && this.combat.boss && this.combat.boss.active && this.combat.boss.alive
      ? this.combat.boss : null;
    const target = wildBoss
      ? (p.x + wildBoss.x) * 0.5 - W * 0.5
      : this.bossBattle
        ? p.x - W * 0.24 + 28
        : p.x - W * 0.44 + look;
    const maxX = Math.max(0, this.level.width - W);
    const speed = wildBoss ? 2.8 : this.bossBattle ? 3.2 : 2.4;
    this.cam.x = clamp(damp(this.cam.x, target, speed, dt), 0, maxX);
  }

  // ---------------------------------------------------------------- memories
  updateInteraction() {
    if (this.frozen) return;
    this.checkStageItems();
    const p = this.player;
    let best = null;
    let bestD = 30;
    for (const m of this.level.memories) {
      if (this.found.has(m.id)) continue;
      const d = Math.hypot(m.x - p.x, m.y - (p.y - 9));
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    this.nearby = best;

    // the peddler's stall: walk up to it and the window opens
    if (this.shop && !this.shop.open) {
      this.shopNear = Math.abs(this.shop.x - p.x) < 34;
      if (this.shopNear && this.input.consume('interact')) {
        this.openShopMenu();
        return;
      }
    } else {
      this.shopNear = false;
    }

    if (best) {
      if (this.input.consume('interact')) this.collect(best);
      return;
    }
  }

  // The three gifts of the first road. Brown and blue are kept until she
  // presses their button, then the button goes; green is spent at once.
  checkStageItems() {
    const p = this.player;
    for (const it of this.stageItems) {
      if (it.taken) continue;
      if (Math.abs(it.x - p.x) < 14 && Math.abs(it.y - (p.y - 9)) < 28) {
        this.collectStageItem(it);
      }
    }
  }

  collectStageItem(it) {
    it.taken = true;
    this.audio.play('memory');
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * TAU;
      const sp = 14 + Math.random() * 40;
      this.spawn({
        type: 'spark',
        x: it.x,
        y: it.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 12,
        size: 1,
        color: i % 3 ? it.color : '#ffffff',
        max: 0.7 + Math.random() * 0.8,
        grav: 18,
        drag: 0.96,
      });
    }
    if (it.id === 'brown') {
      this.rideTokens.ride = true;
      this.pickup = { text: 'K  SIT ABOVE THE GHOSTS', color: it.color, t: 0 };
    } else if (it.id === 'blue') {
      this.rideTokens.fly = true;
      this.pickup = { text: 'F  FLY WITH THE GHOSTS', color: it.color, t: 0 };
    } else {
      this.fillHerLife();
      this.pickup = { text: 'HER LIFE IS WHOLE', color: it.color, t: 0 };
    }
  }

  fillHerLife() {
    if (this.combat) this.combat.hp = this.combat.max;
    if (this.bossBattle) this.bossBattle.hero.hp = this.bossBattle.hero.max;
    if (this.gardenFight && this.gardenFight.hero) {
      this.gardenFight.hero.hp = this.gardenFight.hero.max;
    }
    this.lifeHP = this.lifeMax;
  }

  // ------------------------------------------------------- the ghost ride
  // Brown puts her above the ghosts: they speed along the road and strike
  // every bot ahead, and no blow reaches her. Blue lifts them into the air.
  startGhostRide(mode) {
    if (mode !== 'ride' && mode !== 'fly') return;
    if (this.ride || this.mode !== 'play' || this.frozen) return;
    if (mode === 'ride' && !this.rideTokens.ride) return;
    if (mode === 'fly' && !this.rideTokens.fly) return;
    // One use each: only the gift she presses goes away. The other one stays
    // in her hand until she uses it.
    this.rideTokens[mode] = false;
    this.ride = { mode, t: 0 };
    this.pickup = null;
    // The lead ghost comes back for her, so the ride starts where she stands
    // instead of hauling her back to where the ghosts were following.
    const lead = this.guardians[0];
    if (lead) {
      lead.x = this.player.x;
      lead.y = groundAt(this.level, lead.x) - 26;
      for (let i = 1; i < this.guardians.length; i++) {
        const gd = this.guardians[i];
        gd.x = clamp(lead.x - 46 * i, 8, this.level.width - 8);
        gd.y = lead.y - 14 * i;
      }
    }
    this.player.onGround = false;
    this.player.vy = 0;
    this.audio.play('power');
  }

  endGhostRide() {
    const p = this.player;
    this.ride = null;
    const gy = groundAt(this.level, p.x);
    p.y = gy;
    p.vy = 0;
    p.vx = 0;
    p.onGround = true;
    p.airJump = true;
    this.audio.play('whisper');
  }

  updateGhostRide(dt) {
    const r = this.ride;
    const p = this.player;
    const L = this.level;
    r.t += dt;
    const speed = r.mode === 'ride' ? 260 : 210;
    const lead = this.guardians[0];
    if (lead) {
      lead.x = clamp(lead.x + speed * dt, 8, L.width - 8);
      const gy = groundAt(L, lead.x);
      lead.y = r.mode === 'ride'
        ? gy - 26
        : gy - 92 + Math.sin(this.time * 2.4) * 8;
      lead.lean = 8;
      for (let i = 1; i < this.guardians.length; i++) {
        const gd = this.guardians[i];
        gd.x = clamp(lead.x - 46 * i, 8, L.width - 8);
        gd.y = lead.y - 14 * i;
        gd.lean = 8;
      }
      p.x = lead.x;
      p.y = lead.y - 16;
      p.vx = speed;
      p.vy = 0;
      p.onGround = false;
      p.facing = 1;
      p.anim += dt * 9;
      if (Math.random() < dt * 30) {
        this.spawn({
          type: 'mote',
          x: lead.x + (Math.random() - 0.5) * 20,
          y: lead.y - Math.random() * 16,
          vx: -40 - Math.random() * 30,
          vy: 8 + Math.random() * 10,
          size: 1,
          color: r.mode === 'ride' ? '#c9a6ff' : '#9fd8ff',
          max: 0.6,
          alpha: 0.6,
          sway: 2,
        });
      }
    }

    // Both rides kill every bot on the screen at once.
    if (this.combat) {
      const c = this.combat;
      const left = this.cam.x - 40;
      const right = this.cam.x + W + 40;
      let first = true;
      const consider = (foe) => {
        if (!foe || !foe.alive || foe.doomed || foe === c.boss) return;
        if (foe.x < left || foe.x > right) return;
        this.guardianStrike(foe, !first);
        first = false;
      };
      for (const dog of c.dogs) consider(dog);
      for (const spider of c.spiders) consider(spider);
      for (const crab of c.crabs) consider(crab);
      for (const rat of c.rats) consider(rat);
      for (const elf of c.elves) consider(elf);
      this.lifeHP = this.combat.hp;
    }

    this.updateCamera(dt);
    this.emitAmbient(dt);

    const boss = L.boss;
    const gate = boss ? (boss.triggerX || boss.arenaMin || L.exitX) : L.exitX;
    const endX = boss ? Math.min(gate, L.exitX) : L.exitX;
    if (p.x >= endX || r.t > 22) this.endGhostRide();
  }

  // The powers are not bought any more: each boss leaves one behind. Blue and
  // Brown leave the second step and the dash; the snow giant leaves the glide.
  grantPowers(ids, title, text, color) {
    const fresh = [];
    for (const id of ids) {
      if (!this.powers.has(id)) {
        this.powers.add(id);
        fresh.push(id);
      }
    }
    if (!fresh.length) return;
    this.note = { title, text, color, t: 0, typed: 0 };
    this.audio.play('power');
    const p = this.player;
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * TAU;
      const sp = 16 + Math.random() * 52;
      this.spawn({
        type: 'spark',
        x: p.x,
        y: p.y - 14,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 16,
        size: 1,
        color: i % 3 ? color : '#ffffff',
        max: 0.9 + Math.random() * 1.1,
        grav: 16,
        drag: 0.97,
      });
    }
  }

  collect(m) {
    this.found.add(m.id);
    this.addSouls(this.rollSouls(), m.x, m.y - 6);
    // a memory is not a pickup: for a moment the whole world leans in
    this.memorySurge = { t: 0, color: m.color };
    this.audio.play('memory');
    this.note = { title: m.title, text: m.text, color: m.color, t: 0, typed: 0 };
    this.nearby = null;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 12 + Math.random() * 40;
      this.spawn({
        type: 'spark',
        x: m.x,
        y: m.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 12,
        size: 1,
        color: i % 3 ? m.color : '#ffffff',
        max: 0.8 + Math.random() * 1.2,
        grav: 14,
        drag: 0.97,
      });
    }
  }

  // The first road has no peddler's stall. Every later road does.
  openStallIfLater(index) {
    if (index <= 0) return;
    this.openStall(this.level.spawnX + 66);
  }

  // A road puts a purse in her hands, not a slot machine: everything on a
  // stage pays out of the same 35-80 souls, split across the memories and the
  // bots standing on it. One road in two hundred is a lone hundred instead,
  // paid in one go at its first pickup, and spends the purse at once.
  openSoulPurse(level) {
    const lv = level || this.level;
    const bots = (lv.dogs?.length || 0) + (lv.spiders?.length || 0) + (lv.crabs?.length || 0)
      + (lv.rats?.length || 0) + (lv.elves?.length || 0);
    const stone = lv.boss ? 1 : 0;
    // A third more souls than before, so a ware is sooner in reach.
    this.soulPurse = Math.round((35 + Math.floor(Math.random() * 46)) * 1.3);
    this.soulPurseStart = this.soulPurse;
    this.soulEvents = Math.max(1, (lv.memories?.length || 0) + bots + stone);
  }

  rollSouls() {
    if (this.soulPurse == null) this.openSoulPurse(this.level);
    this.soulEvents = Math.max(0, this.soulEvents - 1);
    if (this.soulPurse <= 0) return 0;
    if (this.soulPurse === this.soulPurseStart && Math.random() < 0.005) {
      this.soulPurse = 0;
      return 100;
    }
    // the last payout on the road takes whatever is left, to the coin
    const left = this.soulEvents + 1;
    const amount = left <= 1
      ? this.soulPurse
      : clamp(Math.round((this.soulPurse / left) * (0.8 + Math.random() * 0.4)), 1, this.soulPurse);
    this.soulPurse -= amount;
    return amount;
  }

  addSouls(amount, x, y) {
    if (!amount) return;
    this.souls += amount;
    this.soulPops.push({ amount, x, y, t: 0 });
  }

  // ---------------------------------------------------------------- shop
  // One stall waits at the end of a road that had a boss on it. She walks up
  // to it and the peddler opens his window: memories in, power out.
  openStall(x) {
    const gx = clamp(x, 70, this.level.width - 70);
    this.shop = {
      x: gx,
      y: groundAt(this.level, gx),
      open: false,
      index: 0,
      t: 0,
      notice: null,
      // what a purchase does to the window: a gold flash, a shaken frame,
      // a ring from the row she bought, and the soul count leaning forward
      flash: 0,
      shake: 0,
      burst: null,
      soulPulse: 0,
    };
    this.shopNear = false;
    this.audio.play('whisper');
  }

  openShopMenu() {
    if (!this.shop) return;
    this.shop.open = true;
    this.shop.index = 0;
    this.shop.notice = null;
    this.shop.flash = 0;
    this.shop.shake = 0;
    this.shop.burst = null;
    this.shop.soulPulse = 0;
    this.audio.play('power');
  }

  closeShop() {
    if (!this.shop) return;
    this.shop.open = false;
    this.shopNear = false;
    this.audio.play('whisper');
  }

  upgradeCount(id) {
    return this.bought.get(id) || 0;
  }

  // ---- the peddler's elements -------------------------------------------
  // Each of the three X powers is hers for good once bought. Any two of them
  // feed each other, and all three turn her shards into vapour and shock.
  elementPowers() {
    return ['fire', 'ice', 'elec'].filter((id) => this.upgradeCount(id) > 0);
  }

  powerCount() {
    return this.elementPowers().length;
  }

  powerBonus() {
    const powers = this.elementPowers();
    const bite = powers.reduce((sum, id) => sum + (POWER_BITE[id] || 0), 0);
    // Any two feed each other, and all three are worse than the sum.
    const mix = powers.length === 3 ? 0.25 : powers.length === 2 ? 0.1 : 0;
    return 1 + bite + mix;
  }

  // One X, one look. A single element has its own, and every mix has one too:
  // the steam of fire and ice, the charge under flame, or cold lightning.
  shardLook() {
    const powers = this.elementPowers();
    if (powers.length === 3) return 'vapour';
    if (powers.length === 2) {
      if (powers.includes('fire') && powers.includes('ice')) return 'mist';
      return powers.includes('fire') ? 'plasma' : 'storm';
    }
    if (powers.includes('fire')) return 'fire';
    if (powers.includes('elec')) return 'elec';
    if (powers.includes('ice')) return 'ice';
    return 'plain';
  }

  // Each element throws its own sound — flame, a shock, breaking glass — and a
  // mix takes the sharper half of the two it is made of.
  shardSound() {
    const look = this.shardLook();
    if (look === 'fire' || look === 'mist') return 'fireCast';
    if (look === 'ice') return 'iceCast';
    if (look === 'elec' || look === 'plasma' || look === 'storm' || look === 'vapour') {
      return 'elecCast';
    }
    return 'shardCast';
  }

  powerName() {
    const powers = this.elementPowers();
    if (powers.length === 3) return 'VAPOUR AND SHOCK';
    if (powers.length === 2) {
      if (powers.includes('fire') && powers.includes('ice')) return 'HOT MIST';
      return powers.includes('fire') ? 'PLASMA' : 'STORM';
    }
    if (powers[0] === 'fire') return 'FIRE';
    if (powers[0] === 'ice') return 'ICE';
    return powers.length ? 'ELECTRIC' : '';
  }

  // Every foe the elements can settle on: everything alive, and the boss.
  wildsFoes() {
    const c = this.combat;
    if (!c) return [];
    const foes = [];
    for (const dog of c.dogs) if (dog.alive) foes.push(dog);
    for (const spider of c.spiders) if (spider.alive) foes.push(spider);
    for (const crab of c.crabs) if (crab.alive) foes.push(crab);
    for (const rat of c.rats) if (rat.alive) foes.push(rat);
    for (const elf of c.elves) if (elf.alive) foes.push(elf);
    if (c.boss && c.boss.active && c.boss.alive) foes.push(c.boss);
    return foes;
  }

  // Where a spark should sit on a foe: the boss has a shape of its own.
  foeAimY(foe) {
    return foe === this.combat.boss
      ? this.bossAimY(foe)
      : groundAt(this.level, foe.x) - 12;
  }

  // What a shard leaves on the thing it hits: fire burns, ice slows, the
  // charge clings and jumps.
  markFoe(foe) {
    if (!foe) return;
    const powers = this.elementPowers();
    if (powers.includes('fire')) foe.burn = 4;
    if (powers.includes('ice')) foe.ice = 3.2;
    if (powers.includes('elec')) foe.shock = 1.4;
  }

  // The charge jumps to whatever stands near, and the mist comes off it.
  shockArc(foe, amount) {
    const c = this.combat;
    if (!c || !foe) return;
    const foes = this.wildsFoes().filter((other) => other !== foe);
    foes.sort((a, b) => Math.abs(a.x - foe.x) - Math.abs(b.x - foe.x));
    const reach = this.powerCount() >= 3 ? 2 : 1;
    const fy = this.foeAimY(foe);
    for (let i = 0; i < Math.min(reach, foes.length); i++) {
      const other = foes[i];
      if (Math.abs(other.x - foe.x) > 150) continue;
      const oy = this.foeAimY(other);
      for (let k = 0; k < 8; k++) {
        const t = k / 7;
        this.spawn({
          type: 'spark',
          x: lerp(foe.x, other.x, t),
          y: lerp(fy, oy, t) + Math.sin(t * 9 + this.time * 20) * 5,
          vx: 0,
          vy: 0,
          size: 1,
          color: k % 2 ? '#bfeaff' : '#ffffff',
          max: 0.18,
          drag: 0.9,
        });
      }
      this.damageWilds(other, Math.max(0.5, amount * 0.3), other.x, oy);
    }
  }

  // Burning and frost and charge, paid out every frame rather than on the hit.
  tickElements(dt) {
    const c = this.combat;
    if (!c) return;
    for (const foe of this.wildsFoes()) {
      const y = this.foeAimY(foe);
      if (foe.burn > 0) {
        foe.burn = Math.max(0, foe.burn - dt);
        // Two percent of everything it has, every second.
        foe.hp = Math.max(0, foe.hp - (foe.maxHp || 10) * 0.02 * dt);
        if (Math.random() < dt * 12) {
          this.spawn({
            type: 'mote',
            x: foe.x + (Math.random() - 0.5) * 18,
            y,
            vx: (Math.random() - 0.5) * 18,
            vy: -14 - Math.random() * 20,
            size: 1,
            color: Math.random() < 0.5 ? '#ff9a3c' : '#ffd166',
            max: 0.45,
            grav: -12,
            drag: 0.96,
          });
        }
        if (foe.hp <= 0) {
          this.damageWilds(foe, 0, foe.x, y);
          continue;
        }
      }
      if (foe.ice > 0) {
        foe.ice = Math.max(0, foe.ice - dt);
        if (Math.random() < dt * 6) {
          this.spawn({
            type: 'mote',
            x: foe.x + (Math.random() - 0.5) * 16,
            y: y + (Math.random() - 0.5) * 10,
            vx: (Math.random() - 0.5) * 10,
            vy: 8,
            size: 1,
            color: '#cfeaff',
            max: 0.5,
            grav: 10,
            drag: 0.97,
          });
        }
      }
      if (foe.shock > 0) {
        foe.shock = Math.max(0, foe.shock - dt);
        if (Math.random() < dt * 9) {
          this.spawn({
            type: 'spark',
            x: foe.x + (Math.random() - 0.5) * 20,
            y: y + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 30,
            vy: -Math.random() * 20,
            size: 1,
            color: '#bfeaff',
            max: 0.16,
            drag: 0.9,
          });
        }
      }
    }
  }

  // The duel uses the same life she carries between roads.
  heroVitals() {
    const max = 100;
    this.lifeMax = max;
    const hp = this.lifeHP == null ? max : clamp(this.lifeHP, 0, max);
    return { hp, max, hurt: 0 };
  }

  // Is there anything left to mend?
  lifeIsFull() {
    if (this.combat) return this.combat.hp >= this.combat.max;
    if (this.bossBattle) return this.bossBattle.hero.hp >= this.bossBattle.hero.max;
    return this.lifeHP == null || this.lifeHP >= this.lifeMax;
  }

  // The ward is bought once and sold back whenever it has been spent: the
  // road does not mend it, but the peddler will fill it again for the price.
  wardHP() {
    if (this.upgradeCount('shield') <= 0) return 0;
    if (this.combat) return this.combat.shield;
    return this.shieldHP == null ? 0 : this.shieldHP;
  }

  wardIsWhole() {
    return this.wardHP() >= SHIELD_MAX;
  }

  updateShop(dt) {
    const s = this.shop;
    if (!s) return;
    s.t += dt;
    s.flash = Math.max(0, s.flash - dt * 2.6);
    s.shake = Math.max(0, s.shake - dt * 3.4);
    s.soulPulse = Math.max(0, s.soulPulse - dt * 2.2);
    if (s.burst) {
      s.burst.t += dt;
      if (s.burst.t > 0.7) s.burst = null;
    }
    if (s.notice) {
      s.notice.t -= dt;
      if (s.notice.t <= 0) s.notice = null;
    }
    const rows = SHOP_ITEMS.length + 1;
    if (this.input.pressed('left') || this.input.pressed('up')) {
      s.index = (s.index + rows - 1) % rows;
      this.audio.play('step');
    }
    if (this.input.pressed('right') || this.input.pressed('down')) {
      s.index = (s.index + 1) % rows;
      this.audio.play('step');
    }
    if (this.input.consume('interact')) this.buySelected();
    else if (this.input.consume('pause')) this.closeShop();
  }

  buySelected() {
    const s = this.shop;
    if (!s) return;
    if (s.index >= SHOP_ITEMS.length) {
      this.closeShop();
      return;
    }
    const item = SHOP_ITEMS[s.index];
    const owned = this.upgradeCount(item.id);
    if (owned >= item.max) {
      s.notice = { text: 'THAT ONE IS ALREADY HERS.', t: 1.8, color: '#8a8296' };
      this.audio.play('whisper');
      return;
    }
    if (item.id === 'heal' && this.lifeIsFull()) {
      s.notice = { text: 'HER BREATH IS ALREADY WHOLE.', t: 1.8, color: '#8a8296' };
      this.audio.play('whisper');
      return;
    }
    if (item.id === 'shield' && this.wardIsWhole()) {
      s.notice = { text: 'HER WARD IS ALREADY WHOLE.', t: 1.8, color: '#8a8296' };
      this.audio.play('whisper');
      return;
    }
    if (!this.devMode && this.souls < item.cost) {
      s.notice = { text: 'SHE HAS NO SOULS LEFT TO GIVE.', t: 1.8, color: '#8a8296' };
      this.audio.play('whisper');
      return;
    }
    if (!this.devMode) this.souls -= item.cost;
    this.bought.set(item.id, owned + 1);
    this.applyUpgrade(item.id);
    this.audio.play('memory');
    this.audio.play('power');
    // Make the buy land: the window jumps, the frame flashes gold, and the
    // row she paid for throws a ring out from itself.
    s.flash = 1;
    s.shake = 0.6;
    s.soulPulse = 1;
    s.burst = { t: 0, row: s.index };
    s.notice = { text: item.bought || 'IT IS HERS.', t: 2.8, color: item.color, big: true };
    const p = this.player;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU;
      const sp = 16 + Math.random() * 48;
      this.spawn({
        type: 'spark',
        x: p.x,
        y: p.y - 14,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 12,
        size: 1,
        color: i % 3 ? item.color : '#ffffff',
        max: 0.6 + Math.random() * 0.7,
        grav: 24,
        drag: 0.96,
      });
    }
  }

  applyUpgrade(id) {
    if (id === 'shield') {
      this.shieldHP = SHIELD_MAX;
      if (this.combat) this.combat.shield = this.combat.shieldMax;
      return;
    }
    if (id !== 'heal') return;
    // The peddler's cheapest ware: her breath, all of it, back in her chest.
    if (this.combat) this.combat.hp = this.combat.max;
    if (this.bossBattle) this.bossBattle.hero.hp = this.bossBattle.hero.max;
    this.lifeHP = this.lifeMax;
  }

  drawStall(g) {
    const s = this.shop;
    if (!s) return;
    const sx = Math.round(s.x - this.cam.x);
    if (sx < -60 || sx > W + 60) return;
    const baseY = Math.round(s.y);
    const bob = Math.sin(this.time * 1.6);

    g.save();
    // awning: faded stripes on two poles
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#8d3a4a' : '#e8dcc8';
      g.fillRect(sx - 23 + i * 6, baseY - 38, 6, 9);
    }
    g.fillStyle = '#1c1424';
    g.fillRect(sx - 24, baseY - 40, 48, 2);
    g.fillRect(sx - 21, baseY - 30, 2, 30);
    g.fillRect(sx + 19, baseY - 30, 2, 30);
    // the counter and the goods on it
    g.fillStyle = '#3a2c44';
    g.fillRect(sx - 21, baseY - 17, 42, 17);
    g.fillStyle = '#241a2c';
    g.fillRect(sx - 21, baseY - 17, 42, 2);
    g.fillStyle = '#cfeaff';
    g.fillRect(sx - 12, baseY - 21, 3, 3);
    g.fillStyle = '#ff8a9a';
    g.fillRect(sx - 2, baseY - 21, 3, 3);
    g.fillStyle = '#ffd166';
    g.fillRect(sx + 8, baseY - 21, 3, 3);
    // lantern
    g.fillStyle = '#ffcf8e';
    g.fillRect(sx - 17, baseY - 27 + Math.round(bob), 2, 2);
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, sx - 16, baseY - 26, 18, '#ffb066', 0.2 + bob * 0.03);
    g.restore();
    g.restore();

    if (!s.open && this.shopNear) {
      const pulse = 0.65 + Math.sin(this.time * 4) * 0.35;
      const label = 'E  SOUL PEDDLER';
      const halfW = textWidth(label, 1, 1) / 2;
      const lx = clamp(sx, halfW + 6, W - halfW - 6);
      drawText(g, label, lx, baseY - 50, {
        align: 'center', color: rgba('#ffffff', pulse), scale: 1, shadow: '#000000',
      });
    }
  }

  // ---------------------------------------------------------------- sequences
  runTimeline(events) {
    this.timeline = { events: events.slice().sort((a, b) => a.at - b.at), t: 0, i: 0 };
  }

  updateTimeline(dt) {
    if (!this.timeline) return;
    const tl = this.timeline;
    tl.t += dt;
    while (tl.i < tl.events.length && tl.events[tl.i].at <= tl.t) {
      const e = tl.events[tl.i];
      tl.i++;
      e.fn();
    }
    if (tl.i >= tl.events.length) this.timeline = null;
  }

  beginTransition() {
    this.frozen = true;
    this.audio.play('transition');
    this.fadeTarget = 1;
    this.runTimeline([
      {
        at: 1.05,
        fn: () => {
          this.loadLevel(this.levelIndex + 1);
          this.fade = 1;
          this.fadeTarget = 0;
        },
      },
      { at: 1.35, fn: () => { this.frozen = false; } },
    ]);
  }

  // ------------------------------------------------------- the stone garden
  // The last road opens onto a garden seen from above. It is the one place in
  // the journey where the screen looks down: four ways to walk, no jump, and
  // the last gate waiting at the far end. The three who followed her here walk
  // behind her, in a line, the way an escort walks.
  beginTopdown() {
    this.frozen = true;
    this.card = null;
    this.combat = null;
    this.nearby = null;
    this.audio.setBeam(false);
    const td = buildTopdownScene();
    this.topdown = td;

    // A whole breath before the last gate: the two of them are waiting, and
    // the garden is not a road that mends her.
    this.lifeHP = this.lifeMax;

    const p = this.player;
    p.x = td.spawn.x;
    p.y = td.spawn.y;
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
    p.anim = 0;
    p.stepT = 0;
    p.onGround = true;

    this.cam = { x: 0, y: 0 };
    this.cam.x = clamp(p.x - W / 2, 0, Math.max(0, td.w - W));
    this.cam.y = clamp(p.y - H * 0.58, 0, Math.max(0, td.h - H));

    // Two shadow knights and, for the first time, the brown one: the boss of
    // the last street who would not let her pass is her third protector now.
    this.gardenKeepers = [
      { form: 'shadow', phase: 0.7, x: p.x - 12, y: p.y + 30, facing: 1, anim: 0 },
      { form: 'shadow', phase: 2.4, x: p.x - 28, y: p.y + 54, facing: 1, anim: 0 },
      { form: 'brown', phase: 0, x: p.x + 12, y: p.y + 78, facing: 1, anim: 0 },
    ];

    // Red and yellow ran from the last street. They are waiting at the last
    // gate, and this time neither of them stands behind the other: both
    // attack on their own clocks, at the same time, until both are down.
    this.gardenFight = {
      started: false,
      cleared: false,
      down: 0,
      banner: 0,
      hurt: 0,
      shardCd: 0,
      keeperCd: 0.8,
      hero: null,
      bosses: [
        {
          // Red is the strongest of them: more breath than anything on the
          // roads, and it does not need to touch her to hurt her.
          kind: 'red', x: td.gate.x - 20, y: td.gate.y + td.gate.h + 46,
          home: [td.gate.x - 20, td.gate.y + td.gate.h + 46],
          hp: 240, maxHp: 240, alive: true, cd: 2.4, windup: 0, flash: 0,
        },
        {
          kind: 'yellow', x: td.gate.x + td.gate.w + 20, y: td.gate.y + td.gate.h + 34,
          home: [td.gate.x + td.gate.w + 20, td.gate.y + td.gate.h + 34],
          hp: 90, maxHp: 90, alive: true, cd: 1.3, windup: 0, flash: 0,
        },
      ],
      shots: [],
      shards: [],
      fireballs: [],
      // how bright the keepers' ward is this moment, and the brown one's
      // own attack on yellow
      ward: 0,
      brownCd: 1.2,
      brownShot: null,
    };

    this.card = { numeral: td.numeral, title: td.name, t: 0, dur: 6.2 };
    this.fade = 1;
    this.fadeTarget = 0;
    this.frozen = false;
    this.hintT = 0;
    this.audio.applyBiome('jungle');
    this.audio.play('transition');
  }

  restartGarden() {
    this.paused = false;
    this.pauseIndex = 0;
    this.mode = 'play';
    this.ending = null;
    this.finale = null;
    this.bossBattle = null;
    this.note = null;
    this.lifeHP = null;
    this.shieldHP = null;
    this.stamina = this.staminaMax;
    this.winded = false;
    this.beginTopdown();
  }

  updateTopdown(dt) {
    const td = this.topdown;
    const p = this.player;
    const canControl = !this.frozen && !this.finale
      && !(this.gardenFight && this.gardenFight.down > 0);

    let dx = 0;
    let dy = 0;
    if (canControl) {
      dx = (this.input.down('right') ? 1 : 0) - (this.input.down('left') ? 1 : 0);
      dy = (this.input.down('down') ? 1 : 0) - (this.input.down('up') ? 1 : 0);
    }
    if (dx && dy) {
      dx *= Math.SQRT1_2;
      dy *= Math.SQRT1_2;
    }

    const run = canControl && this.input.down('dash') && (dx || dy) && this.stamina > 0;
    if (run) {
      this.stamina = Math.max(0, this.stamina - dt * 26);
      if (this.stamina <= 0) this.winded = true;
    } else {
      this.stamina = Math.min(this.staminaMax, this.stamina + dt * 20);
      if (this.winded && this.stamina >= 35) this.winded = false;
    }
    const speed = run ? 112 : 70;

    p.vx = damp(p.vx, dx * speed, 14, dt);
    p.vy = damp(p.vy, dy * speed, 14, dt);
    if (dx !== 0) p.facing = dx > 0 ? 1 : -1;

    let nx = p.x + p.vx * dt;
    let ny = p.y + p.vy * dt;
    // The dark stones are solid; the bushes close over her boots and part.
    for (const s of td.stones) {
      const rr = s.r + 5;
      const sx = nx - s.x;
      const sy = ny - s.y;
      const d2 = sx * sx + sy * sy;
      if (d2 < rr * rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        nx = s.x + (sx / d) * rr;
        ny = s.y + (sy / d) * rr;
      }
    }
    p.x = clamp(nx, 14, td.w - 14);
    p.y = clamp(ny, 18, td.h - 12);

    const moving = Math.hypot(p.vx, p.vy) > 8;
    if (moving) {
      p.anim += dt * 6.2;
      p.stepT += dt * 4.2;
      if (p.stepT >= 1) {
        p.stepT = 0;
        this.audio.play('step');
      }
    }

    this.updateGardenKeepers(dt);
    this.updateGardenFightField(dt);

    const tx = clamp(p.x - W / 2, 0, Math.max(0, td.w - W));
    const ty = clamp(p.y - H * 0.58, 0, Math.max(0, td.h - H));
    this.cam.x = damp(this.cam.x, tx, 3.2, dt);
    this.cam.y = damp(this.cam.y, ty, 3.2, dt);

    const gx = td.gate.x + td.gate.w / 2;
    const gy = td.gate.y + td.gate.h - 4;
    // Only an open gate takes her: it opens when red and yellow are both down.
    if (this.gardenFight && this.gardenFight.cleared
      && Math.hypot(p.x - gx, p.y - gy) < 26) this.beginGardenEnding();
  }

  updateGardenKeepers(dt) {
    for (let i = 0; i < this.gardenKeepers.length; i++) {
      const k = this.gardenKeepers[i];
      const lead = i === 0 ? this.player : this.gardenKeepers[i - 1];
      const dx = lead.x - k.x;
      const dy = lead.y - k.y;
      const d = Math.hypot(dx, dy);
      const want = 26 + i * 5;
      if (d > want) {
        const step = Math.min(d - want, Math.max(30, d * 2.4) * dt * 3.4);
        k.x += (dx / d) * step;
        k.y += (dy / d) * step;
        k.anim += dt * 6;
        if (Math.abs(dx) > 1) k.facing = dx > 0 ? 1 : -1;
      }
      k.x = clamp(k.x, 10, this.topdown.w - 10);
      k.y = clamp(k.y, 14, this.topdown.h - 8);
    }
  }

  // The last gate is where the two who fled make their stand. She cannot pass
  // it until they are down; walking into them starts it, not a cutscene.
  updateGardenFightField(dt) {
    const td = this.topdown;
    const gf = this.gardenFight;
    if (!td || !gf) return;
    const p = this.player;
    const gx = td.gate.x + td.gate.w / 2;
    const gy = td.gate.y + td.gate.h - 4;

    gf.banner = Math.max(0, gf.banner - dt);
    gf.hurt = Math.max(0, gf.hurt - dt * 2.6);
    if (!gf.started && Math.hypot(p.x - gx, p.y - gy) < 235) this.startGardenFight();
    if (gf.started) this.updateGardenFight(dt);

    // The gate is barred while they stand. It shoulders her back, not through.
    if (!gf.cleared && p.y < td.gate.y + td.gate.h + 30
      && p.x > td.gate.x - 26 && p.x < td.gate.x + td.gate.w + 26) {
      p.y = td.gate.y + td.gate.h + 30;
      p.vy = 0;
    }

    if (gf.down > 0) {
      gf.down -= dt;
      if (gf.down <= 0) this.restartGarden();
    }
  }

  startGardenFight() {
    const gf = this.gardenFight;
    if (!gf || gf.started) return;
    gf.started = true;
    gf.banner = 4.0;
    gf.hero = this.heroVitals();
    gf.hero.invuln = 0;
    this.lifeHP = gf.hero.hp;
    for (const b of gf.bosses) {
      b.x = b.home[0];
      b.y = b.home[1];
    }
    this.audio.play('power');
  }

  updateGardenFight(dt) {
    const gf = this.gardenFight;
    const td = this.topdown;
    const p = this.player;
    const hero = gf.hero;
    if (!hero) return;
    hero.hurt = Math.max(0, hero.hurt - dt * 2.2);
    hero.invuln = Math.max(0, hero.invuln - dt);
    gf.ward = Math.max(0, gf.ward - dt * 2);
    if (gf.brownShot) {
      gf.brownShot.t -= dt;
      if (gf.brownShot.t <= 0) gf.brownShot = null;
    }
    if (gf.down > 0) return;

    const alive = gf.bosses.filter((b) => b.alive);
    for (const b of alive) {
      b.flash = Math.max(0, b.flash - dt * 4);
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const dist = Math.max(1, Math.hypot(dx, dy));

      if (b.kind === 'red') {
        // Red gathers one big ball of fire, then throws it. It follows her:
        // no step of hers is fast enough, and there is nothing to step past.
        // The keepers take it on the ward instead.
        if (b.windup > 0) {
          b.windup -= dt;
          if (b.windup <= 0) {
            gf.fireballs.push({ x: b.x, y: b.y - 26, vx: 0, vy: 0, life: 0 });
            b.cd = 2.4 + Math.random() * 0.5;
            this.audio.play('blast');
          }
        } else {
          // it keeps its distance, and plants itself to cast
          if (dist > 190) {
            b.x += (dx / dist) * 32 * dt;
            b.y += (dy / dist) * 32 * dt;
            b.x = clamp(b.x, 20, td.w - 20);
            b.y = clamp(b.y, 28, td.h - 16);
          }
          b.cd -= dt;
          if (b.cd <= 0) b.windup = 0.85;
        }
      } else {
        // Yellow keeps her distance and throws while red is still coming.
        const want = 170;
        if (b.windup > 0) {
          b.windup -= dt;
          if (b.windup <= 0) {
            const aim = Math.atan2((p.y - 12) - (b.y - 20), p.x - b.x);
            for (let i = -1; i <= 1; i++) {
              const a = aim + i * 0.14;
              gf.shots.push({
                x: b.x, y: b.y - 20,
                vx: Math.cos(a) * 138, vy: Math.sin(a) * 138,
                life: 0,
              });
            }
            b.cd = 1.6 + Math.random() * 0.5;
            this.audio.play('elecCast');
          }
        } else {
          b.cd -= dt;
          const away = dist < want - 24;
          const closer = dist > want + 40;
          if (away || closer) {
            const dir = away ? -1 : 1;
            b.x += (dx / dist) * 36 * dir * dt;
            b.y += (dy / dist) * 36 * dir * dt;
            b.x = clamp(b.x, 18, td.w - 18);
            b.y = clamp(b.y, 24, td.h - 12);
          }
          if (b.cd <= 0) b.windup = 0.5;
        }
      }
    }

    // Her X, thrown at whichever of them is nearer.
    gf.shardCd = Math.max(0, gf.shardCd - dt);
    const aimAt = alive.slice().sort((a, b) =>
      Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (aimAt && this.input.down('shard') && gf.shardCd <= 0) {
      gf.shardCd = 0.24;
      for (let i = -1; i <= 1; i++) {
        // The volley is split between the two of them: one cannot be left
        // untouched while the other is worn down.
        const t = alive[(i + 3) % alive.length] || aimAt;
        const sx = p.x + 6;
        const sy = p.y - 16;
        const sdx = t.x - sx;
        const sdy = (t.y - 16) - sy;
        const a = Math.atan2(sdy, sdx) + i * 0.06;
        // One press is the girl and the three of them together; the white
        // halo on the shard is the ghosts' share of it.
        gf.shards.push({
          x: sx, y: sy,
          vx: Math.cos(a) * 252, vy: Math.sin(a) * 252,
          life: 0, target: t,
        });
      }
      this.audio.play(this.shardSound());
    }
    const flying = [];
    for (const s of gf.shards) {
      s.life += dt;
      const t = s.target;
      if (s.life > 2.2 || !t || !t.alive) continue;
      const tx = t.x;
      const ty = t.y - 16;
      const sdx = tx - s.x;
      const sdy = ty - s.y;
      const d = Math.max(1, Math.hypot(sdx, sdy));
      s.vx = lerp(s.vx, (sdx / d) * 280, Math.min(1, dt * 5));
      s.vy = lerp(s.vy, (sdy / d) * 280, Math.min(1, dt * 5));
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (Math.hypot(tx - s.x, ty - s.y) < 13) {
        this.damageGardenBoss(t, 3.2);
        continue;
      }
      flying.push(s);
    }
    gf.shards = flying;

    // Her three keepers fire over her shoulder, all at the same target.
    gf.keeperCd -= dt;
    if (gf.keeperCd <= 0) {
      gf.keeperCd = 1.35;
      // The keepers fire at whichever of them is still whole, so the pair
      // goes down together instead of one at a time.
      const healthiest = alive.slice().sort((a, b) =>
        b.hp / b.maxHp - a.hp / a.maxHp)[0];
      const shotAt = healthiest || aimAt;
      if (shotAt && shotAt.alive) {
        for (const k of this.gardenKeepers) {
          // the brown one has its own quarrel with yellow: see below
          if (k.form === 'brown') continue;
          for (let i = 0; i < 7; i++) {
            const u = i / 6;
            this.spawn({
              type: 'spark',
              x: lerp(k.x, shotAt.x, u),
              y: lerp(k.y - 14, shotAt.y - 16, u) + Math.sin(u * Math.PI) * 4,
              vx: 0, vy: 0, size: 1,
              color: i % 2 ? '#dfe9ff' : k.form === 'brown' ? '#e0b080' : '#9fc4ff',
              max: 0.22, drag: 0.9,
            });
          }
        }
        this.damageGardenBoss(shotAt, 2.2);
        this.audio.play('whisper');
      }
    }

    // The brown one does not wait for the others. While yellow is in sight it
    // turns on him by itself: the keeper of the last street, on her side now.
    const brown = this.gardenKeepers.find((k) => k.form === 'brown');
    const yellow = gf.bosses.find((b) => b.kind === 'yellow' && b.alive);
    gf.brownCd -= dt;
    if (brown && yellow && this.onScreen(yellow.x, yellow.y, 16) && gf.brownCd <= 0) {
      gf.brownCd = 0.6;
      for (let i = 0; i <= 8; i++) {
        const u = i / 8;
        this.spawn({
          type: 'spark',
          x: lerp(brown.x, yellow.x, u),
          y: lerp(brown.y - 14, yellow.y - 16, u),
          vx: 0, vy: 0, size: 1,
          color: i % 2 ? '#ffe9c8' : '#e0a868',
          max: 0.24, drag: 0.9,
        });
      }
      gf.brownShot = {
        t: 0.2, x0: brown.x, y0: brown.y - 14, x1: yellow.x, y1: yellow.y - 16,
      };
      this.damageGardenBoss(yellow, 1.7);
      this.audio.play('elecCast');
    }

    // The big fireballs. They turn with her, so the only answer is the ward.
    const balls = [];
    for (const f of gf.fireballs) {
      f.life += dt;
      const bx = p.x - f.x;
      const by = (p.y - 10) - f.y;
      const bd = Math.max(1, Math.hypot(bx, by));
      const speed = Math.min(158, 54 + f.life * 96);
      f.vx = lerp(f.vx, (bx / bd) * speed, Math.min(1, dt * 3.2));
      f.vy = lerp(f.vy, (by / bd) * speed, Math.min(1, dt * 3.2));
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (Math.hypot(p.x - f.x, (p.y - 10) - f.y) < 18) {
        this.blockGardenFire(f);
        continue;
      }
      if (f.life > 6) continue;
      balls.push(f);
    }
    gf.fireballs = balls;

    // What yellow throws, and what it costs to stand in it.
    const shots = [];
    for (const s of gf.shots) {
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life > 3.4) continue;
      if (Math.hypot(s.x - p.x, s.y - (p.y - 8)) < 12) {
        this.hurtGarden(9);
        continue;
      }
      shots.push(s);
    }
    gf.shots = shots;
  }

  hurtGarden(amount) {
    const gf = this.gardenFight;
    if (!gf || !gf.hero || gf.down > 0 || gf.cleared) return;
    const hero = gf.hero;
    if (hero.invuln > 0) return;
    const p = this.player;
    if (this.shieldHP > 0) {
      // The ward takes the first blow here too, then it is gone.
      this.shieldHP = 0;
      hero.invuln = 1.0;
      this.audio.play('hurt');
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * TAU;
        const sp = 16 + Math.random() * 40;
        this.spawn({
          type: 'spark', x: p.x, y: p.y - 12,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8,
          size: 1, color: i % 2 ? '#8fd8ff' : '#ffffff',
          max: 0.45, grav: 30, drag: 0.95,
        });
      }
      return;
    }
    amount = this.bossBlock(amount);
    hero.hp = Math.max(0, hero.hp - amount);
    this.lifeHP = hero.hp;
    hero.hurt = 1;
    hero.invuln = 0.85;
    gf.hurt = 1;
    this.audio.play('hurt');
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU;
      const sp = 18 + Math.random() * 52;
      this.spawn({
        type: 'spark', x: p.x, y: p.y - 12,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 10,
        size: 1, color: i % 2 ? '#ff8a7a' : '#ffffff',
        max: 0.5, grav: 40, drag: 0.95,
      });
    }
    if (hero.hp <= 0) {
      gf.down = 1.7;
      this.audio.play('whisper');
    }
  }

  // Is that point inside the window she is looking through? The brown keeper
  // only strikes yellow while yellow can be seen.
  onScreen(x, y, pad = 0) {
    const c = this.cam || { x: 0, y: 0 };
    return x > c.x - pad && x < c.x + W + pad
      && y > c.y - pad && y < c.y + H + pad;
  }

  // The three of them stand between her and the fire. What reaches her is
  // almost nothing: the ward takes the ball, and she loses a little breath.
  blockGardenFire(f) {
    const gf = this.gardenFight;
    if (!gf || !gf.hero || gf.down > 0 || gf.cleared) return;
    const hero = gf.hero;
    const p = this.player;
    gf.ward = 1;
    hero.hp = Math.max(0, hero.hp - 1);
    this.lifeHP = hero.hp;
    hero.hurt = 0.6;
    gf.hurt = 0.8;
    this.audio.play('hurt');
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * TAU;
      const sp = 20 + Math.random() * 60;
      this.spawn({
        type: 'spark', x: f.x, y: f.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8,
        size: 1, color: i % 3 ? '#ffffff' : '#ffb066',
        max: 0.5, grav: 20, drag: 0.95,
      });
    }
    if (hero.hp <= 0) {
      gf.down = 1.7;
      this.audio.play('whisper');
    }
  }

  damageGardenBoss(boss, amount) {
    const gf = this.gardenFight;
    if (!gf || !boss.alive) return;
    boss.hp = Math.max(0, boss.hp - amount);
    boss.flash = 1;
    const color = boss.kind === 'red' ? '#ff5a6a' : '#ffd166';
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const sp = 18 + Math.random() * 48;
      this.spawn({
        type: 'spark', x: boss.x, y: boss.y - 18,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8,
        size: 1, color: i % 3 ? '#ffffff' : color,
        max: 0.34, grav: 28, drag: 0.94,
      });
    }
    if (boss.hp > 0) return;
    boss.alive = false;
    this.audio.play('whisper');
    this.addSouls(25, boss.x, boss.y - 8);
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * TAU;
      const sp = 22 + Math.random() * 80;
      this.spawn({
        type: 'spark', x: boss.x, y: boss.y - 18,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 12,
        size: 1 + (i % 6 === 0 ? 1 : 0),
        color: i % 2 ? color : '#ffffff',
        max: 0.7 + Math.random() * 0.6, grav: 26, drag: 0.95,
      });
    }
    if (gf.bosses.every((b) => !b.alive)) {
      gf.cleared = true;
      gf.banner = 4.2;
      gf.shots.length = 0;
      gf.shards.length = 0;
      gf.fireballs.length = 0;
      gf.brownShot = null;
      this.audio.play('power');
    }
  }

  beginGardenEnding() {
    this.topdown = null;
    this.gardenKeepers = [];
    this.gardenFight = null;
    this.beginStoryEnding();
  }

  // The last street. She sits, the knights raise their shields, the four answer.
  beginFinale() {
    this.frozen = true;
    this.nearby = null;
    this.card = null;
    // The road behind her is finished: its foes do not walk into the last
    // street with her. Left standing, that fight kept reading X first every
    // frame and spending the press on an empty road, so the four of them could
    // not be touched at all.
    if (this.combat) {
      this.lifeHP = this.combat.hp;
      this.shieldHP = this.combat.shield;
      this.combat = null;
      this.audio.setBeam(false);
    }
    this.audio.play('transition');
    // The city is no longer walked: the last street is a scene she arrives in.
    if (!this.cityScene) this.cityScene = buildCityScene();
    this.level = this.cityScene;
    const L = this.level;
    const p = this.player;
    p.x = L.arenaX - 74;
    p.y = groundAt(L, p.x);
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
    p.onGround = true;
    p.anim = 0;
    this.cam.x = clamp(p.x - W * 0.32, 0, Math.max(0, L.width - W));
    this.guardians = this.makeGuardians(p.x);
    this.particles.length = 0;
    this.finale = {
      t: 0,
      sitX: this.level.arenaX + 34,
      sitting: false,
      shield: 0,
      flash: 0,
      balls: [],
      fired: 0,
      shown: 0,
      ended: false,
      lines: [
        'FOUR OF THEM. THEY DO NOT COME ANY CLOSER.',
        'THE SHADOWS STEP IN FRONT OF HER, ALL AT ONCE.',
        'NOTHING GETS THROUGH THE GHOST-LIGHT SHIELDS.',
      ],
    };
  }

  updateFinale(dt) {
    const f = this.finale;
    const p = this.player;
    const L = this.level;
    f.t += dt;

    // she walks to her place in the road, then sits down and stays there
    if (f.t < 1.9) {
      p.x = Math.min(f.sitX, p.x + 58 * dt);
      p.y = groundAt(L, p.x);
      p.facing = 1;
      p.anim += dt * 5.4;
    } else {
      f.sitting = true;
      p.facing = 1;
    }

    // the knights glide between her and the street
    for (let i = 0; i < 2; i++) {
      const gd = this.guardians[i];
      gd.x = damp(gd.x, f.sitX + (i === 0 ? 34 : 62), 2.4, dt);
      gd.y = damp(gd.y, groundAt(L, gd.x) - 21, 3, dt);
      gd.lean = damp(gd.lean, i === 0 ? 9 : 7, 3, dt);
    }

    f.shield = clamp((f.t - 2.6) / 1.5, 0, 1);
    f.flash = Math.max(0, f.flash - dt * 2.4);

    const camTarget = clamp(f.sitX + 150 - W * 0.5, 0, Math.max(0, L.width - W));
    this.cam.x = damp(this.cam.x, camTarget, 1.8, dt);

    const at = [1.2, 3.2, 5.0];
    if (f.shown < at.length && f.t > at[f.shown]) {
      f.shown++;
      this.audio.play('whisper');
    }

    // the four answer, one after another
    const shotAt = [5.4, 6.3, 7.2, 8.1];
    while (f.fired < shotAt.length && f.t >= shotAt[f.fired]) {
      const teen = L.teens[f.fired];
      f.balls.push({
        x: teen.x,
        y: groundAt(L, teen.x) - 34,
        x0: teen.x,
        y0: groundAt(L, teen.x) - 34,
        t: 0,
        dur: 0.95,
        color: teen.color,
      });
      this.audio.play('blast');
      f.fired++;
    }

    // the shots break on the nearest shield, not behind it
    const shieldX = f.sitX + 44;
    const impactY = groundAt(L, f.sitX) - 40;
    for (const b of f.balls) {
      b.t += dt;
      const k = clamp(b.t / b.dur, 0, 1);
      b.x = lerp(b.x0, shieldX, k);
      b.y = lerp(b.y0, impactY, k) - Math.sin(k * Math.PI) * 24;
      if (k >= 1 && !b.hit) {
        b.hit = true;
        f.flash = 1;
        for (let i = 0; i < 18; i++) {
          const a = Math.PI * (0.5 + Math.random());
          const sp = 20 + Math.random() * 55;
          this.spawn({
            type: 'spark',
            x: shieldX,
            y: impactY,
            vx: Math.cos(a) * sp - 26,
            vy: Math.sin(a) * sp - 16,
            size: 1,
            color: i % 3 ? b.color : '#ffffff',
            max: 0.5 + Math.random() * 0.7,
            grav: 90,
            drag: 0.96,
          });
        }
        this.audio.play('whisper');
      }
    }
    f.balls = f.balls.filter((b) => b.t < b.dur + 0.12);

    if (!f.ended && f.t > 11) {
      f.ended = true;
      this.beginBossBattle(f.sitX);
    }
  }

  beginBossBattle(playerX) {
    this.finale = null;
    this.frozen = false;
    const p = this.player;
    p.x = playerX;
    p.y = groundAt(this.level, p.x);
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
    p.onGround = true;
    p.anim = 0;

    // The guardians retreat behind her and form a protective line.
    // They move there over the first second instead of teleporting.
    const guardianTargets = [playerX - 34, playerX - 62];
    this.guardians.forEach((gd, i) => {
      gd.lean = 0;
      gd.hover = i === 0 ? 22 : 28;
    });

    // Blue has to survive long enough for the duel to be a duel. At 3 damage
    // per volley he needs a real pool, not a two-second formality.
    const hp = [84, 0, 0, 210];
    // The whole last street is the arena: one opponent at a time, and room to run.
    const arenaMin = Math.max(24, playerX - 110);
    const arenaMax = Math.min(this.level.width - 150, playerX + 380);
    this.bossBattle = {
      t: 0,
      playerX,
      arenaMin,
      arenaMax,
      phase: 'blue',
      guardianTargets,
      guardianXs: this.guardians.map((gd) => gd.x),
      bosses: (this.level.teens || []).map((teen, i) => ({
        ...teen,
        id: i,
        kind: ['blue', 'red', 'yellow', 'brown'][i],
        hp: hp[i],
        maxHp: hp[i],
        flash: 0,
        alive: i === 0 || i === 3,
        fleeing: i === 1 || i === 2,
        escaped: false,
        fleeSpeed: i === 1 ? 164 : 190,
        lungeT: 0,
        windupT: 0,
        windupMax: 0.46,
        strikeX: teen.x,
        shardT: 0,
        shardPending: false,
        nextAttack: 'physical',
        // Blue gives her a breath before his first mark, so the read is learnable.
        attackCooldown: i === 0 ? 1.6 : 1.0 + i * 0.35,
        slamT: 0,
        slamMax: 0.9,
        slamX: teen.x,
        slamClock: 1.9,
        slamRecover: 0,
        slamPending: false,
        stompT: 0,
      })),
      hero: this.heroVitals(),
      heroDown: false,
      shards: [],
      blueShards: [],
      laserActive: false,
      laserDamageT: 0,
      defeated: 0,
      totalDefeats: 2,
      // Blue first. Brown is not on the street until the duel is finished.
      brownEngaged: false,
      escapeBannerT: 4.2,
      ending: false,
    };
    // Frame the girl, the approaching blue duelist, and the distant heavy.
    this.cam.x = clamp(playerX - W * 0.24 + 28, 0, Math.max(0, this.level.width - W));
    this.audio.play('power');
  }

  updateBossBattle(dt) {
    const battle = this.bossBattle;
    if (!battle || battle.ending) return;
    battle.t += dt;
    this.lifeHP = battle.hero.hp;
    battle.escapeBannerT = Math.max(0, battle.escapeBannerT - dt);

    // He is already finished. This is the two of them seeing it through.
    if (battle.finish) {
      this.updateBrownFinish(dt);
      return;
    }

    const p = this.player;
    // The last street is the arena. One opponent, and enough room to leave a mark.
    // She keeps her feet and her jump: the arena only limits distance.
    p.x = clamp(p.x, battle.arenaMin, battle.arenaMax);
    const airborne = p.y < groundAt(this.level, p.x) - 10;

    // Red and yellow choose to run rather than fight. They are no longer targets.
    for (const boss of battle.bosses) {
      if (!boss.fleeing || boss.escaped) continue;
      boss.x += boss.fleeSpeed * dt;
      boss.y = groundAt(this.level, boss.x);
      if (boss.x > this.cam.x + W + 28) boss.escaped = true;
    }

    // The two knights fall back to positions behind the girl, then hold the line.
    for (let i = 0; i < this.guardians.length; i++) {
      const gd = this.guardians[i];
      const targetX = p.x - (i === 0 ? 34 : 62);
      gd.x = damp(gd.x, targetX, 3.0, dt);
      gd.y = damp(gd.y, groundAt(this.level, gd.x) - (i === 0 ? 22 : 28), 4.5, dt);
      gd.lean = damp(gd.lean, battle.laserActive ? 9 : (battle.brownEngaged ? 5 : 0), 4, dt);
      battle.guardianTargets[i] = targetX;
    }
    battle.guardianXs = this.guardians.map((gd) => gd.x);
    battle.guardiansReady = this.guardians.every((gd, i) => Math.abs(gd.x - battle.guardianTargets[i]) < 9);

    const blue = battle.bosses.find((boss) => boss.kind === 'blue');
    const brown = battle.bosses.find((boss) => boss.kind === 'brown');

    // Blue alternates a committed physical lunge with a long-range fan of blue
    // shards. Both attacks are locked in on the frame they start, so a step or
    // a jump is always enough to answer them.
    if (blue && blue.alive) {
      if (blue.shardT > 0) {
        blue.shardT = Math.max(0, blue.shardT - dt);
        if (blue.shardT <= 0 && blue.shardPending) {
          blue.shardPending = false;
          this.castBlueShards(blue);
          const fury = 1 - blue.hp / blue.maxHp;
          blue.attackCooldown = 1.5 - 0.32 * fury;
        }
      } else if (blue.windupT > 0) {
        blue.windupT = Math.max(0, blue.windupT - dt);
        if (blue.windupT <= 0) {
          blue.lungeT = 0.26;
          const fury = 1 - blue.hp / blue.maxHp;
          blue.attackCooldown = 1.62 - 0.22 * fury;
          blue.pendingHit = true;
        }
      } else if (blue.lungeT > 0) {
        blue.lungeT = Math.max(0, blue.lungeT - dt);
        if (blue.pendingHit && blue.lungeT <= 0.12) {
          blue.pendingHit = false;
          const markX = blue.strikeX;
          const inMark = Math.abs(p.x - markX) < 24;
          const inReach = Math.abs(blue.x - p.x) < 44;
          if (inMark && inReach && !airborne && battle.hero.hp > 0) {
            battle.hero.hp = Math.max(0, battle.hero.hp - this.bossBlock(11));
            battle.hero.hurt = 1;
            this.audio.play('hurt');
            for (let i = 0; i < 10; i++) {
              this.spawn({
                type: 'spark', x: p.x, y: p.y - 12,
                vx: (Math.random() - 0.5) * 70, vy: -Math.random() * 60,
                size: 1, color: i % 2 ? '#ffffff' : '#9fc8ff',
                max: 0.4, grav: 80, drag: 0.95,
              });
            }
          } else {
            // Her step took her clear; the strike dies on the stones.
            this.audio.play('blueSlash');
            for (let i = 0; i < 6; i++) {
              this.spawn({
                type: 'spark', x: markX, y: groundAt(this.level, markX) - 3,
                vx: (Math.random() - 0.5) * 46, vy: -6 - Math.random() * 22,
                size: 1, color: i % 2 ? '#9fc8ff' : '#ffffff',
                max: 0.3, grav: 60, drag: 0.94,
              });
            }
          }
        }
      } else {
        blue.attackCooldown -= dt;
        if (blue.attackCooldown <= 0) {
          const dist = Math.abs(blue.x - p.x);
          const wantsShards = blue.nextAttack === 'shards' || dist > 150;
          if (wantsShards) {
            blue.shardT = 0.5;
            blue.shardPending = true;
            blue.nextAttack = 'physical';
            this.audio.play('blueCharge');
          } else {
            blue.windupT = blue.windupMax;
            blue.strikeX = p.x;
            blue.pendingHit = false;
            blue.nextAttack = 'shards';
            this.audio.play('blueWindup');
          }
        }
      }

      let blueTarget;
      if (blue.shardT > 0) blueTarget = p.x + 132;
      else if (blue.lungeT > 0) blueTarget = blue.strikeX + 13;
      else if (blue.windupT > 0) blueTarget = blue.strikeX + 26;
      else blueTarget = p.x + (blue.nextAttack === 'physical' ? 42 : 108);
      blue.x = damp(blue.x, blueTarget, blue.shardT > 0 ? 4.5 : (blue.lungeT > 0 ? 9 : 3.8), dt);
      blue.y = groundAt(this.level, blue.x);
    }

    // Brown is a true juggernaut. He only advances after Blue falls, slowly
    // enough for the girl and both guardians to turn their attention together.
    if (brown && brown.alive && battle.brownEngaged) {
      const fury = 1 - brown.hp / brown.maxHp;
      brown.slamRecover = Math.max(0, brown.slamRecover - dt);
      brown.stompT = Math.max(0, brown.stompT - dt);

      if (brown.slamT > 0) {
        // The mark is fixed where she stood: the whole windup is hers to leave.
        brown.slamT = Math.max(0, brown.slamT - dt);
        if (brown.slamT <= 0 && brown.slamPending) {
          brown.slamPending = false;
          brown.stompT = 0.65;
          const markX = brown.slamX;
          const hit = Math.abs(p.x - markX) < 58 && !airborne && battle.hero.hp > 0;
          if (hit) {
            battle.hero.hp = Math.max(0, battle.hero.hp - this.bossBlock(19));
            battle.hero.hurt = 1;
            this.audio.play('hurt');
            for (let i = 0; i < 14; i++) {
              const a = Math.random() * TAU;
              const sp = 14 + Math.random() * 58;
              this.spawn({
                type: 'spark',
                x: p.x, y: p.y - 10,
                vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 14,
                size: i % 3 ? 1 : 2, color: i % 2 ? '#ffffff' : '#f0c396',
                max: 0.35 + Math.random() * 0.45, grav: 60, drag: 0.93,
              });
            }
          }
          this.audio.play('maceSlam');
          for (let i = 0; i < 22; i++) {
            const side = i % 2 ? 1 : -1;
            this.spawn({
              type: 'spark',
              x: markX + side * (4 + Math.random() * 14),
              y: groundAt(this.level, markX) - 2,
              vx: side * (30 + Math.random() * 70),
              vy: -10 - Math.random() * 34,
              size: i % 3 ? 1 : 2,
              color: i % 2 ? '#c89a68' : '#ffe0b8',
              max: 0.4 + Math.random() * 0.5,
              grav: 52,
              drag: 0.94,
            });
          }
          brown.slamClock = 2.3 - fury;
          brown.slamRecover = 0.5;
        }
      } else if (brown.slamRecover <= 0) {
        // He closes in slowly, then plants his feet and commits the blow.
        const targetX = Math.min(p.x + 104, this.level.width - 60);
        const step = 60 * dt;
        brown.x += clamp(targetX - brown.x, -step, step);
        brown.y = groundAt(this.level, brown.x);
        brown.slamClock -= dt;
        if (brown.slamClock <= 0) {
          brown.slamT = brown.slamMax;
          // The head lands inside the mace's actual reach. If she is already
          // outside it, the strike bites empty road instead of tracking her.
          const dir = p.x < brown.x ? -1 : 1;
          const gap = Math.abs(p.x - brown.x);
          const reach = gap < 30 ? gap : Math.min(106, gap);
          brown.slamX = brown.x + dir * reach;
          brown.slamPending = true;
          this.audio.play('maceUp');
        }
      } else {
        brown.y = groundAt(this.level, brown.x);
      }
    }

    battle.hero.hurt = Math.max(0, battle.hero.hurt - dt * 2.2);

    // Blue's long-range shards keep flying until they leave the street or find
    // her. They are deliberately slower than the girl's own volley, so they can
    // be read and jumped.
    const keptBlue = [];
    for (const shard of battle.blueShards) {
      shard.life += dt;
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      if (shard.life > 2.4 || shard.x < this.cam.x - 40 || shard.x > this.cam.x + W + 40) continue;
      const hit = battle.hero.hp > 0
        && Math.abs(shard.x - p.x) < 8
        && shard.y > p.y - PH
        && shard.y < p.y + 2;
      if (hit) {
        battle.hero.hp = Math.max(0, battle.hero.hp - this.bossBlock(8));
        battle.hero.hurt = 1;
        this.audio.play('hurt');
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * TAU;
          const sp = 18 + Math.random() * 50;
          this.spawn({
            type: 'spark', x: p.x, y: p.y - 10,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 10,
            size: 1, color: i % 2 ? '#ffffff' : '#6fa8ff',
            max: 0.3 + Math.random() * 0.35, grav: 70, drag: 0.94,
          });
        }
        continue;
      }
      keptBlue.push(shard);
    }
    battle.blueShards = keptBlue;

    // Every press throws a volley, in either phase, with no wait between them.
    if (this.input.consume('shard')) this.throwWhiteShards();

    const laserNow = this.input.down('laser');
    if (laserNow && !battle.laserActive) battle.laserDamageT = 0;
    battle.laserActive = laserNow;
    this.audio.setBeam(laserNow);
    if (laserNow) {
      battle.laserDamageT += dt;
      // The beam is on call in both phases; the knights never sit this one out.
      while (battle.laserDamageT >= 0.1) {
        battle.laserDamageT -= 0.1;
        this.damageWithGuardianLaser();
      }
    } else {
      battle.laserDamageT = 0;
    }

    // Shards steer toward their chosen opponent, even while Blue is moving.
    const survivors = [];
    for (const shard of battle.shards) {
      shard.life += dt;
      const target = battle.bosses[shard.targetId];
      if (!target || !target.alive || shard.life > 2.0) continue;
      const tx = target.x - 2;
      const ty = groundAt(this.level, target.x) - 23;
      const dx = tx - shard.x;
      const dy = ty - shard.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const speed = 270;
      shard.vx = lerp(shard.vx, (dx / len) * speed, Math.min(1, dt * 4.5));
      shard.vy = lerp(shard.vy, (dy / len) * speed, Math.min(1, dt * 4.5));
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      if (Math.hypot(dx, dy) < 12) {
        this.damageBoss(target, 1, shard.x, shard.y);
        continue;
      }
      survivors.push(shard);
    }
    battle.shards = survivors;
    for (const boss of battle.bosses) boss.flash = Math.max(0, boss.flash - dt * 3.8);

    if (battle.hero.hp <= 0 && !battle.heroDown) {
      battle.heroDown = true;
      this.showHeroDown();
      return;
    }
    if (battle.defeated >= battle.totalDefeats && !battle.finish) this.showPortArrival();
  }

  castBlueShards(blue) {
    const battle = this.bossBattle;
    const L = this.level;
    if (!battle) return;
    const p = this.player;
    const ox = blue.x - 10;
    const oy = groundAt(L, blue.x) - 27;
    const aim = Math.atan2((p.y - 10) - oy, p.x - ox);
    const fury = 1 - blue.hp / blue.maxHp;
    const count = fury > 0.66 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const a = aim + (i - (count - 1) / 2) * 0.085;
      const speed = 170 + Math.random() * 10;
      battle.blueShards.push({
        x: ox,
        y: oy,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0,
        spin: (i - (count - 1) / 2) * 0.6,
      });
    }
    this.audio.play('blueShard');
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      const sp = 14 + Math.random() * 42;
      this.spawn({
        type: 'spark', x: ox, y: oy,
        vx: Math.cos(a) * sp - 16, vy: Math.sin(a) * sp,
        size: 1, color: i % 2 ? '#dff1ff' : '#6fa8ff',
        max: 0.25 + Math.random() * 0.3, grav: 26, drag: 0.94,
      });
    }
  }

  throwWhiteShards() {
    const battle = this.bossBattle;
    const p = this.player;
    if (!battle) return;
    // Girl duels Blue first. Once he falls, her shards join the knights against Brown.
    const target = battle.bosses.find((boss) => boss.kind === 'blue' && boss.alive)
      || battle.bosses.find((boss) => boss.kind === 'brown' && boss.alive);
    if (!target) return;

    // Three shards fly as one focused volley at the current opponent.
    for (let i = 0; i < 3; i++) {
      const sx = p.x + 8;
      const sy = p.y - 20 + (i - 1) * 3;
      const tx = target.x - 2;
      const ty = groundAt(this.level, target.x) - 23;
      const dx = tx - sx;
      const dy = ty - sy;
      const len = Math.max(1, Math.hypot(dx, dy));
      const fan = (i - 1) * 0.055;
      const a = Math.atan2(dy, dx) + fan;
      const speed = 270;
      battle.shards.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        targetId: target.id,
        life: 0,
        spin: (i - 1) * 0.55,
      });
    }
    this.audio.play(this.shardSound());
    for (let i = 0; i < 7; i++) {
      this.spawn({
        type: 'spark', x: p.x + 8, y: p.y - 20,
        vx: 18 + Math.random() * 28, vy: (Math.random() - 0.5) * 34,
        size: 1, color: i % 2 ? '#ffffff' : '#cfeaff',
        max: 0.28 + Math.random() * 0.22, drag: 0.92,
      });
    }
  }

  damageWithGuardianLaser() {
    const battle = this.bossBattle;
    if (!battle) return;
    // The knights' beam answers at any point in the fight, and it hits like a train.
    const target = battle.bosses.find((boss) => boss.alive && !boss.fleeing
      && (battle.brownEngaged ? boss.kind === 'brown' : boss.kind === 'blue'));
    if (!target) return;
    const beamY = groundAt(this.level, this.player.x) - 40;
    const bossY = groundAt(this.level, target.x) - 22;
    if (Math.abs(bossY - beamY) <= 44) {
      this.damageBoss(target, 6, target.x - 8, bossY);
    }
  }

  damageBoss(boss, amount, hitX, hitY) {
    const battle = this.bossBattle;
    if (!boss.alive || boss.fleeing) return;
    boss.hp = Math.max(0, boss.hp - amount);
    boss.flash = 1;
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * TAU;
      const speed = 18 + Math.random() * 58;
      this.spawn({
        type: 'spark', x: hitX, y: hitY,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        size: 1 + (i % 4 === 0 ? 1 : 0),
        color: i % 3 ? '#ffffff' : boss.color,
        max: 0.35 + Math.random() * 0.45, grav: 24, drag: 0.94,
      });
    }
    if (boss.hp <= 0) {
      boss.alive = false;
      battle.defeated++;
      this.audio.play('whisper');
      for (let i = 0; i < 28; i++) {
        const a = Math.random() * TAU;
        const speed = 22 + Math.random() * 76;
        this.spawn({
          type: 'spark',
          x: boss.x,
          y: groundAt(this.level, boss.x) - 22,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 12,
          size: 1 + (i % 5 === 0 ? 1 : 0),
          color: i % 2 ? boss.color : '#ffffff',
          max: 0.7 + Math.random() * 0.6,
          grav: 22,
          drag: 0.95,
        });
      }
      if (boss.kind === 'blue') {
        // The duel is over. The street opens, and the heavy one steps out of the dark.
        battle.blueShards.length = 0;
        const brown = battle.bosses.find((entry) => entry.kind === 'brown');
        if (brown) {
          brown.x = Math.min(this.level.width - 24, battle.arenaMax + 100);
          brown.y = groundAt(this.level, brown.x);
          brown.slamClock = 1.9;
          brown.slamRecover = 0;
        }
        battle.brownEngaged = true;
        battle.phase = 'brown';
        this.player.facing = 1;
      }
      if (boss.kind === 'brown') this.beginBrownFinish(boss);
    }
  }

  // He goes down, and the two of them take it from her. A short story, not a fight.
  beginBrownFinish(brown) {
    const battle = this.bossBattle;
    if (!battle || battle.finish) return;
    battle.finish = { t: 0, brown, stared: false, fired: false, gone: false, fade: 0 };
    battle.brownEngaged = false;
    battle.laserActive = false;
    this.audio.setBeam(false);
    battle.shards.length = 0;
    this.player.facing = 1;
  }

  updateBrownFinish(dt) {
    const battle = this.bossBattle;
    const f = battle.finish;
    const L = this.level;
    const p = this.player;
    const brown = f.brown;
    f.t += dt;

    // She holds her ground. This one is not hers.
    p.vx = 0;
    p.facing = 1;
    p.y = groundAt(L, p.x);
    p.onGround = true;

    // One of them either side of him, both turned inward on the same spot.
    const flank = [brown.x - 30, brown.x + 30];
    for (let i = 0; i < this.guardians.length; i++) {
      const gd = this.guardians[i];
      gd.x = damp(gd.x, flank[i], i === 0 ? 2.6 : 2.2, dt);
      gd.y = damp(gd.y, groundAt(L, gd.x) - 22, 3.4, dt);
      gd.lean = damp(gd.lean, f.fired ? 9 : 6, 3, dt);
    }

    // Frame the three of them, with the dying one in the middle of them.
    this.cam.x = damp(
      this.cam.x,
      clamp((p.x + brown.x) * 0.5 - W * 0.5, 0, Math.max(0, L.width - W)),
      2.2, dt,
    );

    if (!f.stared && f.t > 1.0) {
      f.stared = true;
      this.audio.play('whisper');
    }
    if (!f.fired && f.t > 1.9) {
      f.fired = true;
      this.audio.play('power');
    }

    if (f.fired) {
      const burn = f.t - 1.9;
      f.fade = clamp(burn / 2.4, 0, 1);
      if (Math.random() < dt * 42) {
        this.spawn({
          type: 'spark',
          x: brown.x + (Math.random() - 0.5) * 18,
          y: groundAt(L, brown.x) - 8 - Math.random() * 30,
          vx: (Math.random() - 0.5) * 40,
          vy: -10 - Math.random() * 30,
          size: 1,
          color: Math.random() < 0.5 ? '#ffffff' : brown.color,
          max: 0.3 + Math.random() * 0.4,
          grav: 30,
          drag: 0.94,
        });
      }
      if (!f.gone && burn > 2.4) {
        // the last of him, going out
        f.gone = true;
        this.audio.play('blast');
        const bx = brown.x;
        const by = groundAt(L, bx) - 22;
        for (let i = 0; i < 46; i++) {
          const a = Math.random() * TAU;
          const sp = 24 + Math.random() * 92;
          this.spawn({
            type: 'spark',
            x: bx,
            y: by,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - 10,
            size: 1 + (i % 6 === 0 ? 1 : 0),
            color: i % 2 ? brown.color : '#ffffff',
            max: 0.7 + Math.random() * 0.7,
            grav: 26,
            drag: 0.95,
          });
        }
      }
    }

    if (f.t > 5.0) this.showClimbEpilogue();
  }

  drawBrownFinish(g) {
    const L = this.level;
    const f = this.bossBattle.finish;
    const brown = f.brown;
    const bx = brown.x - this.cam.x;
    const baseY = groundAt(L, brown.x);
    const targetY = baseY - 24;
    const flicker = 0.5 + Math.sin(this.time * 30) * 0.5;

    // Both beams, from both of them, into the space between.
    if (f.fired && !f.gone) {
      const spread = 4 + f.fade * 3;
      const reach = 12 + f.fade * 16;
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 2; i++) {
        const gd = this.guardians[i];
        const kx = gd.x - this.cam.x;
        const ky = gd.y - 20;
        g.fillStyle = 'rgba(150,200,240,0.16)';
        g.beginPath();
        g.moveTo(kx, ky - spread * 2);
        g.lineTo(bx, targetY - reach * 2);
        g.lineTo(bx, targetY + reach * 2);
        g.lineTo(kx, ky + spread * 2);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(246,252,255,0.7)';
        g.beginPath();
        g.moveTo(kx, ky - spread);
        g.lineTo(bx, targetY - reach);
        g.lineTo(bx, targetY + reach);
        g.lineTo(kx, ky + spread);
        g.closePath();
        g.fill();
        glow(g, kx, ky, 16, '#dff1ff', 0.5);
      }
      glow(g, bx, targetY, 30 + f.fade * 22, '#ffffff', 0.32 * (1 - f.fade * 0.4));
      g.restore();
    }

    // He is still standing while the light eats him from the middle out.
    if (!f.gone && bx > -80 && bx < W + 80) {
      g.save();
      g.globalAlpha = clamp(1 - f.fade * (0.6 + flicker * 0.3), 0.06, 1);
      drawTeen(g, bx, baseY, this.time, {
        color: brown.color,
        style: brown.style,
        scale: brown.scale,
        flare: 0.5 + f.fade * 0.9,
        facing: -1,
      });
      g.restore();
      if (f.fade > 0.05) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        glow(g, bx, targetY, 22 + f.fade * 30, '#ffffff', 0.25 * f.fade);
        g.restore();
      }
    }
  }

  // The street is done with them. The road goes down to the water.
  showPortArrival() {
    if (this.mode === 'ending') return;
    this.bossBattle = null;
    this.mode = 'play';
    this.player.facing = 1;
    // Both of them are down: the story keeps its own score from here on.
    this.storyMetal = true;
    this.audio.setBeam(false);
    this.audio.applyBiome('metal');
    // Both of them are down. What they leave her costs no souls at all.
    this.grantPowers(
      ['leap', 'dash'],
      'TWO POWERS, FREELY GIVEN',
      'Blue had the ground and Brown had the street, and both are gone. Their last gift costs no souls: a second step in the air, and Shift to be somewhere else for a breath. The peddler will be waiting where the next road begins.',
      '#9fc8ff',
    );
    // The street is done. She walks on to the water.
    this.level.arenaX = null;
    this.level.teens = [];
    this.beginTransition();
  }

  // Metal takes over the story once the two of them are down.
  moodBiome() {
    return this.storyMetal ? 'metal' : this.level.theme;
  }

  // Both of them are down. Before the water, the long way up, and the city below.
  showClimbEpilogue() {
    if (this.mode === 'ending') return;
    this.bossBattle = null;
    this.mode = 'play';
    this.climbEpilogue = true;
    this.storyMetal = true;
    this.audio.applyBiome('metal');
    this.beginLookout();
    this.lookout.lines = [
      [0.6, 'SHE LEAVES THE LAST STREET AND CLIMBS UNTIL THE AIR THINS.'],
      [3.4, 'THE WIND TURNS TO TEETH. THE MOUNTAIN GIVES OUT.'],
      [6.4, 'BELOW HER: THE CITY, STILL BURNING. BOTH OF THEM GONE.'],
      [9.4, 'THE ROAD IS HERS NOW. IT GOES DOWN TO THE WATER.'],
    ];
    this.audio.play('power');
  }

  // The water after the port. Islands, then a coast no map has ever agreed on.
  beginVoyage() {
    this.ending = null;
    this.mode = 'play';
    this.voyage = { t: 0, next: this.levelIndex + 1 };
    this.fade = 1;
    this.fadeTarget = 0;
    this.audio.applyBiome('metal');
    this.audio.play('transition');
  }

  updateVoyage(dt) {
    const v = this.voyage;
    v.t += dt;
    if (v.t > 2 && this.input.pressed('restart')) {
      this.voyage = null;
      this.startGame();
      return;
    }
    // E skips the voyage at any point; the ending card remains a second exit.
    if (this.input.consume('interact') || v.t > 30.5) {
      this.finishVoyage();
    }
  }

  // One keeper, made ready to fight. Every stage boss comes through here, and
  // a glade that holds three of them makes three of these, one after another.
  makeBoss(cfg) {
    const L = this.level;
    const kind = cfg && cfg.kind ? cfg.kind : 'scorpion';
    const BOSS_HP = {
      giant: 240, tiger: 200, dragon: 160, scorpion: 160,
      fairy: 170, love: 190, ocean: 230,
    };
    const BOSS_NAME = {
      giant: 'THE SNOW GIANT', tiger: 'THE TIGER OF THE RUINS',
      dragon: 'THE WATER DRAGON', scorpion: 'THE SCORPION',
      fairy: 'THE FOREST FAIRY', love: 'THE LOVE GODDESS',
      ocean: 'THE OCEAN RAGE GOD',
    };
    const BOSS_SUBTITLE = {
      giant: 'THE PASS ITSELF', tiger: 'WHAT THE FIRE LEFT BEHIND',
      dragon: 'KEEPER OF THE LAST BRIDGE', scorpion: 'THE OLD KEEPER OF THE DUNES',
      fairy: 'MISTRESS OF THE GREEN', love: 'EVERY HEART SHE THROWS IS POISONED',
      ocean: 'THE TIDE THAT NEVER FORGIVES',
    };
    const BOSS_COLOR = {
      giant: '#b9dff2', tiger: '#e8a34a', dragon: '#8fe0d8', scorpion: '#d28a52',
      fairy: '#a8f08a', love: '#ff9ac8', ocean: '#7fd8ff',
    };
    const homeBridge = cfg && kind === 'dragon' && L.bridges
      ? L.bridges[cfg.bridge ?? L.bridges.length - 1] : null;
    const homeSea = cfg && kind === 'dragon' && L.seas && L.seas.length
      ? L.seas[0] : null;
    return {
      id: kind,
      kind,
      name: cfg.name || BOSS_NAME[kind],
      subtitle: cfg.subtitle || BOSS_SUBTITLE[kind],
      color: cfg.color || BOSS_COLOR[kind],
      x: cfg.x,
      hp: cfg.hp || BOSS_HP[kind],
      maxHp: cfg.hp || BOSS_HP[kind],
      alive: true,
      active: false,
      intro: 0,
      flash: 0,
      attackCd: 1.8,
      stingT: 0,
      stingMax: 0.95,
      stingX: cfg.x,
      stingHit: true,
      clawT: 0,
      clawMax: 0.55,
      clawHit: true,
      slamT: 0,
      slamMax: 1.0,
      slamX: cfg.x,
      slamHit: true,
      facing: -1,
      stomp: 0,
      // the tiger crouches and pounces; the dragon hops its bridge and breathes
      pounceT: 0,
      pounceMax: 0.55,
      pounceX: cfg.x,
      baseY: homeSea ? homeSea.surface : (homeBridge ? homeBridge.y : null),
      jumpT: 0,
      jumpMax: 1.0,
      jumpFrom: cfg.x,
      jumpTo: cfg.x,
      lift: 0,
      hops: 0,
      steamT: 0,
      steamMax: 0.85,
      steamHit: true,
      steamBurst: 0,
      // the trio of the glade: a wind-up, and what it is winding up for
      castT: 0,
      castMax: 0.9,
      spell: null,
      spellCd: 0,
      kissT: 0,
      hover: 0,
      rage: 0,
    };
  }

  initWilds() {
    const L = this.level;
    const dogs = (L.dogs || []).map((d, i) => ({
      id: `dog-${i}`,
      x: d.home ?? d.x,
      home: d.home ?? d.x,
      hp: 4,
      maxHp: 4,
      alive: true,
      flash: 0,
      biteCd: 0.5 + i * 0.17,
      pause: 0,
      dir: i % 2 ? -1 : 1,
      moving: false,
    }));
    const spiders = (L.spiders || []).map((d, i) => ({
      id: `spider-${i}`,
      x: d.home ?? d.x,
      home: d.home ?? d.x,
      hp: 6,
      maxHp: 6,
      alive: true,
      doomed: false,
      flash: 0,
      biteCd: 0.4 + i * 0.19,
      lungeT: 0,
      lungeCd: 0.8 + i * 0.25,
      lungeHit: true,
      pause: 0,
      dir: i % 2 ? -1 : 1,
      moving: false,
    }));
    const crabs = (L.crabs || []).map((d, i) => ({
      id: `crab-${i}`,
      x: d.home ?? d.x,
      home: d.home ?? d.x,
      hp: 4,
      maxHp: 4,
      alive: true,
      flash: 0,
      biteCd: 0.6 + (i % 4) * 0.13,
      pinchT: 0,
      pause: 0,
      dir: i % 2 ? -1 : 1,
      moving: false,
    }));
    // Rats come up out of the snow and out of the drains.
    const rats = (L.rats || []).map((d, i) => ({
      id: `rat-${i}`,
      kind: d.kind || L.ratKind || 'sewage',
      x: d.home ?? d.x,
      home: d.home ?? d.x,
      hp: 3,
      maxHp: 3,
      alive: true,
      flash: 0,
      biteCd: 0.5 + (i % 5) * 0.15,
      pause: 0,
      dir: i % 2 ? -1 : 1,
      moving: false,
    }));
    // Little elves that keep their distance and curse her from the flowers.
    const elves = (L.elves || []).map((d, i) => ({
      id: `elf-${i}`,
      variant: d.variant ?? (i % 6),
      x: d.home ?? d.x,
      home: d.home ?? d.x,
      hp: 5,
      maxHp: 5,
      alive: true,
      flash: 0,
      castT: 0,
      castCd: 1.2 + (i % 4) * 0.4,
      pause: 0,
      dir: i % 2 ? -1 : 1,
      moving: false,
    }));
    // A glade can hold more than one keeper: they come one after another.
    const queue = L.bosses && L.bosses.length ? L.bosses : (L.boss ? [L.boss] : []);
    const boss = queue.length ? this.makeBoss(queue[0]) : null;
    // Her life is hers for the whole road: a new stage does not mend her.
    this.lifeMax = 100;
    const startHP = this.lifeHP == null
      ? this.lifeMax : clamp(this.lifeHP, 0, this.lifeMax);
    this.combat = {
      hp: startHP,
      max: this.lifeMax,
      hurt: 0,
      invuln: 0,
      // The ward is spent, not mended: it carries from road to road the way
      // her life does, and only the peddler fills it back up.
      shield: this.upgradeCount('shield') > 0
        ? (this.shieldHP == null ? SHIELD_MAX : clamp(this.shieldHP, 0, SHIELD_MAX))
        : 0,
      shieldMax: SHIELD_MAX,
      dogs,
      spiders,
      crabs,
      rats,
      elves,
      boss,
      // Everyone still waiting in this glade, and whose turn it is.
      bossQueue: queue.slice(1),
      bossTotal: queue.length,
      bolts: [],
      waves: [],
      storms: [],
      clones: [],
      bossDefeated: false,
      bossStarted: false,
      shards: [],
      beamOn: false,
      beamTick: 0,
      beamDir: 1,
      guardianLasers: [],
    };
  }

  startScorpion() {
    const c = this.combat;
    if (!c || !c.boss || c.bossStarted) return;
    const b = c.boss;
    c.bossStarted = true;
    b.active = true;
    b.intro = 1.6;
    b.attackCd = 1.7;
    b.spellCd = 1.7;
    b.castT = 0;
    b.kissT = 0;
    b.rage = 0;
    this.card = null;
    this.player.facing = 1;
    this.audio.play('power');
    const tint = {
      giant: ['#b9dff2', '#f4fbff'],
      tiger: ['#d4a06a', '#f4d9a8'],
      dragon: ['#8fe0d8', '#e8fffb'],
      fairy: ['#a8f08a', '#efffdc'],
      love: ['#ff9ac8', '#fff0f8'],
      ocean: ['#7fd8ff', '#e8fbff'],
    }[b.kind] || ['#d4a06a', '#f4d9a8'];
    for (let i = 0; i < 44; i++) {
      const a = Math.random() * TAU;
      const sp = 14 + Math.random() * 58;
      this.spawn({
        type: 'mote',
        x: b.x + (Math.random() - 0.5) * 90,
        y: groundAt(this.level, b.x) - Math.random() * 8,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.4 - 12,
        size: Math.random() < 0.2 ? 2 : 1,
        color: i % 3 ? tint[0] : tint[1],
        max: 0.6 + Math.random() * 0.9,
        grav: 42,
        drag: 0.95,
      });
    }
  }

  updateWilds(dt) {
    const c = this.combat;
    if (!c) return;
    const L = this.level;
    const p = this.player;
    c.invuln = Math.max(0, c.invuln - dt);
    c.hurt = Math.max(0, c.hurt - dt * 2.2);
    this.tickElements(dt);

    if (!c.bossStarted && c.boss && p.x >= L.boss.triggerX) this.startScorpion();
    if (c.bossStarted && c.boss && c.boss.alive) {
      p.x = clamp(p.x, L.boss.arenaMin, L.exitX - 10);
    }

    for (const dog of c.dogs) {
      dog.flash = Math.max(0, dog.flash - dt * 4);
      dog.biteCd = Math.max(0, dog.biteCd - dt);
      if (!dog.alive) continue;
      const gy = groundAt(L, dog.x);
      const dx = p.x - dog.x;
      const close = Math.abs(dx) < 190 && Math.abs(p.y - gy) < 42;
      if (close) {
        dog.moving = true;
        dog.dir = Math.sign(dx) || dog.dir;
        dog.x += dog.dir * 38 * dt * foeSpeed(dog);
        if (Math.abs(dx) < 23 && Math.abs(p.y - gy) < 26 && dog.biteCd <= 0) {
          this.audio.play('dogBite');
          this.hurtWilds(7, dog.x);
          dog.biteCd = 1.15;
        }
      } else {
        dog.pause -= dt;
        if (dog.pause <= 0) {
          if (Math.abs(dog.x - dog.home) > 46) dog.dir = Math.sign(dog.home - dog.x) || dog.dir;
          else {
            dog.dir = Math.random() < 0.5 ? -1 : 1;
            dog.pause = 0.7 + Math.random() * 1.1;
          }
        }
        dog.x += dog.dir * 12 * dt * foeSpeed(dog);
        dog.moving = true;
      }
      dog.x = clamp(dog.x, 16, L.width - 16);
    }

    // Green-cliff crabs: low, quick, and far more numerous than the other
    // beasts. They rush in sideways and pinch at anything that comes near.
    for (const crab of c.crabs) {
      crab.flash = Math.max(0, crab.flash - dt * 4);
      crab.biteCd = Math.max(0, crab.biteCd - dt);
      crab.pinchT = Math.max(0, crab.pinchT - dt);
      if (!crab.alive) continue;
      const gy = groundAt(L, crab.x);
      const dx = p.x - crab.x;
      const close = Math.abs(dx) < 170 && Math.abs(p.y - gy) < 38;
      crab.moving = true;
      if (close) {
        crab.dir = Math.sign(dx) || crab.dir;
        if (Math.abs(dx) < 21 && Math.abs(p.y - gy) < 24 && crab.biteCd <= 0) {
          this.audio.play('crabPinch');
          if (this.hurtWilds(6, crab.x)) crab.pinchT = 0.22;
          crab.biteCd = 1.1;
        }
        if (Math.abs(dx) > 17) crab.x += crab.dir * 34 * dt * foeSpeed(crab);
      } else {
        crab.pause -= dt;
        if (crab.pause <= 0) {
          if (Math.abs(crab.x - crab.home) > 42) crab.dir = Math.sign(crab.home - crab.x) || crab.dir;
          else {
            crab.dir = Math.random() < 0.5 ? -1 : 1;
            crab.pause = 0.55 + Math.random() * 0.9;
          }
        }
        crab.x += crab.dir * 15 * dt * foeSpeed(crab);
      }
      crab.x = clamp(crab.x, 16, L.width - 16);
    }

    // The forest spiders are skittish until she comes close, then they skitter
    // and throw themselves at her. They are physical enemies, like the dogs.
    for (const spider of c.spiders) {
      spider.flash = Math.max(0, spider.flash - dt * 4);
      spider.biteCd = Math.max(0, spider.biteCd - dt);
      spider.lungeCd = Math.max(0, spider.lungeCd - dt);
      if (!spider.alive) continue;
      const gy = groundAt(L, spider.x);
      const dx = p.x - spider.x;
      const close = Math.abs(dx) < 210 && Math.abs(p.y - gy) < 46;
      if (spider.lungeT > 0) {
        spider.lungeT = Math.max(0, spider.lungeT - dt);
        spider.moving = true;
        spider.x += spider.dir * 180 * dt * foeSpeed(spider);
        if (!spider.lungeHit && Math.abs(p.x - spider.x) < 22 && Math.abs(p.y - gy) < 30) {
          spider.lungeHit = true;
          if (this.hurtWilds(8, spider.x)) this.audio.play('spiderBite');
          spider.biteCd = 1.25;
        }
      } else if (close) {
        spider.moving = true;
        spider.dir = Math.sign(dx) || spider.dir;
        if (Math.abs(dx) < 26) {
          if (spider.biteCd <= 0) {
            if (this.hurtWilds(8, spider.x)) this.audio.play('spiderBite');
            spider.biteCd = 1.25;
          }
        } else if (Math.abs(dx) < 92 && spider.lungeCd <= 0) {
          spider.lungeT = 0.24;
          spider.lungeHit = false;
          spider.lungeCd = 1.7;
          this.audio.play('spiderHiss');
        } else {
          spider.x += spider.dir * 48 * dt * foeSpeed(spider);
        }
      } else {
        spider.pause -= dt;
        if (spider.pause <= 0) {
          if (Math.abs(spider.x - spider.home) > 46) spider.dir = Math.sign(spider.home - spider.x) || spider.dir;
          else {
            spider.dir = Math.random() < 0.5 ? -1 : 1;
            spider.pause = 0.45 + Math.random() * 0.9;
          }
        }
        spider.x += spider.dir * 15 * dt * foeSpeed(spider);
        spider.moving = true;
      }
      spider.x = clamp(spider.x, 16, L.width - 16);
    }

    // Rats: they run in short bursts, stop dead, and try again. No patience.
    for (const rat of c.rats) {
      rat.flash = Math.max(0, rat.flash - dt * 4);
      rat.biteCd = Math.max(0, rat.biteCd - dt);
      if (!rat.alive) continue;
      const gy = groundAt(L, rat.x);
      const dx = p.x - rat.x;
      const close = Math.abs(dx) < 150 && Math.abs(p.y - gy) < 34;
      if (close) {
        rat.moving = true;
        rat.dir = Math.sign(dx) || rat.dir;
        rat.x += rat.dir * 56 * dt * foeSpeed(rat);
        if (Math.abs(dx) < 18 && Math.abs(p.y - gy) < 22 && rat.biteCd <= 0) {
          this.audio.play('dogBite');
          this.hurtWilds(5, rat.x);
          rat.biteCd = 0.95;
        }
      } else {
        rat.pause -= dt;
        if (rat.pause <= 0) {
          if (Math.abs(rat.x - rat.home) > 40) rat.dir = Math.sign(rat.home - rat.x) || rat.dir;
          else {
            rat.dir = Math.random() < 0.5 ? -1 : 1;
            rat.pause = 0.5 + Math.random() * 0.9;
          }
        }
        rat.x += rat.dir * 22 * dt * foeSpeed(rat);
        rat.moving = true;
      }
      rat.x = clamp(rat.x, 16, L.width - 16);
    }

    // The little elves will not be touched. They keep their distance, raise a
    // hand, and send a spore of green light down the road after her.
    for (const elf of c.elves) {
      elf.flash = Math.max(0, elf.flash - dt * 4);
      elf.castT = Math.max(0, elf.castT - dt);
      elf.castCd = Math.max(0, elf.castCd - dt);
      if (!elf.alive) continue;
      const gy = groundAt(L, elf.x);
      const dx = p.x - elf.x;
      const ad = Math.abs(dx);
      elf.moving = false;
      if (ad < 230 && Math.abs(p.y - gy) < 52) {
        elf.dir = Math.sign(dx) || elf.dir;
        if (ad < 66) {
          elf.moving = true;
          elf.x -= elf.dir * 34 * dt * foeSpeed(elf);
        } else if (ad > 175) {
          elf.moving = true;
          elf.x += elf.dir * 20 * dt * foeSpeed(elf);
        }
        if (elf.castCd <= 0) {
          elf.castT = 0.45;
          elf.castCd = 2.1 + Math.random() * 0.9;
          const ex = elf.x + elf.dir * 6;
          const ey = gy - 14;
          const ty = p.y - 10;
          const a = Math.atan2(ty - ey, p.x - ex);
          this.addBolt({
            kind: 'spore', x: ex, y: ey,
            vx: Math.cos(a) * 96, vy: Math.sin(a) * 96,
            dmg: 5, r: 3, max: 3.4,
          });
          this.audio.play('spiderHiss');
        }
      } else {
        elf.pause -= dt;
        if (elf.pause <= 0) {
          if (Math.abs(elf.x - elf.home) > 40) elf.dir = Math.sign(elf.home - elf.x) || elf.dir;
          else {
            elf.dir = Math.random() < 0.5 ? -1 : 1;
            elf.pause = 1 + Math.random() * 1.4;
          }
        }
        elf.x += elf.dir * 13 * dt * foeSpeed(elf);
        elf.moving = true;
      }
      elf.x = clamp(elf.x, 16, L.width - 16);
    }

    for (const beam of c.guardianLasers) {
      beam.t += dt;
      beam.x = beam.target.x;
      if (!beam.hit && beam.t >= 0.13 && beam.target.alive) {
        beam.hit = true;
        this.damageWilds(beam.target, 999, beam.x, groundAt(L, beam.x) - 18);
      }
    }
    c.guardianLasers = c.guardianLasers.filter((beam) => beam.t < beam.dur);
    if (this.upgradeCount('warden') > 0) this.guardianSweep(dt);

          if (c.boss && c.boss.active && c.boss.alive) {
      this.bossBlow = true;
      if (c.boss.kind === 'giant') this.updateGiant(dt);
      else if (c.boss.kind === 'tiger') this.updateTiger(dt);
      else if (c.boss.kind === 'dragon') this.updateDragon(dt);
      else if (c.boss.kind === 'fairy') this.updateFairy(dt);
      else if (c.boss.kind === 'love') this.updateLove(dt);
      else if (c.boss.kind === 'ocean') this.updateOcean(dt);
      else this.updateScorpion(dt);
      this.bossBlow = false;
    }
    this.updateBossWard(dt);

    if (this.input.consume('shard')) this.throwWildsShards();
    c.beamDir = p.facing || 1;
    c.beamOn = this.input.down('laser') && (
      c.dogs.some((dog) => dog.alive)
      || c.spiders.some((spider) => spider.alive)
      || c.crabs.some((crab) => crab.alive)
      || c.rats.some((rat) => rat.alive)
      || c.elves.some((elf) => elf.alive)
      || (c.boss && c.boss.active && c.boss.alive)
    );
    this.audio.setBeam(c.beamOn);
    if (c.beamOn) {
      c.beamTick += dt;
      while (c.beamTick >= 0.1) {
        c.beamTick -= 0.1;
        this.damageWithWildsBeam();
      }
    } else {
      c.beamTick = 0;
    }

    const keep = [];
    for (const shard of c.shards) {
      shard.life += dt;
      const target = shard.target;
      // A volley thrown down an empty road keeps its course and burns itself
      // out; only a shard with someone to find turns and follows them.
      if (!target || !target.alive) {
        if (shard.free && shard.life < 1.2) {
          shard.x += shard.vx * dt;
          shard.y += shard.vy * dt;
          keep.push(shard);
        }
        continue;
      }
      if (shard.life > 2.0) continue;
      const ty = target === c.boss ? this.bossAimY(c.boss) : groundAt(L, target.x) - 9;
      const dx = target.x - shard.x;
      const dy = ty - shard.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      shard.vx = lerp(shard.vx, (dx / len) * 280, Math.min(1, dt * 5));
      shard.vy = lerp(shard.vy, (dy / len) * 280, Math.min(1, dt * 5));
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      if (Math.hypot(target.x - shard.x, ty - shard.y) < 15) {
        this.damageWilds(target, 1, shard.x, shard.y, { elemental: true });
        continue;
      }
      keep.push(shard);
    }
    c.shards = keep;

    // Whatever she has left is what the next road starts with.
    this.lifeHP = c.hp;
    this.shieldHP = c.shield;
    if (c.hp <= 0) this.showWildsDown();
  }

  updateScorpion(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.x = clamp(b.x, L.boss.arenaMin + 30, L.width - 42);
    b.y = groundAt(L, b.x);
    b.facing = Math.sign(p.x - b.x) || b.facing;
    if (b.intro > 0) return;

    const dx = p.x - b.x;
    if (Math.abs(dx) > 120) b.x += Math.sign(dx) * 25 * dt;
    if (Math.abs(dx) < 26 && c.invuln <= 0 && Math.abs(p.y - b.y) < 28) {
      this.hurtWilds(9, b.x);
    }

    if (b.stingT > 0) {
      b.stingT = Math.max(0, b.stingT - dt);
      if (b.stingT <= 0 && !b.stingHit) {
        b.stingHit = true;
        b.stomp = 0.55;
        const hit = Math.abs(p.x - b.stingX) < 38 && Math.abs(p.y - b.y) < 30;
        if (hit) this.hurtWilds(15, b.stingX);
        this.audio.play('maceSlam');
        for (let i = 0; i < 22; i++) {
          const side = i % 2 ? 1 : -1;
          this.spawn({
            type: 'spark',
            x: b.stingX + side * (4 + Math.random() * 16),
            y: groundAt(L, b.stingX) - 2,
            vx: side * (20 + Math.random() * 60),
            vy: -12 - Math.random() * 36,
            size: i % 4 ? 1 : 2,
            color: i % 2 ? '#e0a060' : '#ffd9a0',
            max: 0.4 + Math.random() * 0.5,
            grav: 54,
            drag: 0.94,
          });
        }
      }
    } else if (b.clawT > 0) {
      b.clawT = Math.max(0, b.clawT - dt);
      if (b.clawT <= 0 && !b.clawHit) {
        b.clawHit = true;
        if (Math.abs(p.x - b.x) < 78 && Math.abs(p.y - b.y) < 28) this.hurtWilds(12, b.x);
        else this.audio.play('scorpionClaw');
      }
    } else {
      b.attackCd -= dt;
      if (b.attackCd <= 0) {
        if (Math.abs(dx) < 105) {
          b.clawT = b.clawMax;
          b.clawHit = false;
          this.audio.play('scorpionClaw');
        } else if (Math.abs(dx) < 175) {
          // The tail is a physical strike in front of the scorpion, not a
          // projectile aimed at the girl's feet.
          b.stingT = b.stingMax;
          b.stingX = b.x + b.facing * 66;
          b.stingHit = false;
          this.audio.play('scorpionSting');
        }
        b.attackCd = 2.0 + Math.random() * 1.1;
      }
    }
  }

  updateGiant(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.x = clamp(b.x, L.boss.arenaMin + 30, Math.min(L.boss.arenaMax - 30, L.width - 42));
    b.y = groundAt(L, b.x);
    b.facing = Math.sign(p.x - b.x) || b.facing;
    if (b.intro > 0) return;

    const dx = p.x - b.x;
    if (Math.abs(dx) > 118) b.x += Math.sign(dx) * 34 * dt;
    if (Math.abs(dx) < 42 && c.invuln <= 0 && Math.abs(p.y - b.y) < 34) {
      this.hurtWilds(10, b.x);
    }

    if (b.slamT > 0) {
      b.slamT = Math.max(0, b.slamT - dt);
      if (b.slamT <= 0 && !b.slamHit) {
        b.slamHit = true;
        b.stomp = 0.8;
        const hit = Math.abs(p.x - b.slamX) < 68 && Math.abs(p.y - b.y) < 50;
        if (hit) this.hurtWilds(20, b.slamX);
        this.audio.play('maceSlam');
        for (let i = 0; i < 34; i++) {
          const side = i % 2 ? 1 : -1;
          this.spawn({
            type: i % 3 ? 'snow' : 'spark',
            x: b.slamX + side * (2 + Math.random() * 28),
            y: groundAt(L, b.slamX) - 2,
            vx: side * (18 + Math.random() * 74),
            vy: -18 - Math.random() * 58,
            size: i % 5 ? 1 : 2,
            color: i % 2 ? '#dff3ff' : '#ffffff',
            max: 0.45 + Math.random() * 0.55,
            grav: 54,
            drag: 0.94,
          });
        }
        for (let i = 0; i < 18; i++) {
          this.spawn({
            type: 'smoke',
            x: b.slamX + (Math.random() - 0.5) * 66,
            y: groundAt(L, b.slamX) - 4 - Math.random() * 10,
            vx: (Math.random() - 0.5) * 30,
            vy: -8 - Math.random() * 16,
            size: 2 + Math.floor(Math.random() * 3),
            color: '#dbe8f4',
            max: 0.5 + Math.random() * 0.7,
            alpha: 0.28,
            drag: 0.95,
          });
        }
      }
    } else {
      b.attackCd -= dt;
      if (b.attackCd <= 0) {
        const dir = p.x < b.x ? -1 : 1;
        const gap = Math.abs(p.x - b.x);
        b.slamX = b.x + dir * Math.min(112, gap);
        b.slamT = b.slamMax;
        b.slamHit = false;
        this.audio.play('maceUp');
        b.attackCd = 2.15 + Math.random() * 0.75;
      }
    }
  }

  // The ruined city's tiger: a giant on two legs. It closes the distance
  // fast, swipes with one paw, and now and then leaps onto the ground where
  // she is standing.
  updateTiger(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.x = clamp(b.x, L.boss.arenaMin + 24, Math.min(L.boss.arenaMax - 24, L.width - 42));
    b.y = groundAt(L, b.x);
    b.facing = Math.sign(p.x - b.x) || b.facing;
    if (b.intro > 0) return;

    if (b.clawT > 0) {
      b.clawT = Math.max(0, b.clawT - dt);
      if (b.clawT <= 0 && !b.clawHit) {
        b.clawHit = true;
        b.stomp = 0.35;
        const hit = Math.abs(p.x - b.x) < 96 && Math.abs(p.y - b.y) < 34;
        if (hit) this.hurtWilds(14, b.x);
        this.audio.play('scorpionClaw');
      }
      return;
    }
    if (b.pounceT > 0) {
      b.pounceT = Math.max(0, b.pounceT - dt);
      const k = 1 - b.pounceT / b.pounceMax;
      b.x = lerp(b.x, b.pounceX, Math.min(1, dt * 7));
      b.lift = Math.sin(k * Math.PI) * 26;
      if (b.pounceT <= 0) {
        b.lift = 0;
        b.stomp = 0.6;
        const hit = Math.abs(p.x - b.x) < 52 && Math.abs(p.y - b.y) < 40;
        if (hit) this.hurtWilds(16, b.x);
        this.audio.play('maceSlam');
        for (let i = 0; i < 18; i++) {
          const side = i % 2 ? 1 : -1;
          this.spawn({
            type: 'spark',
            x: b.x + side * (2 + Math.random() * 18),
            y: groundAt(L, b.x) - 2,
            vx: side * (26 + Math.random() * 62),
            vy: -10 - Math.random() * 30,
            size: i % 4 ? 1 : 2,
            color: i % 2 ? '#c88a4a' : '#f0dcc0',
            max: 0.4 + Math.random() * 0.45,
            grav: 60,
            drag: 0.94,
          });
        }
        b.attackCd = 1.05;
      }
      return;
    }

    const dx = p.x - b.x;
    const ad = Math.abs(dx);
    b.lift = 0;
    // It stalks her: a walk when far, a charge when the gap opens up.
    if (ad > 70) b.x += Math.sign(dx) * (ad > 220 ? 118 : 62) * dt;
    if (ad < 60 && c.invuln <= 0 && Math.abs(p.y - b.y) < 36) this.hurtWilds(11, b.x);

    b.attackCd -= dt;
    if (b.attackCd <= 0) {
      if (ad < 118) {
        b.clawT = b.clawMax;
        b.clawHit = false;
        this.audio.play('spiderHiss');
      } else {
        b.pounceT = b.pounceMax;
        b.pounceX = clamp(p.x, L.boss.arenaMin + 20, Math.min(L.boss.arenaMax - 20, L.width - 20));
        this.audio.play('spiderHiss');
      }
      b.attackCd = 1.6 + Math.random() * 0.9;
    }
  }

  // The last bridge's water dragon. It vaults from one end of the bridge to
  // the other, and after every second landing it lets out a Steam Blast that
  // costs her an eighth of her life wherever she stands on the bridge.
  updateDragon(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    const bridge = L.bridges && L.bridges[b.bridge ?? -1];
    // The last span is only a bridge: cliff, a cut, and one deck across it.
    // The dragon keeps to the planks, one end of the span to the other.
    const sideL = bridge ? bridge.x + 26 : L.boss.arenaMin + 40;
    const sideR = bridge ? bridge.x + bridge.w - 26 : L.boss.arenaMax - 40;
    b.baseY = bridge ? bridge.y : groundAt(L, b.x);
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.steamBurst = Math.max(0, (b.steamBurst || 0) - dt);
    b.facing = Math.sign(p.x - b.x) || b.facing;
    if (b.intro > 0) return;

    // The blast gathers in its throat, then goes off along the whole bridge.
    if (b.steamT > 0) {
      b.steamT = Math.max(0, b.steamT - dt);
      b.lift = 0;
      if (b.steamT <= 0 && !b.steamHit) {
        b.steamHit = true;
        b.steamBurst = 0.55;
        this.audio.play('blast');
        for (let i = 0; i < 34; i++) {
          const a = Math.random() * TAU;
          const sp = 20 + Math.random() * 78;
          this.spawn({
            type: i % 3 ? 'smoke' : 'mote',
            x: b.x + (Math.random() - 0.5) * 40,
            y: b.baseY - 52 - Math.random() * 10,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp * 0.6 - 8,
            size: 2 + Math.floor(Math.random() * 3),
            color: i % 2 ? '#dff8f4' : '#ffffff',
            max: 0.5 + Math.random() * 0.6,
            alpha: 0.34,
            drag: 0.94,
          });
        }
        // The blast runs the whole span, so the ends of the bridge save
        // nobody. It rolls low along the planks, though: a jump carries her
        // over it while it passes underneath.
        const deckY = bridge ? bridge.y : groundAt(L, p.x);
        const airborne = !p.onGround && p.y < deckY - 8;
        if (!airborne && p.x > L.boss.arenaMin - 40 && p.x < L.boss.arenaMax + 40) {
          this.hurtWilds(9, b.x);
        }
      }
      return;
    }

    if (b.jumpT > 0) {
      b.jumpT = Math.max(0, b.jumpT - dt);
      const k = 1 - b.jumpT / b.jumpMax;
      b.x = lerp(b.jumpFrom, b.jumpTo, k);
      // One long arc from end to end of the deck, so the leap clears the
      // whole span instead of skimming the boards at either end.
      b.lift = Math.pow(Math.sin(k * Math.PI), 0.72) * 74;
      if (b.jumpT <= 0) {
        b.lift = 0;
        b.stomp = 0.4;
        b.hops = (b.hops || 0) + 1;
        // It comes down on the planks: the deck shudders and a ring of pale
        // spray comes off the boards around it.
        for (let i = 0; i < 16; i++) {
          this.spawn({
            type: i % 2 ? 'smoke' : 'mote',
            x: b.x + (Math.random() - 0.5) * 30,
            y: b.baseY - 2,
            vx: (Math.random() - 0.5) * 52,
            vy: -22 - Math.random() * 54,
            size: 1 + Math.floor(Math.random() * 2),
            color: i % 3 ? '#cfeae4' : '#ffffff',
            max: 0.35 + Math.random() * 0.4,
            grav: 92,
            drag: 0.95,
          });
        }
        // Every third crossing, the steam comes out.
        if (b.hops % 3 === 0) {
          b.steamT = b.steamMax;
          b.steamHit = false;
          this.audio.play('blueCharge');
        }
        b.attackCd = 0.85;
      }
      return;
    }

    b.lift = 0;
    const dx = p.x - b.x;
    // Anything standing under it gets bitten.
    if (Math.abs(dx) < 56 && c.invuln <= 0 && Math.abs(p.y - b.baseY) < 42) {
      this.hurtWilds(9, b.x);
    }
    b.attackCd -= dt * foeSpeed(b);
    if (b.attackCd <= 0) {
      const mid = (sideL + sideR) * 0.5;
      b.jumpFrom = b.x;
      b.jumpTo = b.x < mid ? sideR : sideL;
      b.jumpT = b.jumpMax = 0.95;
      this.audio.play('jump');
    }
  }

  // ---- the glade's three keepers -----------------------------------------

  addBolt(opts) {
    const c = this.combat;
    if (!c) return;
    c.bolts.push({
      kind: 'spore', x: 0, y: 0, vx: 0, vy: 0, dmg: 5, r: 3, life: 0, max: 4, grav: 0, ...opts,
    });
  }

  // Every bolt, wave, tornado and borrowed double the glade's keepers throw.
  updateBossWard(dt) {
    const c = this.combat;
    if (!c) return;
    const L = this.level;
    const p = this.player;
    const hurtY = p.y - 9;

    // the fairy's shadow clones drift, and shoot on their own clock
    for (const clone of c.clones) {
      clone.t += dt;
      clone.cd = Math.max(0, clone.cd - dt);
      clone.x += Math.sin(clone.t * 1.4 + clone.seed) * 14 * dt;
      if (clone.cd <= 0 && Math.abs(p.x - clone.x) < 330) {
        clone.cd = 2.3;
        const ey = groundAt(L, clone.x) - 40;
        const a = Math.atan2(hurtY - ey, p.x - clone.x);
        this.addBolt({
          kind: 'arrow', x: clone.x, y: ey,
          vx: Math.cos(a) * 190, vy: Math.sin(a) * 190,
          dmg: 5, r: 3, max: 3.4, grav: 40,
        });
      }
    }
    c.clones = c.clones.filter((clone) => clone.t < clone.dur);

    const keep = [];
    this.bossBlow = true;
    for (const bolt of c.bolts) {
      bolt.life += dt;
      if (bolt.kind === 'heart') {
        // love follows her, at least a little
        const a = Math.atan2(hurtY - bolt.y, p.x - bolt.x);
        bolt.vx = lerp(bolt.vx, Math.cos(a) * 112, Math.min(1, dt * 1.3));
        bolt.vy = lerp(bolt.vy, Math.sin(a) * 112, Math.min(1, dt * 1.3));
      }
      bolt.vy += (bolt.grav || 0) * dt;
      bolt.x += bolt.vx * dt;
      bolt.y += bolt.vy * dt;
      const gy = groundAt(L, clamp(bolt.x, 0, L.width - 1));
      let dead = bolt.life > (bolt.max || 4);
      if (bolt.grav && bolt.y > gy - 2) {
        dead = true;
        this.puffBolt(bolt, gy - 2);
      }
      if (!dead && Math.abs(bolt.x - p.x) < 7 + bolt.r && Math.abs(bolt.y - hurtY) < 12 + bolt.r) {
        dead = true;
        this.puffBolt(bolt, bolt.y);
        this.hurtWilds(bolt.dmg, bolt.x);
      }
      if (!dead) keep.push(bolt);
    }
    c.bolts = keep;

    // the great waves roll along the glade floor: jump them, or go down
    for (const wave of c.waves) {
      wave.t += dt;
      wave.x += wave.dir * wave.speed * dt;
      if (!wave.hit && Math.abs(wave.x - p.x) < 16) {
        const deckY = groundAt(L, p.x);
        const airborne = !p.onGround && p.y < deckY - 12;
        if (!airborne) {
          wave.hit = true;
          this.hurtWilds(wave.dmg, wave.x);
        }
      }
    }
    const arena = L.boss || { arenaMin: 0, arenaMax: L.width };
    c.waves = c.waves.filter((wave) => wave.t < 6
      && wave.x > arena.arenaMin - 140 && wave.x < arena.arenaMax + 140);

    // tornadoes wander toward her and keep chewing
    for (const storm of c.storms) {
      storm.t += dt;
      storm.cd = Math.max(0, storm.cd - dt);
      const dir = Math.sign(p.x - storm.x) || 1;
      storm.x += dir * 32 * dt * foeSpeed(storm);
      if (storm.cd <= 0 && Math.abs(p.x - storm.x) < 26
        && Math.abs(p.y - groundAt(L, p.x)) < 70) {
        storm.cd = 0.7;
        this.hurtWilds(5, storm.x);
      }
    }
    c.storms = c.storms.filter((storm) => storm.t < storm.dur);
    this.bossBlow = false;
  }

  puffBolt(bolt, y) {
    const color = {
      arrow: '#b6ff9a', fireball: '#ffb055', heart: '#ff9ac8',
      kiss: '#ff6f91', fish: '#9fe0ff', spore: '#c8ff9a',
    }[bolt.kind] || '#ffffff';
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * TAU;
      const sp = 14 + Math.random() * 46;
      this.spawn({
        type: 'spark',
        x: bolt.x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 10,
        size: i % 3 ? 1 : 2,
        color: i % 2 ? color : '#ffffff',
        max: 0.25 + Math.random() * 0.35,
        grav: 40,
        drag: 0.93,
      });
    }
  }

  // THE FOREST FAIRY: poisoned arrows out of the sky, one enormous fire ball,
  // and doubles of herself that keep shooting.
  updateFairy(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.x = clamp(b.x, L.boss.arenaMin + 36, Math.min(L.boss.arenaMax - 36, L.width - 46));
    b.facing = Math.sign(p.x - b.x) || b.facing;
    b.hover = 26 + Math.sin(this.time * 2.2) * 5;
    if (b.intro > 0) return;

    if (b.castT > 0) {
      b.castT = Math.max(0, b.castT - dt);
      b.hover = 32;
      if (b.castT <= 0) this.fairyCast(b);
      return;
    }

    const dx = p.x - b.x;
    const ad = Math.abs(dx);
    b.hover = 24 + Math.sin(this.time * 2.2) * 4;
    if (ad > 215) b.x += Math.sign(dx) * 30 * dt * foeSpeed(b);
    else if (ad < 105) b.x -= Math.sign(dx) * 26 * dt * foeSpeed(b);

    b.spellCd -= dt * foeSpeed(b);
    if (b.spellCd <= 0) {
      const roll = Math.random();
      b.spell = roll < 0.4 ? 'arrows' : roll < 0.72 ? 'fire' : 'clone';
      b.castT = b.castMax = b.spell === 'fire' ? 1.15 : 0.85;
      b.spellCd = 2.2 + Math.random() * 0.9;
      this.audio.play(b.spell === 'fire' ? 'blueCharge' : 'spiderHiss');
    }
  }

  fairyCast(b) {
    const c = this.combat;
    const L = this.level;
    const p = this.player;
    if (b.spell === 'arrows') {
      // a poisoned rain over the whole glade, and nowhere to stand is safe
      const from = Math.max(L.boss.arenaMin + 16, p.x - 210);
      const to = Math.min(L.boss.arenaMax - 16, p.x + 210);
      const n = 9;
      for (let i = 0; i < n; i++) {
        const x = lerp(from, to, i / (n - 1)) + (Math.random() - 0.5) * 24;
        this.addBolt({
          kind: 'arrow', x, y: -24 - Math.random() * 70,
          vx: (Math.random() - 0.5) * 14, vy: 150 + Math.random() * 90,
          dmg: 6, r: 3, max: 4, grav: 130,
        });
      }
      this.audio.play('spiderHiss');
    } else if (b.spell === 'fire') {
      // FIRE BALL JUTSU: one ball, the size of a house, straight down the glade
      const ey = groundAt(L, b.x) - 36;
      const a = Math.atan2((p.y - 12) - ey, p.x - b.x);
      this.addBolt({
        kind: 'fireball', x: b.x + b.facing * 16, y: ey,
        vx: Math.cos(a) * 116, vy: Math.sin(a) * 116,
        dmg: 18, r: 20, max: 6,
      });
      this.audio.play('blast');
      for (let i = 0; i < 20; i++) {
        const ang = Math.random() * TAU;
        const sp = 16 + Math.random() * 60;
        this.spawn({
          type: 'spark',
          x: b.x + b.facing * 16,
          y: ey,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          size: i % 4 ? 1 : 2,
          color: i % 2 ? '#ffb055' : '#fff0c0',
          max: 0.4 + Math.random() * 0.5,
          drag: 0.93,
        });
      }
    } else {
      // SHADOW CLONE JUTSU
      for (let i = 0; i < 2; i++) {
        c.clones.push({
          x: clamp(b.x + (i ? 58 : -58), L.boss.arenaMin + 30, L.boss.arenaMax - 30),
          t: 0,
          dur: 6.5,
          cd: 0.7 + i * 0.5,
          seed: i * 2.3 + 1,
        });
      }
      this.audio.play('power');
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * TAU;
        const sp = 10 + Math.random() * 44;
        this.spawn({
          type: 'smoke',
          x: b.x + (Math.random() - 0.5) * 60,
          y: groundAt(L, b.x) - 30 - Math.random() * 20,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp * 0.7 - 6,
          size: 2 + Math.floor(Math.random() * 3),
          color: '#3f7a44',
          max: 0.7 + Math.random() * 0.7,
          alpha: 0.5,
          drag: 0.94,
        });
      }
    }
    b.spell = null;
  }

  // THE LOVE GODDESS: her heart, thrown, and her kisses, which are poisoned.
  updateLove(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.kissT = Math.max(0, (b.kissT || 0) - dt);
    b.x = clamp(b.x, L.boss.arenaMin + 30, Math.min(L.boss.arenaMax - 30, L.width - 44));
    b.facing = Math.sign(p.x - b.x) || b.facing;
    b.hover = 4 + Math.sin(this.time * 1.6) * 2;
    if (b.intro > 0) return;

    if (b.castT > 0) {
      b.castT = Math.max(0, b.castT - dt);
      if (b.castT <= 0) this.loveCast(b);
      return;
    }

    const dx = p.x - b.x;
    const ad = Math.abs(dx);
    if (ad > 170) b.x += Math.sign(dx) * 24 * dt * foeSpeed(b);
    else if (ad < 90) b.x -= Math.sign(dx) * 20 * dt * foeSpeed(b);

    b.spellCd -= dt * foeSpeed(b);
    if (b.spellCd <= 0) {
      b.spell = Math.random() < 0.55 ? 'hearts' : 'kiss';
      b.castT = b.castMax = 0.8;
      b.spellCd = 1.9 + Math.random() * 0.9;
      this.audio.play('blueCharge');
    }
  }

  loveCast(b) {
    const L = this.level;
    const p = this.player;
    const ey = groundAt(L, b.x) - 46;
    if (b.spell === 'hearts') {
      // shooting love: three hearts in a fan
      for (let i = -1; i <= 1; i++) {
        const a = Math.atan2((p.y - 10) - ey, p.x - b.x) + i * 0.26;
        this.addBolt({
          kind: 'heart', x: b.x + b.facing * 10, y: ey,
          vx: Math.cos(a) * 104, vy: Math.sin(a) * 104,
          dmg: 7, r: 5, max: 4.8,
        });
      }
      this.audio.play('memory');
    } else {
      // a poisoned kiss, thrown underhand so it arcs
      b.kissT = 0.45;
      const a = Math.atan2((p.y - 16) - ey, p.x - b.x) - 0.2;
      this.addBolt({
        kind: 'kiss', x: b.x + b.facing * 10, y: ey,
        vx: Math.cos(a) * 140, vy: Math.sin(a) * 140,
        dmg: 9, r: 5, max: 3.4, grav: 80,
      });
      this.audio.play('spiderHiss');
    }
    b.spell = null;
  }

  // THE OCEAN RAGE GOD: the great wave, the tornado, and a sky of fish.
  updateOcean(dt) {
    const c = this.combat;
    const b = c.boss;
    const L = this.level;
    const p = this.player;
    b.flash = Math.max(0, b.flash - dt * 3.8);
    b.stomp = Math.max(0, b.stomp - dt);
    b.intro = Math.max(0, b.intro - dt);
    b.rage = b.castT > 0 ? 1 : Math.max(0, (b.rage || 0) - dt * 1.6);
    b.x = clamp(b.x, L.boss.arenaMin + 34, Math.min(L.boss.arenaMax - 34, L.width - 46));
    b.facing = Math.sign(p.x - b.x) || b.facing;
    b.hover = 0;
    if (b.intro > 0) return;

    if (b.castT > 0) {
      b.castT = Math.max(0, b.castT - dt);
      if (b.castT <= 0) this.oceanCast(b);
      return;
    }

    const dx = p.x - b.x;
    const ad = Math.abs(dx);
    if (ad > 155) b.x += Math.sign(dx) * 22 * dt * foeSpeed(b);
    else if (ad < 80) b.x -= Math.sign(dx) * 16 * dt * foeSpeed(b);

    b.spellCd -= dt * foeSpeed(b);
    if (b.spellCd <= 0) {
      const roll = Math.random();
      b.spell = roll < 0.4 ? 'wave' : roll < 0.7 ? 'storm' : 'fish';
      b.castT = b.castMax = 0.95;
      b.spellCd = 2.3 + Math.random() * 1.0;
      this.audio.play('blueCharge');
    }
  }

  oceanCast(b) {
    const c = this.combat;
    const L = this.level;
    const p = this.player;
    if (b.spell === 'wave') {
      c.waves.push({
        x: b.x + b.facing * 20, dir: b.facing, speed: 150, dmg: 14, t: 0, hit: false,
      });
      this.audio.play('blast');
    } else if (b.spell === 'storm') {
      c.storms.push({ x: b.x + b.facing * 50, t: 0, dur: 5.5, cd: 0.5 });
      this.audio.play('blueCharge');
    } else {
      // rain of fishes
      const from = Math.max(L.boss.arenaMin + 16, p.x - 200);
      const to = Math.min(L.boss.arenaMax - 16, p.x + 200);
      for (let i = 0; i < 10; i++) {
        const x = lerp(from, to, i / 9) + (Math.random() - 0.5) * 26;
        this.addBolt({
          kind: 'fish', x, y: -30 - Math.random() * 80,
          vx: (Math.random() - 0.5) * 20, vy: 130 + Math.random() * 80,
          dmg: 7, r: 4, max: 4.5, grav: 150,
        });
      }
      this.audio.play('whale');
    }
    b.spell = null;
  }

  // A boss blow is halved while the ghost aegis is hers, whatever its weight.
  bossBlock(amount) {
    return this.upgradeCount('aegis') > 0 ? Math.max(1, Math.ceil(amount * 0.5)) : amount;
  }

  hurtWilds(amount, sourceX) {
    const c = this.combat;
    if (!c || c.invuln > 0 || this.mode === 'ending') return false;
    // Riding the ghosts, nothing on the road can reach her.
    if (this.ride) return false;
    if (this.upgradeCount('aegis') > 0) {
      if (!this.bossBlow) {
        // A bot's blow dies on the ghost light: it costs her nothing at all.
        c.invuln = 0.35;
        const pl = this.player;
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * TAU;
          const sp = 14 + Math.random() * 36;
          this.spawn({
            type: 'spark', x: pl.x, y: pl.y - 12,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7,
            size: 1, color: i % 2 ? '#a9ffd8' : '#ffffff',
            max: 0.3 + Math.random() * 0.3, drag: 0.93,
          });
        }
        this.audio.play('guardianBeam');
        return false;
      }
      amount = this.bossBlock(amount);
    }
    // The ward the peddler sells takes the blow first, then it is spent.
    if (c.shield > 0) {
      const absorbed = Math.min(c.shield, amount);
      c.shield -= absorbed;
      amount -= absorbed;
      c.invuln = 0.6;
      c.hurt = 1;
      this.audio.play('guardianBeam');
      const pl = this.player;
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * TAU;
        const sp = 14 + Math.random() * 46;
        this.spawn({
          type: 'spark',
          x: pl.x,
          y: pl.y - 12,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp * 0.7,
          size: 1,
          color: i % 2 ? '#9fe8ff' : '#ffffff',
          max: 0.35 + Math.random() * 0.35,
          drag: 0.93,
        });
      }
      if (amount <= 0.01) return true;
    }
    c.hp = Math.max(0, c.hp - amount);
    this.lifeHP = c.hp;
    c.invuln = 0.9;
    c.hurt = 1;
    const p = this.player;
    p.vx = (p.x < sourceX ? -1 : 1) * 120;
    p.vy = -48;
    p.onGround = false;
    this.audio.play('hurt');
    for (let i = 0; i < 12; i++) {
      this.spawn({
        type: 'spark',
        x: p.x,
        y: p.y - 10,
        vx: (Math.random() - 0.5) * 70,
        vy: -Math.random() * 55,
        size: 1,
        color: i % 2 ? '#ffffff' : '#ff8a5a',
        max: 0.35 + Math.random() * 0.35,
        grav: 80,
        drag: 0.94,
      });
    }
    if (c.hp <= 0) this.showWildsDown();
    return true;
  }

  // One guardian, one bot, one answer. Anything alive that is not the boss.
  guardianStrike(foe, silent) {
    const c = this.combat;
    if (!c || !foe || !foe.alive || foe.doomed) return;
    foe.doomed = true;
    c.guardianLasers.push({
      target: foe,
      x: foe.x,
      t: 0,
      dur: 0.45,
      hit: false,
    });
    if (!silent) this.audio.play('guardianBeam');
  }

  // AUTOMATIC BOT KILLER (the peddler's ware): while it is hers, the two
  // guardians strike whatever crawls close to her — dogs, spiders, crabs —
  // and they never raise a hand against a boss.
  guardianSweep(dt) {
    const c = this.combat;
    if (!c) return;
    const p = this.player;
    for (let i = 0; i < this.guardians.length; i++) {
      const gd = this.guardians[i];
      gd.sweepCd = Math.max(0, (gd.sweepCd || 0) - dt);
      if (gd.sweepCd > 0) continue;
      let best = null;
      let bestD = 150;
      const consider = (foe) => {
        if (!foe || !foe.alive || foe === c.boss) return;
        const d = Math.abs(foe.x - p.x);
        if (d < bestD) {
          bestD = d;
          best = foe;
        }
      };
      for (const dog of c.dogs) consider(dog);
      for (const spider of c.spiders) consider(spider);
      for (const crab of c.crabs) consider(crab);
      for (const rat of c.rats) consider(rat);
      for (const elf of c.elves) consider(elf);
      if (!best) continue;
      this.guardianStrike(best);
      gd.sweepCd = 1.1 + i * 0.2;
    }
  }

  throwWildsShards() {
    const c = this.combat;
    if (!c) return;
    const p = this.player;
    // While a boss stands, every shard is already turned toward it, whichever
    // way the girl happens to be facing.
    const bossFocus = c.boss && c.boss.active && c.boss.alive ? c.boss : null;
    let target = bossFocus;
    // With a boss standing, nothing else can steal the shards from it.
    let best = bossFocus ? 0 : 430;
    for (const dog of c.dogs) {
      if (!dog.alive) continue;
      const d = Math.abs(dog.x - p.x);
      if (d < best) {
        best = d;
        target = dog;
      }
    }
    for (const spider of c.spiders) {
      if (!spider.alive) continue;
      const d = Math.abs(spider.x - p.x);
      if (d < best) {
        best = d;
        target = spider;
      }
    }
    for (const crab of c.crabs) {
      if (!crab.alive) continue;
      const d = Math.abs(crab.x - p.x);
      if (d < best) {
        best = d;
        target = crab;
      }
    }
    for (const rat of c.rats) {
      if (!rat.alive) continue;
      const d = Math.abs(rat.x - p.x);
      if (d < best) {
        best = d;
        target = rat;
      }
    }
    for (const elf of c.elves) {
      if (!elf.alive) continue;
      const d = Math.abs(elf.x - p.x);
      if (d < best) {
        best = d;
        target = elf;
      }
    }
    if (c.boss && c.boss.active && c.boss.alive) {
      const d = Math.abs(c.boss.x - p.x);
      if (d < best) target = c.boss;
    }
    // Nothing on the road, or nothing close enough to be caught: she throws
    // anyway, and the volley flies the way she faces until it has spent itself.
    for (let i = 0; i < 3; i++) {
      const sx = p.x + p.facing * 8;
      const sy = p.y - 20 + (i - 1) * 3;
      if (!target) {
        const a = (p.facing || 1) > 0 ? -0.05 : Math.PI + 0.05;
        c.shards.push({
          x: sx,
          y: sy,
          vx: Math.cos(a) * 280,
          vy: Math.sin(a) * 280 + (i - 1) * 10,
          target: null,
          free: true,
          life: 0,
          spin: (i - 1) * 0.55,
        });
        continue;
      }
      const ty = target === c.boss ? this.bossAimY(c.boss) : groundAt(this.level, target.x) - 9;
      const dx = target.x - sx;
      const dy = ty - sy;
      const len = Math.max(1, Math.hypot(dx, dy));
      const a = Math.atan2(dy, dx) + (i - 1) * 0.055;
      c.shards.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * 280,
        vy: Math.sin(a) * 280,
        target,
        life: 0,
        spin: (i - 1) * 0.55,
      });
    }
    this.audio.play(this.shardSound());
    for (let i = 0; i < 7; i++) {
      this.spawn({
        type: 'spark',
        x: p.x + p.facing * 8,
        y: p.y - 20,
        vx: p.facing * (18 + Math.random() * 28),
        vy: (Math.random() - 0.5) * 34,
        size: 1,
        color: i % 2 ? '#ffffff' : '#cfeaff',
        max: 0.28 + Math.random() * 0.22,
        drag: 0.92,
      });
    }
  }

  damageWithWildsBeam() {
    const c = this.combat;
    if (!c) return;
    const L = this.level;
    const p = this.player;
    // While a boss stands the beam is locked on it: whichever way she runs or
    // faces, the knights' light reaches the boss from every side.
    const bossFocus = !!(c.boss && c.boss.active && c.boss.alive);
    const dir = p.facing || 1;
    const beamY = groundAt(L, p.x) - 40;
    const inLine = (x) => {
      if (bossFocus) return Math.abs(x - p.x) < 620;
      const ahead = (x - p.x) * dir;
      return ahead > -10 && ahead < 430;
    };
    const inBand = (y) => bossFocus || Math.abs(y - beamY) < 58;
    for (const dog of c.dogs) {
      if (!dog.alive) continue;
      if (inLine(dog.x) && inBand(groundAt(L, dog.x) - 22)) {
        this.damageWilds(dog, 6, dog.x, groundAt(L, dog.x) - 9);
      }
    }
    for (const spider of c.spiders) {
      if (!spider.alive) continue;
      if (inLine(spider.x) && inBand(groundAt(L, spider.x) - 17)) {
        this.damageWilds(spider, 6, spider.x, groundAt(L, spider.x) - 15);
      }
    }
    for (const crab of c.crabs) {
      if (!crab.alive) continue;
      if (inLine(crab.x) && inBand(groundAt(L, crab.x) - 12)) {
        this.damageWilds(crab, 6, crab.x, groundAt(L, crab.x) - 10);
      }
    }
    for (const rat of c.rats) {
      if (!rat.alive) continue;
      if (inLine(rat.x) && inBand(groundAt(L, rat.x) - 8)) {
        this.damageWilds(rat, 6, rat.x, groundAt(L, rat.x) - 8);
      }
    }
    for (const elf of c.elves) {
      if (!elf.alive) continue;
      if (inLine(elf.x) && inBand(groundAt(L, elf.x) - 14)) {
        this.damageWilds(elf, 6, elf.x, groundAt(L, elf.x) - 14);
      }
    }
    if (bossFocus && Math.abs(c.boss.x - p.x) < 620) {
      this.damageWilds(c.boss, 3, c.boss.x - 12, this.bossAimY(c.boss));
    }
  }

  // Where a shard or a beam should land on a boss, whatever kind it is.
  bossAimY(boss) {
    if (!boss) return 0;
    const L = this.level;
    if (boss.kind === 'dragon') {
      return (boss.baseY ?? groundAt(L, boss.x)) - 30 - (boss.lift || 0);
    }
    if (boss.kind === 'giant') return groundAt(L, boss.x) - 48;
    if (boss.kind === 'tiger') return groundAt(L, boss.x) - 34;
    if (boss.kind === 'fairy') return groundAt(L, boss.x) - 34 - (boss.hover || 0);
    if (boss.kind === 'love') return groundAt(L, boss.x) - 44 - (boss.hover || 0);
    if (boss.kind === 'ocean') return groundAt(L, boss.x) - 40;
    return groundAt(L, boss.x) - 28;
  }

  damageWilds(target, amount, hitX, hitY, opts) {
    if (!target || !target.alive) return false;
    const c = this.combat;
    const boss = c && target === c.boss;
    if (opts && opts.elemental && amount > 0) {
      amount *= this.powerBonus();
      this.markFoe(target);
      if (this.upgradeCount('elec') > 0) this.shockArc(target, amount);
    }
    target.hp = Math.max(0, target.hp - amount);
    target.flash = 1;
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * TAU;
      const sp = 16 + Math.random() * 52;
      this.spawn({
        type: 'spark',
        x: hitX,
        y: hitY,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: i % 4 === 0 ? 2 : 1,
        color: i % 2 ? (boss ? '#ffd9a0' : '#ff7a50') : '#ffffff',
        max: 0.25 + Math.random() * 0.45,
        grav: 22,
        drag: 0.94,
      });
    }
    if (target.hp > 0) return true;
    target.alive = false;
    if (boss) {
      this.defeatScorpion();
      return true;
    }
    this.addSouls(this.rollSouls(), target.x, groundAt(this.level, target.x) - 16);
    this.audio.play('whisper');
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * TAU;
      const sp = 18 + Math.random() * 48;
      this.spawn({
        type: 'smoke',
        x: target.x,
        y: groundAt(this.level, target.x) - 10,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 8,
        size: 2 + Math.floor(Math.random() * 3),
        color: '#09070b',
        max: 0.7 + Math.random() * 0.8,
        alpha: 0.7,
        drag: 0.94,
      });
    }
    return true;
  }

  defeatScorpion() {
    const c = this.combat;
    if (!c || !c.boss || c.bossDefeated) return;
    const b = c.boss;
    b.alive = false;
    b.active = false;
    c.beamOn = false;
    this.audio.setBeam(false);
    c.shards.length = 0;
    c.bolts.length = 0;
    c.waves.length = 0;
    c.storms.length = 0;
    c.clones.length = 0;
    const giant = b.kind === 'giant';
    const tiger = b.kind === 'tiger';
    const dragon = b.kind === 'dragon';
    const burst = {
      giant: '#cfeaff', tiger: '#e0a060', dragon: '#8fe0d8',
      fairy: '#a8f08a', love: '#ff9ac8', ocean: '#7fd8ff',
    }[b.kind] || '#e0a060';
    this.audio.play('blast');
    for (let i = 0; i < 64; i++) {
      const a = Math.random() * TAU;
      const sp = 18 + Math.random() * 92;
      this.spawn({
        type: i % 3 ? 'spark' : 'smoke',
        x: b.x + (Math.random() - 0.5) * 26,
        y: groundAt(this.level, b.x) - 20 - Math.random() * 28,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 16,
        size: i % 4 === 0 ? 2 : 1,
        color: i % 3 ? burst : '#ffffff',
        max: 0.7 + Math.random() * 0.9,
        grav: 24,
        drag: 0.95,
      });
    }
    // A glade that holds more than one keeper is not finished being held.
    if (c.bossQueue && c.bossQueue.length) {
      this.nextGladeKeeper();
      return;
    }
    c.bossDefeated = true;
    if (giant && !this.powers.has('glide')) {
      this.grantPowers(
        ['glide'],
        'THE MOUNTAIN LETS HER STAY',
        'The snow giant kneels, and the pass is quiet. The cold that held it up holds her now: hold W while falling and she sets herself down. The way north is open.',
        '#bfe6ff',
      );
    } else {
      this.note = {
        title: b.name || 'THE SCORPION',
        text: giant
          ? 'The snow giant kneels, and the pass is quiet. The way north is open.'
          : tiger
            ? 'The tiger lies down in the ash, and the ruins are only ruins again. The last street waits past the end of this one.'
            : dragon
              ? 'The water dragon slides through its own bridge, and the steam goes out of the world. The far cliffs are open.'
              : 'It folds its legs and becomes part of the sand. The way south is open.',
        color: b.color || '#e0a060',
        t: 0,
        typed: 0,
      };
    }
    // The boss is down. The peddler waits where the next road begins.
  }

  // The next one steps out of the green before the last one has stopped
  // falling. One arena, three turns.
  nextGladeKeeper() {
    const c = this.combat;
    const L = this.level;
    const next = c.bossQueue.shift();
    if (!next) return;
    const b = this.makeBoss(next);
    b.active = true;
    b.intro = 1.9;
    b.attackCd = 1.6;
    b.spellCd = 1.8;
    b.facing = -1;
    b.x = clamp(next.x, L.boss.arenaMin + 40, L.boss.arenaMax - 40);
    c.boss = b;
    c.bossDefeated = false;
    this.player.facing = 1;
    this.card = {
      numeral: ['I', 'II', 'III', 'IV'][c.bossTotal - 1 - c.bossQueue.length] || 'I',
      title: b.name || 'THE NEXT KEEPER',
      t: 0,
      dur: 4.2,
    };
    this.audio.play('power');
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * TAU;
      const sp = 12 + Math.random() * 66;
      this.spawn({
        type: i % 3 ? 'mote' : 'smoke',
        x: b.x + (Math.random() - 0.5) * 80,
        y: groundAt(L, b.x) - Math.random() * 40,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.5 - 14,
        size: 1 + Math.floor(Math.random() * 2),
        color: i % 3 ? (b.color || '#ffffff') : '#ffffff',
        max: 0.6 + Math.random() * 1.0,
        grav: 26,
        drag: 0.95,
      });
    }
  }

  showWildsDown() {
    if (this.mode === 'ending') return;
    this.audio.setBeam(false);
    this.combat = null;
    this.mode = 'ending';
    const deaths = {
      forest: {
        name: 'THE ENCHANTED FOREST',
        lines: [
          'THE SPIDERS DRAW THEIR SILK ACROSS THE PATH.',
          'THE FOREST IS VERY QUIET AGAIN.',
          'IT WILL KEEP HER THIS TIME.',
        ],
      },
      desert: {
        name: 'THE FORGOTTEN DESERT',
        lines: [
          'THE BLACK DOGS CLOSE THE CIRCLE.',
          'THE DUNES TAKE HER WEIGHT, AND THEN THEY TAKE THE REST.',
          'THE DESERT WILL KEEP HER THIS TIME.',
        ],
      },
      mountain: {
        name: 'THE FROZEN MOUNTAIN',
        lines: [
          'THE GIANT PUTS ITS WEIGHT BEHIND THE BLOW.',
          'THE SNOW FALLS OVER HER WITHOUT A SOUND.',
          'THE MOUNTAIN WILL KEEP HER THIS TIME.',
        ],
      },
      mainland: {
        name: 'THE MAINLAND',
        lines: [
          'THE DUNES TAKE HER WEIGHT, AND THEN THEY TAKE THE REST.',
          'THE BLACK DOGS ARE ALREADY GONE. THE SCORPION IS STILL WAITING.',
          'THE MAINLAND WILL KEEP HER THIS TIME.',
        ],
      },
      village: {
        name: 'THE LOST CIVILIZATION',
        lines: [
          'THE TIGER COMES OUT OF THE SMOKE ON TWO LEGS.',
          'THE ASH SETTLES OVER HER WITHOUT A SOUND.',
          'THE RUINS WILL KEEP HER THIS TIME.',
        ],
      },
      jungle: {
        name: 'THE VERDANT WILDS',
        lines: [
          'THE GLADE CLOSES OVER HER, LEAF BY LEAF.',
          'SOMEWHERE IN THE GREEN, THREE OF THEM ARE STILL STANDING.',
          'THE FOREST WILL KEEP HER THIS TIME.',
        ],
      },
      cliffs: {
        name: 'THE GREEN CLIFFS',
        lines: [
          'THE CRABS COME OVER THE LIP OF THE CLIFF IN A SCUTTLING WAVE.',
          'THE BRIDGES CREAK, AND THEN THERE IS ONLY THE WATER BELOW.',
          'THE CLIFFS WILL KEEP HER THIS TIME.',
        ],
      },
    };
    const death = deaths[this.level.id] || deaths.mainland;
    this.ending = {
      name: death.name,
      continued: true,
      retry: true,
      prompt: 'PRESS E TO TRY THIS STAGE AGAIN',
      lines: death.lines,
      count: this.found.size,
      powers: this.powers.size,
      t: 0,
    };
    this.fade = 1;
    this.fadeTarget = 0;
    this.audio.play('transition');
    this.audio.applyBiome(this.moodBiome());
  }

  beginStoryEnding() {
    if (this.mode === 'ending') return;
    this.combat = null;
    this.mode = 'ending';
    this.ending = {
      name: 'THE STONE GARDEN',
      continued: false,
      lines: [
        'THE LAST GATE OPENS ONTO WARM, QUIET AIR.',
        'RED AND YELLOW ARE DOWN. THE ROAD BEHIND THEM IS FINISHED.',
        'THE FAIRY, THE LADY AND THE BROWN ONE WALK BEHIND HER.',
        'THREE KEEPERS, THREE SHADOWS — AND NONE OF THEM ALONE.',
        'THE LAST JOURNEY ENDS HERE.',
      ],
      count: this.found.size,
      powers: this.powers.size,
      t: 0,
    };
    this.fade = 1;
    this.fadeTarget = 0;
    this.audio.applyBiome('jungle');
    this.audio.play('ending');
  }

  updateSeaLife(dt) {
    if (!this.level || !this.level.cliffs) return;

    // A pod of dolphins on each bridge that is not reserved for the whale.
    for (const bridgeIndex of this.level.dolphinBridges) {
      if (this.dolphinBridgesDone.has(bridgeIndex)) continue;
      const bridge = this.level.bridges[bridgeIndex];
      if (!bridge) continue;
      if (this.player.x > bridge.x + 24 && this.player.x < bridge.x + bridge.w - 24) {
        this.dolphinBridgesDone.add(bridgeIndex);
        for (let i = 0; i < 2; i++) {
          this.dolphins.push({
            t: -i * 0.34,
            bridge,
            lane: i,
            scale: i ? 0.9 : 1.05,
          });
        }
      }
    }
    const keep = [];
    for (const dolphin of this.dolphins) {
      dolphin.t += dt;
      if (dolphin.t < 3.2) keep.push(dolphin);
    }
    this.dolphins = keep;

    if (this.whale) {
      this.whale.t += dt;
      if (this.whale.t > 3.6) this.whale = null;
    }
    if (this.whale || this.whaleDone || this.level.whaleBridge == null) return;
    const b = this.level.bridges[this.level.whaleBridge];
    if (!b) return;
    if (this.player.x > b.x + 24 && this.player.x < b.x + b.w - 24) {
      this.whale = { t: 0, bridge: b };
      this.whaleDone = true;
      this.audio.play('whale');
    }
  }

  finishVoyage() {
    const v = this.voyage;
    if (!v) return;
    const next = v.next;
    this.voyage = null;
    if (!Number.isInteger(next) || next >= LEVEL_COUNT) {
      this.startGame();
      return;
    }
    this.mode = 'play';
    this.ending = null;
    this.loadLevel(next);
    this.fade = 1;
    this.fadeTarget = 0;
    this.frozen = false;
    this.audio.applyBiome(this.moodBiome());
    this.audio.play('transition');
  }

  drawVoyageIsland(g, x, y, s, i) {
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.scale(s, s);

    // surf breaking around a shape that is mostly rock
    g.strokeStyle = 'rgba(160,200,214,0.18)';
    g.lineWidth = 2;
    g.beginPath();
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * TAU;
      const r = 26 + hash1(i * 7.1 + k * 1.9) * 10;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r * 0.58;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.stroke();

    g.fillStyle = '#0a1517';
    g.beginPath();
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * TAU;
      const r = 20 + hash1(i * 3.3 + k * 2.7) * 9;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r * 0.56;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();

    // canopy, from directly above
    g.fillStyle = '#0e201d';
    g.beginPath();
    g.arc(-3, -2, 10 + hash1(i * 9.1) * 4, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(6, 3, 7 + hash1(i * 4.4) * 3, 0, TAU);
    g.fill();

    // palms are only stars of shadow at this height
    g.strokeStyle = '#071011';
    g.lineWidth = 1;
    for (let k = 0; k < 4; k++) {
      const px = -12 + hash1(i * 4.4 + k * 6.2) * 24;
      const py = -7 + hash1(i * 8.8 + k * 3.1) * 12;
      for (let f = 0; f < 5; f++) {
        const a = (f / 5) * TAU + 0.4;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * 4, py + Math.sin(a) * 2.6);
        g.stroke();
      }
    }

    if (hash1(i * 2.9) > 0.32) {
      g.fillStyle = 'rgba(255,186,104,0.8)';
      g.fillRect(-8 + Math.round(hash1(i * 5.5) * 14), -3, 1, 1);
      g.fillRect(-6 + Math.round(hash1(i * 5.5) * 14), -1, 1, 1);
    }
    g.restore();
  }

  drawVoyage(g) {
    const t = this.voyage.t;
    const land = clamp((t - 11) / 9, 0, 1);
    const sea = t * 15;

    // From above there is no horizon: only water, and whatever is moving on it.
    vgrad(g, 0, 0, W, H, [
      [0, '#061520'], [0.42, '#0a202c'], [0.78, '#071722'], [1, '#030a10'],
    ], 2);

    g.save();
    g.globalAlpha = 0.13;
    g.strokeStyle = '#a9cfdd';
    g.lineWidth = 1;
    for (let i = 0; i < 22; i++) {
      const y = ((i * 19 + sea * 0.8) % (H + 30)) - 15;
      const x = ((hash1(i * 4.7) * (W + 120) + Math.sin(t * 0.5 + i) * 24) % (W + 80)) - 40;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 20, y - 2.5, x + 42, y);
      g.stroke();
    }
    g.restore();

    // Moonlight, flat on the water to the north-east.
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, W * 0.78, 36, 120, '#9fc7dd', 0.1);
    for (let i = 0; i < 16; i++) {
      const x = W * 0.78 + Math.sin(i * 2.3 + t * 0.7) * (12 + i * 2.6);
      const y = 14 + i * 4.2;
      g.globalAlpha = 0.12 - i * 0.005;
      g.fillStyle = '#d7ecf6';
      g.fillRect(Math.round(x), Math.round(y), 3 + (i % 3) * 2, 1);
    }
    g.restore();

    // Islands go down both sides of the frame as she goes north.
    const islandFade = 1 - land * 0.92;
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const speed = 13 + (i % 3) * 4;
      const y = ((t * speed + i * 83) % (H + 170)) - 85;
      const x = W / 2 + side * (122 + hash1(i * 6.1) * 58);
      const s = 0.75 + hash1(i * 3.7 + 1.2) * 0.55;
      g.save();
      g.globalAlpha = islandFade * (0.7 + hash1(i * 8.9) * 0.3);
      this.drawVoyageIsland(g, x, y, s, i);
      g.restore();
    }

    // The mainland comes down from the top of the frame: a coast, not a horizon.
    if (land > 0.01) {
      const coast = -80 + land * 172;
      g.save();
      g.globalAlpha = clamp(land * 2.6, 0, 0.9);
      g.strokeStyle = 'rgba(185,218,228,0.38)';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const x = (i / 16) * W;
        const y = coast + Math.sin(i * 1.7 + 2.1) * 3 + hash1(i * 5.3) * 5;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.restore();

      g.save();
      const lg = g.createLinearGradient(0, 0, 0, Math.max(1, coast));
      lg.addColorStop(0, '#070e12');
      lg.addColorStop(0.7, '#0b1619');
      lg.addColorStop(1, '#12211f');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(0, -10);
      g.lineTo(W, -10);
      g.lineTo(W, coast);
      for (let i = 16; i >= 0; i--) {
        const x = (i / 16) * W;
        const y = coast + Math.sin(i * 1.7 + 2.1) * 3 + hash1(i * 5.3) * 5;
        g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
      g.globalAlpha = 0.25 * land;
      g.strokeStyle = '#b9d8e2';
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const x = (i / 16) * W;
        const y = coast + 4 + Math.sin(i * 1.7 + 2.1) * 3 + hash1(i * 5.3) * 5;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.restore();

      if (coast > 34) {
        g.save();
        g.globalAlpha = clamp((coast - 34) / 50, 0, 1);
        // forest cover, seen from above
        g.fillStyle = 'rgba(12,26,22,0.8)';
        for (let i = 0; i < 90; i++) {
          const x = 8 + hash1(i * 2.3 + 8.8) * (W - 16);
          const y = 6 + hash1(i * 7.7 + 3.1) * Math.max(4, coast - 18);
          g.fillRect(Math.round(x), Math.round(y), 1, 1);
        }
        // roads and broken sea walls
        g.strokeStyle = 'rgba(86,104,102,0.45)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(W * 0.18, coast - 10);
        g.lineTo(W * 0.42, coast - 10);
        g.moveTo(W * 0.58, coast - 10);
        g.lineTo(W * 0.84, coast - 10);
        g.stroke();
        // roofless halls and towers from directly above
        for (let i = 0; i < 9; i++) {
          const bx = 42 + hash1(i * 3.1 + 7.7) * (W - 84);
          const by = 16 + hash1(i * 6.9 + 2.2) * Math.max(6, coast - 42);
          const bw = 9 + hash1(i * 8.1) * 14;
          const bh = 7 + hash1(i * 2.7 + 5.1) * 10;
          g.fillStyle = 'rgba(0,0,0,0.45)';
          g.fillRect(Math.round(bx + 3), Math.round(by + 3), Math.round(bw), Math.round(bh));
          g.fillStyle = '#0b1110';
          g.fillRect(Math.round(bx), Math.round(by), Math.round(bw), Math.round(bh));
          g.strokeStyle = 'rgba(94,110,104,0.35)';
          g.lineWidth = 1;
          g.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(bw) - 1, Math.round(bh) - 1);
          if (hash1(i * 4.3) > 0.4) {
            g.fillStyle = 'rgba(255,178,92,0.55)';
            g.fillRect(Math.round(bx + bw / 2), Math.round(by + bh / 2), 1, 1);
          }
        }
        // the quay she is making for
        g.fillStyle = '#101716';
        g.fillRect(Math.round(W * 0.54), Math.round(coast - 8), 30, 26);
        g.fillStyle = '#1a2320';
        g.fillRect(Math.round(W * 0.54), Math.round(coast - 8), 30, 4);
        g.fillStyle = 'rgba(255,186,104,0.75)';
        g.fillRect(Math.round(W * 0.54) + 4, Math.round(coast + 11), 1, 1);
        g.fillRect(Math.round(W * 0.54) + 25, Math.round(coast + 11), 1, 1);
        g.restore();
      }
    }

    // A ship, not a boat: three masts, a raised stern and a long wake.
    const bob = Math.sin(t * 1.4) * 1.4;
    const sway = Math.sin(t * 0.7) * 2.2;
    const sx = W * 0.45 + land * 22 + sway;
    const sy = H * 0.58 - land * 8 + bob;
    g.save();
    g.translate(Math.round(sx), Math.round(sy));

    // wake first, so the hull sits on top of its own water
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = 'rgba(170,210,224,0.24)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-13, 44);
    g.quadraticCurveTo(-24, 80, -36, 132);
    g.moveTo(13, 44);
    g.quadraticCurveTo(24, 80, 36, 132);
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const k = (t * 0.45 + i / 12) % 1;
      const w = 10 + k * 26;
      g.globalAlpha = (1 - k) * 0.24;
      g.fillStyle = '#d5eaf2';
      g.fillRect(Math.round(-w / 2 + Math.sin(i * 3.3) * 3), Math.round(48 + k * 76), 2, 2);
    }
    g.restore();
    g.rotate(Math.sin(t * 0.9) * 0.015);

    // bow wave
    g.strokeStyle = 'rgba(190,220,230,0.2)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, -60);
    g.quadraticCurveTo(-18, -52, -28, -34);
    g.moveTo(0, -60);
    g.quadraticCurveTo(18, -52, 28, -34);
    g.stroke();

    // hull
    g.fillStyle = '#120e0b';
    g.beginPath();
    g.moveTo(0, -62);
    g.quadraticCurveTo(25, -34, 23, 18);
    g.lineTo(16, 48);
    g.quadraticCurveTo(0, 54, -16, 48);
    g.lineTo(-23, 18);
    g.quadraticCurveTo(-25, -34, 0, -62);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(196,164,110,0.32)';
    g.lineWidth = 1.5;
    g.stroke();

    // deck
    g.fillStyle = '#2c2117';
    g.beginPath();
    g.moveTo(0, -54);
    g.quadraticCurveTo(19, -30, 18, 17);
    g.lineTo(12, 42);
    g.quadraticCurveTo(0, 47, -12, 42);
    g.lineTo(-18, 17);
    g.quadraticCurveTo(-19, -30, 0, -54);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(120,88,54,0.35)';
    g.lineWidth = 1;
    for (let y = -44; y <= 38; y += 8) {
      const w = 17 - Math.abs(y - 6) * 0.1;
      g.beginPath();
      g.moveTo(-w, y);
      g.lineTo(w, y);
      g.stroke();
    }

    // bowsprit and rigging
    g.strokeStyle = '#1a140f';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -56);
    g.lineTo(0, -76);
    g.stroke();
    g.strokeStyle = 'rgba(200,206,198,0.14)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, -76);
    g.lineTo(-21, -30);
    g.moveTo(0, -76);
    g.lineTo(21, -30);
    g.moveTo(-21, -30);
    g.lineTo(-19, 24);
    g.moveTo(21, -30);
    g.lineTo(19, 24);
    g.moveTo(-19, 24);
    g.lineTo(0, 44);
    g.moveTo(19, 24);
    g.lineTo(0, 44);
    g.stroke();

    // three masts, each with a yard and a sail bellied toward the bow
    const masts = [
      { y: -30, w: 42, sail: 16 },
      { y: -2, w: 46, sail: 18 },
      { y: 24, w: 34, sail: 13 },
    ];
    for (const mast of masts) {
      g.strokeStyle = '#211a13';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-mast.w / 2, mast.y);
      g.lineTo(mast.w / 2, mast.y);
      g.stroke();
      g.fillStyle = 'rgba(230,226,208,0.26)';
      g.beginPath();
      g.moveTo(-mast.w / 2 + 3, mast.y);
      g.quadraticCurveTo(0, mast.y - mast.sail, mast.w / 2 - 3, mast.y);
      g.quadraticCurveTo(0, mast.y + 6, -mast.w / 2 + 3, mast.y);
      g.closePath();
      g.fill();
      g.fillStyle = '#0c0a08';
      g.beginPath();
      g.arc(0, mast.y, 3, 0, TAU);
      g.fill();
    }

    // raised stern, wheel, and the two lanterns
    g.fillStyle = '#1b1611';
    g.fillRect(-11, 34, 22, 13);
    g.fillStyle = '#33261a';
    g.fillRect(-9, 36, 18, 8);
    g.strokeStyle = 'rgba(210,180,120,0.25)';
    g.lineWidth = 1;
    g.strokeRect(-11.5, 34.5, 22, 13);
    g.strokeStyle = 'rgba(200,170,110,0.5)';
    g.beginPath();
    g.arc(0, 30, 3, 0, TAU);
    g.stroke();
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, -18, 38, 10, '#ffb96e', 0.5);
    glow(g, 18, 38, 10, '#ffb96e', 0.5);
    g.restore();
    g.fillStyle = '#ffd39a';
    g.fillRect(-19, 37, 2, 2);
    g.fillRect(17, 37, 2, 2);

    // the girl at the stern, with the two shadows at either rail
    g.fillStyle = '#e6d3bd';
    g.beginPath();
    g.arc(0, 42, 1.8, 0, TAU);
    g.fill();
    g.fillStyle = '#191521';
    g.beginPath();
    g.ellipse(0, 45, 3.4, 3.4, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(230,180,90,0.6)';
    g.fillRect(-3, 43, 1, 3);
    for (const side of [-1, 1]) {
      g.fillStyle = '#0e1218';
      g.beginPath();
      g.ellipse(side * 9, 43, 2.6, 3.2, 0, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(120,150,175,0.45)';
      g.fillRect(side * 9 - 1, 40, 2, 1);
    }
    g.restore();

    const top = g.createLinearGradient(0, 0, 0, 30);
    top.addColorStop(0, 'rgba(3,8,12,0.7)');
    top.addColorStop(1, 'rgba(3,8,12,0)');
    g.fillStyle = top;
    g.fillRect(0, 0, W, 30);
    drawText(g, 'THE LONG WAY OUT', W / 2, 12, {
      align: 'center', color: 'rgba(190,204,222,0.55)', scale: 1, spacing: 3,
    });
    if (t < 25.6) {
      const skipPulse = 0.5 + Math.sin(this.time * 2.2) * 0.16;
      g.save();
      g.globalAlpha = clamp(skipPulse, 0, 1);
      drawText(g, 'E  SKIP THE VOYAGE', W - 12, 12, {
        align: 'right', color: '#9c93a6', scale: 1, spacing: 1,
      });
      g.restore();
    }

    const lines = [
      [0.8, 'THE SHIP TAKES THE LONG WAY OUT.'],
      [4.4, 'ISLANDS PASS IN THE DARK, ONE AFTER ANOTHER.'],
      [8.0, 'SOME ARE LIT. SOME ARE ONLY SHAPES.'],
      [11.6, 'THE WATER WIDENS UNTIL THERE IS NOTHING LEFT TO PASS.'],
      [15.2, 'ON THE LAST MORNING, THE HORIZON STOPS MOVING.'],
      [18.8, 'A MAINLAND. OLD ENOUGH TO HAVE FORGOTTEN ITS NAME.'],
      [22.4, 'SHE STEPS OFF THE GANGPLANK. THE STORY LETS GO OF HER.'],
    ];
    let line = null;
    let since = 0;
    for (const [at, text] of lines) {
      if (t >= at) { line = text; since = t - at; }
    }
    g.save();
    const band = g.createLinearGradient(0, H - 66, 0, H);
    band.addColorStop(0, 'rgba(3,5,9,0)');
    band.addColorStop(0.55, 'rgba(3,5,9,0.66)');
    band.addColorStop(1, 'rgba(3,5,9,0.9)');
    g.fillStyle = band;
    g.fillRect(0, H - 66, W, 66);
    g.restore();

    if (t < 25.6 && line) {
      g.save();
      g.globalAlpha = clamp(since / 0.9, 0, 1) * 0.96;
      const wrapped = wrapText(line, 420, 1, 1);
      let y = H - 40 - (wrapped.length - 1) * 12;
      for (const part of wrapped) {
        drawText(g, part, W / 2, y, {
          align: 'center', color: '#ddd6cf', scale: 1, spacing: 1, shadow: '#000000',
        });
        y += 13;
      }
      g.restore();
    } else if (t >= 25.6) {
      g.save();
      g.globalAlpha = clamp((t - 25.6) / 1.2, 0, 1);
      drawText(g, 'THE MAINLAND', W / 2, H - 50, {
        align: 'center', color: '#efe6d8', scale: 2, spacing: 3, shadow: '#000000',
      });
      drawText(g, 'THE DESERT REMEMBERS HER', W / 2, H - 30, {
        align: 'center', color: '#d9a36e', scale: 1, spacing: 3, shadow: '#000000',
      });
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 1.8));
      g.globalAlpha *= blink;
      drawText(g, 'E  STEP ASHORE', W / 2, H - 14, {
        align: 'center', color: '#9c93a6', scale: 1, spacing: 2,
      });
      g.restore();
    }
  }

  showHeroDown() {
    const battle = this.bossBattle;
    if (!battle || battle.ending) return;
    battle.ending = true;
    this.audio.setBeam(false);
    this.mode = 'ending';
    this.ending = {
      name: 'THE LAST LIGHT',
      continued: true,
      retry: true,
      retryFinale: true,
      prompt: 'PRESS E TO TRY THE LAST FIGHT AGAIN',
      lines: [
        'HER LEGS GIVE OUT IN THE MIDDLE OF THE ROAD.',
        'THE GHOST SHIELDS CLOSE OVER HER LIKE COLD WATER, AND THE STREET GOES QUIET.',
        'RED AND YELLOW ARE ALREADY GONE — WAITING AT THE NEXT DOOR.',
        'WHAT HAPPENS NEXT HAS NOT BEEN WRITTEN YET.',
      ],
      count: this.found.size,
      powers: this.powers.size,
      t: 0,
    };
    this.bossBattle = null;
    this.fade = 1;
    this.fadeTarget = 0;
    this.audio.play('transition');
    this.audio.applyBiome('city');
  }

  // ---------------------------------------------------------------- the lookout
  // She climbs until the mountain gives out, and the valley shows her what is left of the city.
  beginLookout() {
    this.frozen = true;
    this.nearby = null;
    this.card = null;
    this.note = null;
    this.lookedOut = true;
    this.audio.applyBiome('metal');
    this.audio.play('transition');
    if (!this.cityScene) this.cityScene = buildCityScene();

    // the ledge: a notch in the ridge, with the rock climbing in at both edges
    const FOCUS = W * 0.55;
    const ridge = (x) => {
      const k = Math.min(1, Math.abs(x - FOCUS) / FOCUS);
      return 206 - 58 * Math.pow(k, 2.1) + Math.sin(x * 0.05) * 1.6;
    };
    const lk = { t: 0, ridge, focus: FOCUS };
    this.lookout = lk;

    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    vgrad(g, 0, 0, W, H, [[0, '#03060d'], [0.42, '#0a1524'], [0.78, '#17293c'], [1, '#22384c']], 2);
    for (let i = 0; i < 150; i++) {
      const x = hash1(i * 3.7) * W;
      const y = hash1(i * 9.1) * 118;
      g.fillStyle = `rgba(214,232,255,${0.14 + hash1(i * 5.3) * 0.5})`;
      g.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    disc(g, 398, 34, 10, '#dbe6f2');
    disc(g, 394, 31, 7, '#eef5ff');

    // the city, a long way down and a long way off
    const far = this.cityScene.layers[0].canvas;
    const mid = this.cityScene.layers[1].canvas;
    g.save();
    g.globalAlpha = 0.72;
    g.drawImage(far, 0, 122, far.width, 90, 0, 138, W, 52);
    g.restore();
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, W * 0.5, 196, 180, '#ff8a46', 0.1);
    glow(g, W * 0.24, 198, 96, '#ff6a30', 0.07);
    g.restore();
    g.save();
    g.globalAlpha = 0.55;
    g.drawImage(mid, 0, 130, mid.width, 106, 0, 172, W, 40);
    g.restore();
    // fog sitting in the valley, thicker the further down you look
    for (let y = 130; y < 214; y++) {
      const a = 0.04 + Math.sin(((y - 130) / 84) * Math.PI) * 0.2;
      g.fillStyle = `rgba(120,152,190,${a})`;
      g.fillRect(0, y, W, 1);
    }
    g.fillStyle = 'rgba(96,126,164,0.16)';
    g.fillRect(0, 186, W, 12);

    // the ridge she is standing on
    for (let x = 0; x < W; x++) {
      const top = Math.round(ridge(x));
      g.fillStyle = '#05080f';
      g.fillRect(x, top, 1, H - top);
      g.fillStyle = 'rgba(206,228,252,0.62)';
      g.fillRect(x, top, 1, 1);
      g.fillStyle = 'rgba(120,150,186,0.2)';
      g.fillRect(x, top + 1, 1, 2 + Math.round(hash1(x * 2.3) * 3));
      if (hash1(x * 1.7) > 0.74) {
        g.fillStyle = 'rgba(206,228,252,0.16)';
        g.fillRect(x, top + 4 + Math.floor(hash1(x * 2.3) * 10), 1, 1);
      }
    }
    for (let i = 0; i < 300; i++) {
      const x = hash1(i * 4.1) * W;
      const top = ridge(x);
      g.fillStyle = `rgba(226,240,255,${0.07 + hash1(i * 8.3) * 0.24})`;
      g.fillRect(Math.round(x), Math.round(top + 1 + hash1(i * 2.9) * 12), 1, 1);
    }
    lk.vista = c;
    lk.lines = [
      [0.6, 'SHE CLIMBS UNTIL THE AIR THINS AND THE WIND TURNS TO TEETH.'],
      [3.0, 'THEN THE MOUNTAIN GIVES OUT — AND THERE IT IS, FAR BELOW.'],
      [5.8, 'THE CITY. STILL STANDING. NOT THE WAY SHE LEFT IT.'],
      [8.6, 'SOMETHING DOWN THERE IS STILL BURNING.'],
    ];
  }

  updateLookout(dt) {
    const lk = this.lookout;
    lk.t += dt;
    if (lk.t > 1.4 && this.input.consume('interact')) this.endLookout();
    else if (lk.t > 11.6) this.endLookout();
  }

  endLookout() {
    this.lookout = null;
    this.frozen = false;
    this.audio.play('whisper');
    if (this.climbEpilogue) {
      this.climbEpilogue = false;
      this.showPortArrival();
      return;
    }
    this.fade = 0.85;
    this.fadeTarget = 0;
    this.audio.applyBiome(this.moodBiome());
  }

  drawLookout(g) {
    const lk = this.lookout;
    const t = lk.t;
    g.drawImage(lk.vista, 0, 0);

    const gx = lk.focus;
    const gy = lk.ridge(gx);
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, gx - 4, gy - 16, 46, '#cfe4ff', 0.1);
    glow(g, gx - 34, gy - 10, 26, '#8fa6c8', 0.07);
    glow(g, gx + 30, gy - 10, 26, '#8fa6c8', 0.07);
    g.restore();
    drawGuardian(g, gx - 32, gy + 6, this.time, 1.1, { scale: 0.74, alpha: 0.72, eye: '#c8dcff', eyeGlow: 0.2 });
    drawGuardian(g, gx + 29, gy + 5, this.time, 3.4, { scale: 0.68, alpha: 0.66, eye: '#c8dcff', eyeGlow: 0.2 });
    g.drawImage(GIRL.idle[0], Math.round(gx) - 6, Math.round(gy) - 19);

    for (let i = 0; i < 80; i++) {
      const sp = 10 + hash1(i * 2.1) * 30;
      const sx = (hash1(i * 5.7) * (W + 60) + t * sp * 0.7) % (W + 60) - 30;
      const sy = (hash1(i * 3.3) * H + t * sp) % H;
      g.fillStyle = `rgba(226,240,255,${0.12 + hash1(i * 7.1) * 0.45})`;
      g.fillRect(Math.round(sx), Math.round(sy), 1, 1);
    }

    g.fillStyle = 'rgba(4,7,12,0.7)';
    g.fillRect(0, 232, W, H - 232);
    g.fillStyle = 'rgba(150,180,214,0.2)';
    g.fillRect(0, 232, W, 1);

    let line = null;
    let at = 0;
    for (const [when, text] of lk.lines) {
      if (t >= when) {
        line = text;
        at = when;
      }
    }
    if (line) {
      const a = clamp((t - at) / 0.7, 0, 1) * 0.95;
      g.save();
      g.globalAlpha = a;
      drawText(g, line, W / 2, 241, { align: 'center', color: '#dde5f0', scale: 1, spacing: 1 });
      g.restore();
    }

    drawText(g, 'THE LAST JOURNEY', 10, 9, { color: '#5f6b80', scale: 1, spacing: 2 });
    if (t > 1.4) {
      const blink = 0.35 + 0.5 * Math.abs(Math.sin(t * 2));
      g.save();
      g.globalAlpha = blink;
      drawText(g, this.climbEpilogue ? 'E  GO ON' : 'E  LOOK AWAY', W - 10, 9, { align: 'right', color: '#7d8a9e', scale: 1 });
      g.restore();
    }
  }

  // ---------------------------------------------------------------- particles
  spawn(p) {
    if (this.particles.length > (this.lowFx ? 200 : 520)) return;
    this.particles.push({
      x: 0, y: 0, vx: 0, vy: 0, grav: 0, drag: 1, size: 1,
      color: '#ffffff', life: 0, max: 1, alpha: 1, type: 'mote',
      wob: 2, sway: 0, phase: Math.random() * 10, ...p,
    });
  }

  puff(x, y, n, scale = 1) {
    const theme = this.level ? this.level.theme : 'forest';
    const colors = {
      forest: ['#2a4438', '#1b2e26', '#3f5b4a'],
      desert: ['#e8dcc0', '#d3c3a1', '#f2ead4'],
      mainland: ['#d9a06a', '#b87548', '#f0d3a0'],
      cliffs: ['#7fa06b', '#557a52', '#b7d58a'],
      mountain: ['#dceaf8', '#b6cbe0', '#ffffff'],
      village: ['#5a4a44', '#6d5b52', '#8a786c'],
      city: ['#3a3f52', '#4a5166', '#5c6478'],
      port: ['#3a4450', '#4c5966', '#26303a'],
    }[theme] || ['#ffffff'];
    for (let i = 0; i < n; i++) {
      this.spawn({
        type: 'mote',
        x: x + (Math.random() - 0.5) * 5,
        y: y - Math.random() * 2,
        vx: (Math.random() - 0.5) * 16 * scale,
        vy: -Math.random() * 10 * scale,
        size: 1,
        color: colors[Math.floor(Math.random() * colors.length)],
        max: 0.5 + Math.random() * 0.6,
        grav: 12,
        alpha: 0.55,
        drag: 0.94,
      });
    }
  }

  emitAmbient(dt) {
    if (!this.level) return;
    const theme = this.level.theme;
    const camX = this.cam.x;
    const rnd = Math.random;

    if (theme === 'forest') {
      if (rnd() < dt * 5) {
        this.spawn({
          type: 'firefly',
          x: camX + rnd() * W,
          y: 120 + rnd() * 110,
          vx: (rnd() - 0.5) * 8,
          vy: (rnd() - 0.5) * 6,
          color: rnd() < 0.65 ? '#a8f5e4' : '#d8b6ff',
          max: 5 + rnd() * 6,
          size: 1,
          alpha: 0.85,
          sway: 4,
        });
      }
      if (rnd() < dt * 3) {
        this.spawn({
          type: 'mote',
          x: camX + rnd() * W,
          y: 60 + rnd() * 140,
          vx: -3 - rnd() * 5,
          vy: 4 + rnd() * 6,
          color: '#7fa89a',
          max: 8,
          alpha: 0.3,
          size: 1,
        });
      }
    } else if (theme === 'desert') {
      const gust = 0.55 + Math.sin(this.time * 0.35) * 0.45;
      if (rnd() < dt * 9 * gust) {
        this.spawn({
          type: 'mote',
          x: camX + (gust > 0.5 ? -10 : W + 10),
          y: 90 + rnd() * 150,
          vx: (12 + rnd() * 26) * gust,
          vy: (rnd() - 0.5) * 4,
          color: '#f4e6c8',
          max: 4 + rnd() * 4,
          alpha: 0.35,
          size: rnd() < 0.2 ? 2 : 1,
        });
      }
      if (rnd() < dt * 1.6) {
        this.spawn({
          type: 'sand',
          x: camX + rnd() * W,
          y: 205 + rnd() * 60,
          vx: 26 + rnd() * 30,
          vy: -1,
          color: '#e6d6b4',
          max: 2.4,
          alpha: 0.28,
          size: 1,
        });
      }
    } else if (theme === 'mainland') {
      if (rnd() < dt * 8) {
        this.spawn({
          type: 'mote', x: camX - 10, y: 90 + rnd() * 150,
          vx: 18 + rnd() * 28, vy: (rnd() - 0.5) * 5,
          color: rnd() < 0.5 ? '#f2c58e' : '#d99862', max: 5 + rnd() * 4,
          alpha: 0.3, size: rnd() < 0.2 ? 2 : 1,
        });
      }
    } else if (theme === 'cliffs') {
      if (rnd() < dt * 4) {
        this.spawn({
          type: 'mote', x: camX + rnd() * W, y: 120 + rnd() * 115,
          vx: 3 + rnd() * 8, vy: -2 - rnd() * 4,
          color: rnd() < 0.5 ? '#c4e0c4' : '#e8f2d8', max: 5 + rnd() * 5,
          alpha: 0.32, size: 1, sway: 3,
        });
      }
    } else if (theme === 'mountain') {
      const wind = 10 + Math.sin(this.time * 0.5) * 14;
      const n = Math.round(dt * 34);
      for (let i = 0; i < n; i++) {
        this.spawn({
          type: 'snow',
          x: camX - 30 + rnd() * (W + 60),
          y: -6,
          vx: wind + (rnd() - 0.5) * 10,
          vy: 18 + rnd() * 30,
          color: rnd() < 0.25 ? '#ffffff' : '#dbe8f6',
          max: 9,
          alpha: 0.35 + rnd() * 0.45,
          size: rnd() < 0.15 ? 2 : 1,
          sway: 4 + rnd() * 10,
        });
      }
      if (rnd() < dt * 3) {
        this.spawn({
          type: 'mote',
          x: camX + rnd() * W,
          y: 100 + rnd() * 150,
          vx: -30 - rnd() * 30,
          vy: 2,
          color: '#cfe3f5',
          max: 2,
          alpha: 0.24,
          size: 1,
        });
      }
    } else if (theme === 'city') {
      // the city breathes cold air and old light
      if (rnd() < dt * 4) {
        this.spawn({
          type: 'mote',
          x: camX + rnd() * W,
          y: 60 + rnd() * 150,
          vx: -4 - rnd() * 10,
          vy: 3 + rnd() * 6,
          color: rnd() < 0.6 ? '#8fa6c8' : '#c8d6e8',
          max: 7 + rnd() * 5,
          alpha: 0.28,
          size: 1,
          sway: 3,
        });
      }
      if (rnd() < dt * 1.6) {
        this.spawn({
          type: 'ember',
          x: camX + rnd() * W,
          y: 190 + rnd() * 60,
          vx: (rnd() - 0.5) * 6,
          vy: -4 - rnd() * 10,
          color: '#ffcf8e',
          max: 2 + rnd() * 2,
          size: 1,
          sway: 2,
        });
      }
    } else if (theme === 'port') {
      // cold spray blowing off the water, and the lamp light caught in it
      if (rnd() < dt * 5) {
        this.spawn({
          type: 'mote',
          x: camX + rnd() * W,
          y: 150 + rnd() * 100,
          vx: -8 - rnd() * 16,
          vy: -2 - rnd() * 5,
          color: rnd() < 0.7 ? '#a8c4dc' : '#ffd9a0',
          max: 5 + rnd() * 4,
          alpha: 0.3,
          size: 1,
          sway: 2,
        });
      }
      if (rnd() < dt * 2) {
        this.spawn({
          type: 'firefly',
          x: camX + rnd() * W,
          y: 190 + rnd() * 50,
          vx: 2,
          vy: -3,
          color: '#ffe6b4',
          max: 2.6,
          alpha: 0.5,
          size: 1,
          sway: 1,
        });
      }
    } else {
      // village: embers and ash
      const boost = 1;
      if (rnd() < dt * 7 * boost) {
        this.spawn({
          type: 'ember',
          x: camX + rnd() * W,
          y: 200 + rnd() * 70,
          vx: (rnd() - 0.5) * 8,
          vy: -10 - rnd() * 22,
          color: rnd() < 0.5 ? '#ff9a4a' : '#ff6a20',
          max: 2.5 + rnd() * 3.5,
          size: rnd() < 0.12 ? 2 : 1,
          sway: 3,
        });
      }
      if (rnd() < dt * 4) {
        this.spawn({
          type: 'mote',
          x: camX + rnd() * W,
          y: -4,
          vx: -6 - rnd() * 10,
          vy: 6 + rnd() * 8,
          color: rnd() < 0.5 ? '#8a7a6c' : '#5a4a44',
          max: 8,
          alpha: 0.35,
          size: 1,
        });
      }
      if (rnd() < dt * 2.2) {
        this.spawn({
          type: 'smoke',
          x: camX + rnd() * W,
          y: 200 + rnd() * 40,
          vx: -3 - rnd() * 4,
          vy: -6 - rnd() * 7,
          color: '#241a1c',
          max: 3 + rnd() * 2.5,
          alpha: 0.4,
          size: 2 + Math.floor(rnd() * 3),
          drag: 0.99,
        });
      }
    }
  }

  updateParticles(dt) {
    const keep = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.max) continue;
      if (p.type === 'firefly') {
        p.vx += (Math.random() - 0.5) * 30 * dt;
        p.vy += (Math.random() - 0.5) * 30 * dt;
        p.vx *= 0.97;
        p.vy *= 0.97;
      }
      p.vx *= Math.pow(p.drag, dt * 60);
      p.x += (p.vx + Math.sin(this.time * p.wob + p.phase) * p.sway) * dt;
      p.y += p.vy * dt;
      p.vy += p.grav * dt;
      keep.push(p);
    }
    this.particles = keep;
  }

  // ---------------------------------------------------------------- render
  render() {
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    if (this.mode === 'closed') {
      this.drawClosed(g);
      return;
    }

    if (this.voyage) {
      this.drawVoyage(g);
      this.drawOverlays(g);
      return;
    }

    if (this.mode === 'ending') {
      this.drawEnding(g);
      this.drawOverlays(g);
      return;
    }

    if (this.lookout) {
      this.drawLookout(g);
      this.drawOverlays(g);
      return;
    }

    if (this.topdown) {
      this.drawTopdown(g);
      this.drawOverlays(g);
      return;
    }

    this.drawSky(g);
    this.drawParallax(g);
    this.drawMist(g);
    this.drawTerrain(g);
    this.drawMemories(g);
    this.drawStageItems(g);
    this.drawEntities(g);
    this.drawParticles(g);
    this.drawVillageFires(g);
    this.drawLighting(g);
    this.drawFogFront(g);
    this.drawPost(g);
    this.drawUI(g);
    this.drawOverlays(g);
  }

  drawSky(g) {
    const theme = this.level ? this.level.theme : 'forest';
    if (!this.skyCache || this.skyCache.theme !== theme) {
      const c = makeCanvas(W, H);
      vgrad(c.getContext('2d'), 0, 0, W, H, SKY[theme] || SKY.forest, 2);
      this.skyCache = { theme, canvas: c };
    }
    g.drawImage(this.skyCache.canvas, 0, 0);
  }

  drawParallax(g) {
    for (const layer of this.level.layers) {
      const off = -Math.round(this.cam.x * layer.factor);
      g.drawImage(layer.canvas, off, 0);
    }
  }

  drawMist(g) {
    if (this.lowFx) return;
    const m = MIST[this.level.theme] || MIST.forest;
    const t = this.time;
    g.save();
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 3; i++) {
      const y = m.y + i * 22 + Math.sin(t * 0.16 + i) * 6;
      const a = m.alpha * (0.6 + 0.4 * Math.sin(t * 0.22 + i * 2));
      const grad = g.createLinearGradient(0, y, 0, y + m.h * 0.7);
      grad.addColorStop(0, rgba(m.color, 0));
      grad.addColorStop(0.5, rgba(m.color, a));
      grad.addColorStop(1, rgba(m.color, 0));
      g.fillStyle = grad;
      g.fillRect(0, y, W, m.h * 0.7);
    }
    g.restore();
  }

  drawTerrain(g) {
    const x = Math.round(this.cam.x);
    const sliceW = Math.min(W + 2, this.level.width - x);
    if (sliceW <= 0) return;
    g.drawImage(this.level.canvas, x, 0, sliceW, H, 0, 0, sliceW, H);
  }

  drawMemories(g) {
    for (const m of this.level.memories) {
      const sx = m.x - this.cam.x;
      if (sx < -30 || sx > W + 30) continue;
      const bob = Math.sin(this.time * 1.6 + m.x * 0.01) * 2;
      drawWisp(g, sx, m.y + bob, this.time, m.color, this.found.has(m.id));
      if (this.nearby === m && !this.found.has(m.id)) {
        const pulse = 0.6 + Math.sin(this.time * 4) * 0.4;
        drawText(g, 'E  REMEMBER', sx, m.y - 23 + bob, {
          align: 'center', color: `rgba(238,234,248,${pulse})`, scale: 1, shadow: '#000000',
        });
      }
    }
  }

  drawStageItems(g) {
    for (const it of this.stageItems) {
      if (it.taken) continue;
      const sx = it.x - this.cam.x;
      if (sx < -30 || sx > W + 30) continue;
      const bob = Math.sin(this.time * 2 + it.x * 0.01) * 2;
      g.save();
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, it.y + bob, 16, it.color, 0.5);
      g.restore();
      g.fillStyle = it.color;
      g.beginPath();
      g.arc(sx, it.y + bob, 4, 0, TAU);
      g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(sx) - 1, Math.round(it.y + bob) - 1, 2, 2);
    }
  }

  drawEntities(g) {
    if (this.mode === 'title') return; // the title uses its own composed tableau
    if (this.finale) {
      this.drawFinale(g);
      return;
    }
    if (this.bossBattle) {
      this.drawBossBattle(g);
      return;
    }
    if (this.combat) this.drawWildsBack(g);
    this.drawStall(g);
    // the four, standing at the end of the last street, before she reaches them
    if (this.level.teens) {
      for (const teen of this.level.teens) {
        const sx = teen.x - this.cam.x;
        if (sx < -70 || sx > W + 70) continue;
        drawTeen(g, sx, groundAt(this.level, teen.x), this.time, {
          color: teen.color, style: teen.style, scale: teen.scale, flare: 0.72, facing: -1,
        });
      }
    }
    // far guardian, near guardian, then the girl
    for (let i = this.guardians.length - 1; i >= 0; i--) {
      const gd = this.guardians[i];
      const sx = gd.x - this.cam.x;
      if (sx < -80 || sx > W + 80) continue;
      drawGuardian(g, sx, gd.y, this.time, gd.phase, {
        scale: i === 0 ? 1.04 : 0.92,
        alpha: i === 0 ? 0.98 : 0.9,
        eye: i === 0 ? '#dfeafa' : '#c6d6ea',
        lean: gd.lean,
        eyeGlow: 0.26 + Math.min(0.3, Math.abs(gd.lean) / 26),
      });
    }
    this.drawPlayer(g);
    if (this.combat) this.drawWildsFront(g);
    if (this.whale) this.drawWhale(g);
    if (this.dolphins.length) this.drawDolphins(g);
    if (this.level.foreground) {
      const x = Math.round(this.cam.x);
      g.drawImage(this.level.foreground, x, 0, Math.min(W, this.level.width - x), H, 0, 0, Math.min(W, this.level.width - x), H);
    }
  }

  drawWildsBack(g) {
    const c = this.combat;
    const L = this.level;
    if (!c) return;
    const boss = c.boss;

    // The snow giant fills the pass; the scorpion fills the dunes.
    if (boss && boss.alive && (boss.active || this.player.x > L.boss.triggerX - 300)) {
      const bx = boss.x - this.cam.x;
      if (bx > -160 && bx < W + 160) {
        if (boss.kind === 'giant') {
          const attack = boss.slamT > 0 ? 1 - boss.slamT / boss.slamMax : 0;
          drawSnowGiant(g, bx, groundAt(L, boss.x), this.time, {
            scale: 1.12,
            facing: boss.facing,
            flash: boss.flash,
            attack,
            stomp: boss.stomp,
          });
          if (boss.slamT > 0) {
            const k = clamp(1 - boss.slamT / boss.slamMax, 0, 1);
            const mx = boss.slamX - this.cam.x;
            const my = groundAt(L, boss.slamX) - 2;
            if (mx > -70 && mx < W + 70) {
              g.save();
              g.globalCompositeOperation = 'lighter';
              g.globalAlpha = 0.25 + k * 0.55;
              glow(g, mx, my - 6, 22 + k * 32, '#bfe6ff', 0.52);
              g.strokeStyle = 'rgba(207,238,255,0.9)';
              g.lineWidth = 1;
              g.beginPath();
              g.ellipse(mx, my, 28 + k * 30, 5, 0, 0, TAU);
              g.stroke();
              g.fillStyle = 'rgba(210,240,255,0.5)';
              g.fillRect(Math.round(mx), Math.round(my) - 52, 1, 46);
              g.restore();
            }
          }
          if (boss.stomp > 0) {
            const q = clamp(1 - boss.stomp / 0.8, 0, 1);
            const my = groundAt(L, boss.slamX) - 2;
            g.save();
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = 0.3 * (1 - q);
            g.strokeStyle = '#dff3ff';
            g.lineWidth = 2;
            g.beginPath();
            g.ellipse(boss.slamX - this.cam.x, my, 38 + q * 78, 7 + q * 12, 0, 0, TAU);
            g.stroke();
            g.restore();
          }
        } else if (boss.kind === 'tiger') {
          drawTiger(g, bx, groundAt(L, boss.x), this.time, {
            scale: 1.14,
            facing: boss.facing,
            flash: boss.flash,
            swipe: boss.clawT > 0 ? 1 - boss.clawT / boss.clawMax : 0,
            crouch: boss.pounceT > 0 ? 1 : 0,
            stomp: boss.stomp,
          });
          if (boss.clawT > 0) {
            const k = clamp(1 - boss.clawT / boss.clawMax, 0, 1);
            const my = groundAt(L, boss.x) - 2;
            g.save();
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = 0.22 + k * 0.5;
            g.strokeStyle = '#ffcf8e';
            g.lineWidth = 2;
            g.beginPath();
            g.ellipse(bx + boss.facing * 46, my - 22, 40 + k * 26, 30, 0, -0.9, 0.9);
            g.stroke();
            g.restore();
          }
        } else if (boss.kind === 'dragon') {
          const seaY = boss.baseY ?? groundAt(L, boss.x);
          drawWaterDragon(g, bx, seaY - (boss.lift || 0), this.time, {
            scale: 1.06,
            facing: boss.facing,
            flash: boss.flash,
            steam: boss.steamT > 0 ? 1 - boss.steamT / boss.steamMax : 0,
            bite: boss.jumpT > 0 ? 1 : 0,
          });
          // While it rides the sea, a ring of swell goes round its body.
          if (L.seas && L.seas.length && boss.jumpT <= 0 && boss.steamT <= 0) {
            g.save();
            g.strokeStyle = '#cfeae4';
            g.lineWidth = 1;
            for (let i = 0; i < 2; i++) {
              const k = (this.time * 0.65 + i * 0.5) % 1;
              g.globalAlpha = 0.42 * (1 - k);
              g.beginPath();
              g.ellipse(bx, seaY, 22 + k * 34, 3 + k * 4, 0, 0, TAU);
              g.stroke();
            }
            g.restore();
          }
          // the blast itself: a wall of steam coming off the bridge
          if (boss.steamBurst > 0) {
            const k = 1 - clamp(boss.steamBurst / 0.55, 0, 1);
            // The wall rolls along the planks, so it hangs off the deck and
            // not off the waterline the dragon rides.
            const br = L.bridges && L.bridges[boss.bridge ?? -1];
            const my = (br ? br.y : (boss.baseY ?? groundAt(L, boss.x))) - 18;
            g.save();
            g.globalCompositeOperation = 'lighter';
            for (let i = 0; i < 3; i++) {
              g.globalAlpha = (1 - k) * (0.3 - i * 0.07);
              g.fillStyle = '#dff8f4';
              g.fillRect(bx - 60 - k * 200 - i * 16, my - 26 - i * 6, 120 + k * 400, 48 + i * 10);
            }
            g.restore();
          }
        } else if (boss.kind === 'fairy') {
          const gy = groundAt(L, boss.x);
          const cast = boss.castT > 0 ? 1 - boss.castT / boss.castMax : 0;
          drawForestFairy(g, bx, gy, this.time, {
            scale: 1.1,
            facing: boss.facing,
            flash: boss.flash,
            cast,
            hover: boss.hover || 24,
          });
          // her doubles: faint, and shooting all the same
          for (const clone of c.clones) {
            const cx2 = clone.x - this.cam.x;
            if (cx2 < -80 || cx2 > W + 80) continue;
            g.save();
            g.globalAlpha = 0.42 * clamp(1 - clone.t / clone.dur, 0, 1);
            drawForestFairy(g, cx2, groundAt(L, clone.x), this.time + clone.seed, {
              scale: 1.06,
              facing: boss.facing,
              hover: 24 + Math.sin(this.time * 2 + clone.seed) * 4,
            });
            g.restore();
          }
          if (boss.castT > 0 && boss.spell === 'fire') {
            const k = 1 - boss.castT / boss.castMax;
            g.save();
            g.globalCompositeOperation = 'lighter';
            glow(g, bx + boss.facing * 12, gy - 34 - (boss.hover || 0), 18 + k * 30, '#ffb055', 0.35 + k * 0.5);
            g.restore();
          }
        } else if (boss.kind === 'love') {
          drawLoveGoddess(g, bx, groundAt(L, boss.x), this.time, {
            scale: 1.12,
            facing: boss.facing,
            flash: boss.flash,
            cast: boss.castT > 0 ? 1 - boss.castT / boss.castMax : 0,
            kiss: boss.kissT > 0 ? clamp(boss.kissT / 0.45, 0, 1) : 0,
          });
          if (boss.castT > 0) {
            const k = 1 - boss.castT / boss.castMax;
            const gy = groundAt(L, boss.x);
            g.save();
            g.globalCompositeOperation = 'lighter';
            glow(g, bx + boss.facing * 16, gy - 50, 16 + k * 24, '#ff9ac8', 0.35 + k * 0.45);
            g.restore();
          }
        } else if (boss.kind === 'ocean') {
          drawOceanGod(g, bx, groundAt(L, boss.x), this.time, {
            scale: 1.14,
            facing: boss.facing,
            flash: boss.flash,
            cast: boss.castT > 0 ? 1 - boss.castT / boss.castMax : 0,
            rage: boss.rage || 0,
          });
        } else {
          drawScorpion(g, bx, groundAt(L, boss.x), this.time, {
            scale: 1.08,
            facing: boss.facing,
            flash: boss.flash,
            stomp: boss.stomp,
            sting: boss.stingT > 0 ? 1 : 0,
            claw: boss.clawT > 0 ? 1 : 0,
          });
          if (boss.stingT > 0) {
            const k = clamp(1 - boss.stingT / boss.stingMax, 0, 1);
            const mx = boss.stingX - this.cam.x;
            const my = groundAt(L, boss.stingX) - 2;
            if (mx > -50 && mx < W + 50) {
              g.save();
              g.globalCompositeOperation = 'lighter';
              g.globalAlpha = 0.3 + k * 0.55;
              glow(g, mx, my - 8, 16 + k * 24, '#ff6a3c', 0.55);
              g.strokeStyle = '#ffb07a';
              g.lineWidth = 1;
              g.beginPath();
              g.ellipse(mx, my, 34 - k * 8, 5, 0, 0, TAU);
              g.stroke();
              g.fillStyle = 'rgba(255,176,122,0.55)';
              g.fillRect(Math.round(mx), Math.round(my) - 42, 1, 36);
              g.restore();
            }
          }
          if (boss.clawT > 0) {
            const k = clamp(1 - boss.clawT / boss.clawMax, 0, 1);
            const my = groundAt(L, boss.x) - 2;
            g.save();
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = 0.25 + k * 0.45;
            g.strokeStyle = '#e0a060';
            g.lineWidth = 2;
            g.beginPath();
            g.ellipse(bx - 30, my, 54 + k * 24, 8, 0, 0, TAU);
            g.stroke();
            g.restore();
          }
        }
      }
    }

    for (const dog of c.dogs) {
      if (!dog.alive) continue;
      const sx = dog.x - this.cam.x;
      if (sx < -70 || sx > W + 70) continue;
      drawDog(g, sx, groundAt(L, dog.x), this.time, {
        facing: dog.dir,
        flash: dog.flash,
        moving: dog.moving,
        run: dog.x * 0.01,
      });
    }

    for (const crab of c.crabs) {
      if (!crab.alive) continue;
      const sx = crab.x - this.cam.x;
      if (sx < -80 || sx > W + 80) continue;
      drawCrab(g, sx, groundAt(L, crab.x), this.time, {
        facing: crab.dir,
        flash: crab.flash,
        moving: crab.moving,
        run: crab.x * 0.011,
        pinch: crab.pinchT > 0 ? 1 : 0,
      });
    }

    for (const spider of c.spiders) {
      if (!spider.alive) continue;
      const sx = spider.x - this.cam.x;
      if (sx < -90 || sx > W + 90) continue;
      drawSpider(g, sx, groundAt(L, spider.x), this.time, {
        facing: spider.dir,
        flash: spider.flash,
        moving: spider.moving,
        run: spider.x * 0.013,
        lunge: spider.lungeT > 0 ? 1 : 0,
      });
    }

    for (const rat of c.rats) {
      if (!rat.alive) continue;
      const sx = rat.x - this.cam.x;
      if (sx < -60 || sx > W + 60) continue;
      drawRat(g, sx, groundAt(L, rat.x), this.time, {
        kind: rat.kind,
        facing: rat.dir,
        flash: rat.flash,
        moving: rat.moving,
        run: rat.x * 0.02,
      });
    }

    for (const elf of c.elves) {
      if (!elf.alive) continue;
      const sx = elf.x - this.cam.x;
      if (sx < -40 || sx > W + 40) continue;
      drawElf(g, sx, groundAt(L, elf.x), this.time, {
        variant: elf.variant,
        facing: elf.dir,
        flash: elf.flash,
        casting: elf.castT > 0 ? clamp(elf.castT / 0.45, 0, 1) : 0,
        run: elf.x * 0.01,
      });
    }

    // the great waves, rolling along the glade floor
    for (const wave of c.waves) {
      const wx = wave.x - this.cam.x;
      if (wx < -170 || wx > W + 170) continue;
      const gy = groundAt(L, clamp(wave.x, 0, L.width - 1));
      const fade = clamp(1 - wave.t / 6, 0, 1);
      const dir = wave.dir || 1;
      const at = (c2) => wx + dir * c2;
      // A long swell climbing from behind, then a short steep face. The water
      // stops where the face has run out, so the air the lip below hangs over
      // stays open: that gap is what reads as water instead of as a hill.
      const waveH = (c2) => (c2 <= 8 ? 44 - (8 - c2) * 0.9 : 44 - ((c2 - 8) * (c2 - 8)) / 9);
      g.save();
      g.globalAlpha = fade;

      g.beginPath();
      g.moveTo(at(-58), gy + 4);
      for (let cc = -58; cc <= 30; cc += 2) g.lineTo(at(cc), gy - Math.max(0, waveH(cc)));
      g.lineTo(at(30), gy + 4);
      g.closePath();
      const water = g.createLinearGradient(0, gy - 44, 0, gy);
      water.addColorStop(0, '#54aad0');
      water.addColorStop(0.55, '#2f8cbc');
      water.addColorStop(1, '#1b5479');
      g.fillStyle = water;
      g.fill();
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.lineWidth = 2;
      g.strokeStyle = '#0c3450';
      g.stroke();

      // bands running with the swell inside the water, so the blue mass is
      // moving water and not a filled triangle
      g.save();
      g.clip();
      g.globalCompositeOperation = 'lighter';
      g.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        let started = false;
        for (let cc = -50 + k * 5; cc <= 22; cc += 3) {
          const hh = Math.max(0, waveH(cc));
          if (hh < 5) continue;
          const yy = Math.min(gy - 2, gy - hh + 8 + k * 10);
          if (!started) { g.moveTo(at(cc), yy); started = true; } else g.lineTo(at(cc), yy);
        }
        g.strokeStyle = k === 1 ? 'rgba(150,225,245,0.45)' : 'rgba(110,195,225,0.32)';
        g.stroke();
      }
      g.restore();

      // foam on the peak itself
      g.beginPath();
      for (let cc = -10; cc <= 15; cc += 1) {
        const yy = gy - Math.max(0, waveH(cc));
        if (cc === -10) g.moveTo(at(cc), yy); else g.lineTo(at(cc), yy);
      }
      g.lineWidth = 5;
      g.strokeStyle = '#f2ffff';
      g.stroke();

      // the lip, thrown forward off the peak and hooking out over open air:
      // outlined, because a bare white edge would read as a scratch
      const lipX = (k) => at(6 + k);
      const lipY = (k) => gy - 46 + (k * k) / 63;
      g.beginPath();
      for (let k = -6; k <= 34; k += 1) {
        if (k === -6) g.moveTo(lipX(k), lipY(k)); else g.lineTo(lipX(k), lipY(k));
      }
      g.lineWidth = 10;
      g.strokeStyle = '#0c3450';
      g.stroke();
      g.lineWidth = 6;
      g.strokeStyle = '#f2ffff';
      g.stroke();
      g.beginPath();
      for (let k = -5; k <= 33; k += 1) {
        const x2 = lipX(k);
        const y2 = lipY(k) + 3;
        if (k === -5) g.moveTo(x2, y2); else g.lineTo(x2, y2);
      }
      g.lineWidth = 2;
      g.strokeStyle = '#bfe3f4';
      g.stroke();

      // water falling off the underside in curtains, which ties the lip to the
      // face below without closing the gap
      for (const k of [12, 22, 30]) {
        const lx = lipX(k);
        const ly = lipY(k);
        for (let j = 0; j < 14; j++) {
          g.globalAlpha = fade * (1 - j / 14);
          g.fillStyle = j % 2 ? '#dff4ff' : '#9fd4e8';
          g.fillRect(Math.round(lx + Math.sin(j * 0.8 + k) * 2), Math.round(ly + 5 + j * 2.4), 2, 2);
        }
      }
      g.globalAlpha = fade;

      // foam torn off the lip and thrown on ahead of it
      for (const [px2, py2, sz] of [[18, -30, 3], [26, -25, 3], [35, -18, 2], [22, -38, 2], [41, -28, 2],
        [13, -21, 2], [31, -41, 2], [39, -44, 2], [47, -31, 2]]) {
        g.fillStyle = sz > 2 ? 'rgba(242,255,255,0.9)' : 'rgba(191,227,244,0.85)';
        g.fillRect(Math.round(at(px2)), Math.round(gy + py2), sz, sz);
      }

      // and the water it is breaking on at the foot
      g.fillStyle = 'rgba(232,250,255,0.95)';
      g.beginPath();
      g.ellipse(at(8), gy - 2, 12, 6, 0, 0, TAU);
      g.fill();
      g.restore();
    }

    // the sea tornadoes, spinning where he left them
    for (const storm of c.storms) {
      const sx = storm.x - this.cam.x;
      if (sx < -120 || sx > W + 120) continue;
      const gy = groundAt(L, clamp(storm.x, 0, L.width - 1));
      const fade = clamp(1 - Math.max(0, storm.t - storm.dur + 0.8) / 0.8, 0, 1);
      const top = gy - 106;
      const half = 26; // exactly the width she is caught in
      g.save();
      g.globalAlpha = fade;

      // The column is solid from the road to above her head and no wider than
      // the blow, so the picture and the danger are the same object.
      g.beginPath();
      g.moveTo(sx - half - 3, gy + 3);
      g.quadraticCurveTo(sx - half + 2, gy - 38, sx - half + 6, top);
      g.lineTo(sx + half - 6, top);
      g.quadraticCurveTo(sx + half - 2, gy - 38, sx + half + 3, gy + 3);
      g.closePath();
      const column = g.createLinearGradient(sx - half, 0, sx + half, 0);
      column.addColorStop(0, '#123d59');
      column.addColorStop(0.3, '#2f8cbc');
      column.addColorStop(0.62, '#1e5c86');
      column.addColorStop(1, '#0d3450');
      g.fillStyle = column;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#0c3450';
      g.stroke();

      // the water in the column turns: two bands winding up it, opening out
      // as they rise
      g.save();
      g.clip();
      for (let bandI = 0; bandI < 2; bandI++) {
        g.beginPath();
        for (let i = 0; i <= 34; i++) {
          const k = i / 34;
          const yy = gy - k * 108;
          const amp = 4 + k * 12;
          const ang = k * 7.5 + this.time * 6 + bandI * 2.3;
          const x2 = sx + Math.sin(ang) * amp + (bandI ? 6 : -5);
          if (i === 0) g.moveTo(x2, yy); else g.lineTo(x2, yy);
        }
        g.lineCap = 'round';
        g.strokeStyle = bandI ? 'rgba(159,224,240,0.9)' : 'rgba(79,160,200,0.95)';
        g.lineWidth = bandI ? 4 : 8;
        g.stroke();
      }
      g.restore();

      // the road it is tearing at, and grit coming up off it
      g.fillStyle = 'rgba(159,192,204,0.9)';
      g.beginPath();
      g.ellipse(sx, gy - 1, half + 7, 5, 0, 0, TAU);
      g.fill();
      for (let i = 0; i < 9; i++) {
        const gx = sx - half + i * (half * 2) / 8;
        const gy2 = gy - 6 - ((i * i) % 14);
        g.fillStyle = i % 2 ? '#58a8c8' : '#c8e8f0';
        g.fillRect(Math.round(gx), Math.round(gy2), 2, 2);
      }

      // the cloud it hangs from, wider than the column, so the column cannot
      // be mistaken for the whole of the thing
      const puffs = [[-19, 3, 14], [0, -2, 17], [19, 3, 14]];
      g.fillStyle = '#0c3450';
      for (const [dx2, dy2, r] of puffs) {
        g.beginPath();
        g.arc(sx + dx2, top + dy2, r + 2, 0, TAU);
        g.fill();
      }
      const cloud = g.createLinearGradient(0, top - 22, 0, top + 16);
      cloud.addColorStop(0, '#cfefff');
      cloud.addColorStop(0.55, '#8fcce4');
      cloud.addColorStop(1, '#5fa8c8');
      g.fillStyle = cloud;
      for (const [dx2, dy2, r] of puffs) {
        g.beginPath();
        g.arc(sx + dx2, top + dy2, r, 0, TAU);
        g.fill();
      }

      // rain dragged round it
      g.strokeStyle = 'rgba(159,232,255,0.35)';
      g.lineWidth = 1;
      for (let i = 0; i < 7; i++) {
        const a = this.time * 3.4 + i * 0.9;
        const rx = sx + Math.cos(a) * (half + 14 + (i % 3) * 7);
        const ry = gy - 8 - (i * 13) % 70;
        g.beginPath();
        g.moveTo(rx, ry);
        g.lineTo(rx - 5, ry - 13);
        g.stroke();
      }
      g.restore();
    }

    if (c.beamOn) this.drawWildsBeam(g);
  }

  drawWildsFront(g) {
    const c = this.combat;
    if (!c) return;
    for (const bolt of c.bolts) {
      const sx = bolt.x - this.cam.x;
      if (sx < -40 || sx > W + 40) continue;
      this.drawBolt(g, bolt, sx);
    }
    const look = this.shardLook();
    for (const shard of c.shards) {
      const sx = shard.x - this.cam.x;
      if (sx < -20 || sx > W + 20) continue;
      drawShardSprite(g, sx, shard.y, shard.vx, shard.vy, shard.spin, look);
    }
    for (const beam of c.guardianLasers) this.drawGuardianAnswer(g, beam);
  }

  // Every colour the glade's keepers throw, drawn as itself: an arrow, a fire
  // ball, a heart, a kiss, a fish, a spore.
  drawBolt(g, bolt, sx) {
    const y = bolt.y;
    g.save();
    if (bolt.kind === 'fireball') {
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, y, 30, '#ff8a3c', 0.55);
      glow(g, sx, y, 18, '#ffd27a', 0.75);
      g.fillStyle = '#ffb055';
      g.beginPath();
      g.arc(sx, y, 17, 0, TAU);
      g.fill();
      g.fillStyle = '#ffe6a8';
      g.beginPath();
      g.arc(sx, y, 10, 0, TAU);
      g.fill();
      g.fillStyle = '#fffdf0';
      g.beginPath();
      g.arc(sx, y, 5, 0, TAU);
      g.fill();
      // a trailing tail of flame
      const d = Math.sign(bolt.vx) || 1;
      for (let i = 1; i < 7; i++) {
        g.globalAlpha = 0.5 - i * 0.06;
        g.fillStyle = '#ff8a3c';
        g.beginPath();
        g.arc(sx - d * i * 5, y + Math.sin(this.time * 9 + i) * 3, 14 - i * 1.8, 0, TAU);
        g.fill();
      }
    } else if (bolt.kind === 'heart') {
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, y, 14, '#ff9ac8', 0.5);
      g.fillStyle = '#ff5f95';
      g.fillRect(sx - 3, y - 2, 7, 4);
      g.fillRect(sx - 5, y - 4, 4, 4);
      g.fillRect(sx + 2, y - 4, 4, 4);
      g.fillRect(sx - 3, y + 2, 7, 2);
      g.fillStyle = '#ffd9e8';
      g.fillRect(sx - 3, y - 3, 2, 2);
    } else if (bolt.kind === 'kiss') {
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, y, 13, '#ff6f91', 0.5);
      g.fillStyle = '#ff6f91';
      g.fillRect(sx - 4, y - 2, 9, 3);
      g.fillRect(sx - 5, y - 1, 2, 3);
      g.fillRect(sx + 4, y - 1, 2, 3);
      g.fillStyle = '#5c1024';
      g.fillRect(sx - 3, y, 7, 1);
      g.fillStyle = '#ffd6e2';
      g.fillRect(sx - 2, y - 2, 3, 1);
    } else if (bolt.kind === 'fish') {
      const d = Math.sign(bolt.vx) || 1;
      g.fillStyle = '#9fe0ff';
      g.beginPath();
      g.ellipse(sx, y, 5, 2.6, 0.2 * d, 0, TAU);
      g.fill();
      g.beginPath();
      g.moveTo(sx - d * 4, y);
      g.lineTo(sx - d * 9, y - 3);
      g.lineTo(sx - d * 9, y + 3);
      g.closePath();
      g.fill();
      g.fillStyle = '#e8fbff';
      g.fillRect(sx + d * 2, y - 1, 1, 1);
    } else if (bolt.kind === 'arrow') {
      const a = Math.atan2(bolt.vy, bolt.vx);
      g.translate(sx, y);
      g.rotate(a);
      g.fillStyle = '#c8e0a8';
      g.fillRect(-8, -1, 13, 2);
      g.fillStyle = '#efe6c0';
      g.fillRect(4, -1, 4, 2);
      g.fillRect(7, -2, 2, 4);
      g.fillStyle = '#7fc457';
      g.fillRect(-8, -2, 2, 4);
      g.restore();
      g.save();
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, y, 8, '#b6ff9a', 0.4);
    } else {
      g.globalCompositeOperation = 'lighter';
      glow(g, sx, y, 10, '#c8ff9a', 0.55);
      g.fillStyle = '#eaffd2';
      g.fillRect(sx - 1, y - 1, 3, 3);
    }
    g.restore();
  }

  drawGuardianAnswer(g, beam) {
    const c = this.combat;
    if (!c || !beam.target) return;
    const L = this.level;
    const tx = beam.x - this.cam.x;
    const ty = groundAt(L, beam.x) - 15;
    if (tx < -60 || tx > W + 60) return;
    const fade = clamp(
      Math.min(1, beam.t * 12) * Math.max(0, 1 - Math.max(0, beam.t - 0.26) / 0.3),
      0,
      1,
    );
    if (fade <= 0) return;

    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const gd of this.guardians) {
      const sx = gd.x - this.cam.x + 8;
      const sy = gd.y - 24;
      g.globalAlpha = fade * 0.22;
      g.strokeStyle = '#9fc8ff';
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(tx, ty);
      g.stroke();
      g.globalAlpha = fade * 0.8;
      g.strokeStyle = '#eaf7ff';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(tx, ty);
      g.stroke();
      g.globalAlpha = fade;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(tx, ty);
      g.stroke();
      glow(g, (sx + tx) * 0.5, (sy + ty) * 0.5, 18, '#bfe6ff', 0.48 * fade);
    }
    glow(g, tx, ty, 24, '#dff3ff', 0.75 * fade);
    g.globalAlpha = fade;
    g.fillStyle = '#ffffff';
    g.fillRect(Math.round(tx - 2), Math.round(ty - 2), 5, 5);
    g.restore();
  }

  drawWildsBeam(g) {
    const c = this.combat;
    if (!c || !c.beamOn) return;
    const L = this.level;
    const p = this.player;
    const dir = c.beamDir || 1;
    const xs = this.guardians.map((gd) => gd.x - this.cam.x + 10);
    const focus = c.boss && c.boss.active && c.boss.alive ? c.boss : null;
    if (focus) {
      // No facing, no corridor: every knight fires at the boss from wherever
      // it is, so the light reaches it from every side at once.
      const bx = focus.x - this.cam.x;
      const by = this.bossAimY(focus);
      const oy = p.y - 40;
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (const gx2 of xs) {
        g.globalAlpha = 0.22;
        g.strokeStyle = '#9fc8ff';
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(gx2, oy);
        g.lineTo(bx, by);
        g.stroke();
        g.globalAlpha = 0.8;
        g.strokeStyle = '#eaf7ff';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(gx2, oy);
        g.lineTo(bx, by);
        g.stroke();
        g.globalAlpha = 1;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(gx2, oy);
        g.lineTo(bx, by);
        g.stroke();
      }
      glow(g, bx, by, 40, '#e8f7ff', 0.7);
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(bx - 3), Math.round(by - 3), 6, 6);
      g.restore();
      return;
    }
    const gx = dir > 0 ? Math.min(...xs) : Math.max(...xs);
    const ex = dir > 0 ? W + 30 : -30;
    const x0 = Math.min(gx, ex);
    const width = Math.abs(ex - gx);
    if (width <= 0 || !Number.isFinite(width)) return;
    const beamY = groundAt(L, p.x) - 40;
    const pulse = 0.9 + Math.sin(this.time * 26) * 0.08;

    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.42 * pulse;
    g.fillStyle = '#c9e8ff';
    g.fillRect(x0, beamY - 30, width, 60);
    glow(g, x0 + width * 0.55, beamY, Math.min(170, width * 0.7), '#e8f7ff', 0.58);
    g.globalAlpha = 0.78;
    g.fillStyle = '#eaf7ff';
    g.fillRect(x0, beamY - 18, width, 36);
    g.globalAlpha = 0.96;
    g.fillStyle = '#ffffff';
    g.fillRect(x0, beamY - 9, width, 18);
    g.globalAlpha = 0.86;
    g.fillRect(x0, beamY - 3, width, 6);
    for (const gx2 of xs) {
      glow(g, gx2, beamY, 30, '#ffffff', 0.9);
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(gx2 - 3), Math.round(beamY - 14), 8, 28);
    }
    for (let i = 0; i < 10; i++) {
      const k = (this.time * 2.8 + i / 10) % 1;
      g.globalAlpha = 0.5 + (i % 3) * 0.12;
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(x0 + k * width), Math.round(beamY + Math.sin(this.time * 17 + i * 2.1) * 8), 2, 2);
    }
    g.restore();
  }

  drawWildsUI(g) {
    const c = this.combat;
    if (!c) return;
    const boss = c.boss;
    const bossAlive = boss && boss.active && boss.alive;

    if (bossAlive) {
      const bossColor = boss.color || '#d28a52';
      g.save();
      g.fillStyle = 'rgba(3,4,10,0.7)';
      g.fillRect(68, 4, W - 136, 38);
      drawText(g, boss.name || 'THE SCORPION', W / 2, 6, {
        align: 'center', color: bossColor, scale: 1, spacing: 2, shadow: '#000000',
      });
      drawText(g, boss.subtitle || 'THE OLD KEEPER OF THE DUNES', W / 2, 17, {
        align: 'center', color: '#9c8068', scale: 1, spacing: 1, shadow: '#000000',
      });
      g.fillStyle = 'rgba(150,120,100,0.25)';
      g.fillRect(176, 29, 128, 5);
      g.fillStyle = bossColor;
      g.fillRect(176, 29, Math.max(0, Math.round(128 * boss.hp / boss.maxHp)), 5);
      g.fillStyle = 'rgba(255,230,190,0.3)';
      g.fillRect(176, 29, 128, 1);
      g.restore();
    }

    const frac = clamp(c.hp / c.max, 0, 1);
    const col = healthColor(frac);
    g.save();
    drawText(g, 'HER', 10, H - 54, { color: '#e2d4c0', scale: 1 });
    // The ward keeps its own bar, set right above her life: it is there only
    // once the peddler has sold it to her.
    if (this.upgradeCount('shield') > 0) {
      const sfrac = clamp(c.shield / c.shieldMax, 0, 1);
      g.fillStyle = 'rgba(8,10,18,0.82)';
      g.fillRect(9, H - 45, 78, 6);
      if (sfrac > 0) {
        g.fillStyle = '#7fd0ff';
        g.fillRect(10, H - 44, Math.max(1, Math.round(76 * sfrac)), 4);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.fillRect(10, H - 44, 76, 1);
      }
    }
    g.fillStyle = 'rgba(8,5,6,0.8)';
    g.fillRect(9, H - 35, 78, 7);
    // With nothing left the bar stays black: there is no colour in her at all.
    if (frac > 0) {
      g.fillStyle = col;
      g.fillRect(10, H - 33, Math.max(1, Math.round(76 * frac)), 3);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(10, H - 33, 76, 1);
      if (c.hurt > 0.02) {
        g.fillStyle = `rgba(255,255,255,${0.45 * c.hurt})`;
        g.fillRect(10, H - 33, 76, 3);
      }
    }
    const power = this.powerName();
    if (power) {
      drawText(g, power, 92, H - 33, {
        color: '#cfeaff', scale: 1, spacing: 1, shadow: '#000000',
      });
    }
    const hasFoes = c.dogs.some((dog) => dog.alive)
      || c.spiders.some((spider) => spider.alive)
      || c.crabs.some((crab) => crab.alive)
      || c.rats.some((rat) => rat.alive)
      || c.elves.some((elf) => elf.alive)
      || (boss && boss.alive);
    const touch = typeof window !== 'undefined' && !!window.__touchButtons;
    const hint = bossAlive
      ? (boss.kind === 'dragon' && boss.steamT > 0
        ? 'STEAM COMING - JUMP IT'
        : touch
          ? 'X SHARDS   C BEAM - BOTH TURN TO THE BOSS'
          : 'W JUMP   SHIFT DASH   X SHARDS   C KNIGHTS\' BEAM')
      : hasFoes
        ? (touch
          ? 'X SHARDS   C KNIGHTS\' BEAM   HOLD DASH TO RUN'
          : 'X SHARDS   C KNIGHTS\' BEAM   W JUMP')
        : 'THE WAY IS OPEN';
    drawText(g, hint, W / 2, H - 16, {
      align: 'center', color: bossAlive ? '#f0d4b0' : '#e2d4c0', scale: 1, spacing: 1, shadow: '#000000',
    });
    g.restore();
  }

  drawWhale(g) {
    const w = this.whale;
    if (!w) return;
    const b = w.bridge;
    const k = clamp(w.t / 2.8, 0, 1);
    const arc = Math.sin(k * Math.PI);
    const x = b.x - 40 + (b.w + 80) * k - this.cam.x;
    const y = 286 - arc * 150;
    const angle = -Math.cos(k * Math.PI) * 0.36;

    // the water it leaves behind at both lips of the cut
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const [sx, side] of [[b.x - 14 - this.cam.x, -1], [b.x + b.w + 14 - this.cam.x, 1]]) {
      const splash = clamp(arc * 1.6, 0, 1);
      if (splash <= 0) continue;
      for (let i = 0; i < 14; i++) {
        const a = -Math.PI * (0.25 + (i / 14) * 0.5);
        const r = 8 + (i % 5) * 5 + splash * 16;
        g.globalAlpha = splash * (0.2 + (i % 4) * 0.06);
        g.fillStyle = i % 3 ? '#b9d9cf' : '#ffffff';
        g.fillRect(Math.round(sx + Math.cos(a) * r * side), Math.round(246 + Math.sin(a) * r), 2, 2);
      }
    }
    g.restore();

    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.rotate(angle);
    g.globalAlpha = 0.96;

    // tail flukes and the long body
    g.fillStyle = '#122229';
    g.beginPath();
    g.moveTo(-38, -2);
    g.quadraticCurveTo(-52, -12, -64, -19);
    g.quadraticCurveTo(-54, -3, -55, 3);
    g.quadraticCurveTo(-54, 9, -64, 20);
    g.quadraticCurveTo(-51, 13, -38, 4);
    g.closePath();
    g.fill();
    g.fillStyle = '#182d34';
    g.beginPath();
    g.ellipse(-4, 0, 47, 15, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#24424a';
    g.beginPath();
    g.ellipse(-2, -2, 42, 11, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#8aa8a7';
    g.beginPath();
    g.ellipse(11, 6, 28, 6, 0, 0, TAU);
    g.fill();
    // head and jaw
    g.fillStyle = '#162b32';
    g.beginPath();
    g.ellipse(39, 0, 23, 13, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#0e1c22';
    g.beginPath();
    g.moveTo(44, 6);
    g.lineTo(60, 3);
    g.lineTo(52, 11);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(174,203,199,0.34)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(30, 8);
    g.lineTo(55, 6);
    g.stroke();
    // eye and the long grooves of the throat
    g.fillStyle = '#d9e6d8';
    g.fillRect(44, -3, 2, 2);
    g.fillStyle = '#071014';
    g.fillRect(45, -3, 1, 1);
    g.strokeStyle = 'rgba(178,206,201,0.2)';
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      g.moveTo(8 + i * 5, 9);
      g.lineTo(26 + i * 5, 8);
    }
    g.stroke();
    // pectoral fin
    g.fillStyle = '#1c363d';
    g.beginPath();
    g.moveTo(8, 8);
    g.lineTo(18, 27);
    g.lineTo(28, 9);
    g.closePath();
    g.fill();
    // barnacles
    g.fillStyle = '#8da39d';
    g.fillRect(-20, -5, 2, 1);
    g.fillRect(-11, -8, 1, 1);
    g.fillRect(6, -12, 2, 1);
    g.restore();

    // droplets falling back into the cut
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const t = clamp((w.t - i * 0.08) / 2.8, 0, 1);
      if (t <= 0 || t >= 1) continue;
      const dx = b.x - 20 + (b.w + 40) * t - this.cam.x;
      const dy = 286 - Math.sin(t * Math.PI) * 150 + 18 + (1 - t) * 8;
      g.globalAlpha = 0.18;
      g.fillStyle = '#c6e0d8';
      g.fillRect(Math.round(dx), Math.round(dy), 1, 1);
    }
    g.restore();
  }

  drawDolphins(g) {
    for (const d of this.dolphins) {
      if (d.t < 0) continue;
      const b = d.bridge;
      const k = clamp(d.t / 2.8, 0, 1);
      const arc = Math.sin(k * Math.PI);
      const lane = d.lane || 0;
      const center = b.x + b.w * (0.34 + lane * 0.30);
      const x = center + (k - 0.5) * 20 - this.cam.x;
      const y = 286 - arc * (118 + lane * 10);
      if (x < -70 || x > W + 70) continue;

      // A small burst of water where the dolphin leaves the cut.
      if (arc > 0.04) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 9; i++) {
          const a = -Math.PI * (0.18 + (i / 9) * 0.64);
          const r = 7 + (i % 4) * 4 + arc * 12;
          g.globalAlpha = arc * (0.15 + (i % 3) * 0.06);
          g.fillStyle = i % 3 ? '#a9d0cc' : '#ffffff';
          g.fillRect(Math.round(center - this.cam.x + Math.cos(a) * r), Math.round(254 + Math.sin(a) * r), 1, 2);
        }
        g.restore();
      }

      drawDolphin(g, x, y, -Math.cos(k * Math.PI) * 0.48, d.scale || 1, clamp(0.4 + arc, 0, 1));
    }
  }

  drawFinale(g) {
    const f = this.finale;
    const L = this.level;
    // the four at the end of the street
    for (const teen of L.teens || []) {
      const sx = teen.x - this.cam.x;
      if (sx < -80 || sx > W + 80) continue;
      drawTeen(g, sx, groundAt(L, teen.x), this.time, {
        color: teen.color,
        style: teen.style,
        scale: teen.scale,
        flare: f.t > 5 ? 1.4 : 0.95,
        facing: -1,
      });
    }
    // her, sitting in the road
    const p = this.player;
    const sx = Math.round(p.x - this.cam.x);
    const sy = Math.round(p.y);
    g.save();
    g.translate(sx, sy);
    if (f.sitting) g.drawImage(GIRL_SIT, -6, -12);
    else g.drawImage(GIRL.idle[0], -6, -19);
    g.restore();
    // the knights and the ghost-light between the street and her
    for (let i = 1; i >= 0; i--) {
      const gd = this.guardians[i];
      const gsx = gd.x - this.cam.x;
      drawGuardian(g, gsx, gd.y, this.time, gd.phase, {
        scale: 1.02,
        alpha: 0.98,
        eye: '#e8f2ff',
        lean: gd.lean,
        eyeGlow: 0.34,
      });
      if (f.shield > 0) {
        drawShield(g, gsx + 10, gd.y - 24, this.time, '#9fc8ff', f.shield, f.flash);
      }
    }
    // the energy they throw at her
    for (const b of f.balls) {
      const bx = b.x - this.cam.x;
      const by = b.y;
      g.save();
      g.globalCompositeOperation = 'lighter';
      glow(g, bx, by, 22, b.color, 0.6);
      g.fillStyle = b.color;
      for (let i = 1; i <= 7; i++) {
        const k = i / 7;
        g.globalAlpha = (1 - k) * 0.55;
        g.fillRect(Math.round(bx + k * 18), Math.round(by - k * 2), 2, 2);
      }
      g.restore();
      disc(g, bx, by, 3, '#ffffff');
      disc(g, bx, by, 2, b.color);
    }
  }

  drawBrownMace(g, boss) {
    const L = this.level;
    const sx = boss.x - this.cam.x;
    const baseY = groundAt(L, boss.x);
    const s = boss.scale || 1;
    const handX = sx - 7 * s;
    const handY = baseY - 27 * s;
    let headX = sx + 20 * s;
    let headY = baseY - 68 * s;

    if (boss.slamT > 0) {
      const k = clamp(1 - boss.slamT / boss.slamMax, 0, 1);
      if (k < 0.68) {
        const q = k / 0.68;
        headX = handX + (16 + q * 20) * s;
        headY = handY - (46 + q * 14) * s;
      } else {
        const q = (k - 0.68) / 0.32;
        const mx = boss.slamX - this.cam.x;
        const my = groundAt(L, boss.slamX) - 7;
        headX = lerp(handX + 36 * s, mx, q);
        headY = lerp(handY - 60 * s, my, q);
      }
    } else if (boss.stompT > 0) {
      const q = clamp(1 - boss.stompT / 0.65, 0, 1);
      const mx = boss.slamX - this.cam.x;
      const my = groundAt(L, boss.slamX) - 7;
      const back = clamp(q * 1.4, 0, 1);
      headX = lerp(mx, handX - 30 * s, back);
      headY = lerp(my, handY + 8 * s, back);
    }

    const dx = headX - handX;
    const dy = headY - handY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;
    const angle = Math.atan2(dy, dx);
    const r = 7.5 * s;

    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(12,7,4,0.9)';
    g.lineWidth = 5 * s;
    g.beginPath();
    g.moveTo(handX, handY);
    g.lineTo(headX - ux * 4 * s, headY - uy * 4 * s);
    g.stroke();
    g.strokeStyle = '#7d4e2e';
    g.lineWidth = 2.6 * s;
    g.beginPath();
    g.moveTo(handX, handY);
    g.lineTo(headX - ux * 4 * s, headY - uy * 4 * s);
    g.stroke();
    g.strokeStyle = 'rgba(232,184,120,0.72)';
    g.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const t = i / 4;
      const px = lerp(handX, headX, t);
      const py = lerp(handY, headY, t);
      g.beginPath();
      g.moveTo(px - uy * 3 * s, py + ux * 3 * s);
      g.lineTo(px + uy * 3 * s, py - ux * 3 * s);
      g.stroke();
    }
    disc(g, headX, headY, r + 1.5 * s, '#2a170c');
    disc(g, headX, headY, r, '#8f5c35');
    g.strokeStyle = '#e0b078';
    g.lineWidth = 1.4 * s;
    for (let i = 0; i < 8; i++) {
      const a = angle + (i / 8) * TAU;
      g.beginPath();
      g.moveTo(headX + Math.cos(a) * r * 0.8, headY + Math.sin(a) * r * 0.8);
      g.lineTo(headX + Math.cos(a) * r * 1.55, headY + Math.sin(a) * r * 1.55);
      g.stroke();
    }
    glow(g, headX, headY, 18 * s, '#c89058', 0.22);
    g.fillStyle = '#f0c396';
    g.fillRect(Math.round(headX - 1), Math.round(headY - 1), 2, 2);
    g.restore();
  }

  drawBossBattle(g) {
    const battle = this.bossBattle;
    const L = this.level;

    // The knights' beam reaches past the girl toward whoever she is fighting.
    if (battle.laserActive) this.drawGuardianLaser(g);

    // And then, once he is down, the two of them finish it together.
    if (battle.finish) this.drawBrownFinish(g);

    // Red and yellow are visibly fleeing; they are not combat targets anymore.
    for (const boss of battle.bosses) {
      if (!boss.fleeing || boss.escaped) continue;
      const sx = boss.x - this.cam.x;
      if (sx < -80 || sx > W + 80) continue;
      drawTeen(g, sx, groundAt(L, boss.x), this.time, {
        color: boss.color,
        style: boss.style,
        scale: boss.scale,
        flare: 0.8,
        facing: 1,
      });
      // Short streaks make their retreat unmistakable.
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.38;
      g.fillStyle = boss.color;
      g.fillRect(Math.round(sx - 15), Math.round(groundAt(L, boss.x) - 20), 9, 1);
      g.fillRect(Math.round(sx - 11), Math.round(groundAt(L, boss.x) - 25), 6, 1);
      g.restore();
    }

    // Active opponents: Blue duels the girl first; the heavy one arrives after.
    for (const boss of battle.bosses) {
      if (!boss.alive || boss.fleeing) continue;
      const sx = boss.x - this.cam.x;
      if (sx < -80 || sx > W + 80) continue;
      const isBlue = boss.kind === 'blue';
      if (!isBlue && !battle.brownEngaged) continue;
      drawTeen(g, sx, groundAt(L, boss.x), this.time, {
        color: boss.color,
        style: boss.style,
        scale: boss.scale,
        flare: boss.flash > 0 ? 1.65
          : (isBlue && (boss.lungeT > 0 || boss.shardT > 0) ? 1.35
            : isBlue && boss.windupT > 0 ? 1.24
              : !isBlue && boss.slamT > 0 ? 1.32 : 0.92),
        facing: -1,
      });
      if (boss.kind === 'brown') this.drawBrownMace(g, boss);
      if (boss.flash > 0) {
        g.save();
        g.globalAlpha = boss.flash * 0.22;
        g.fillStyle = '#ffffff';
        g.fillRect(Math.round(sx - 10), Math.round(groundAt(L, boss.x) - 48), 20, 46);
        g.restore();
      }
      // The mark he has chosen: it tightens as the strike comes due.
      if (isBlue && boss.windupT > 0) {
        const k = clamp(1 - boss.windupT / boss.windupMax, 0, 1);
        const mx = boss.strikeX - this.cam.x;
        const my = groundAt(L, boss.strikeX) - 2;
        if (mx > -30 && mx < W + 30) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = 0.3 + k * 0.55;
          glow(g, mx, my - 6, 10 + k * 14, '#6fa8ff', 0.55);
          g.strokeStyle = '#b9d7ff';
          g.lineWidth = 1;
          g.beginPath();
          g.ellipse(mx, my, 23 - k * 5, 4, 0, 0, TAU);
          g.stroke();
          g.fillStyle = 'rgba(185,215,255,0.5)';
          g.fillRect(Math.round(mx), Math.round(my) - 26, 1, 22);
          g.restore();
        }
      }
      // Blue gathers a fan of shards at his open hand before the throw.
      if (isBlue && boss.shardT > 0) {
        const k = clamp(1 - boss.shardT / 0.5, 0, 1);
        const hx = sx - 12;
        const hy = groundAt(L, boss.x) - 26;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.35 + k * 0.45;
        glow(g, hx, hy, 10 + k * 18, '#6fa8ff', 0.55);
        g.fillStyle = '#dff1ff';
        for (let i = 0; i < 3; i++) {
          const a = this.time * 2.4 + (i / 3) * TAU;
          const r = 8 + k * 7;
          g.fillRect(Math.round(hx + Math.cos(a) * r), Math.round(hy + Math.sin(a) * r * 0.6), 2, 2);
        }
        g.restore();
      }
      // The heavy one's overhead blow: the ring is where his fist will land.
      if (!isBlue && boss.slamT > 0) {
        const k = clamp(1 - boss.slamT / boss.slamMax, 0, 1);
        const mx = boss.slamX - this.cam.x;
        const my = groundAt(L, boss.slamX) - 2;
        if (mx > -50 && mx < W + 50) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = 0.3 + k * 0.5;
          glow(g, mx, my - 8, 24 + k * 34, '#d6a06a', 0.5);
          g.strokeStyle = '#f0c396';
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(mx, my, 58 - k * 8, 6, 0, 0, TAU);
          g.stroke();
          g.strokeStyle = 'rgba(240,195,150,0.55)';
          g.lineWidth = 1;
          g.beginPath();
          g.ellipse(mx, my, 38 - k * 5, 4, 0, 0, TAU);
          g.stroke();
          g.fillStyle = 'rgba(240,195,150,0.4)';
          g.fillRect(Math.round(mx), Math.round(my) - 58 + k * 20, 1, 36);
          g.restore();
        }
      }
      if (isBlue && boss.lungeT > 0.12 && Math.abs(boss.x - this.player.x) < 48) {
        const girlX = this.player.x - this.cam.x;
        const slashY = groundAt(L, boss.x) - 21;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.75;
        glow(g, (sx + girlX) * 0.5, slashY, 22, '#6fa8ff', 0.65);
        g.strokeStyle = '#b9d7ff';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(sx - 6, slashY + 5);
        g.lineTo(girlX + 5, slashY - 5);
        g.stroke();
        g.restore();
      }
      if (boss.kind === 'brown' && boss.stompT > 0) {
        const pulse = 1 - boss.stompT / 0.65;
        const radius = 18 + pulse * 58;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = (1 - pulse) * 0.7;
        g.strokeStyle = '#d6b28a';
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(sx, groundAt(L, boss.x) - 2, radius, 4 + pulse * 3, 0, 0, TAU);
        g.stroke();
        g.restore();
      }
    }

    // The two of them behind her — and, at the very end, either side of him.
    const beamOn = battle.finish ? (battle.finish.fired && !battle.finish.gone) : battle.laserActive;
    for (let i = 1; i >= 0; i--) {
      const gd = this.guardians[i];
      const sx = gd.x - this.cam.x;
      drawGuardian(g, sx, gd.y, this.time, gd.phase, {
        scale: i === 0 ? 1.04 : 0.98,
        alpha: 0.99,
        eye: '#f4f8ff',
        lean: beamOn ? 9 : (battle.brownEngaged ? 5 : 0),
        eyeGlow: beamOn ? 0.9 : 0.34,
      });
    }

    this.drawPlayer(g);

    // Bright shards thrown by the girl: fire, ice or the charge, according
    // to what the peddler has put in her X.
    const look = this.shardLook();
    for (const shard of battle.shards) {
      const sx = shard.x - this.cam.x;
      const sy = shard.y;
      if (sx < -20 || sx > W + 20) continue;
      drawShardSprite(g, sx, sy, shard.vx, shard.vy, shard.spin, look);
    }

    // Blue's long-range shards: colder and heavier than hers, with a comet tail.
    for (const shard of battle.blueShards) {
      const sx = shard.x - this.cam.x;
      if (sx < -24 || sx > W + 24) continue;
      g.save();
      g.translate(Math.round(sx), Math.round(shard.y));
      g.rotate(Math.atan2(shard.vy, shard.vx) + shard.spin);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.3;
      g.fillStyle = '#6fa8ff';
      g.fillRect(-20, -2, 18, 4);
      glow(g, 0, 0, 13, '#9fc8ff', 0.72);
      g.fillStyle = '#dff1ff';
      g.beginPath();
      g.moveTo(6, 0);
      g.lineTo(0, -4);
      g.lineTo(-6, 0);
      g.lineTo(0, 4);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(-2, -1, 4, 2);
      g.restore();
    }

    if (L.foreground) {
      const x = Math.round(this.cam.x);
      g.drawImage(L.foreground, x, 0, Math.min(W, L.width - x), H, 0, 0, Math.min(W, L.width - x), H);
    }
  }

  drawGuardianLaser(g) {
    const battle = this.bossBattle;
    const L = this.level;
    const sx = Math.min(...battle.guardianXs) - this.cam.x + 8;
    const target = battle.bosses.find((boss) => boss.alive && !boss.fleeing
      && (battle.brownEngaged ? boss.kind === 'brown' : boss.kind === 'blue'));
    const endWorld = target ? target.x + 34 : battle.playerX + 220;
    const ex = Math.min(W + 20, endWorld - this.cam.x);
    const beamY = groundAt(L, this.player.x) - 40;
    const width = Math.max(0, ex - sx);
    if (width <= 0) return;
    const pulse = 0.9 + Math.sin(this.time * 26) * 0.08;

    g.save();
    g.globalCompositeOperation = 'lighter';
    // Wide atmospheric bloom, broad white body, then a sharp central core.
    g.globalAlpha = 0.46 * pulse;
    g.fillStyle = '#c9e8ff';
    g.fillRect(sx, beamY - 32, width, 64);
    glow(g, sx + width * 0.55, beamY, Math.min(170, width * 0.7), '#d9f0ff', 0.62);
    g.globalAlpha = 0.78;
    g.fillStyle = '#eaf7ff';
    g.fillRect(sx, beamY - 20, width, 40);
    g.globalAlpha = 0.96;
    g.fillStyle = '#ffffff';
    g.fillRect(sx, beamY - 10, width, 20);
    g.globalAlpha = 0.86;
    g.fillStyle = '#ffffff';
    g.fillRect(sx, beamY - 3, width, 6);
    if (target) {
      const tx = target.x - this.cam.x;
      if (tx > sx) glow(g, tx, beamY, 36, '#ffffff', 0.6);
    }
    // Two bright mouths make it clear that both knights are powering it.
    for (const gx of battle.guardianXs) {
      const x = gx - this.cam.x + 10;
      glow(g, x, beamY, 32, '#ffffff', 0.98);
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(x - 3), Math.round(beamY - 16), 9, 32);
    }
    // A few moving pinpoints give the beam a sense of forward force.
    for (let i = 0; i < 12; i++) {
      const k = (this.time * 2.8 + i / 12) % 1;
      const x = sx + k * width;
      const y = beamY + Math.sin(this.time * 17 + i * 2.1) * 9;
      g.globalAlpha = 0.55 + (i % 3) * 0.12;
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(x), Math.round(y), 2, 2);
    }
    g.restore();
  }

  drawPlayer(g) {
    const p = this.player;
    const sx = Math.round(p.x - this.cam.x);
    const sy = Math.round(p.y);
    const moving = Math.abs(p.vx) > 8;
    let sprite;
    let bob = 0;
    if (moving) {
      const idx = Math.floor(p.anim) % 4;
      sprite = GIRL.walk[idx];
      bob = idx === 1 || idx === 3 ? -1 : 0;
    } else {
      sprite = GIRL.idle[0];
      bob = Math.sin(this.time * 1.3) > 0.4 ? -1 : 0;
    }
    g.save();
    g.translate(sx, sy + bob);
    if (p.facing < 0) g.scale(-1, 1);
    g.drawImage(sprite, -6, -19);
    g.restore();
  }

  drawParticles(g) {
    g.save();
    for (const p of this.particles) {
      const sx = p.x - this.cam.x;
      if (sx < -20 || sx > W + 20) continue;
      const k = p.life / p.max;
      const alpha = p.alpha * (k > 0.75 ? (1 - k) / 0.25 : Math.min(1, k * 6));
      if (p.type === 'spark' || p.type === 'ember' || p.type === 'firefly') {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = alpha * (p.type === 'firefly' ? 0.6 + 0.4 * Math.sin(this.time * 3 + p.phase) : 0.9);
        g.fillStyle = p.color;
        g.fillRect(Math.round(sx), Math.round(p.y), p.size, p.size);
        if (p.type !== 'spark' && !this.lowFx) {
          g.globalAlpha = alpha * 0.22;
          g.fillRect(Math.round(sx) - 1, Math.round(p.y), p.size + 2, 1);
          g.fillRect(Math.round(sx), Math.round(p.y) - 1, 1, p.size + 2);
        }
      } else if (p.type === 'smoke') {
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = alpha * 0.5;
        g.fillStyle = p.color;
        g.fillRect(Math.round(sx), Math.round(p.y), p.size, p.size);
      } else {
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = alpha;
        g.fillStyle = p.color;
        g.fillRect(Math.round(sx), Math.round(p.y), p.size, p.size);
      }
    }
    g.restore();
  }

  drawVillageFires(g) {
    if (!this.level.valleyFires || !this.level.valleyFires.length) return;
    const layer = this.level.layers[1];
    const off = -Math.round(this.cam.x * layer.factor);
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const f of this.level.valleyFires) {
      const sx = f.lx + off;
      if (sx < -40 || sx > W + 40) continue;
      const fl = 0.65 + Math.sin(this.time * 2.6 + f.phase) * 0.22 + Math.sin(this.time * 7.3 + f.phase * 3) * 0.1;
      glow(g, sx, f.ly, f.r * 2.4 * fl, '#ff7a30', 0.16 * fl);
    }
    g.restore();
  }

  drawLighting(g) {
    const cam = this.cam;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const l of this.level.lights) {
      const sx = l.x - cam.x;
      if (sx < -80 || sx > W + 80) continue;
      const fl = 1 - l.flicker * 0.5 + Math.sin(this.time * (2 + l.flicker * 3) + l.x) * 0.5 * l.flicker;
      glow(g, sx, l.y, l.r * (0.85 + fl * 0.25), l.color, l.alpha * (0.75 + fl * 0.35));
    }
    // faint aura around the girl so she always reads
    const p = this.player;
    const tone = {
      forest: '#9fe4dc', desert: '#ffe8c8', mainland: '#ffd2a0', cliffs: '#b7e0bf',
      mountain: '#cfe4ff', village: '#ff9a5a', city: '#9fc8ff', port: '#ffd9a0',
    }[this.level.theme];
    glow(g, p.x - cam.x, p.y - 10, 46, tone, 0.075);
    g.restore();

    // guardians draw darkness around themselves: subtle desaturation pocket
    if (this.lowFx) return;
    g.save();
    g.globalCompositeOperation = 'source-over';
    for (const gd of this.guardians) {
      const sx = gd.x - cam.x;
      if (sx < -60 || sx > W + 60) continue;
      const grad = g.createRadialGradient(sx, gd.y - 26, 2, sx, gd.y - 26, 42);
      grad.addColorStop(0, 'rgba(2,1,4,0.30)');
      grad.addColorStop(1, 'rgba(2,1,4,0)');
      g.fillStyle = grad;
      g.fillRect(sx - 44, gd.y - 72, 88, 88);
    }
    g.restore();
  }

  drawFogFront(g) {
    const theme = this.level.theme;
    if (!this.fogCache || this.fogCache.theme !== theme) {
      const m = MIST[theme] || MIST.forest;
      const c = makeCanvas(W, 54);
      const cg = c.getContext('2d');
      const grad = cg.createLinearGradient(0, 0, 0, 54);
      grad.addColorStop(0, rgba(m.color, 0));
      grad.addColorStop(1, rgba(m.color, m.alpha * 0.9));
      cg.fillStyle = grad;
      cg.fillRect(0, 0, W, 54);
      this.fogCache = { theme, canvas: c };
    }
    g.drawImage(this.fogCache.canvas, 0, H - 54);
  }

  drawPost(g) {
    g.drawImage(this.vignette, 0, 0);
    if (this.lowFx) return;
    const grain = this.grainFull[Math.floor(this.time * 7) % this.grainFull.length];
    g.save();
    g.globalAlpha = 0.03;
    g.drawImage(grain, 0, 0);
    g.restore();
    // a slow breathing darkness at the frame edges
    const pulse = 0.02 + Math.sin(this.time * 0.5) * 0.012;
    g.fillStyle = `rgba(0,0,0,${pulse})`;
    g.fillRect(0, 0, W, H);
  }

  drawUI(g) {
    if (this.mode !== 'play') return;
    // what she carries, and what she has spent
    const x = 10;
    const y = 9;
    g.save();
    g.globalAlpha = 0.78;
    drawText(g, '*', x, y, { color: '#cfc6e4', scale: 1 });
    drawText(g, `${this.found.size}/${TOTAL_MEMORIES}`, x + 8, y, { color: '#a9a2bd', scale: 1 });
    drawText(g, `SOULS ${this.souls}`, x + 42, y, {
      color: this.souls > 0 ? '#ffd9a0' : '#5d566e', scale: 1,
    });
    if (this.devMode) {
      drawText(g, 'DEV', W - 10, y, {
        align: 'right', color: '#c9a6ff', scale: 1, spacing: 1,
      });
    }
    // the first road's gifts: one line per button she still holds
    if (this.rideTokens.ride || this.rideTokens.fly) {
      const keys = [];
      if (this.rideTokens.ride) keys.push('K  SIT');
      if (this.rideTokens.fly) keys.push('F  FLY');
      drawText(g, `GHOSTS: ${keys.join('     ')}`, 10, H - 12, {
        color: '#bff0d8', scale: 1, spacing: 1, shadow: '#000000',
      });
    }
    if (this.pickup) {
      const a = clamp(this.pickup.t / 0.4, 0, 1) * clamp((3.4 - this.pickup.t) / 0.6, 0, 1);
      drawText(g, this.pickup.text, W / 2, H - 26, {
        align: 'center', color: rgba(this.pickup.color, a), scale: 1, spacing: 1, shadow: '#000000',
      });
    }
    // the powers the bosses left her, each in its own colour
    let px = x;
    for (const pw of POWERS) {
      if (!this.powers.has(pw.id)) continue;
      g.fillStyle = pw.color;
      g.fillRect(px, y + 13, 3, 3);
      drawText(g, pw.name, px + 6, y + 11, { color: pw.color, scale: 1 });
      px += textWidth(pw.name, 1, 1) + 17;
    }
    // the peddler's wares she already carries, in their own colours
    let wx = x + 54;
    for (const item of SHOP_ITEMS) {
      if (item.id === 'heal') continue;
      const have = this.upgradeCount(item.id);
      if (have <= 0) continue;
      g.fillStyle = item.color;
      g.fillRect(wx, y + 23, 4, 4);
      if (have > 1) {
        drawText(g, `x${have}`, wx + 5, y + 22, { color: item.color, scale: 1 });
        wx += 17;
      } else {
        wx += 8;
      }
    }
    // her breath: running spends it, standing still gives it back
    const sfrac = clamp(this.stamina / this.staminaMax, 0, 1);
    g.fillStyle = 'rgba(6,8,14,0.7)';
    g.fillRect(x, y + 22, 46, 4);
    g.fillStyle = this.winded ? '#6b6478' : sfrac > 0.3 ? '#8fd0ff' : '#ffb066';
    g.fillRect(x + 1, y + 23, Math.round(44 * sfrac), 2);
    g.restore();

    if (this.mutedNotice > 0) {
      g.save();
      g.globalAlpha = clamp(this.mutedNotice, 0, 1) * 0.8;
      drawText(g, 'SOUND OFF', 10, 21, { color: '#8a8296', scale: 1 });
      g.restore();
    }

    if (this.bossBattle) this.drawBossBattleUI(g);
    if (this.combat) this.drawWildsUI(g);

    if (this.hintT < 9 && this.levelIndex === 0) {
      const a = clamp(this.hintT < 7 ? 1 : 9 - this.hintT, 0, 1) * 0.85;
      g.save();
      g.globalAlpha = a;
      // Phones have no Shift key: the touch build names the button instead.
      const touch = typeof window !== 'undefined' && !!window.__touchButtons;
      drawText(
        g,
        touch ? 'LEFT  RIGHT  WALK   UP  JUMP   DASH  RUN'
          : 'A D WALK   W JUMP   HOLD SHIFT TO RUN',
        W / 2, H - 38,
        { align: 'center', color: '#b8b0c4', scale: 1 },
      );
      drawText(
        g,
        touch ? 'HOLD THE DASH BUTTON TO RUN - IT SPENDS HER BREATH'
          : 'E REMEMBER   RUNNING SPENDS HER BREATH',
        W / 2, H - 27,
        { align: 'center', color: '#8d869f', scale: 1 },
      );
      g.restore();
    }

    if (this.card) this.drawCard(g);
  }

  drawBossBattleUI(g) {
    const battle = this.bossBattle;
    if (!battle) return;
    g.save();
    g.fillStyle = 'rgba(3,4,10,0.68)';
    g.fillRect(48, 4, W - 96, 39);
    const blueBoss = battle.bosses.find((boss) => boss.kind === 'blue');
    const brownBoss = battle.bosses.find((boss) => boss.kind === 'brown');
    const blueAlive = blueBoss && blueBoss.alive;
    const brownAlive = brownBoss && brownBoss.alive;
    const heading = blueAlive
      ? 'THE DUEL'
      : brownAlive ? 'THE HEAVY ONE' : 'THE LAST LIGHT';
    drawText(g, heading, W / 2, 7, {
      align: 'center', color: '#e9edf6', scale: 1, spacing: 2, shadow: '#000000',
    });

    // One opponent at a time: only the one she is actually fighting gets a bar.
    const entries = blueAlive
      ? [{ kind: 'blue', label: 'BLUE  /  DUEL', x: 176, w: 128 }]
      : [{ kind: 'brown', label: 'BROWN  /  HEAVY', x: 176, w: 128 }];
    for (const entry of entries) {
      const boss = battle.bosses.find((item) => item.kind === entry.kind);
      const color = boss ? boss.color : '#ffffff';
      drawText(g, entry.label, entry.x + entry.w / 2, 19, {
        align: 'center', color: boss && boss.alive ? color : '#777582', scale: 1, spacing: 1,
      });
      g.fillStyle = 'rgba(150,150,170,0.24)';
      g.fillRect(entry.x, 31, entry.w, 4);
      if (boss && boss.alive && boss.maxHp > 0) {
        g.fillStyle = color;
        g.fillRect(entry.x, 31, Math.max(0, entry.w * boss.hp / boss.maxHp), 4);
      }
    }

    // her bar
    const hero = battle.hero;
    const heroFrac = clamp(hero.hp / hero.max, 0, 1);
    const heroCol = healthColor(heroFrac);
    drawText(g, 'HER', 12, H - 47, { color: '#cfc6e4', scale: 1 });
    g.fillStyle = 'rgba(4,5,10,0.78)';
    g.fillRect(11, H - 38, 78, 7);
    g.fillStyle = heroCol;
    g.fillRect(12, H - 36, Math.max(0, Math.round(76 * heroFrac)), 3);
    g.fillStyle = 'rgba(232,242,255,0.26)';
    g.fillRect(12, H - 36, 76, 1);
    if (hero.hurt > 0.02) {
      g.fillStyle = `rgba(255,255,255,${0.5 * hero.hurt})`;
      g.fillRect(12, H - 36, 76, 3);
    }
    if (battle.escapeBannerT > 0) {
      const a = Math.min(1, battle.escapeBannerT * 1.5);
      drawText(g, 'RED + YELLOW FLED', W / 2, 54, {
        align: 'center', color: `rgba(225,220,235,${a})`, scale: 1, spacing: 1, shadow: '#000000',
      });
    }
    if (battle.finish) {
      const f = battle.finish;
      const line = f.gone
        ? 'HE IS GONE. NOTHING LEFT OF HIM BUT THE LIGHT.'
        : f.fired
          ? 'BOTH OF THEM, AT ONCE, INTO THE SAME POINT.'
          : 'ONE OF THEM EITHER SIDE. THEY LOOK AT HIM.';
      drawText(g, line, W / 2, H - 18, {
        align: 'center', color: f.fired ? '#ffffff' : '#c8d4e6', scale: 1, spacing: 1, shadow: '#000000',
      });
    } else {
      const laserText = battle.laserActive
        ? 'GUARDIANS: HEAVY BEAM'
        : 'HOLD C  KNIGHTS\' BEAM';
      const casting = blueAlive && blueBoss.shardT > 0;
      const marked = blueAlive && blueBoss.windupT > 0;
      const bracing = brownAlive && brownBoss.slamT > 0;
      const hint = casting
        ? 'BLUE SHARDS - JUMP OR MOVE'
        : marked ? 'JUMP OR STEP OUT OF THE MARK'
          : bracing ? 'JUMP OR CLEAR THE MACE'
            : 'W JUMP   SHIFT DASH   X SHARDS   C BEAM';
      drawText(g, hint, W / 2, H - 25, {
        align: 'center',
        color: (casting || marked) ? '#b9d7ff' : bracing ? '#f0c396' : '#f2f0f7',
        scale: 1, spacing: 1, shadow: '#000000',
      });
      drawText(g, laserText, W / 2, H - 13, {
        align: 'center', color: battle.laserActive ? '#ffffff' : '#b8c7da', scale: 1, spacing: 1, shadow: '#000000',
      });
    }
    g.restore();
  }

  drawCard(g) {
    const c = this.card;
    const t = c.t;
    let a = 0;
    if (t < 0.8) a = t / 0.8;
    else if (t > c.dur - 1.4) a = Math.max(0, (c.dur - t) / 1.4);
    g.save();
    g.globalAlpha = a;
    const y = 74;
    drawText(g, c.numeral, W / 2, y - 26, { align: 'center', color: '#8f86a6', scale: 1, spacing: 2 });
    drawText(g, c.title, W / 2, y, { align: 'center', color: '#e6e0f0', scale: 2, spacing: 2, shadow: '#000000' });
    g.fillStyle = 'rgba(190,180,210,0.35)';
    g.fillRect(W / 2 - 54, y + 20, 108, 1);
    drawText(g, 'THE LAST JOURNEY', W / 2, y + 28, { align: 'center', color: '#6f6884', scale: 1, spacing: 2 });
    g.restore();
  }

  // ------------------------------------------------- the stone garden, drawn
  // A plane of earth seen from above. Everything that stands on it is sorted
  // by the ground it stands on, so the near bushes hide the far ones and the
  // girl can walk behind a stone. That ordering, and the shadow under each
  // thing, is the whole of the false depth: the sprites are the same flat
  // ones as the roads.
  drawTopdown(g) {
    const td = this.topdown;
    const cx = Math.round(this.cam.x);
    const cy = Math.round(this.cam.y);
    g.fillStyle = '#2e2013';
    g.fillRect(0, 0, W, H);
    g.drawImage(td.canvas, cx, cy, W, H, 0, 0, W, H);

    const seen = (x, y, pad) => x > cx - pad && x < cx + W + pad && y > cy - pad && y < cy + H + pad;
    const items = [];
    for (const b of td.bushes) {
      if (seen(b.x, b.y, 26)) items.push({ y: b.y, draw: () => this.drawGardenBush(g, b, cx, cy) });
    }
    for (const s of td.stones) {
      if (seen(s.x, s.y, 24)) items.push({ y: s.y, draw: () => this.drawGardenStone(g, s, cx, cy) });
    }
    const gf = this.gardenFight;
    if (gf && gf.started) {
      for (const b of gf.bosses) {
        if (b.alive) items.push({ y: b.y, draw: () => this.drawGardenBoss(g, b, cx, cy) });
      }
    }
    items.push({ y: td.gate.y + td.gate.h, draw: () => this.drawGardenGate(g, td, cx, cy) });
    for (const k of this.gardenKeepers) {
      items.push({ y: k.y, draw: () => this.drawGardenKeeper(g, k, cx, cy) });
    }
    items.push({ y: this.player.y, draw: () => this.drawGardenGirl(g, cx, cy) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
    if (gf && gf.started) {
      this.drawGardenShots(g, cx, cy);
      this.drawGardenFightUI(g);
    }

    if (this.card) {
      drawText(g, 'WASD OR ARROWS WALK   X SHARDS   SHIFT RUN', W / 2, H - 14, {
        align: 'center', color: 'rgba(238,226,200,0.62)', scale: 1, shadow: '#000000',
      });
    }
  }

  drawGardenBoss(g, b, cx, cy) {
    const x = Math.round(b.x - cx);
    const y = Math.round(b.y - cy);
    const red = b.kind === 'red';
    const color = red ? '#ff5a6a' : '#ffd166';
    g.save();
    g.translate(x, y + 1);
    g.scale(1, 0.4);
    disc(g, 0, 0, 15, 'rgba(18,10,6,0.45)');
    g.restore();
    if (b.windup > 0) {
      if (red) {
        // the ball of fire gathering over red, growing until it is thrown
        const grow = 1 - clamp(b.windup / 0.85, 0, 1);
        const r = 5 + grow * 11;
        g.save();
        g.globalCompositeOperation = 'lighter';
        glow(g, x, y - 34, r + 12, '#ff7a3a', 0.5);
        glow(g, x, y - 34, r * 0.7, '#fff0c0', 0.7);
        g.restore();
        disc(g, x, y - 34, r * 0.6, 'rgba(255,110,40,0.9)');
        disc(g, x - r * 0.15, y - 36, r * 0.26, '#fff4d0');
      } else {
        // the mark they are about to put on the ground
        const pulse = 0.4 + Math.sin(this.time * 18) * 0.18;
        g.save();
        g.translate(x, y + 1);
        g.scale(1, 0.42);
        g.strokeStyle = rgba(color, 0.4 + pulse * 0.4);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(0, 0, 30, 0, TAU);
        g.stroke();
        g.restore();
      }
    }
    g.save();
    g.globalAlpha = b.flash > 0 ? 0.86 : 1;
    drawTeen(g, x, y, this.time, {
      color,
      style: red ? 'girl' : 'coat',
      scale: red ? 1.12 : 1.2,
      flare: (red ? 0.95 : 1.05) + (1 - b.hp / b.maxHp) * 0.5,
      facing: red ? 1 : -1,
    });
    if (b.flash > 0) {
      g.globalCompositeOperation = 'lighter';
      glow(g, x, y - 26, 22, '#ffffff', 0.4 * b.flash);
    }
    g.restore();
  }

  drawGardenShots(g, cx, cy) {
    const gf = this.gardenFight;
    if (!gf) return;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const s of gf.shots) {
      const x = s.x - cx;
      const y = s.y - cy;
      glow(g, x, y, 10, '#ffd166', 0.45);
      g.fillStyle = '#fff2c0';
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
    }
    for (const s of gf.shards) {
      // Her X, and the three of them in it: the white halo is the ghosts'.
      const x = s.x - cx;
      const y = s.y - cy;
      glow(g, x, y, 13, '#ffffff', 0.5);
      glow(g, x, y, 6, '#dfe9ff', 0.85);
      g.fillStyle = '#ffffff';
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillRect(Math.round(x) - 4, Math.round(y), 9, 1);
    }
    if (gf.brownShot) {
      // the brown keeper's strike, from behind her shoulder onto yellow
      const s = gf.brownShot;
      const a = clamp(s.t / 0.2, 0, 1);
      g.strokeStyle = rgba('#f0be82', 0.8 * a);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(s.x0 - cx, s.y0 - cy);
      g.lineTo(s.x1 - cx, s.y1 - cy);
      g.stroke();
      g.strokeStyle = rgba('#ffffff', 0.8 * a);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(s.x0 - cx, s.y0 - cy);
      g.lineTo(s.x1 - cx, s.y1 - cy);
      g.stroke();
    }
    for (const f of gf.fireballs) {
      // the big fire: too large to step past, and it follows her
      const x = f.x - cx;
      const y = f.y - cy;
      const lick = Math.sin(this.time * 24 + f.life * 9) * 2;
      glow(g, x, y, 30, '#ff6a2a', 0.5);
      glow(g, x, y, 14, '#ffd9a0', 0.6);
      disc(g, x, y, 10 + lick * 0.3, '#ff7a2a');
      disc(g, x - 2, y - 2, 6, '#fff0c0');
      disc(g, x + 3, y + 2, 3, '#ff4a10');
    }
    g.restore();
  }

  // Two bars, because two of them are on the ground at once.
  drawGardenFightUI(g) {
    const gf = this.gardenFight;
    if (!gf || !gf.hero) return;
    g.save();
    g.fillStyle = 'rgba(18,10,6,0.55)';
    g.fillRect(W / 2 - 128, 4, 256, 27);
    for (let i = 0; i < 2; i++) {
      const b = gf.bosses[i];
      const x = W / 2 - 120 + i * 128;
      const color = b.kind === 'red' ? '#ff5a6a' : '#ffd166';
      drawText(g, b.kind === 'red' ? 'RED' : 'YELLOW', x, 8, {
        color: b.alive ? color : '#6b6478', scale: 1, spacing: 1,
      });
      g.fillStyle = 'rgba(120,100,90,0.3)';
      g.fillRect(x + 38, 8, 76, 4);
      if (b.alive) {
        g.fillStyle = color;
        g.fillRect(x + 38, 8, Math.max(0, 76 * b.hp / b.maxHp), 4);
      }
      g.fillStyle = 'rgba(255,240,210,0.18)';
      g.fillRect(x + 38, 8, 76, 1);
    }
    const frac = clamp(gf.hero.hp / gf.hero.max, 0, 1);
    drawText(g, 'HER', W / 2 - 120, 15, { color: '#e8dcc8', scale: 1 });
    g.fillStyle = 'rgba(6,4,2,0.7)';
    g.fillRect(W / 2 - 92, 15, 88, 5);
    g.fillStyle = healthColor(frac);
    g.fillRect(W / 2 - 91, 16, Math.max(0, Math.round(86 * frac)), 3);
    if (gf.hero.hurt > 0.02) {
      g.fillStyle = `rgba(255,255,255,${0.5 * gf.hero.hurt})`;
      g.fillRect(W / 2 - 91, 16, 86, 3);
    }
    if (gf.hurt > 0.01) {
      g.fillStyle = `rgba(255,48,32,${gf.hurt * 0.16})`;
      g.fillRect(0, 0, W, H);
    }
    if (gf.down > 0) {
      drawText(g, 'SHE FALLS', W / 2, H / 2 - 18, {
        align: 'center', color: '#f08080', scale: 2, spacing: 2, shadow: '#000000',
      });
      drawText(g, 'THE GARDEN BEGINS AGAIN', W / 2, H / 2 + 6, {
        align: 'center', color: '#d0b0b0', scale: 1, spacing: 1, shadow: '#000000',
      });
    } else if (gf.banner > 0) {
      const a = Math.min(1, gf.banner * 1.2);
      drawText(g, gf.cleared ? 'THE LAST GATE IS OPEN' : 'RED AND YELLOW, BOTH AT ONCE', W / 2, 44, {
        align: 'center', color: rgba(gf.cleared ? '#a8f0c0' : '#ffd9a0', a),
        scale: 1, spacing: 2, shadow: '#000000',
      });
      if (!gf.cleared) {
        drawText(g, 'X SHARDS - GIRL AND GHOSTS TOGETHER', W / 2, 56, {
          align: 'center', color: rgba('#e8dcc8', a * 0.8), scale: 1, spacing: 1, shadow: '#000000',
        });
      }
    }
    g.restore();
  }

  drawGardenBush(g, b, cx, cy) {
    const x = b.x - cx;
    const y = b.y - cy;
    g.save();
    g.translate(x, y + 2);
    g.scale(1, 0.42);
    disc(g, 0, 0, b.r + 3, 'rgba(20,12,6,0.3)');
    g.restore();
    const base = b.red ? '#8a2f2a' : b.tone > 0.5 ? '#2f6b32' : '#28592c';
    const lit = b.red ? '#b5453a' : '#3f8a3f';
    const shade = b.red ? '#5e1f1e' : '#1c3f22';
    disc(g, x, y - b.r * 0.45, b.r, base);
    disc(g, x - b.r * 0.42, y - b.r * 0.9, b.r * 0.68, lit);
    disc(g, x + b.r * 0.45, y - b.r * 0.62, b.r * 0.55, shade);
    if (b.red) {
      g.fillStyle = '#e8c46a';
      g.fillRect(Math.round(x - 2), Math.round(y - b.r * 0.95), 1, 1);
      g.fillRect(Math.round(x + 3), Math.round(y - b.r * 0.6), 1, 1);
      g.fillRect(Math.round(x + 1), Math.round(y - b.r * 1.25), 1, 1);
    } else {
      g.fillStyle = 'rgba(170,226,148,0.55)';
      g.fillRect(Math.round(x - 3), Math.round(y - b.r), 1, 1);
      g.fillRect(Math.round(x + 2), Math.round(y - b.r * 0.65), 1, 1);
    }
  }

  drawGardenStone(g, s, cx, cy) {
    const x = s.x - cx;
    const y = s.y - cy;
    g.save();
    g.translate(x, y + 1);
    g.scale(1, 0.4);
    disc(g, 0, 0, s.r + 3, 'rgba(16,9,4,0.36)');
    g.restore();
    disc(g, x, y - s.r * 0.38, s.r, '#3a2a1b');
    disc(g, x - s.r * 0.22, y - s.r * 0.66, s.r * 0.74, '#4a3524');
    disc(g, x - s.r * 0.4, y - s.r * 0.92, s.r * 0.36, '#6a4d31');
    g.fillStyle = 'rgba(20,12,6,0.55)';
    g.fillRect(Math.round(x + s.r * 0.1), Math.round(y - s.r * 0.3), Math.max(1, Math.round(s.r * 0.42)), 1);
  }

  drawGardenGate(g, td, cx, cy) {
    const gx = td.gate.x - cx;
    const gy = td.gate.y + td.gate.h - cy;
    const w = td.gate.w;
    const h = td.gate.h;
    g.save();
    g.translate(gx + w / 2, gy + 3);
    g.scale(1, 0.36);
    disc(g, 0, 0, w * 0.62, 'rgba(16,9,4,0.42)');
    g.restore();
    // two piers of dark stone
    for (const side of [0, 1]) {
      const px0 = gx + (side ? w - 14 : 0);
      g.fillStyle = '#4a3524';
      g.fillRect(px0, gy - h, 14, h + 2);
      g.fillStyle = '#5f452d';
      g.fillRect(px0 + 2, gy - h, 6, h + 2);
      g.fillStyle = '#332418';
      g.fillRect(px0 + 10, gy - h, 4, h + 2);
    }
    // the lintel across the top
    g.fillStyle = '#3a2a1b';
    g.fillRect(gx - 4, gy - h - 13, w + 8, 15);
    g.fillStyle = '#5f452d';
    g.fillRect(gx - 2, gy - h - 11, w + 4, 6);
    const gf = this.gardenFight;
    if (gf && gf.started && !gf.cleared) {
      // barred: the gate is shut while red and yellow still stand
      g.fillStyle = '#241708';
      for (let i = 1; i <= 4; i++) {
        g.fillRect(gx + (w * i) / 5 - 2, gy - h + 4, 4, h - 4);
      }
      g.fillStyle = '#5f452d';
      g.fillRect(gx + 15, gy - h * 0.5, w - 30, 4);
    }
    // the seam of light in the doorway, breathing
    const pulse = 0.6 + Math.sin(this.time * 2.2) * 0.2 + (gf && gf.cleared ? 0.4 : 0);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = rgba('#ffd9a0', 0.14 + pulse * 0.12);
    g.fillRect(gx + 15, gy - h + 3, w - 30, h - 3);
    glow(g, gx + w / 2, gy - h * 0.45, 42, '#ffca7a', 0.2 + pulse * 0.1);
    g.restore();
    drawText(g, 'THE LAST GATE', gx + w / 2, gy - h - 25, {
      align: 'center', color: 'rgba(240,220,180,0.72)', scale: 1, shadow: '#000000',
    });
  }

  drawGardenGirl(g, cx, cy) {
    const p = this.player;
    const x = Math.round(p.x - cx);
    const y = Math.round(p.y - cy);
    const moving = Math.hypot(p.vx, p.vy) > 8;
    const sprite = moving ? GIRL.walk[Math.floor(p.anim) % 4] : GIRL.idle[0];
    const bob = moving
      ? (Math.floor(p.anim) % 2 ? -1 : 0)
      : (Math.sin(this.time * 1.3) > 0.4 ? -1 : 0);
    g.save();
    g.translate(x, y + 1);
    g.scale(1, 0.4);
    disc(g, 0, 0, 7, 'rgba(20,12,6,0.42)');
    g.restore();
    g.save();
    g.translate(x, y + bob);
    if (p.facing < 0) g.scale(-1, 1);
    g.drawImage(sprite, -6, -19);
    g.restore();

    // the keepers' ward: a pale dome held over her, bright when it takes fire
    const gf = this.gardenFight;
    if (gf && gf.started && !gf.cleared) {
      const hit = clamp(gf.ward, 0, 1);
      g.save();
      g.globalAlpha = 0.45 + hit * 0.55;
      g.strokeStyle = hit > 0 ? '#ffffff' : 'rgba(198,220,255,0.4)';
      g.lineWidth = hit > 0 ? 2 : 1;
      g.beginPath();
      g.ellipse(x, y - 10, 15 + hit * 8, 17 + hit * 5, 0, 0, TAU);
      g.stroke();
      if (hit > 0) {
        g.globalCompositeOperation = 'lighter';
        glow(g, x, y - 12, 26, '#dfeaff', 0.45 * hit);
      }
      g.restore();
    }
  }

  drawGardenKeeper(g, k, cx, cy) {
    const x = Math.round(k.x - cx);
    const y = Math.round(k.y - cy);
    g.save();
    g.translate(x, y + 1);
    g.scale(1, 0.38);
    disc(g, 0, 0, k.form === 'brown' ? 12 : 10, 'rgba(18,10,6,0.4)');
    g.restore();
    if (k.form === 'brown') {
      drawTeen(g, x, y, this.time, {
        color: '#b07a4a', style: 'big', scale: 0.86, flare: 0.42, facing: k.facing,
      });
    } else {
      drawGuardian(g, x, y, this.time, k.phase, {
        scale: 0.74, alpha: 0.95, eye: '#c6d6ea', lean: 0, eyeGlow: 0.24,
      });
    }
  }

  drawOverlays(g) {
    // the colour of the memory she just took, breathing over the frame
    if (this.memorySurge) {
      const s = clamp(this.memorySurge.t, 0, 1.6);
      const a = (1 - s / 1.6) * 0.12;
      g.fillStyle = rgba(this.memorySurge.color, a);
      g.fillRect(0, 0, W, H);
    }
    for (const pop of this.soulPops) {
      const a = clamp(1 - pop.t / 1.1, 0, 1);
      drawText(g, `+${pop.amount}`, pop.x - this.cam.x, pop.y - pop.t * 26, {
        align: 'center', color: rgba('#ffd9a0', a), scale: 1, shadow: '#000000',
      });
    }
    if (this.combat && this.combat.hurt > 0) {
      g.fillStyle = `rgba(255,48,32,${this.combat.hurt * 0.16})`;
      g.fillRect(0, 0, W, H);
    }
    if (this.fade > 0.001) {
      g.fillStyle = `rgba(0,0,0,${clamp(this.fade, 0, 1)})`;
      g.fillRect(0, 0, W, H);
    }
    if (this.mode === 'menu' || this.mode === 'title') {
      this.drawTitle(g);
      this.drawMenu(g);
    }
    if (this.note) this.drawNote(g);
    if (this.shop && this.shop.open) drawShopOverlay(g, this);
    if (this.paused) this.drawPause(g);
  }

  drawTitle(g) {
    const t = this.titleT;
    const a = clamp(t / 1.6, 0, 1);
    g.save();
    // darken the scene a little so text reads
    g.fillStyle = `rgba(2,3,8,${0.34 * a})`;
    g.fillRect(0, 0, W, H);

    // composed key art: the girl and her two guardians
    const cx = W / 2 + 2;
    const baseY = H - 44;
    g.save();
    g.globalAlpha = clamp((t - 0.3) / 1.8, 0, 1);
    g.globalCompositeOperation = 'lighter';
    glow(g, cx, baseY - 30, 74, '#93b6d6', 0.10);
    glow(g, cx - 52, baseY - 46, 40, '#6f7fa8', 0.06);
    glow(g, cx + 54, baseY - 46, 40, '#6f7fa8', 0.06);
    g.restore();

    g.save();
    g.globalAlpha = clamp((t - 0.5) / 1.8, 0, 1);
    drawGuardian(g, cx - 52, baseY, this.time, 1.3, { scale: 1.3, alpha: 0.96, eye: '#e4eefc' });
    drawGuardian(g, cx + 54, baseY, this.time, 3.6, { scale: 1.3, alpha: 0.96, eye: '#e4eefc' });
    g.restore();

    g.save();
    g.globalAlpha = clamp((t - 0.7) / 1.8, 0, 1);
    const bob = Math.sin(this.time * 1.3) > 0.4 ? -1 : 0;
    g.drawImage(GIRL.idle[0], Math.round(cx) - 12, baseY - 38 + bob, 24, 38);
    g.restore();

    g.globalAlpha = a;
    drawText(g, 'THE LAST', W / 2, 26, { align: 'center', color: '#efe9f6', scale: 3, spacing: 3, shadow: '#000000' });
    drawText(g, 'JOURNEY', W / 2, 52, { align: 'center', color: '#efe9f6', scale: 3, spacing: 6, shadow: '#000000' });
    g.fillStyle = 'rgba(210,200,230,0.28)';
    g.fillRect(W / 2 - 70, 78, 140, 1);
    drawText(g, 'SHE DOES NOT SPEAK. THE SHADOWS DO NOT EITHER.', W / 2, 86, {
      align: 'center', color: '#918aa4', scale: 1, spacing: 1,
    });

    g.globalAlpha = a * 0.72;
    drawText(g, 'A / D  OR  ARROWS  WALK      W  JUMP      E  REMEMBER', W / 2, H - 22, {
      align: 'center', color: '#7d768f', scale: 1, spacing: 1,
    });
    drawText(g, 'M  SOUND      ESC  PAUSE', W / 2, H - 11, { align: 'center', color: '#5f5a70', scale: 1, spacing: 1 });
    g.restore();
  }

  drawNote(g) {
    const n = this.note;
    const a = clamp(n.t / 0.35, 0, 1);
    const boxY = 168;
    const boxH = 84;
    g.save();
    g.globalAlpha = a;
    g.fillStyle = 'rgba(6,5,10,0.86)';
    g.fillRect(24, boxY, W - 48, boxH);
    g.fillStyle = rgba(n.color, 0.5);
    g.fillRect(24, boxY, W - 48, 1);
    g.fillRect(24, boxY + boxH - 1, W - 48, 1);
    g.fillStyle = rgba(n.color, 0.9);
    g.fillRect(30, boxY + 10, 3, 3);

    drawText(g, n.title, 40, boxY + 10, { color: n.color, scale: 1, spacing: 2 });
    const lines = wrapText(n.text, W - 100, 1, 1);
    const shown = Math.floor(n.typed);
    let used = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const part = line.slice(0, Math.max(0, shown - used));
      used += line.length + 1;
      if (!part) break;
      drawText(g, part, 40, boxY + 28 + i * 12, { color: '#dcd6e6', scale: 1, spacing: 1 });
    }
    const done = n.typed >= n.text.length;
    if (done) {
      const blink = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 2.4));
      g.globalAlpha = a * blink * 0.8;
      drawText(g, 'E  CONTINUE', W - 40, boxY + boxH - 16, { align: 'right', color: n.color, scale: 1, spacing: 1 });
    }
    g.restore();
  }

  drawPause(g) {
    const rows = this.pauseRows();
    const px = 132;
    const py = 44;
    const pw = W - 264;
    const ph = 190;
    const top = py + 52;
    const rowH = 22;

    g.save();
    g.fillStyle = 'rgba(3,3,7,0.78)';
    g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(20,15,28,0.96)';
    g.fillRect(px, py, pw, ph);
    g.fillStyle = 'rgba(190,170,220,0.32)';
    g.fillRect(px, py, pw, 1);
    g.fillRect(px, py + ph - 1, pw, 1);
    g.fillRect(px, py, 1, ph);
    g.fillRect(px + pw - 1, py, 1, ph);

    drawText(g, 'PAUSED', W / 2, py + 9, {
      align: 'center', color: '#efe6f4', scale: 2, spacing: 3, shadow: '#000000',
    });
    // Where she is, so it is plain what RESTART THIS ROAD will restart.
    drawText(g, this.level ? this.level.name : 'THE ROAD WAITS', W / 2, py + 29, {
      align: 'center', color: '#9089a2', scale: 1, spacing: 1,
    });

    for (let i = 0; i < rows.length; i++) {
      const y = top + i * rowH;
      const sel = i === this.pauseIndex;

      if (sel) {
        g.fillStyle = 'rgba(150,120,190,0.22)';
        g.fillRect(px + 8, y - 6, pw - 16, rowH - 4);
        // the pixel font has no arrow: draw the marker
        g.fillStyle = '#ffd9a0';
        g.beginPath();
        g.moveTo(px + 15, y - 1);
        g.lineTo(px + 15, y + 4);
        g.lineTo(px + 20, y + 1.5);
        g.closePath();
        g.fill();
      }

      drawText(g, rows[i].label, px + 26, y, {
        color: sel ? '#ffffff' : '#b9b2c8', scale: 1, spacing: 1,
      });
      if (rows[i].value) {
        drawText(g, rows[i].value, px + pw - 14, y, {
          align: 'right',
          color: rows[i].value === 'OFF' ? '#8a8296' : '#ffd9a0',
          scale: 1,
        });
      }
    }

    // Phones have no Escape: the overlay's arrows and E drive the same rows.
    const touch = typeof window !== 'undefined' && !!window.__touchButtons;
    const hint = this.menuNoticeT > 0 && this.menuNotice
      ? this.menuNotice
      : touch ? 'ARROWS CHOOSE     E  CHOOSE' : 'W S CHOOSE     E  CHOOSE     ESC  BACK';
    drawText(
      g,
      hint,
      W / 2, py + ph - 10,
      {
        align: 'center',
        color: this.menuNoticeT > 0 ? '#ffd9a0' : '#8d869f',
        scale: 1,
        spacing: 1,
      },
    );
    g.restore();
  }

  // ------------------------------------------------------------ the menu
  drawMenuWindow(g, px, py, pw, ph) {
    g.fillStyle = 'rgba(3,3,7,0.62)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(18,13,26,0.96)';
    g.fillRect(px, py, pw, ph);
    g.fillStyle = 'rgba(190,170,220,0.32)';
    g.fillRect(px, py, pw, 1);
    g.fillRect(px, py + ph - 1, pw, 1);
    g.fillRect(px, py, 1, ph);
    g.fillRect(px + pw - 1, py, 1, ph);
  }

  drawMenuRow(g, px, pw, y, rowH, label, value, sel) {
    if (sel) {
      g.fillStyle = 'rgba(150,120,190,0.22)';
      g.fillRect(px + 8, y - 6, pw - 16, rowH - 4);
      g.fillStyle = '#ffd9a0';
      g.beginPath();
      g.moveTo(px + 15, y - 1);
      g.lineTo(px + 15, y + 4);
      g.lineTo(px + 20, y + 1.5);
      g.closePath();
      g.fill();
    }
    drawText(g, label, px + 26, y, {
      color: sel ? '#ffffff' : '#b9b2c8', scale: 1, spacing: 1,
    });
    if (value) {
      drawText(g, value, px + pw - 14, y, {
        align: 'right',
        color: value === 'OFF' || value === 'EMPTY' ? '#8a8296' : '#ffd9a0',
        scale: 1,
      });
    }
  }

  drawMenu(g) {
    const a = clamp(this.titleT / 0.9, 0, 1);
    g.save();
    g.globalAlpha = a;

    if (this.menuPage === 'password') {
      this.drawPassword(g);
      g.restore();
      return;
    }
    if (this.menuPage === 'stages') {
      this.drawStageSelect(g);
      g.restore();
      return;
    }

    const rows = this.menuRows();
    // OPTIONS carries more rows than the title, so its window is taller.
    const options = this.menuPage === 'options';
    const px = 134;
    const pw = W - 268;
    const py = options ? 90 : 104;
    const ph = options ? 152 : 128;
    this.drawMenuWindow(g, px, py, pw, ph);
    drawText(g, this.menuPage === 'options' ? 'OPTIONS' : 'THE ROAD WAITS', W / 2, py + 10, {
      align: 'center', color: '#efe6f4', scale: 1, spacing: 3, shadow: '#000000',
    });
    if (this.devMode) {
      drawText(g, 'DEVELOPER MODE', W / 2, py + 22, {
        align: 'center', color: '#c9a6ff', scale: 1, spacing: 1,
      });
    }
    const top = py + (options ? 36 : 36);
    const rowH = options ? 19 : 20;
    for (let i = 0; i < rows.length; i++) {
      this.drawMenuRow(g, px, pw, top + i * rowH, rowH, rows[i].label, rows[i].value, i === this.menuIndex);
    }
    const hint = this.menuNoticeT > 0 && this.menuNotice
      ? this.menuNotice
      : 'ARROWS  CHOOSE     E  CHOOSE';
    drawText(g, hint, W / 2, py + ph - 10, {
      align: 'center',
      color: this.menuNoticeT > 0 ? '#ffd9a0' : '#8d869f',
      scale: 1,
      spacing: 1,
    });
    g.restore();
  }

  drawPassword(g) {
    const px = 140;
    const pw = W - 280;
    const py = 88;
    const ph = 154;
    this.drawMenuWindow(g, px, py, pw, ph);
    drawText(g, 'DEVELOPER MODE', W / 2, py + 10, {
      align: 'center', color: '#efe6f4', scale: 1, spacing: 2,
    });
    drawText(g, 'ENTER THE CODE', W / 2, py + 24, {
      align: 'center', color: '#c9a6ff', scale: 1, spacing: 2,
    });

    const size = 30;
    const gap = 12;
    const bx = W / 2 - (size * 3 + gap * 2) / 2;
    for (let i = 0; i < 3; i++) {
      const x = bx + i * (size + gap);
      const y = py + 40;
      const sel = i === this.devSlot;
      g.fillStyle = 'rgba(8,6,14,0.9)';
      g.fillRect(x, y, size, 36);
      g.fillStyle = sel ? 'rgba(255,217,160,0.85)' : 'rgba(190,170,220,0.3)';
      g.fillRect(x, y, size, 1);
      g.fillRect(x, y + 35, size, 1);
      g.fillRect(x, y, 1, 36);
      g.fillRect(x + size - 1, y, 1, 36);
      const digit = this.devDigits[i];
      if (digit) {
        drawText(g, digit, x + size / 2, y + 11, {
          align: 'center', color: '#ffe7b8', scale: 2, spacing: 0,
        });
      }
    }

    if (this.devShake > 0) {
      g.fillStyle = rgba('#ff6a5a', 0.14 * this.devShake);
      g.fillRect(0, 0, W, H);
    }
    drawText(g, this.devWrong ? 'THAT IS NOT THE CODE' : 'TYPE THE THREE DIGITS', W / 2, py + 92, {
      align: 'center', color: this.devWrong ? '#ff8a7a' : '#8d869f', scale: 1, spacing: 1,
    });
    drawText(g, 'ARROWS  SET     E  ENTER     ESC  BACK', W / 2, py + ph - 10, {
      align: 'center', color: '#8d869f', scale: 1, spacing: 1,
    });
  }

  drawStageSelect(g) {
    const px = 20;
    const py = 20;
    const pw = W - 40;
    const ph = H - 40;
    this.drawMenuWindow(g, px, py, pw, ph);
    drawText(g, 'DEVELOPER MODE', W / 2, py + 8, {
      align: 'center', color: '#c9a6ff', scale: 1, spacing: 2,
    });
    drawText(g, 'EVERY ROAD, OPEN FROM THE START', W / 2, py + 21, {
      align: 'center', color: '#8d869f', scale: 1, spacing: 1,
    });

    const list = this.devStages();
    const cols = 3;
    const gap = 8;
    const pad = 12;
    const cw = Math.floor((pw - pad * 2 - gap * (cols - 1)) / cols);
    const ch = 40;
    const top = py + 36;
    for (let i = 0; i < list.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = px + pad + col * (cw + gap);
      const y = top + row * (ch + 6);
      const sel = i === this.menuIndex;
      g.fillStyle = sel ? 'rgba(150,120,190,0.26)' : 'rgba(10,8,16,0.55)';
      g.fillRect(x, y, cw, ch);
      g.fillStyle = sel ? 'rgba(255,217,160,0.85)' : 'rgba(190,170,220,0.22)';
      g.fillRect(x, y, cw, 1);
      g.fillRect(x, y + ch - 1, cw, 1);
      g.fillRect(x, y, 1, ch);
      g.fillRect(x + cw - 1, y, 1, ch);
      drawText(g, list[i].numeral, x + 6, y + 6, {
        color: sel ? '#ffd9a0' : '#7d768f', scale: 1, spacing: 1,
      });
      drawText(g, list[i].name, x + 6, y + 21, {
        color: sel ? '#ffffff' : '#b9b2c8', scale: 1, spacing: 1,
      });
      if (sel) {
        g.fillStyle = '#ffd9a0';
        g.beginPath();
        g.moveTo(x + cw - 12, y + 7);
        g.lineTo(x + cw - 12, y + 14);
        g.lineTo(x + cw - 7, y + 10.5);
        g.closePath();
        g.fill();
      }
    }

    // the way out of the room
    const backSel = this.menuIndex === list.length;
    const bxx = px + pad;
    const bww = pw - pad * 2;
    const by = py + ph - 44;
    g.fillStyle = backSel ? 'rgba(150,120,190,0.26)' : 'rgba(10,8,16,0.55)';
    g.fillRect(bxx, by, bww, 24);
    g.fillStyle = backSel ? 'rgba(255,217,160,0.85)' : 'rgba(190,170,220,0.22)';
    g.fillRect(bxx, by, bww, 1);
    g.fillRect(bxx, by + 23, bww, 1);
    drawText(g, 'BACK', bxx + 12, by + 9, {
      color: backSel ? '#ffffff' : '#b9b2c8', scale: 1, spacing: 1,
    });
    drawText(g, 'SHE KEEPS ENDLESS SOULS HERE', W / 2, py + ph - 12, {
      align: 'center', color: '#6f687f', scale: 1, spacing: 1,
    });
  }

  drawClosed(g) {
    g.fillStyle = '#030207';
    g.fillRect(0, 0, W, H);
    drawText(g, 'THE ROAD ENDS HERE', W / 2, H / 2 - 12, {
      align: 'center', color: '#efe6f4', scale: 2, spacing: 3, shadow: '#000000',
    });
    drawText(g, 'CLOSE THIS WINDOW TO LEAVE', W / 2, H / 2 + 12, {
      align: 'center', color: '#948ca6', scale: 1, spacing: 2,
    });
    drawText(g, 'OR PRESS ESC TO WALK AGAIN', W / 2, H / 2 + 26, {
      align: 'center', color: '#5f5872', scale: 1, spacing: 1,
    });
  }

  drawEnding(g) {
    g.fillStyle = '#040308';
    g.fillRect(0, 0, W, H);
    const t = this.ending.t;
    // faint ember horizon
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, W / 2, H + 30, 190, '#7a2a12', 0.35);
    glow(g, W * 0.3, H + 50, 120, '#4a1c10', 0.3);
    g.restore();
    g.drawImage(this.vignette, 0, 0);

    const a = clamp(t / 1.4, 0, 1);
    g.save();
    g.globalAlpha = a;
    drawText(g, 'THE LAST JOURNEY', W / 2, 26, { align: 'center', color: '#5f5872', scale: 1, spacing: 3 });
    drawText(g, this.ending.name, W / 2, 46, { align: 'center', color: '#efe6ea', scale: 2, spacing: 3, shadow: '#000000' });
    g.fillStyle = 'rgba(200,180,190,0.28)';
    g.fillRect(W / 2 - 64, 70, 128, 1);

    if (this.ending.continued) {
      drawText(g, 'TO BE CONTINUED', W / 2, 80, {
        align: 'center', color: '#ffb27a', scale: 1, spacing: 4, shadow: '#000000',
      });
    }

    let y = this.ending.continued ? 98 : 88;
    const lines = this.ending.lines;
    for (let i = 0; i < lines.length; i++) {
      const local = t - 1.6 - i * 1.5;
      if (local < 0) break;
      const la = clamp(local / 1.0, 0, 1);
      g.globalAlpha = la * 0.94;
      const wrapped = wrapText(lines[i], 360, 1, 1);
      for (const line of wrapped) {
        drawText(g, line, W / 2, y, { align: 'center', color: '#d6ccd4', scale: 1, spacing: 1 });
        y += 12;
      }
      y += 4;
    }
    g.restore();

    // little tableau of the three of them, dim
    const ta = clamp((t - 2.5) / 2, 0, 1) * 0.5;
    if (ta > 0) {
      g.save();
      g.globalAlpha = ta;
      const baseY = 236;
      drawGuardian(g, W / 2 - 34, baseY, this.time, 1.2, { scale: 0.8, alpha: 0.5, eye: '#b9c6da' });
      drawGuardian(g, W / 2 + 34, baseY, this.time, 3.9, { scale: 0.8, alpha: 0.5, eye: '#b9c6da' });
      drawTeen(g, W / 2 + 84, baseY, this.time, {
        color: '#b07a4a', style: 'big', scale: 0.66, flare: 0.3, facing: -1,
      });
      g.globalAlpha = ta * 1.5;
      g.drawImage(GIRL.idle[0], Math.round(W / 2) - 6, baseY - 19);
      g.restore();
    }

    const sa = clamp((t - 4) / 1.2, 0, 1);
    if (sa > 0) {
      g.save();
      g.globalAlpha = sa * 0.9;
      drawText(g, `MEMORIES ${this.ending.count}/${TOTAL_MEMORIES}    POWERS ${this.ending.powers ?? 0}/3`, W / 2, 248, {
        align: 'center', color: '#948ca6', scale: 1, spacing: 1,
      });
      if (t > 6) {
        const blink = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 1.8));
        g.globalAlpha = sa * blink;
        drawText(g, this.ending.prompt || 'PRESS R TO WALK AGAIN', W / 2, 262, { align: 'center', color: '#d8d0e2', scale: 1, spacing: 2 });
      }
      g.restore();
    }
    if (this.mutedNotice > 0) {
      g.save();
      g.globalAlpha = 0.7;
      drawText(g, 'SOUND OFF', 10, 9, { color: '#8a8296', scale: 1 });
      g.restore();
    }
  }
}
