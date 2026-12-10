// On-screen touch controls for Android (and any touch device).
// Builds a translucent button overlay that drives the game through the
// window.__gameInput bridge installed by src/input.js.
//
// The right thumb only steers: two round chevrons for walking, or - in the
// top-down garden, where she can go all four ways at once - a round stick with
// a knob that moves under the thumb. Everything she does with the other hand
// lives on the left, in one column - JUMP over RUN, then the fight keys (BEAM
// over SHARD) with USE inboard of them. Every button is a rounded, lit key with
// a one-word caption, so nothing on the glass has to be guessed at.
//
// build-apk.sh copies this file (and touch.css) over assets/www in the base
// APK, so changes here reach the installed game without a new base APK.

(function () {
  'use strict';

  function init() {
    if (!window.__gameInput) {
      // input.js runs inside a deferred module; wait until the bridge exists.
      setTimeout(init, 50);
      return;
    }
    if (window.__touchButtons) return;

    const held = new Set();

    function releaseAll() {
      for (const a of Array.from(held)) {
        window.__gameInput.set(a, false);
        held.delete(a);
      }
      document.querySelectorAll('.tj-btn.active').forEach((b) => b.classList.remove('active'));
    }
    window.__touchButtons = { releaseAll };

    function bindHold(el, action) {
      const press = (e) => {
        e.preventDefault();
        if (held.has(action)) return;
        held.add(action);
        window.__gameInput.set(action, true);
        el.classList.add('active');
        if (el.setPointerCapture && e.pointerId !== undefined) {
          try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
      };
      const release = (e) => {
        if (e) e.preventDefault();
        if (!held.has(action)) return;
        held.delete(action);
        window.__gameInput.set(action, false);
        el.classList.remove('active');
      };
      el.addEventListener('pointerdown', press);
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    function bindTap(el, action) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.classList.add('active');
        window.__gameInput.set(action, true);
      });
      const end = (e) => {
        if (e) e.preventDefault();
        el.classList.remove('active');
        window.__gameInput.set(action, false);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('pointerleave', end);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // ---- build DOM ---------------------------------------------------------
    const root = document.createElement('div');
    root.id = 'tj-controls';

    // A glyph, and - where the glyph alone is a guess - one caption under it.
    const mk = (cls, glyph, caption) => {
      const b = document.createElement('div');
      b.className = 'tj-btn ' + cls;
      const g = document.createElement('span');
      g.className = 'tj-glyph';
      g.innerHTML = glyph;
      b.appendChild(g);
      if (caption) {
        const c = document.createElement('span');
        c.className = 'tj-cap';
        c.textContent = caption;
        b.appendChild(c);
      }
      return b;
    };

    // RIGHT THUMB: steering only. Two round keys, one for each way she can go,
    // sitting where the thumb already rests (and a stick in the garden).
    const pad = document.createElement('div');
    pad.className = 'tj-pad';
    const left = mk('tj-walk tj-left', '&#9664;', 'LEFT');
    const right = mk('tj-walk tj-right', '&#9654;', 'RIGHT');
    // The garden looks down and is walked all four ways, so the pad grows an
    // UP and a DOWN key. They stay hidden on every road, where she can only
    // walk left, right and up (in a jump).
    const up = mk('tj-walk tj-up', '&#9650;', 'UP');
    const down = mk('tj-walk tj-down', '&#9660;', 'DOWN');
    bindHold(left, 'left');
    bindHold(right, 'right');
    bindHold(up, 'up');
    bindHold(down, 'down');
    pad.appendChild(up);
    pad.appendChild(left);
    pad.appendChild(right);
    pad.appendChild(down);

    // THE GARDEN'S STICK: the last stage looks down on the world, so she can
    // walk any direction at once. A fixed base with a knob that travels under
    // the thumb beats four separate keys: cut a corner by holding it diagonally
    // instead of tapping two arrows. It replaces the walk keys there only.
    const stick = document.createElement('div');
    stick.className = 'tj-stick';
    const stickBase = document.createElement('div');
    stickBase.className = 'tj-stick-base';
    const knob = document.createElement('div');
    knob.className = 'tj-stick-knob';
    stickBase.appendChild(knob);
    stick.appendChild(stickBase);

    const stickSet = (action, on) => window.__gameInput.set(action, on);
    let stickId = null;

    function stickMove(e) {
      const r = stickBase.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / (r.width * 0.5);
      let dy = (e.clientY - (r.top + r.height / 2)) / (r.height * 0.5);
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      const dead = 0.26;
      stickSet('left', dx < -dead);
      stickSet('right', dx > dead);
      stickSet('up', dy < -dead);
      stickSet('down', dy > dead);
      const reach = r.width * 0.3;
      knob.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`;
      stickBase.classList.toggle('active', len > dead);
    }

    function stickEnd(e) {
      if (e) e.preventDefault();
      stickId = null;
      for (const a of ['left', 'right', 'up', 'down']) stickSet(a, false);
      knob.style.transform = 'translate(0, 0)';
      stickBase.classList.remove('active');
    }

    stickBase.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stickId = e.pointerId;
      try { stickBase.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      stickMove(e);
    });
    stickBase.addEventListener('pointermove', (e) => {
      if (stickId === null || e.pointerId !== stickId) return;
      e.preventDefault();
      stickMove(e);
    });
    stickBase.addEventListener('pointerup', stickEnd);
    stickBase.addEventListener('pointercancel', stickEnd);
    stickBase.addEventListener('lostpointercapture', stickEnd);
    stickBase.addEventListener('contextmenu', (e) => e.preventDefault());
    pad.appendChild(stick);

    // LEFT THUMB: everything else. JUMP sits over RUN against the edge of the
    // phone, the fight keys (C over X) sit inboard of them, and E takes the
    // quiet corner further in.
    const acts = document.createElement('div');
    acts.className = 'tj-acts';
    const jump = mk('tj-jump', '&#9650;', 'JUMP');
    const dash = mk('tj-run tj-dash', '&#187;', 'RUN');
    const shard = mk('tj-fight-key tj-shard', 'X', 'SHARD');
    const laser = mk('tj-fight-key tj-laser', 'C', 'BEAM');
    const use = mk('tj-use', 'E', 'USE');
    bindHold(jump, 'up');
    // Hold to run from the first step, tap to dash once the power is awake:
    // both use the same held action, so this has to be a hold button.
    bindHold(dash, 'dash');
    // held, so the garden's fight keeps feeding shards; a single tap is still
    // one volley on the roads, because the game takes the press once.
    bindHold(shard, 'shard');
    bindHold(laser, 'laser');
    bindTap(use, 'interact');

    const move = document.createElement('div');
    move.className = 'tj-move';
    move.appendChild(jump);
    move.appendChild(dash);

    const fight = document.createElement('div');
    fight.className = 'tj-fight';
    fight.appendChild(laser);
    fight.appendChild(shard);

    // TEMPORARY GIFTS: SIT and FLY only exist while the first road's brown or
    // blue pickup is in her hand. Each is used once and its button goes away.
    const temp = document.createElement('div');
    temp.className = 'tj-temp';
    const sitBtn = mk('tj-tempbtn tj-sitbtn', '&#9651;', 'SIT');
    const flyBtn = mk('tj-tempbtn tj-flybtn', '&#9651;', 'FLY');
    sitBtn.classList.add('tj-hidden');
    flyBtn.classList.add('tj-hidden');
    bindTap(sitBtn, 'ride');
    bindTap(flyBtn, 'fly');
    temp.appendChild(sitBtn);
    temp.appendChild(flyBtn);

    // USE inboard, then the fight column, then JUMP/RUN on the outside edge so
    // X and RUN stay under the resting thumb.
    acts.appendChild(use);
    acts.appendChild(fight);
    acts.appendChild(move);

    // system buttons (top right)
    const sys = document.createElement('div');
    sys.className = 'tj-sys';
    const pause = mk('tj-sysbtn', '&#10073;&#10073;');
    const mute = mk('tj-sysbtn', '&#9835;');
    const restart = mk('tj-sysbtn tj-restart', '&#8635;');
    bindTap(pause, 'pause');
    bindTap(mute, 'mute');
    bindTap(restart, 'restart');
    restart.classList.add('tj-hidden');
    sys.appendChild(restart);
    sys.appendChild(mute);
    sys.appendChild(pause);

    root.appendChild(pad);
    root.appendChild(acts);
    root.appendChild(temp);
    root.appendChild(sys);
    document.body.appendChild(root);

    // tapping anywhere outside buttons advances title / ending screens
    window.addEventListener('pointerdown', (e) => {
      if (e.target === root || root.contains(e.target)) return;
      if (window.__gameInput) window.__gameInput.tapAny();
    }, { passive: true });

    // ---- power-aware visibility ---------------------------------------------
    // Running is hers from the first step: the RUN button is always on screen
    // because holding it walks her into a sprint whether or not Ember Dash has
    // been awakened yet. X (shards) and C (beam) are only ever used inside the
    // two big battles (guardian knights = game.bossBattle, wilds = game.combat),
    // so the whole fight column appears exactly then and E sits alone beside
    // JUMP/RUN on every quiet road.
    const game = () => window.__game;
    function refresh() {
      const g = game();
      const inBattle = !!(g && (g.bossBattle || g.combat));
      const gardenFight = !!(g && g.topdown && g.gardenFight
        && g.gardenFight.started && !g.gardenFight.cleared);
      fight.classList.toggle('tj-hidden', !(inBattle || gardenFight));
      root.classList.toggle('tj-garden-fight', gardenFight);
      const stopped = !g || g.mode === 'menu' || g.mode === 'title'
        || g.mode === 'ending' || g.mode === 'closed';
      const showRestart = !!(g && !stopped && (g.paused || g.mode === 'ending'));
      restart.classList.toggle('tj-hidden', !showRestart);
      // A gift she has not used yet keeps its button, even in a later stage.
      // During a ride the buttons rest, because one ride runs at a time.
      const tokens = g && g.rideTokens;
      const onRide = !!(g && g.ride);
      sitBtn.classList.toggle('tj-hidden', onRide || !(tokens && tokens.ride));
      flyBtn.classList.toggle('tj-hidden', onRide || !(tokens && tokens.fly));
      root.classList.toggle('tj-title', stopped);
      // In the top-down garden the pad becomes a stick and the walk keys step
      // aside; JUMP would only duplicate a direction, so it goes too.
      root.classList.toggle('tj-topdown', !!(g && g.topdown));
    }
    setInterval(refresh, 120);
    refresh();
  }
  init();
})();
