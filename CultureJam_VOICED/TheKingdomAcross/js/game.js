/* The Kingdom Across — Act 1 to Act 2 build
 * Turn-based tactics on one map. Plain JavaScript + canvas: no libraries, no downloads, works offline.
 *
 * Where to tweak things:
 *   RULES      – every combat / AI number
 *   CLASSES    – HP and stat ranges per class
 *   LAYOUT     – who starts where (1-based columns/rows)
 *   DIALOGUE   – all the placeholder story text (intro, three voices, princess, endings, death quotes)
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  CONFIG
   * ------------------------------------------------------------------ */
  const W = 1920, H = 1080;          // logical canvas size (scaled to the window by CSS)
  const CELL = 64;                   // one grid cell, in canvas pixels
  const COLS = 30, ROWS = 15;        // playable grid (the bottom 120px is the HUD)
  const MAP_H = CELL * ROWS;         // 960
  const HUD_Y = MAP_H;

  const IDLE_FPS = 4;                // sprite idle animation speed
  const MOUSE_FRAME_MS = 500;        // bracket-box pulse (2 frames)
  const MOVE_STEP_MS = 110;          // time to slide one cell
  const CURSOR_DY = -60;             // triangle floats this far above its cell (tip lands on the cell)
  const NATIVE_FACING = -1;          // all sprite art faces LEFT as drawn; the game mirrors it to face right
  const TINT = 'rgba(235, 45, 45, 0.36)'; // red wash for enemy versions of tintable units
  const RING_PLAYER = '#4f8dff';
  const RING_ENEMY = '#ff4a4a';

  const F_HEAD = '"Cinzel", Georgia, "Times New Roman", serif';          // titles, speaker names, banners
  const F_BODY = '"Crimson Pro", Georgia, "Times New Roman", serif';     // dialogue and how-to text
  const F_HUD  = '"Pixelify Sans", Consolas, "Courier New", monospace';  // HUD, menus, numbers

  // ---- combat / AI rules (all the numbers from the mechanics doc live here) ----
  const RULES = {
    healPct: 0.15,                   // healing tile: % of max HP at the start of that side's phase
    dodgeBonus: 10,                  // dodge tile: +10 to the defender's speed (so -10% to be hit)
    counterSpeedBonus: 5,            // the unit being countered counts as +5 speed (counter hits are -5%)
    archerRangePenalty: 5,           // archer attacking from 2 spaces: -5% accuracy
    speedEdgeGap: 4,                 // every full 4 points of speed advantage...
    speedEdgeBonus: 5,               // ...gives the faster unit +5 effective speed
    critMult: 2,                     // critical hit = double damage
    minDamage: 1,                    // damage is attack - defense, never less than this
    minHit: 5, maxHit: 100,          // hit chance is kept inside this range
    cavalryDesertPenalty: 1,         // cavalry standing on desert: -1 movement
    unitsBlockAllies: true,          // true: nobody can walk through any other unit (friend or foe)
    aggroPrinceChance: 0.6,          // AI with several targets: 60% the prince, 40% the lowest defense
    princeConvPerVoice: 5,           // Act 1: prince loses this much conviction per voice heard
    princeConvPerKill: 5,            // Act 2: prince gains this much per enemy he defeats
  };

  // Terrain letters come from terrain.js (made from terrainKey.png).
  const TERRAIN_INFO = {
    G: { name: 'Grass',   passable: true,  color: '#00aa00' },
    D: { name: 'Desert',  passable: true,  color: '#e6c27a' },
    W: { name: 'Water',   passable: false, color: '#0000ff' },
    C: { name: 'Cliffs',  passable: false, color: '#808080' },
    H: { name: 'Healing', passable: true,  color: '#ffffff', note: '+15% HP at the start of your phase' },
    O: { name: 'Dodge',   passable: true,  color: '#ff8000', note: '+10 evasion' },
  };

  // Sprite sheets: horizontal strips. frames = how many equal-width frames in the file.
  // loop: 'loop' = 1,2,3,4,1…   'pingpong' = 1,2,3,2,1…
  const SPRITES = {
    archer:         { img: 'archerSprite',         frames: 4, loop: 'loop' },
    cavalry:        { img: 'cavalrySprite',        frames: 4, loop: 'loop' },
    mercenary:      { img: 'mercenarySprite',      frames: 4, loop: 'loop' },
    king:           { img: 'kingSprite',           frames: 4, loop: 'loop' },
    forestPrince:   { img: 'forestPrinceSprite',   frames: 3, loop: 'pingpong' },
    desertPrincess: { img: 'desertPrincessSprite', frames: 3, loop: 'pingpong' },
  };

  // Stats: a [low, high] pair is rolled once per unit when it is created. Prince, princess and king are fixed.
  //   hp/atk/def/spd/conv = Health, Attack, Defense, Speed, Conviction (critical-hit %)
  //   acc = base accuracy (hit chance = acc - the target's speed, see RULES)
  const CLASSES = {
    archer:         { label: 'Archer',       move: 5, flier: false, tint: true,  ranged: true,
                      hp: 8,  atk: [3, 5], def: [0, 1], spd: [8, 10], conv: 5,  acc: 80, portrait: 'villagerNeutral' },
    cavalry:        { label: 'Cavalry',      move: 8, flier: false, tint: true,
                      hp: 12, atk: [4, 6], def: [3, 4], spd: [5, 7],  conv: 5,  acc: 80, portrait: 'villagerNeutral' },
    mercenary:      { label: 'Mercenary',    move: 5, flier: false, tint: true,
                      hp: 10, atk: [5, 7], def: [2, 3], spd: [1, 3],  conv: 5,  acc: 80, portrait: 'villagerNeutral' },
    king:           { label: 'King',         move: 3, flier: false, tint: false,
                      hp: 20, atk: 9, def: 4, spd: 3, conv: 0, acc: 85, portrait: 'kingNeutral',   name: 'The King' },
    forestPrince:   { label: 'Dragon Rider', move: 6, flier: true,  tint: false,
                      hp: 15, atk: 8, def: 3, spd: 9, conv: 15, acc: 95, portrait: 'forestNeutral', name: 'Forest Prince' },
    desertPrincess: { label: 'Dragon Rider', move: 6, flier: true,  tint: true,
                      hp: 15, atk: 8, def: 3, spd: 9, conv: 15, acc: 95, portrait: 'desertNeutral', name: 'Desert Princess' },
  };

  // Starting layout. Columns/rows are 1-based, counted from the top-left of the map.
  const LAYOUT = [
    // forest kingdom (east, grass) — the player in Act 1
    { cls: 'forestPrince',   side: 'forest', team: 'player', col: 26, row: 10 },
    { cls: 'king',           side: 'forest', team: 'player', col: 26, row: 1, immobile: true, hold: true },  // on a healing tile
    { cls: 'archer',         side: 'forest', team: 'player', col: 27, row: 12 },
    { cls: 'cavalry',        side: 'forest', team: 'player', col: 25, row: 11 },
    { cls: 'mercenary',      side: 'forest', team: 'player', col: 26, row: 13 },
    // desert (west, sand) — the enemy in Act 1
    { cls: 'desertPrincess', side: 'desert', team: 'enemy',  col: 6,  row: 4, hold: true },               // between the rocks
    { cls: 'archer',         side: 'desert', team: 'enemy',  col: 9,  row: 11, villager: true },
    { cls: 'mercenary',      side: 'desert', team: 'enemy',  col: 11, row: 11, villager: true },
    { cls: 'cavalry',        side: 'desert', team: 'enemy',  col: 13, row: 10, villager: true },
  ];
  // Act 2: new desert allies join, and EVERY player unit is gathered at the land crossing (the "bridge")
  // in the middle of the map. Positions are 1-based [col, row]; a taken or blocked cell falls back to the nearest free one.
  const ACT2_ALLIES = [ { cls: 'archer' }, { cls: 'mercenary' }, { cls: 'cavalry' } ];
  const BRIDGE_SLOTS = {
    'forest:forestPrince': [17, 11], 'forest:cavalry': [17, 12], 'forest:mercenary': [16, 11], 'forest:archer': [18, 11],
    'desert:desertPrincess': [15, 11], 'desert:cavalry': [16, 12], 'desert:mercenary': [15, 10], 'desert:archer': [14, 12],
  };
  // Act 2 enemies. The first four stand near the king; the last three appear on the bottom of the green side.
  const ACT2_FOES = [
    { cls: 'cavalry', col: 24, row: 3 }, { cls: 'mercenary', col: 25, row: 3 },
    { cls: 'mercenary', col: 27, row: 3 }, { cls: 'archer', col: 28, row: 2 },
    { cls: 'mercenary', col: 22, row: 13 }, { cls: 'cavalry', col: 25, row: 14 }, { cls: 'archer', col: 28, row: 13 },
  ];

  /* ------------------------------------------------------------------ *
   *  DIALOGUE — all placeholder text. Edit freely.
   *  A line is { who, mood, text, side?, italic? }.
   *  who: prince | king | princess | villager | narr   (narr = no portrait)
   *  mood: Neutral | Concerned | Confident | Angry (prince) · Neutral | Angry | Happy (princess)
   *  side: left or right of the screen (defaults: princess/villager left, prince/king right)
   * ------------------------------------------------------------------ */
  const P = (mood, text, extra) => Object.assign({ who: 'prince', mood, text }, extra);
  const K = (text) => ({ who: 'king', mood: 'Neutral', text, side: 'left' });       // king faces the prince
  const PR = (mood, text) => ({ who: 'princess', mood, text });
  const V = (text) => ({ who: 'villager', mood: 'Neutral', text });

  const DIALOGUE = {
    intro: [
      K('My son, Prince of the Forest, the desert people have turned on us. They have attacked our soldiers and spilled forest blood on forest soil. I demand you take the army and crush their aggression.'),
      P('Neutral', 'Father... must we really murder these people? There is room for negotiation...'),
      K('Silence, boy. Those savages brought this war upon themselves, and the destiny of the Forest People is not to be questioned. Leave none standing.'),
      P('Concerned', '(The prince grimaces.)', { italic: true }),
    ],
    // One entry per voice, in the order the villagers are defeated (it does not matter which unit it is).
    voices: [
      { plead: V('Please, spare me! Your kingdom has been sending soldiers to occupy this river. We cannot even get water for ourselves! This is all I could do to help my family.'),
        hear: [P('Concerned', '...Go. I was not made aware of our stationing soldiers here. Might it have been done in secret?')],
        kill: [P('Concerned', "I'm sorry. But it is my duty as Forest Prince to strike you down.")] },
      { plead: V('Why this hostility? Our two nations lived in peace until that vile king wanted to take our mines for himself. You seem kind, Prince. Please, you must find another way!'),
        hear: [P('Concerned', "...Go on, then. ...Father has become strangely obsessed with the mines as of late...perhaps they've unearthed something?")],
        kill: [P('Angry', 'Stop. I cannot turn my back on my father.')] },
      { plead: V('Please, I beg you, stop this advance. Peace must still be possible. Our princess is like you, someone who cares for her people. Why can we not share the land?'),
        hear: [P('Neutral', '...You are right. Go. I will speak with your princess myself and find a middle ground.')],
        kill: [P('Angry', "I'm sorry. I can never be one of you. My kingdom must come first.")] },
    ],
    // Princess met before all three voices were heard
    princessHostile: [
      PR('Angry', 'It seems that your kingdom continues to take from us. I suppose we truly cannot see eye to eye. Raise your weapon.'),
    ],
    // Princess met with 3/3 voices: this plays out and leads into Act 2
    princessTruth: [
      PR('Happy', 'Prince of the Forest... thank you for sparing my people.'),
      PR('Neutral', 'Please understand that for months your father has been advancing on our borders and strong-arming our people with covert squadrons.'),
      P('Concerned', 'Why...why would father do that?'),
      PR('Neutral', "A new salt mine was unearthed in our kingdom, one as large as our cities. Since then your king has escalated tensions, day by day, until he has the opportunity to launch this assault. I think you already suspected as much, didn't you?"),
      P('Concerned', '(The prince grimaces.) Urgh...'),
    ],
    princeKing: [
      P('Angry', 'Father! I demand an answer. Are these claims true?'),
      K('What is there to explain, boy?'),
      K('The desert people do not deserve such resources. They belong, by right, to the chosen people of the forest. While this crown sits on my pate, I will take every kingdom for my own!'),
      P('Angry', 'No...NO! You have sacrificed our people, killed their people...for minerals?! For riches, father?!'),
      P('Angry', "...I will not stand for this. Father, I will rout you with this kingdom's blade! A man as greedy as you will only lead our people to ruin!"),
      K('Ha! You naive boy. Very well. I welcome the challenge!'),
    ],
    // Death quotes. An array is a pool (one is picked at random); { 1: ..., 2: ... } is chosen by act.
    death: {
      archer: ['My aim must have been off...', "Everything's going dark...damn it.", 'Has my aim failed me?'],
      mercenary: ["I fought as hard as I could...", "I can't...lose...here...", "Dammit...it's over for me..."],
      cavalry: ['Please...go on without me...', "I'm sorry dear, I won't be making it home...", "I've failed, forgive me..."],
      princess: { 1: 'My people... forgive me. I have failed us...', 2: 'No...No! We were so close...why?' },
      king: 'Impossible... beaten... by my own son?',
      prince: { 1: 'So this is how it ends...what was I even doing all this for...?',
                2: "No...why won't my body move? When we're so close to helping...everyone? Dammit..." },
    },
    endings: {
      1: { title: 'The Prince Falls', sub: 'Ending 1 of 4',
           lines: null },   // the prince's death quote is the whole scene
      2: { title: 'The King Triumphant', sub: 'Ending 2 of 4',
           lines: [K('Ha ha ha! At last the desert is mine, and its gold and resources with it!')] },
      3: { title: 'A Fruitless Rebellion', sub: 'Ending 3 of 4',
           lines: [K('Ha! Look at your fruitless efforts. Fools, every one of you.')] },
      4: { title: 'An Alliance of Kingdoms', sub: 'Ending 4 of 4',
           lines: [PR('Happy', 'It is over. The king has fallen.'),
                   P('Neutral', 'Let there be peace between our kingdoms, and let what the land holds be shared.'),
                   PR('Happy', 'Then let us rebuild it, together.')] },
    },
  };

  // Line IDs = the voice file names (assets/audio/voice/<id>.mp3) and the IDs in the recording script
  (function assignIds() {
    DIALOGUE.intro.forEach((l, i) => { l.id = '1.' + (i + 1); });
    DIALOGUE.voices.forEach((v, i) => { v.plead.id = '2.' + (i + 1) + 'a'; v.hear[0].id = '2.' + (i + 1) + 'b'; v.kill[0].id = '2.' + (i + 1) + 'c'; });
    DIALOGUE.princessHostile[0].id = '3A.1';
    DIALOGUE.princessTruth.forEach((l, i) => { l.id = '3B.' + (i + 1); });
    ['4.1', '4.2', '4.3', '4.4a', '4.4b', '4.5'].forEach((id, i) => { DIALOGUE.princeKing[i].id = id; });
    DIALOGUE.endings[2].lines[0].id = '6.2';
    DIALOGUE.endings[3].lines[0].id = '6.3';
    DIALOGUE.endings[4].lines.forEach((l, i) => { l.id = '6.4' + 'abc'[i]; });
  })();

  const USE_PHASE_ART = false;   // true = use assets/playerPhase.png / enemyPhase.png for the phase banners
  const IMAGE_FILES = ['playerPhase', 'enemyPhase', 
    'Map', 'titleScreen',
    'archerSprite', 'cavalrySprite', 'mercenarySprite', 'kingSprite', 'forestPrinceSprite', 'desertPrincessSprite',
    'cursorNeutral', 'cursorActive', 'cursorNull', 'mouseNeutral', 'mouseActive', 'mouseNull',
    'forestNeutral', 'forestAngry', 'forestConcerned', 'forestConfident',
    'desertNeutral', 'desertAngry', 'desertHappy', 'kingNeutral', 'villagerNeutral',
  ];

  const START_RECT = { x: 800, y: 590, w: 260, h: 150 }; // the START word on titleScreen.png
  const END_BTN = { x: 1650, y: 974, w: 240, h: 66 };     // End Turn button in the HUD
  const BOX = { x: 40, y: 690, w: W - 80, h: 246 };       // dialogue / forecast box (sits above the HUD strip)

  /* ------------------------------------------------------------------ *
   *  Setup
   * ------------------------------------------------------------------ */
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const images = {};
  const tinted = {};                 // pre-tinted sprite sheets (class -> canvas)
  const failed = [];
  const TERRAIN = window.TERRAIN;

  let NOW = 0;                       // animation clock: always the requestAnimationFrame timestamp
  let nextId = 1;
  let units = [];
  const floaters = [];               // floating numbers ("4", "MISS", "+2")

  const state = {
    screen: 'loading',               // loading | title | howto | play | ending
    act: 1,
    phase: 'player',                 // player | enemy
    mode: 'idle',                    // idle | move | menu | target | forecast  (player's own flow)
    voices: 0,                       // voices heard (0-3)
    villagersResolved: 0,            // villagers defeated so far (heard or killed)
    sealed: false,                   // true once the player kills a villager: Act 2 is lost
    showGrid: false,
    showTerrain: false,
    cur: { col: 25, row: 9 },        // selector cell (0-based)
    mouseX: 0, mouseY: 0,
    sel: null, reach: null,
    menu: null, targets: null, forecast: null,
    anim: null, combat: null, ai: null,
    script: { queue: [], cur: null },
    slots: { left: { img: null, facing: 'right', alpha: 0, target: 0 }, right: { img: null, facing: 'left', alpha: 0, target: 0 } },
    flowId: 0,                       // bumps on Act 2 / ending so stale callbacks can't fire
    over: false,
    ending: null,
    shake: null,
    helpFromPlay: false,
  };

  const key = (c, r) => c + ',' + r;
  const inMap = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS;
  const terrainAt = (c, r) => (inMap(c, r) ? TERRAIN[r][c] : null);
  const unitAt = (c, r) => units.find(u => !u.dead && u.col === c && u.row === r) || null;
  const isEnemy = u => u.team === 'enemy';
  const sideLabel = s => (s === 'forest' ? 'Forest' : 'Desert');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const distM = (a, b) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
  const prince = () => units.find(u => u.cls === 'forestPrince') || null;
  const princess = () => units.find(u => u.cls === 'desertPrincess') || null;
  const kingUnit = () => units.find(u => u.cls === 'king') || null;

  function guard(fn) {               // wrap a callback so it silently dies if Act 2 / an ending has started since
    const id = state.flowId;
    return function () { if (id !== state.flowId || state.over) return undefined; return fn.apply(this, arguments); };
  }


  /* ------------------------------------------------------------------ *
   *  Audio: music themes + sound effects (plain HTML audio, works from file://)
   *  Files live in assets/audio/. Change volumes here; press M in game to mute.
   * ------------------------------------------------------------------ */
  const AUDIO = (() => {
    const DIR = 'assets/audio/';
    const MUSIC = { act1: 'Act1_Theme.mp3', act2: 'Act2_Theme.mp3', king: 'kingBattleTheme.mp3', victory: 'victoryTheme.mp3', lose: 'loseTheme.mp3' };
    const SFX = { phase: 'Player_EnemyPhaseSFX.mp3', select: 'selectSFX.mp3', release: 'releaseCharacterSFX.mp3',
                  arrow: 'ArrowSFX.mp3', axe: 'axeHitSFX.mp3', sword: 'swordAttackSFX.mp3', spear: 'spearHitSFX.mp3',
                  crit: 'criticalHitSFX.mp3', miss: 'missSFX.mp3' };
    const VOL = { music: 0.5, sfx: 0.8 };
    const CRIT_REPLACES_WEAPON = false;      // false: a crit plays the weapon sound AND the crit sound
    const mus = {}, sfx = {};
    let cur = null, muted = false;
    const tokens = {};
    const mk = f => { const a = new Audio(); a.preload = 'auto'; a.src = DIR + f; return a; };
    try {
      Object.keys(MUSIC).forEach(k => { mus[k] = mk(MUSIC[k]); mus[k].loop = (k !== 'victory' && k !== 'lose'); mus[k].volume = 0; });
      Object.keys(SFX).forEach(k => { sfx[k] = mk(SFX[k]); });
    } catch (err) { console.warn('audio unavailable', err); }
    const VD = window.VOICE_DATA || { master: 0.85, duck: 0.25, files: [], gain: {} };
    let duckOn = false, duckTimer = null;
    const target = () => (muted ? 0 : VOL.music * (duckOn ? VD.duck : 1));
    function fade(a, to, ms, then) {
      if (!a) return;
      const id = (tokens[a.src] = (tokens[a.src] || 0) + 1);
      const from = a.volume, t0 = performance.now();
      const step = () => {
        if (tokens[a.src] !== id) return;
        const k = ms <= 0 ? 1 : Math.min(1, (performance.now() - t0) / ms);
        a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
        if (k < 1) setTimeout(step, 30); else if (then) then();
      };
      step();
    }
    function start(name, restart) {
      const a = mus[name]; if (!a) return;
      if (restart) { try { a.currentTime = 0; } catch (e) { /* not ready yet */ } }
      const pr = a.play(); if (pr && pr.catch) pr.catch(() => { /* blocked until the first click/key; unlock() retries */ });
      fade(a, target(), 700);
    }
    function music(name, opts) {
      const restart = !!(opts && opts.restart);
      if (cur === name && !restart) return;
      const oldName = cur, old = cur && mus[cur];
      cur = name;
      if (old && oldName !== name) fade(old, 0, 500, () => { if (cur !== oldName) old.pause(); });
      start(name, restart);
    }
    function stop(ms) {
      const a = cur && mus[cur]; const name = cur; cur = null;
      if (a) fade(a, 0, ms === undefined ? 900 : ms, () => { if (cur !== name) a.pause(); });
    }
    function play(name) {
      if (muted) return;
      const b = sfx[name]; if (!b) return;
      try {
        const a = b.cloneNode(true); a.volume = VOL.sfx;
        const pr = a.play(); if (pr && pr.catch) pr.catch(() => {});
      } catch (err) { /* ignore */ }
    }
    function weapon(cls) {
      return cls === 'archer' ? 'arrow' : (cls === 'mercenary' || cls === 'king') ? 'axe'
           : cls === 'cavalry' ? 'spear' : 'sword';          // prince / princess
    }
    function toggleMute() {
      muted = !muted;
      const a = cur && mus[cur]; if (a) fade(a, target(), 150);
      if (voiceId && voices[voiceId]) voices[voiceId].volume = vVol(voiceId);
      return muted;
    }
    // Music dips while any dialogue is on screen (comes back 0.65 s after the last box closes)
    function retarget(ms) { const a = cur && mus[cur]; if (a) fade(a, target(), ms); }
    function setDuck(on) {
      if (on) {
        if (duckTimer) { clearTimeout(duckTimer); duckTimer = null; }
        if (!duckOn) { duckOn = true; retarget(350); }
      } else if (duckOn && !duckTimer) {
        duckTimer = setTimeout(() => { duckTimer = null; duckOn = false; retarget(700); }, 650);
      }
    }
    // Voice acting: assets/audio/voice/<line ID>.mp3, played the moment a dialogue box shows that line
    const voices = {}, gainEdits = {};
    let voiceId = null;
    try { VD.files.forEach(id => { const a = new Audio(); a.preload = 'auto'; a.src = DIR + 'voice/' + id + '.mp3'; voices[id] = a; }); }
    catch (err) { console.warn('voice unavailable', err); }
    const vGain = id => (id in gainEdits ? gainEdits[id] : (VD.gain[id] !== undefined ? VD.gain[id] : 1));
    const vVol = id => (muted ? 0 : Math.max(0, Math.min(1, VD.master * vGain(id))));
    function voiceStop() {
      if (!voiceId) return;
      const a = voices[voiceId];
      if (a) { a.pause(); try { a.currentTime = 0; } catch (e) { /* ignore */ } }
      voiceId = null;
    }
    function voicePlay(id) {
      voiceStop();
      if (!id) return false;
      voiceId = id;                                   // remembered even with no recording (tuning label)
      const a = voices[id]; if (!a) return false;
      try { a.currentTime = 0; } catch (e) { /* ignore */ }
      a.volume = vVol(id);
      const pr = a.play(); if (pr && pr.catch) pr.catch(() => {});
      return true;
    }
    function voiceAdjust(factor) {
      if (!voiceId || !voices[voiceId]) return null;
      const g = Math.max(0.05, Math.min(1 / VD.master, vGain(voiceId) * factor));
      gainEdits[voiceId] = Math.round(g * 100) / 100;
      voices[voiceId].volume = vVol(voiceId);
      return gainEdits[voiceId];
    }
    const voiceReport = () => Object.keys(gainEdits).map(id => "'" + id + "': " + gainEdits[id].toFixed(2) + ',').join('\n');
    function unlock() {          // browsers block sound until the first click or key press: retry then
      const a = cur && mus[cur];
      if (a && a.paused) { const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); fade(a, target(), 700); }
    }
    ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));
    return { music, stop, play, weapon, toggleMute, setDuck, CRIT_REPLACES_WEAPON, isMuted: () => muted, current: () => cur,
      voice: { play: voicePlay, stop: voiceStop, adjust: voiceAdjust, replay: () => (voiceId ? voicePlay(voiceId) : false),
               report: voiceReport, current: () => voiceId, gain: vGain, has: id => !!voices[id], edits: () => Object.keys(gainEdits).length },
      debug: () => ({ duckOn, musicVol: cur && mus[cur] ? mus[cur].volume : null, voiceId }) };
  })();

  /* ------------------------------------------------------------------ *
   *  Loading
   * ------------------------------------------------------------------ */
  function loadAll() {
    const imgs = IMAGE_FILES.map(name => new Promise(resolve => {
      const im = new Image();
      im.onload = () => { images[name] = im; resolve(); };
      im.onerror = () => { failed.push(name + '.png'); resolve(); };
      im.src = 'assets/' + name + '.png';
    }));
    const F = window.FONT_DATA || {};
    const fonts = [['Cinzel', F.cinzel, '700', 'normal'], ['Crimson Pro', F.crimson, '400', 'normal'],
                   ['Crimson Pro', F.crimsonItalic, '400', 'italic'], ['Pixelify Sans', F.pixel, '400', 'normal']]
      .map(([fam, data, weight, style]) => {
        if (!data) return Promise.resolve();
        const ff = new FontFace(fam, 'url(' + data + ')', { weight, style });
        return ff.load().then(f => { document.fonts.add(f); }).catch(() => { /* falls back to Georgia / Consolas */ });
      });
    return Promise.all(imgs.concat(fonts));
  }

  function buildTintedSheets() {
    Object.keys(CLASSES).forEach(cls => {
      if (!CLASSES[cls].tint) return;
      const img = images[SPRITES[cls].img];
      if (!img) return;
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-atop';   // colour only where the sprite has pixels
      g.fillStyle = TINT;
      g.fillRect(0, 0, c.width, c.height);
      tinted[cls] = c;
    });
  }

  const rollStat = v => (Array.isArray(v) ? v[0] + Math.floor(Math.random() * (v[1] - v[0] + 1)) : v);

  function makeUnit(d) {             // d: { cls, side, team, col, row (0-based), ...flags }
    const c = CLASSES[d.cls];
    const u = {
      id: nextId++, cls: d.cls, side: d.side, team: d.team,
      col: d.col, row: d.row, dc: d.col, dr: d.row,        // dc/dr = drawn position (animated)
      facing: d.side === 'desert' ? 1 : -1,                // 1 = faces right, -1 = faces left
      phase: nextId,                                       // desync idle animations
      hp: c.hp, maxHp: c.hp, hpShown: c.hp,
      atk: rollStat(c.atk), def: rollStat(c.def), spd: rollStat(c.spd), conv: c.conv, acc: c.acc,
      hasActed: false, hold: !!d.hold, activated: false, immobile: !!d.immobile, villager: !!d.villager,
      dead: false, fading: false, alpha: 1, kills: 0, talked: false, ox: 0, oy: 0, origin: null,
    };
    return u;
  }

  function newGame() {
    AUDIO.voice.stop();
    nextId = 1;
    units = LAYOUT.map(d => makeUnit({ ...d, col: d.col - 1, row: d.row - 1 }));
    floaters.length = 0;
    Object.assign(state, {
      act: 1, phase: 'player', mode: 'idle', voices: 0, villagersResolved: 0, sealed: false,
      sel: null, reach: null, menu: null, targets: null, forecast: null, anim: null, combat: null, ai: null,
      over: false, ending: null, shake: null, helpFromPlay: false,
    });
    state.script = { queue: [], cur: null };
    ['left', 'right'].forEach(s => { state.slots[s].alpha = 0; state.slots[s].target = 0; state.slots[s].img = null; });
    state.flowId++;
    const p = prince();
    if (p) { state.cur.col = p.col; state.cur.row = p.row; }
    updatePrinceConv();
  }

  function updatePrinceConv() {
    const p = prince();
    if (!p) return;
    p.conv = state.act === 1
      ? Math.max(0, CLASSES.forestPrince.conv - RULES.princeConvPerVoice * state.voices)
      : CLASSES.forestPrince.conv + RULES.princeConvPerKill * p.kills;
  }

  /* ------------------------------------------------------------------ *
   *  Movement
   * ------------------------------------------------------------------ */
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function stepCostCls(cls, c, r) {
    const t = terrainAt(c, r);
    if (!t) return Infinity;
    if (CLASSES[cls].flier) return 1;               // fliers ignore water and cliffs (and may stop on them)
    return TERRAIN_INFO[t].passable ? 1 : Infinity;
  }

  function moveBudget(u) {
    let m = CLASSES[u.cls].move;
    if (u.cls === 'cavalry' && terrainAt(u.col, u.row) === 'D') m -= RULES.cavalryDesertPenalty;   // horses hate sand
    return Math.max(0, m);
  }

  function computeReach(u) {
    const budget = moveBudget(u);
    const start = key(u.col, u.row);
    const dist = new Map([[start, 0]]);
    const prev = new Map();
    const done = new Set();
    const open = [{ c: u.col, r: u.row, d: 0 }];
    while (open.length) {
      open.sort((a, b) => a.d - b.d);
      const cur = open.shift();
      const ck = key(cur.c, cur.r);
      if (done.has(ck)) continue;
      done.add(ck);
      for (const [dc, dr] of DIRS) {
        const nc = cur.c + dc, nr = cur.r + dr;
        if (!inMap(nc, nr)) continue;
        const cost = stepCostCls(u.cls, nc, nr);
        if (cost === Infinity) continue;
        const other = unitAt(nc, nr);
        if (other && other !== u && (RULES.unitsBlockAllies || other.team !== u.team)) continue;   // units block the way
        const nd = cur.d + cost;
        if (nd > budget) continue;
        const nk = key(nc, nr);
        if (!dist.has(nk) || nd < dist.get(nk)) {
          dist.set(nk, nd); prev.set(nk, ck);
          open.push({ c: nc, r: nr, d: nd });
        }
      }
    }
    return { dist, prev, start };
  }

  function pathFromReach(reach, c, r) {
    const path = [];
    let k = key(c, r);
    while (k !== reach.start) {
      const [pc, pr] = k.split(',').map(Number);
      path.push({ col: pc, row: pr });
      k = reach.prev.get(k);
    }
    return path.reverse();
  }

  const canAct = u => u.team === 'player' && !u.hasActed && !u.immobile && !u.dead && state.phase === 'player';

  function canEndAt(c, r) {          // cells the selected unit can move to (the cell it stands on is handled separately)
    if (!state.sel || !state.reach) return false;
    const k = key(c, r);
    return state.reach.dist.has(k) && k !== state.reach.start && !unitAt(c, r);
  }
  const pathTo = (c, r) => pathFromReach(state.reach, c, r);

  function selectUnit(u) {
    u.origin = null;
    state.sel = u;
    state.reach = u.immobile ? { dist: new Map(), prev: new Map(), start: key(u.col, u.row) } : computeReach(u);
    state.mode = 'move';
  }
  function deselect() { state.sel = null; state.reach = null; state.menu = null; state.targets = null; state.forecast = null; state.mode = 'idle'; }

  function startMove(u, path, onDone) {
    state.anim = { unit: u, path, from: { col: u.col, row: u.row }, t0: null, onDone: onDone || null };
  }

  // Facing: units start facing the other side (desert right, forest left), face their direction of
  // travel while walking, and when a move ends every unit turns toward its nearest opponent.
  function faceNearestEnemies() {
    units.forEach(u => {
      if (u.dead) return;
      let bestD = Infinity, nearest = [];
      units.forEach(o => {
        if (o.dead || o.team === u.team) return;
        const d = Math.abs(o.col - u.col) + Math.abs(o.row - u.row);
        if (d < bestD) { bestD = d; nearest = [o]; } else if (d === bestD) nearest.push(o);
      });
      if (!nearest.length) return;
      const dirs = nearest.map(o => Math.sign(o.col - u.col)).filter(s => s !== 0);
      if (!dirs.length) return;                      // opponent directly above/below: keep current facing
      if (dirs.includes(u.facing)) return;           // a tie that includes the way we already face: don't flip-flop
      u.facing = dirs[0];
    });
  }

  function finishAnim() {                           // snap the unit to its destination and clear the move
    const a = state.anim;
    if (!a) return;
    const last = a.path[a.path.length - 1];
    if (last) { a.unit.col = last.col; a.unit.row = last.row; a.unit.dc = last.col; a.unit.dr = last.row; }
    state.anim = null;
    faceNearestEnemies();
    if (a.onDone) { try { a.onDone(); } catch (err) { console.error('move callback failed', err); } }
  }

  function updateAnim(now) {
    const a = state.anim;
    if (!a) return;
    if (a.t0 === null) a.t0 = now;                  // the clock always comes from requestAnimationFrame
    const step = Math.max(0, (now - a.t0) / MOVE_STEP_MS);
    const idx = Math.floor(step);
    const u = a.unit;
    if (idx >= a.path.length) { finishAnim(); return; }
    const from = idx === 0 ? a.from : a.path[idx - 1];
    const to = a.path[idx];
    const f = step - idx;
    u.dc = from.col + (to.col - from.col) * f;
    u.dr = from.row + (to.row - from.row) * f;
    if (to.col !== from.col) u.facing = to.col > from.col ? 1 : -1;
  }

  /* ------------------------------------------------------------------ *
   *  Combat maths
   * ------------------------------------------------------------------ */
  const inAttackRange = (u, dist) => (CLASSES[u.cls].ranged ? dist === 2 : dist === 1);   // archers: exactly 2 away

  const foes = u => units.filter(o => !o.dead && o.team !== u.team && !o.immobile);

  // Act 1 princess rule: next to her, "Talk" replaces "Attack" (until she has spoken once); once all three
  // voices are heard (and none killed) she can't be attacked at all, only spoken to.
  function attackAllowed(att, def, dist) {
    if (state.act === 1 && def.cls === 'desertPrincess' && att.team === 'player') {
      if (state.voices >= 3 && !state.sealed) return false;
      if (dist === 1 && !def.talked) return false;
    }
    return true;
  }

  function targetsFromCell(u, c, r) {
    return foes(u).filter(o => {
      const d = Math.abs(o.col - c) + Math.abs(o.row - r);
      return inAttackRange(u, d) && attackAllowed(u, o, d);
    });
  }

  function talkTargetFor(u) {         // the princess, if u is next to her and a talk is available
    if (state.act !== 1 || u.team !== 'player' || u.immobile) return null;
    const p = princess();
    if (!p || p.dead || distM(u, p) !== 1) return null;
    return p;
  }

  const speedEdge = (a, b) => {       // a's bonus for being much faster than b
    const gap = a.spd - b.spd;
    return gap >= RULES.speedEdgeGap ? Math.floor(gap / RULES.speedEdgeGap) * RULES.speedEdgeBonus : 0;
  };

  // One strike: attacker a hits defender d.  aCell/dCell are the cells they stand on (for range and terrain).
  function strikeInfo(a, d, aCell, dCell, isCounter) {
    const dist = Math.abs(aCell.col - dCell.col) + Math.abs(aCell.row - dCell.row);
    let acc = a.acc;
    if (CLASSES[a.cls].ranged && dist === 2) acc -= RULES.archerRangePenalty;
    const evade = d.spd
      + (terrainAt(dCell.col, dCell.row) === 'O' ? RULES.dodgeBonus : 0)
      + speedEdge(d, a)
      + (isCounter ? RULES.counterSpeedBonus : 0);
    return {
      hit: clamp(acc - evade, RULES.minHit, RULES.maxHit),
      dmg: Math.max(RULES.minDamage, a.atk - d.def),
      crit: clamp(a.conv, 0, 100),
    };
  }

  function buildForecast(att, def, attCell) {
    const dCell = { col: def.col, row: def.row };
    const dist = Math.abs(attCell.col - dCell.col) + Math.abs(attCell.row - dCell.row);
    return {
      att, def, dist,
      atk: strikeInfo(att, def, attCell, dCell, false),
      ctr: inAttackRange(def, dist) ? strikeInfo(def, att, dCell, attCell, true) : null,
    };
  }

  function rollStrike(a, d, info) {
    const hit = Math.random() * 100 < info.hit;
    const crit = hit && Math.random() * 100 < info.crit;
    return { a, d, hit, crit, dmg: hit ? info.dmg * (crit ? RULES.critMult : 1) : 0, ranged: !!CLASSES[a.cls].ranged };
  }

  function resolveCombat(fc) {
    const strikes = [rollStrike(fc.att, fc.def, fc.atk)];
    if (fc.def.hp - strikes[0].dmg > 0 && fc.ctr) strikes.push(rollStrike(fc.def, fc.att, fc.ctr));
    return strikes;
  }

  /* ---- combat animation: lunge / arrow, slash, HP bar, floating numbers ---- */
  const LUNGE_MS = 240, IMPACT_MS = 480, STRIKE_MS = LUNGE_MS + IMPACT_MS + 140;

  function startCombat(att, def, done) {
    const fc = buildForecast(att, def, { col: att.col, row: att.row });
    state.combat = { fc, strikes: resolveCombat(fc), i: 0, t0: null, impacted: false, impactT: 0, done };
  }

  function floater(textStr, u, color, size, dy) {
    floaters.push({ text: textStr, x: u.dc * CELL + CELL / 2, y: u.dr * CELL + 8 + (dy || 0), color: color || '#fff', size: size || 34, t0: NOW, dur: 1000 });
  }

  function updateCombat(now) {
    const c = state.combat;
    if (!c) return;
    const s = c.strikes[c.i];
    if (c.t0 === null) c.t0 = now;
    const e = now - c.t0;
    const a = s.a, d = s.d;
    const dx = Math.sign(d.col - a.col) * 1, dy = Math.sign(d.row - a.row) * 1;
    a.ox = a.oy = d.ox = d.oy = 0;
    if (e < LUNGE_MS) {
      if (!s.ranged) {                                // melee: step toward the target
        const k = Math.sin((e / LUNGE_MS) * Math.PI * 0.5) * 18;
        a.ox = dx * k; a.oy = dy * k;
      }
      if (d.col !== a.col && a.facing !== Math.sign(d.col - a.col)) a.facing = Math.sign(d.col - a.col);
    } else {
      if (!c.impacted) {
        c.impacted = true; c.impactT = now;
        if (s.hit) {
          d.hp = Math.max(0, d.hp - s.dmg);
          floater(String(s.dmg), d, s.crit ? '#ffd24a' : '#ff6a6a', s.crit ? 54 : 38);
          if (s.crit) { floater('CRIT!', d, '#ffd24a', 30, -34); state.shake = { t0: now, dur: 380 }; }
          if (!(s.crit && AUDIO.CRIT_REPLACES_WEAPON)) AUDIO.play(AUDIO.weapon(a.cls));
          if (s.crit) AUDIO.play('crit');
          if (d.hp <= 0 && a.cls === 'forestPrince' && state.act === 2) { a.kills++; updatePrinceConv(); }
        } else {
          floater('MISS', d, '#d8d8e0', 32);
          AUDIO.play('miss');
        }
      }
      const p = clamp((e - LUNGE_MS) / IMPACT_MS, 0, 1);
      if (s.hit) {                                    // target recoils a little
        const k = Math.sin(p * Math.PI) * (s.crit ? 12 : 7);
        d.ox = dx * k; d.oy = dy * k;
      } else {                                        // miss: target sidesteps
        const k = Math.sin(p * Math.PI) * 14;
        d.ox = dy !== 0 ? k : 0; d.oy = dy === 0 ? k : 0;
      }
    }
    if (e >= STRIKE_MS) {
      a.ox = a.oy = d.ox = d.oy = 0;
      c.i++; c.t0 = null; c.impacted = false;
      if (c.i >= c.strikes.length) { state.combat = null; afterCombat(c.fc, c.done); }
    }
  }

  function afterCombat(fc, done) {
    faceNearestEnemies();
    const steps = [];
    [fc.def, fc.att].forEach(u => {
      if (u.hp <= 0 && !u.dead) { u.dead = true; steps.push(...deathSteps(u)); }
    });
    if (steps.length) runScript(steps, done); else if (done) done();
  }

  /* ------------------------------------------------------------------ *
   *  Script runner: dialogue, choices, fades, banners, endings, one step at a time
   * ------------------------------------------------------------------ */
  const sc = () => state.script;
  const scriptActive = () => !!(state.script.cur || state.script.queue.length);
  const busy = () => !!(state.anim || state.combat || scriptActive());

  function runScript(steps, then) {
    steps.forEach(s => sc().queue.push(s));
    if (then) sc().queue.push({ t: 'fn', fn: then });
  }
  function dlg(lines) { return { t: 'dlg', lines }; }
  function fn(f) { return { t: 'fn', fn: f }; }
  function wait(ms) { return { t: 'wait', ms }; }

  function unitLine(u, textStr, mood) {   // a death-quote line for any unit
    if (u.cls === 'forestPrince') return { who: 'prince', mood: mood || 'Concerned', text: textStr };
    if (u.cls === 'desertPrincess') return { who: 'princess', mood: mood || 'Angry', text: textStr };
    if (u.cls === 'king') return { who: 'king', mood: 'Neutral', text: textStr, side: 'right' };
    return { who: 'generic', img: 'villagerNeutral', name: sideLabel(u.side) + ' ' + CLASSES[u.cls].label,
             side: u.side === 'desert' ? 'left' : 'right', text: textStr };
  }

  const portraitFor = line => {
    switch (line.who) {
      case 'prince':   return { img: 'forest' + (line.mood || 'Neutral'), name: 'Forest Prince', side: 'right' };
      case 'princess': return { img: 'desert' + (line.mood || 'Neutral'), name: 'Desert Princess', side: 'left' };
      case 'king':     return { img: 'kingNeutral', name: 'The King', side: 'right' };
      case 'villager': return { img: 'villagerNeutral', name: 'Desert Villager', side: 'left' };
      case 'generic':  return { img: line.img, name: line.name, side: line.side };
      default:         return null;
    }
  };

  function applyLine(line) {
    const pf = portraitFor(line);
    const sides = ['left', 'right'];
    if (!pf) { sides.forEach(s => { state.slots[s].target = 0; }); return null; }
    const side = line.side || pf.side;
    let img = pf.img;
    if (!images[img]) img = img.replace(/(Angry|Concerned|Confident|Happy)$/, 'Neutral');
    const slot = state.slots[side];
    slot.img = img; slot.target = 1; slot.facing = side === 'left' ? 'right' : 'left';
    state.slots[side === 'left' ? 'right' : 'left'].target = 0;
    return { name: pf.name, side };
  }

  function beginLine(s) {
    const line = s.t === 'dlg' ? s.lines[s.li] : s.line;
    s.meta = applyLine(line);
    s.full = line.text.length; s.revealed = s.full; s.lineT0 = NOW;      // text appears instantly
    AUDIO.voice.play(line.id);                                               // voice starts with the box
  }

  function startStep(s) {
    if (s.t === 'dlg') { s.li = 0; beginLine(s); }
    else if (s.t === 'choice') { s.sel = 0; s.rects = []; beginLine(s); }
    else if (s.t === 'fade') { s.t0 = null; s.u.fading = true; }
    else { s.t0 = null; }
  }

  function endStep() { sc().cur = null; }

  function advanceScript() {          // click / Space / Enter while a dialogue is showing
    const s = sc().cur;
    if (!s) return;
    if (s.t === 'dlg') {
      s.li++;                                           // advancing cuts the voice (beginLine / the idle check stops it)
      if (s.li >= s.lines.length) endStep(); else beginLine(s);
    } else if (s.t === 'choice') {
      if (NOW - s.lineT0 < 350) return;                 // a double-tap on the line before must not pick for you
      chooseOption(s, s.sel);
    }
  }

  function chooseOption(s, i) {
    const opt = s.options[i];
    if (!opt) return;
    endStep();
    const more = opt.steps();
    for (let k = more.length - 1; k >= 0; k--) sc().queue.unshift(more[k]);
  }

  function updateScript(now, dt) {
    const S = sc();
    for (let guardN = 0; guardN < 40; guardN++) {
      if (!S.cur) {
        if (!S.queue.length) break;
        S.cur = S.queue.shift();
        startStep(S.cur);
      }
      const s = S.cur;
      if (s.t === 'fn') {
        S.cur = null;
        try { s.fn(); } catch (err) { console.error('script step failed', err); }
        continue;
      }
      if (s.t === 'dlg' || s.t === 'choice') {
        s.revealed = s.full;
        break;
      }
      if (s.t === 'ending') {
        S.cur = null; beginEnding(s.n);
        continue;
      }
      if (s.t0 === null || s.t0 === undefined) {
        s.t0 = now;
        if (s.t === 'banner' && (s.text === 'PLAYER PHASE' || s.text === 'ENEMY PHASE')) AUDIO.play('phase');
      }
      if (s.t === 'wait' || s.t === 'banner') {
        if (now - s.t0 >= (s.ms || 1200)) { S.cur = null; continue; }
      } else if (s.t === 'fade') {
        const k = (now - s.t0) / (s.ms || 700);
        s.u.alpha = clamp(1 - k, 0, 1);
        if (k >= 1) { units = units.filter(x => x !== s.u); S.cur = null; continue; }
      }
      break;
    }
    // portraits fade toward their target; with no dialogue on screen they all fade away
    const showing = S.cur && (S.cur.t === 'dlg' || S.cur.t === 'choice');
    AUDIO.setDuck(!!showing);
    if (!showing) AUDIO.voice.stop();
    ['left', 'right'].forEach(side => {
      const sl = state.slots[side];
      if (!showing) sl.target = 0;
      sl.alpha = clamp(sl.alpha + Math.sign(sl.target - sl.alpha) * (dt / 260), 0, 1);
      if (sl.target === 0 && sl.alpha === 0) sl.img = sl.img;   // keep last image; invisible anyway
    });
  }

  /* ------------------------------------------------------------------ *
   *  Deaths, voices, the princess, Act 2, endings
   * ------------------------------------------------------------------ */
  // death quote line: a pool (random pick), an { act: text } map, or plain text. IDs follow the recording script.
  const DEATH_ID = { archer: '5.1', mercenary: '5.2', cavalry: '5.3', princess: '5.4', king: '5.5', prince: '5.6' };
  function deathLine(u, key) {
    const v = DIALOGUE.death[key];
    let text, suffix = '';
    if (Array.isArray(v)) { const i = Math.floor(Math.random() * v.length); text = v[i]; suffix = 'abc'[i]; }
    else if (v && typeof v === 'object') { const act = v[state.act] ? state.act : 1; text = v[act]; suffix = act === 1 ? 'a' : 'b'; }
    else text = v || '...';
    const line = unitLine(u, text);
    line.id = DEATH_ID[key] + suffix;
    return line;
  }
  function deathSteps(u) {
    if (u.cls === 'forestPrince') {
      if (state.act === 1) return [dlg([deathLine(u, 'prince')]), { t: 'fade', u, ms: 800 }, fn(() => AUDIO.music('lose', { restart: true })), { t: 'ending', n: 1 }];
      return [dlg([deathLine(u, 'prince')]), { t: 'fade', u, ms: 800 }, fn(() => AUDIO.music('lose', { restart: true })), dlg(DIALOGUE.endings[3].lines), { t: 'ending', n: 3 }];
    }
    if (u.cls === 'desertPrincess') {
      const n = state.act === 1 ? 2 : 3;
      return [dlg([deathLine(u, 'princess')]), { t: 'fade', u, ms: 800 }, fn(() => AUDIO.music('lose', { restart: true })), dlg(DIALOGUE.endings[n].lines), { t: 'ending', n }];
    }
    if (u.cls === 'king') {
      return [dlg([deathLine(u, 'king')]), { t: 'fade', u, ms: 900 }, fn(() => AUDIO.music('victory', { restart: true })), dlg(DIALOGUE.endings[4].lines), { t: 'ending', n: 4 }];
    }
    if (u.villager && state.act === 1) return voiceSteps(u);
    return [dlg([deathLine(u, u.cls)]), { t: 'fade', u, ms: 700 }];
  }

  // A defeated villager begs; the prince can hear them out (a voice heard) or finish them (Act 2 is lost).
  function voiceSteps(u) {
    const V_ = DIALOGUE.voices[Math.min(state.villagersResolved, DIALOGUE.voices.length - 1)];
    return [{
      t: 'choice', line: V_.plead,
      options: [
        { label: 'Hear them out', steps: () => [
            fn(() => { state.voices++; state.villagersResolved++; updatePrinceConv(); }),
            dlg(V_.hear), { t: 'fade', u, ms: 800 } ] },
        { label: 'Kill', steps: () => [
            fn(() => { state.sealed = true; state.villagersResolved++; }),
            dlg(V_.kill), { t: 'fade', u, ms: 800 } ] },
      ],
    }];
  }

  // The princess is met in Act 1.
  function engage(att, def, done) {
    const cb = done ? guard(done) : null;
    const pr = att.cls === 'desertPrincess' ? att : (def.cls === 'desertPrincess' ? def : null);
    if (state.act === 1 && pr) {
      if (state.voices >= 3 && !state.sealed) {          // the truth: this leads straight into Act 2
        runScript([dlg(DIALOGUE.princessTruth), dlg(DIALOGUE.princeKing), fn(startAct2)]);
        return;
      }
      if (!pr.talked) {
        pr.talked = true;
        runScript([dlg(DIALOGUE.princessHostile)], () => combatOrDone(att, def, cb));
        return;
      }
    }
    combatOrDone(att, def, cb);
  }

  function combatOrDone(att, def, done) {
    if (!inAttackRange(att, distM(att, def))) { if (done) done(); return; }   // e.g. an archer talking from next to her
    startCombat(att, def, done);
  }

  function findFree(col, row, side) {
    const seen = new Set([key(col, row)]);
    const q = [[col, row]];
    while (q.length) {
      const [c, r] = q.shift();
      if (inMap(c, r) && !unitAt(c, r) && TERRAIN_INFO[terrainAt(c, r)].passable) return { col: c, row: r };
      for (const [dc, dr] of DIRS) {
        const n = [c + dc, r + dr], k = key(n[0], n[1]);
        if (inMap(n[0], n[1]) && !seen.has(k)) { seen.add(k); q.push(n); }
      }
    }
    return { col, row };
  }

  function startAct2() {
    state.flowId++;                                    // cancels anything left over from Act 1
    state.act = 2; state.ai = null; state.combat = null; state.anim = null;
    state.kingMusic = false;
    state.over = false;
    deselect();
    state.phase = 'player';
    const pr = princess(), kg = kingUnit(), pc = prince();
    units.forEach(u => { u.fading = false; });
    // health is replenished, positions carry over
    units.filter(u => u.team === 'player' && !u.dead).forEach(u => { u.hp = u.maxHp; u.hpShown = u.maxHp; });
    if (pr) { pr.team = 'player'; pr.hold = false; pr.hp = pr.maxHp; pr.hpShown = pr.maxHp; }
    if (kg) { kg.team = 'enemy'; kg.immobile = false; kg.hold = true; kg.activated = false; }
    if (pc) pc.kills = 0;
    updatePrinceConv();
    const newAllies = [];
    ACT2_ALLIES.forEach(d => {
      const u = makeUnit({ cls: d.cls, side: 'desert', team: 'player', col: 0, row: 0 });
      u.alpha = 0; units.push(u); newAllies.push(u);
    });
    // gather the whole player team at the bridge
    units.filter(u => u.team === 'player' && !u.dead).forEach(u => {
      const slot = BRIDGE_SLOTS[u.side + ':' + u.cls] || [16, 11];
      const spot = findFree(slot[0] - 1, slot[1] - 1);
      u.col = u.dc = spot.col; u.row = u.dr = spot.row;
    });
    ACT2_FOES.forEach(d => {
      const spot = findFree(d.col - 1, d.row - 1);
      const u = makeUnit({ cls: d.cls, side: 'forest', team: 'enemy', col: spot.col, row: spot.row });
      u.alpha = 0; units.push(u);
    });
    units.forEach(u => { u.hasActed = false; });
    faceNearestEnemies();
    const p0 = pc || pr;
    if (p0) { state.cur.col = p0.col; state.cur.row = p0.row; }
    AUDIO.music('act2', { restart: true });
    runScript([{ t: 'banner', text: 'ACT II', sub: 'The Kingdom Across', ms: 2200 }]);
  }

  function beginEnding(n) {
    state.flowId++;
    state.over = true; state.ai = null; state.combat = null; state.anim = null;
    state.script = { queue: [], cur: null };
    deselect();
    state.screen = 'ending';
    state.kingMusic = false;
    if (AUDIO.current() !== 'victory' && AUDIO.current() !== 'lose') AUDIO.stop(1200);
    state.ending = { n, t0: NOW };
  }

  /* ------------------------------------------------------------------ *
   *  Phases
   * ------------------------------------------------------------------ */
  function healSide(team) {
    units.filter(u => !u.dead && u.team === team && terrainAt(u.col, u.row) === 'H' && u.hp < u.maxHp).forEach(u => {
      const gain = Math.min(Math.max(1, Math.round(u.maxHp * RULES.healPct)), u.maxHp - u.hp);
      u.hp += gain;
      floater('+' + gain, u, '#6bff8a', 34);
    });
  }

  function checkPlayerPhaseEnd() {
    if (state.over || state.phase !== 'player') return;
    const mine = units.filter(u => u.team === 'player' && !u.immobile && !u.dead);
    if (mine.length && mine.every(u => u.hasActed)) startEnemyPhase();
  }

  // The king's battle theme: only on an enemy phase in which the king can reach someone and will attack.
  function kingWillAttack() {
    const k = kingUnit();
    if (state.act !== 2 || !k || k.dead || k.team !== 'enemy' || k.immobile) return false;
    const reach = computeReach(k);
    let yes = false;
    reach.dist.forEach((d, kk) => {
      if (yes) return;
      const [c, r] = kk.split(',').map(Number);
      const occ = unitAt(c, r);
      if ((!occ || occ === k) && targetsFromCell(k, c, r).length) yes = true;
    });
    return yes;
  }
  function startEnemyPhase() {
    deselect();
    state.phase = 'enemy';
    if (!state.kingMusic && kingWillAttack()) { state.kingMusic = true; AUDIO.music('king', { restart: true }); }   // from now on until the king falls
    runScript([{ t: 'banner', text: 'ENEMY PHASE', ms: 1000 }, fn(guard(() => {
      healSide('enemy');
      state.ai = { queue: units.filter(u => u.team === 'enemy' && !u.dead) };
    }))]);
  }

  function beginPlayerPhase() {
    state.phase = 'player';
    units.forEach(u => { u.hasActed = false; });
    runScript([{ t: 'banner', text: 'PLAYER PHASE', ms: 1000 }, fn(guard(() => { healSide('player'); }))]);
  }

  function finishAction(u) {
    if (u) { u.hasActed = true; u.origin = null; }
    deselect();
    faceNearestEnemies();
    checkPlayerPhaseEnd();
  }

  function startGame() {
    newGame();
    state.screen = 'play';
    AUDIO.music('act1', { restart: true });
    runScript([dlg(DIALOGUE.intro), { t: 'banner', text: 'ACT I', sub: 'The Kingdom Across', ms: 1800 }]);
  }

  /* ------------------------------------------------------------------ *
   *  Enemy AI
   * ------------------------------------------------------------------ */
  function distanceField(u, goals) {   // steps to the nearest goal over terrain u can cross (units ignored)
    const f = new Map();
    const q = [];
    goals.forEach(g => { f.set(key(g.col, g.row), 0); q.push([g.col, g.row]); });
    while (q.length) {
      const [c, r] = q.shift();
      const d = f.get(key(c, r));
      for (const [dc, dr] of DIRS) {
        const nc = c + dc, nr = r + dr;
        if (!inMap(nc, nr) || f.has(key(nc, nr))) continue;
        if (stepCostCls(u.cls, nc, nr) === Infinity) continue;
        f.set(key(nc, nr), d + 1); q.push([nc, nr]);
      }
    }
    return f;
  }

  function planEnemy(u) {
    const reach = computeReach(u);
    const cells = [];
    reach.dist.forEach((d, k) => {
      const [c, r] = k.split(',').map(Number);
      const occ = unitAt(c, r);
      if (!occ || occ === u) cells.push({ c, r, d });
    });
    const byTarget = new Map();
    cells.forEach(cell => targetsFromCell(u, cell.c, cell.r).forEach(t => {
      if (!byTarget.has(t)) byTarget.set(t, []);
      byTarget.get(t).push(cell);
    }));
    if (u.hold && !u.activated) {                     // holders only wake up when someone is in their reach
      if (!byTarget.size) return null;
      u.activated = true;
    }
    if (byTarget.size) {
      const list = Array.from(byTarget.keys());
      const pr = list.find(t => t.cls === 'forestPrince');
      const lowest = list.slice().sort((a, b) => a.def - b.def || a.hp - b.hp)[0];
      const target = (pr && Math.random() < RULES.aggroPrinceChance) ? pr : lowest;
      const tileScore = cell => cell.d - (terrainAt(cell.c, cell.r) === 'O' ? 0.5 : 0) - (terrainAt(cell.c, cell.r) === 'H' ? 0.25 : 0);
      const cell = byTarget.get(target).slice().sort((a, b) => tileScore(a) - tileScore(b))[0];
      const path = (cell.c === u.col && cell.r === u.row) ? [] : pathFromReach(reach, cell.c, cell.r);
      return { path, target };
    }
    // nobody in reach: walk toward the nearest opponent
    const goals = foes(u);
    if (!goals.length) return null;
    const field = distanceField(u, goals);
    const here = field.has(key(u.col, u.row)) ? field.get(key(u.col, u.row)) : Infinity;
    let best = null;
    cells.forEach(cell => {
      const v = field.has(key(cell.c, cell.r)) ? field.get(key(cell.c, cell.r)) : Infinity;
      if (!best || v < best.v || (v === best.v && cell.d < best.cell.d)) best = { v, cell };
    });
    if (!best || best.v >= here) return { path: [], target: null };
    const path = (best.cell.c === u.col && best.cell.r === u.row) ? [] : pathFromReach(reach, best.cell.c, best.cell.r);
    return { path, target: null };
  }

  function aiTick() {
    const ai = state.ai;
    if (!ai || busy() || state.over) return;
    const u = ai.queue.shift();
    if (!u) { state.ai = null; beginPlayerPhase(); return; }
    if (u.dead || u.team !== 'enemy' || !units.includes(u)) return;
    const plan = planEnemy(u);
    if (!plan) return;
    const afterMove = guard(() => {
      if (plan.target && !plan.target.dead && units.includes(plan.target)) {
        runScript([wait(200)], guard(() => engage(u, plan.target, null)));
      }
    });
    if (plan.path.length) startMove(u, plan.path, afterMove); else afterMove();
  }

  /* ------------------------------------------------------------------ *
   *  Selector logic (cursor triangle + mouse bracket box, they move as a pair)
   *   empty walkable cell  -> cursorNeutral + mouseNeutral
   *   inaccessible terrain -> cursorNull    + mouseNeutral   (mouse never fires on terrain)
   *   friendly unit        -> cursorActive  + mouseActive
   *   enemy unit           -> cursorNull    + mouseNull
   * ------------------------------------------------------------------ */
  function selectorState(c, r) {
    const u = unitAt(c, r);
    if (u) return isEnemy(u) ? { cursor: 'Null', mouse: 'Null' } : { cursor: 'Active', mouse: 'Active' };
    const t = terrainAt(c, r);
    const subject = state.sel ? state.sel.cls : null;
    const accessible = subject ? stepCostCls(subject, c, r) !== Infinity : TERRAIN_INFO[t].passable;
    return { cursor: accessible ? 'Neutral' : 'Null', mouse: 'Neutral' };
  }

  /* ------------------------------------------------------------------ *
   *  Player input flow
   * ------------------------------------------------------------------ */
  function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }
  const inRect = (p, R) => p.x >= R.x && p.x <= R.x + R.w && p.y >= R.y && p.y <= R.y + R.h;
  const inStart = p => inRect(p, START_RECT);

  function moveThenMenu(u, path) {
    u.origin = { col: u.col, row: u.row, facing: u.facing };
    state.reach = null; state.mode = 'busy';
    startMove(u, path, guard(() => beginMenu(u)));
  }

  function beginMenu(u) {
    if (!u.origin) u.origin = { col: u.col, row: u.row, facing: u.facing };
    const items = [];
    if (targetsFromCell(u, u.col, u.row).length) items.push({ id: 'attack', label: 'Attack' });
    if (talkTargetFor(u)) items.push({ id: 'talk', label: 'Talk' });
    items.push({ id: 'wait', label: 'Wait' });
    state.sel = u; state.reach = null; state.mode = 'menu';
    state.menu = { unit: u, items, idx: 0, rects: [] };
  }

  function menuChoose(i) {
    const m = state.menu;
    if (!m) return;
    const u = m.unit, item = m.items[i];
    if (!item) return;
    AUDIO.play('release');
    if (item.id === 'wait') { finishAction(u); return; }
    if (item.id === 'attack') {
      state.targets = targetsFromCell(u, u.col, u.row);
      state.mode = 'target'; state.menu = null;
      state.cur.col = state.targets[0].col; state.cur.row = state.targets[0].row;
      return;
    }
    if (item.id === 'talk') {
      const p = talkTargetFor(u);
      state.menu = null; state.mode = 'busy';
      engage(u, p, guard(() => finishAction(u)));
    }
  }

  function undoMove(u) {               // Esc in the action menu: step back to where the unit started
    if (u.origin) { u.col = u.dc = u.origin.col; u.row = u.dr = u.origin.row; u.facing = u.origin.facing; }
    u.origin = null;
    state.menu = null;
    selectUnit(u);
  }

  function openForecast(att, def) {
    state.forecast = buildForecast(att, def, { col: att.col, row: att.row });
    state.mode = 'forecast'; state.targets = null;
  }

  function confirmForecast() {
    const f = state.forecast;
    if (!f) return;
    state.forecast = null; state.mode = 'busy';
    const att = f.att;
    startCombat(att, f.def, guard(() => finishAction(att)));
  }

  function activate() {                              // click / Space / Enter
    switch (state.screen) {
      case 'title': startHowTo(); return;
      case 'howto':
        if (state.helpFromPlay) { state.screen = 'play'; state.helpFromPlay = false; } else startGame();
        return;
      case 'ending':
        if (state.ending && NOW - state.ending.t0 > 1800) { AUDIO.stop(600); newGame(); state.screen = 'title'; }
        return;
      case 'play': break;
      default: return;
    }
    if (scriptActive()) { advanceScript(); return; }
    if (state.anim || state.combat || state.phase !== 'player') return;
    const { col, row } = state.cur;
    const u = unitAt(col, row);
    switch (state.mode) {
      case 'idle': if (u) { selectUnit(u); if (u.team === 'player' && canAct(u)) AUDIO.play('select'); } break;
      case 'move': {
        const s = state.sel;
        if (canAct(s)) {
          if (u === s) { beginMenu(s); return; }
          if (canEndAt(col, row)) { moveThenMenu(s, pathTo(col, row)); return; }
        }
        if (u && u !== s) { selectUnit(u); if (u.team === 'player' && canAct(u)) AUDIO.play('select'); return; }
        deselect();
        break;
      }
      case 'menu': menuChoose(state.menu.idx); break;
      case 'target': {
        const t = state.targets && state.targets.find(x => x.col === col && x.row === row);
        if (t) openForecast(state.sel, t);
        break;
      }
      case 'forecast': confirmForecast(); break;
      default: break;
    }
  }

  function cancel() {
    if (state.screen === 'howto' && state.helpFromPlay) { state.screen = 'play'; state.helpFromPlay = false; return; }
    if (state.screen !== 'play' || scriptActive() || state.anim || state.combat || state.phase !== 'player') return;
    switch (state.mode) {
      case 'menu': undoMove(state.menu.unit); break;
      case 'target': beginMenu(state.sel); break;
      case 'forecast': state.forecast = null; state.mode = 'target'; state.targets = targetsFromCell(state.sel, state.sel.col, state.sel.row); break;
      default: deselect();
    }
  }

  function endTurnPressed() {
    if (state.screen !== 'play' || state.phase !== 'player' || busy() || state.over) return;
    if (state.mode !== 'idle' && state.mode !== 'move') return;
    startEnemyPhase();
  }

  function startHowTo() { state.screen = 'howto'; state.helpFromPlay = false; }

  function cellFromPoint(p) {
    return { col: clamp(Math.floor(p.x / CELL), 0, COLS - 1), row: clamp(Math.floor(p.y / CELL), 0, ROWS - 1) };
  }

  canvas.addEventListener('mousemove', e => {
    const p = canvasPoint(e);
    state.mouseX = p.x; state.mouseY = p.y;
    if (state.screen === 'play' && p.y < MAP_H && !scriptActive() && state.mode !== 'menu') {
      const c = cellFromPoint(p);
      state.cur.col = c.col; state.cur.row = c.row;
    }
    if (state.screen === 'play' && state.mode === 'menu' && state.menu) {
      state.menu.rects.forEach((R, i) => { if (inRect(p, R)) state.menu.idx = i; });
    }
    let cursor = 'default';
    if (state.screen === 'title' && inStart(p)) cursor = 'pointer';
    else if (state.screen === 'play' && p.y < MAP_H && !scriptActive() && state.mode !== 'menu' && state.mode !== 'forecast') cursor = 'none';
    else if (state.screen === 'play' && (inRect(p, END_BTN) || state.mode === 'menu' || scriptActive())) cursor = 'pointer';
    canvas.style.cursor = cursor;
  });

  canvas.addEventListener('mousedown', e => {
    canvas.focus();
    const p = canvasPoint(e);
    if (e.button === 2) { cancel(); return; }
    if (e.button !== 0) return;
    if (state.screen === 'title') { if (inStart(p)) startHowTo(); return; }
    if (state.screen === 'howto') { activate(); return; }
    if (state.screen === 'ending') { activate(); return; }
    if (state.screen !== 'play') return;
    const S = sc().cur;
    if (S && S.t === 'choice' && S.revealed >= S.full) {          // click a choice button
      const i = (S.rects || []).findIndex(R => inRect(p, R));
      if (i >= 0 && NOW - S.lineT0 >= 350) { chooseOption(S, i); return; }
      return;
    }
    if (scriptActive()) { advanceScript(); return; }
    if (inRect(p, END_BTN)) { endTurnPressed(); return; }
    if (state.mode === 'menu' && state.menu) {
      const i = state.menu.rects.findIndex(R => inRect(p, R));
      if (i >= 0) { state.menu.idx = i; menuChoose(i); }
      return;
    }
    if (state.mode === 'forecast') { confirmForecast(); return; }
    if (p.y < MAP_H) {
      const c = cellFromPoint(p);
      state.cur.col = c.col; state.cur.row = c.row;
      activate();
    }
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  function copyVoiceChanges() {
    const txt = AUDIO.voice.report();
    state.tuneMsg = { t: NOW, text: txt ? AUDIO.voice.edits() + ' line(s) copied: paste them to Claude' : 'No changes yet' };
    if (!txt) return;
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch (e) { /* ignore */ } };
    try { navigator.clipboard.writeText(txt).catch(fallback); } catch (e) { fallback(); }
    console.log('VOICE GAIN CHANGES\n' + txt);
  }

  window.addEventListener('keydown', e => {
    const k = e.key;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();

    if (state.screen === 'title') { if (k === 'Enter' || k === ' ') startHowTo(); return; }
    if (state.screen === 'howto') {
      if (state.helpFromPlay) { if (k === 'Enter' || k === ' ' || k === 'Escape' || lower === 'h') { state.screen = 'play'; state.helpFromPlay = false; } }
      else if (k === 'Enter' || k === ' ') startGame();
      return;
    }
    if (state.screen === 'ending') { if (k === 'Enter' || k === ' ') activate(); return; }
    if (state.screen !== 'play') return;

    // Voice tuning mode (for testers): V on/off, then - / = quieter / louder, R replay, C copy the changes
    if (lower === 'v') { state.voiceTune = !state.voiceTune; return; }
    if (state.voiceTune && AUDIO.voice.current()) {
      let g = null;
      if (k === '-' || k === '_') g = AUDIO.voice.adjust(1 / 1.1);
      else if (k === '=' || k === '+') g = AUDIO.voice.adjust(1.1);
      else if (lower === 'r') { AUDIO.voice.replay(); return; }
      else if (lower === 'c') { copyVoiceChanges(); return; }
      if (g !== null) return;
    } else if (state.voiceTune && lower === 'c') { copyVoiceChanges(); return; }

    const S = sc().cur;
    if (S && S.t === 'choice') {                      // choice: Up/Down (or W/S, 1/2) then Enter
      if (S.revealed >= S.full) {
        if (['ArrowUp', 'ArrowLeft', 'w', 'a'].includes(k) || (k.length === 1 && ['w', 'a'].includes(lower))) S.sel = (S.sel + S.options.length - 1) % S.options.length;
        else if (['ArrowDown', 'ArrowRight'].includes(k) || ['s', 'd'].includes(lower)) S.sel = (S.sel + 1) % S.options.length;
        else if (k === '1') chooseOption(S, 0);
        else if (k === '2') chooseOption(S, 1);
      }
      if (k === 'Enter' || k === ' ') advanceScript();
      return;
    }
    if (scriptActive()) { if (k === 'Enter' || k === ' ') advanceScript(); return; }
    if (state.anim || state.combat) return;

    const move = { ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] }[lower === k ? k : lower];
    if (move && state.mode === 'menu' && state.menu) {          // up/down choose a menu item
      const n = state.menu.items.length;
      if (move[1] !== 0) state.menu.idx = (state.menu.idx + n + move[1]) % n;
      return;
    }
    if (move && state.mode !== 'forecast' && state.phase === 'player') {
      state.cur.col = clamp(state.cur.col + move[0], 0, COLS - 1);
      state.cur.row = clamp(state.cur.row + move[1], 0, ROWS - 1);
      return;
    }
    if (k === 'Enter' || k === ' ') { activate(); return; }
    if (k === 'Escape') { cancel(); return; }
    if (lower === 'm') AUDIO.toggleMute();
    if (lower === 'e') endTurnPressed();
    else if (lower === 'g') state.showGrid = !state.showGrid;
    else if (lower === 't') state.showTerrain = !state.showTerrain;
    else if (lower === 'h' && state.mode !== 'forecast') { state.screen = 'howto'; state.helpFromPlay = true; }
  });

  /* ------------------------------------------------------------------ *
   *  Drawing helpers
   * ------------------------------------------------------------------ */
  function text(str, x, y, o) {
    o = o || {};
    ctx.font = (o.style || 'normal') + ' ' + (o.weight || 'normal') + ' ' + (o.size || 24) + 'px ' + (o.font || F_BODY);
    ctx.fillStyle = o.color || '#fff';
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.base || 'alphabetic';
    ctx.fillText(str, x, y);
  }

  // Labels in the pixel font, numbers in the serif (Pixelify Sans draws a 5 that reads like an S at small sizes).
  function statRun(parts, x, y, labelSize, valueSize) {
    parts.forEach(([label, value, color]) => {
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      ctx.font = 'normal normal ' + labelSize + 'px ' + F_HUD;
      ctx.fillStyle = '#9aa0b4'; ctx.fillText(label, x, y);
      x += ctx.measureText(label).width + 6;
      ctx.font = 'normal normal ' + valueSize + 'px ' + F_BODY;
      ctx.fillStyle = color || '#f0f0f4'; ctx.fillText(String(value), x, y);
      x += ctx.measureText(String(value)).width + 18;
    });
  }

  // One row of the battle forecast: label on the left of a 270px block, number on the right.
  function blockRow(label, value, x, y, align, color) {
    const x0 = align === 'left' ? x : x - 270;
    text(label, x0, y, { size: 28, font: F_HUD, color: '#9aa0b4' });
    text(String(value), x0 + 270, y + 2, { size: 38, font: F_BODY, color: color || '#f0f0f4', align: 'right' });
  }

  function wrapLines(str, maxW, font) {
    ctx.font = font;
    const words = str.split(' ');
    const lines = [];
    let cur = '';
    words.forEach(w => {
      const t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function ellipse(cx, cy, rx, ry) { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); }

  // Draw (part of) a portrait. sx..sh is the source crop in the file's own pixels. Portrait art as drawn faces
  // LEFT; facing 'right' mirrors it (the crop is mirrored too so it lines up).
  function drawPortrait(name, sx, sy, sw, sh, dx, dy, dw, dh, facing) {
    const img = images[name];
    if (!img) return;
    if (facing === 'right') {
      ctx.save();
      ctx.translate(dx + dw, dy); ctx.scale(-1, 1);
      ctx.drawImage(img, img.width - sx - sw, sy, sw, sh, 0, 0, dw, dh);
      ctx.restore();
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    }
  }

  function frameIndex(def, t, phase) {
    const n = def.frames;
    const step = Math.floor((t / 1000) * IDLE_FPS) + phase;
    if (def.loop === 'pingpong') {
      const cycle = 2 * (n - 1);
      const k = step % cycle;
      return k < n ? k : cycle - k;
    }
    return step % n;
  }

  function hpBar(x, y, w, h, hp, max) {
    ctx.fillStyle = '#101018'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    const f = clamp(hp / max, 0, 1);
    ctx.fillStyle = f > 0.5 ? '#4fcf5a' : (f > 0.25 ? '#e6c03a' : '#e04646');
    ctx.fillRect(x, y, Math.round(w * f), h);
  }

  function inCombat(u) { return !!(state.combat && (state.combat.fc.att === u || state.combat.fc.def === u)); }

  function drawUnit(u, t) {
    const cd = CLASSES[u.cls], sd = SPRITES[u.cls];
    const sheet = (cd.tint && isEnemy(u) && tinted[u.cls]) || images[sd.img];
    if (!sheet) return;
    const x = u.dc * CELL + (u.ox || 0), y = u.dr * CELL + (u.oy || 0);
    const fw = sheet.width / sd.frames, fh = sheet.height;
    const f = frameIndex(sd, t, u.phase);
    const ringColor = isEnemy(u) ? RING_ENEMY : RING_PLAYER;
    const cx = x + CELL / 2, groundY = y + CELL - 8;
    const spent = u.team === 'player' && u.hasActed && !u.immobile && state.phase === 'player' && !state.over;

    ctx.save();
    ctx.globalAlpha = u.alpha;
    if (cd.flier) {                                   // grey shadow on the ground
      ctx.fillStyle = 'rgba(40,40,40,0.45)';
      ellipse(cx, groundY, 20, 6); ctx.fill();
    }
    ctx.lineWidth = 3;                                // allegiance ring
    ctx.strokeStyle = ringColor;
    ctx.globalAlpha = u.alpha * (spent ? 0.45 : 0.95);
    ellipse(cx, groundY, 27, 9); ctx.stroke();
    ctx.globalAlpha = u.alpha;
    if (spent) ctx.filter = 'grayscale(1) brightness(0.72)';   // already acted this phase
    const lift = cd.flier ? 6 : 0;
    if (u.facing !== NATIVE_FACING) {                 // art faces left; mirror it to face right
      ctx.translate(x + CELL, y - lift); ctx.scale(-1, 1);
      ctx.drawImage(sheet, f * fw, 0, fw, fh, 0, 0, CELL, CELL * (fh / fw));
    } else {
      ctx.drawImage(sheet, f * fw, 0, fw, fh, x, y - lift, CELL, CELL * (fh / fw));
    }
    ctx.restore();

    const focus = state.sel || unitAt(state.cur.col, state.cur.row);
    if (u.hp < u.maxHp || u === focus || inCombat(u)) {   // small health bar over the unit
      ctx.save(); ctx.globalAlpha = u.alpha;
      hpBar(x + 10, y - 2, CELL - 20, 5, u.hpShown, u.maxHp);
      ctx.restore();
    }
  }

  function drawRange() {
    if (state.mode === 'move' && state.sel && state.reach) {
      const enemy = isEnemy(state.sel) || !canAct(state.sel);
      const fill = enemy ? 'rgba(255,70,70,0.30)' : 'rgba(70,130,255,0.36)';
      const edge = enemy ? 'rgba(255,170,170,0.9)' : 'rgba(170,210,255,0.9)';
      state.reach.dist.forEach((_, k) => {
        const [c, r] = k.split(',').map(Number);
        if (!canEndAt(c, r)) return;
        ctx.fillStyle = fill; ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
        ctx.strokeStyle = edge; ctx.lineWidth = 2; ctx.strokeRect(c * CELL + 1, r * CELL + 1, CELL - 2, CELL - 2);
      });
      const { col, row } = state.cur;                 // path preview to the hovered cell
      if (canAct(state.sel) && canEndAt(col, row)) {
        const pts = [{ col: state.sel.col, row: state.sel.row }].concat(pathTo(col, row));
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        pts.forEach((p, i) => { const px = p.col * CELL + CELL / 2, py = p.row * CELL + CELL / 2; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
        ctx.stroke();
      }
    }
    if ((state.mode === 'target') && state.targets) {   // red squares on everything the unit can hit
      const pulse = 0.5 + 0.5 * Math.sin(NOW / 160);
      state.targets.forEach(t => {
        ctx.fillStyle = 'rgba(255,60,60,' + (0.28 + 0.14 * pulse) + ')';
        ctx.fillRect(t.col * CELL, t.row * CELL, CELL, CELL);
        ctx.strokeStyle = 'rgba(255,190,190,0.95)'; ctx.lineWidth = 3;
        ctx.strokeRect(t.col * CELL + 2, t.row * CELL + 2, CELL - 4, CELL - 4);
      });
    }
  }

  function drawGrid() {
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) { ctx.moveTo(c * CELL + 0.5, 0); ctx.lineTo(c * CELL + 0.5, MAP_H); }
    for (let r = 0; r <= ROWS; r++) { ctx.moveTo(0, r * CELL + 0.5); ctx.lineTo(W, r * CELL + 0.5); }
    ctx.stroke();
  }

  function drawTerrainView() {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const info = TERRAIN_INFO[TERRAIN[r][c]];
      ctx.globalAlpha = 0.5; ctx.fillStyle = info.color; ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
      ctx.globalAlpha = 1;
      if (!info.passable) {
        ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(c * CELL + 14, r * CELL + 14); ctx.lineTo(c * CELL + CELL - 14, r * CELL + CELL - 14);
        ctx.moveTo(c * CELL + CELL - 14, r * CELL + 14); ctx.lineTo(c * CELL + 14, r * CELL + CELL - 14);
        ctx.stroke();
      }
    }
  }

  function drawSelector(t) {
    const { col, row } = state.cur;
    const x = col * CELL, y = row * CELL;
    const s = selectorState(col, row);
    const m = images['mouse' + s.mouse], c = images['cursor' + s.cursor];
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';             // faint dark halo so the white brackets read on sand and grass
    ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
    if (m) {
      const fw = m.width / 2;
      ctx.drawImage(m, (Math.floor(t / MOUSE_FRAME_MS) % 2) * fw, 0, fw, m.height, x, y, CELL, CELL);
    }
    if (c) ctx.drawImage(c, x, Math.max(0, y + CURSOR_DY));
    ctx.restore();
  }

  /* ---- combat effects drawn on the map ---- */
  function drawFx() {
    const c = state.combat;
    if (c) {
      const s = c.strikes[c.i];
      if (s && c.t0 !== null) {
        const e = NOW - c.t0;
        const a = s.a, d = s.d;
        const ax = a.dc * CELL + CELL / 2, ay = a.dr * CELL + CELL / 2 - 4;
        const dx = d.dc * CELL + CELL / 2, dy = d.dr * CELL + CELL / 2 - 4;
        if (s.ranged && e < LUNGE_MS) {               // arrow in flight
          const k = e / LUNGE_MS;
          const px = ax + (dx - ax) * k, py = ay + (dy - ay) * k;
          const ang = Math.atan2(dy - ay, dx - ax);
          ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
          ctx.strokeStyle = '#f2e6c0'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(10, 0); ctx.stroke();
          ctx.fillStyle = '#f2e6c0'; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(6, -5); ctx.lineTo(6, 5); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
        if (c.impacted && s.hit) {                    // slash (crit: bigger, gold, doubled)
          const p = clamp((NOW - c.impactT) / (s.crit ? 440 : 280), 0, 1);
          const L = s.crit ? 58 : 34;
          ctx.save(); ctx.translate(dx, dy);
          ctx.lineCap = 'round';
          const slash = (angle, delay, w, color) => {
            const q = clamp((p - delay) / (1 - delay), 0, 1);
            if (q <= 0) return;
            ctx.save(); ctx.rotate(angle);
            ctx.globalAlpha = 1 - q * q; ctx.strokeStyle = color; ctx.lineWidth = w;
            const head = -L + 2 * L * Math.min(1, q * 2.2);
            ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(head, 0); ctx.stroke();
            ctx.restore();
          };
          if (s.crit) {
            ctx.globalAlpha = (1 - p) * 0.55; ctx.fillStyle = '#fff3b0';
            ctx.beginPath(); ctx.arc(0, 0, 46 + 30 * p, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
            slash(-Math.PI / 4, 0, 10, '#ffd24a'); slash(Math.PI / 4, 0.25, 10, '#ffe98a'); slash(0, 0.45, 6, '#ffffff');
          } else {
            slash(-Math.PI / 4, 0, 6, '#ffffff');
          }
          ctx.restore();
        }
      }
    }
    for (let i = floaters.length - 1; i >= 0; i--) {   // floating numbers
      const f = floaters[i];
      const k = (NOW - f.t0) / f.dur;
      if (k >= 1) { floaters.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      ctx.font = 'normal bold ' + f.size + 'px ' + F_HEAD;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const yy = f.y - 36 * k;
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(f.text, f.x, yy);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, yy);
      ctx.restore();
    }
  }

  /* ---- action menu (Attack / Talk / Wait) ---- */
  function drawMenu() {
    const m = state.menu;
    if (!m) return;
    const u = m.unit;
    const w = 190, itemH = 46, h = m.items.length * itemH + 16;
    let x = (u.col + 1) * CELL + 10;
    if (x + w > W - 10) x = u.col * CELL - w - 10;
    let y = clamp(u.row * CELL - 8, 6, MAP_H - h - 6);
    ctx.fillStyle = 'rgba(10,10,18,0.94)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
    m.rects = [];
    m.items.forEach((it, i) => {
      const R = { x: x + 8, y: y + 8 + i * itemH, w: w - 16, h: itemH - 4 };
      m.rects.push(R);
      if (i === m.idx) { ctx.fillStyle = 'rgba(185,154,82,0.32)'; ctx.fillRect(R.x, R.y, R.w, R.h); }
      text((i === m.idx ? '▶ ' : '   ') + it.label, R.x + 12, R.y + R.h / 2 + 1, { size: 28, font: F_HUD, color: i === m.idx ? '#f2e3b8' : '#c8c8d4', base: 'middle' });
    });
  }

  /* ---------------- HUD ---------------- */
  function objectiveText() {
    if (state.act === 2) return 'Defeat the King';
    if (state.sealed) return 'Defeat the Desert Princess';
    if (state.voices >= 3) return 'Speak with the Desert Princess';
    return 'Eliminate the desert people';
  }

  function drawHUD() {
    ctx.fillStyle = '#0b0b10'; ctx.fillRect(0, HUD_Y, W, H - HUD_Y);
    ctx.fillStyle = '#b99a52'; ctx.fillRect(0, HUD_Y, W, 3);

    const focus = state.sel || unitAt(state.cur.col, state.cur.row);
    const px = 24, py = HUD_Y + 8, ps = 104;
    ctx.fillStyle = '#16161e'; ctx.fillRect(px, py, ps, ps);
    if (focus) {
      const def = CLASSES[focus.cls];
      drawPortrait(def.portrait, 64, 0, 384, 384, px, py, ps, ps, focus.side === 'desert' ? 'right' : 'left');   // desert units face right
      ctx.strokeStyle = isEnemy(focus) ? RING_ENEMY : RING_PLAYER; ctx.lineWidth = 3; ctx.strokeRect(px, py, ps, ps);
      const name = def.name || (sideLabel(focus.side) + ' ' + def.label);
      text(name, 146, HUD_Y + 32, { size: 30, font: F_HUD, color: '#f2e3b8' });
      text(def.label + ' · ' + (isEnemy(focus) ? 'Enemy' : (focus.immobile ? 'Ally (holds position)' : 'Ally')), 146, HUD_Y + 56, { size: 20, font: F_HUD, color: '#b8bccc' });
      hpBar(146, HUD_Y + 66, 150, 12, focus.hpShown, focus.maxHp);
      statRun([['HP', focus.hp + '/' + focus.maxHp]], 306, HUD_Y + 78, 20, 26);
      statRun([['ATK', focus.atk], ['DEF', focus.def], ['SPD', focus.spd], ['CONV', focus.conv], ['MOV', moveBudget(focus)]], 146, HUD_Y + 108, 20, 26);
    } else {
      ctx.strokeStyle = '#3a3a48'; ctx.lineWidth = 2; ctx.strokeRect(px, py, ps, ps);
      text('No unit selected', 146, HUD_Y + 50, { size: 28, font: F_HUD, color: '#a8a8b8' });
      text('Hover or click a unit', 146, HUD_Y + 82, { size: 20, font: F_HUD, color: '#7c7c8c' });
    }

    // centre: objective + voices heard
    const cx = 800;
    text('OBJECTIVE', cx, HUD_Y + 34, { size: 18, font: F_HUD, color: '#b99a52' });
    text(objectiveText(), cx, HUD_Y + 64, { size: 26, font: F_HUD, color: '#e8e8f0' });
    text('Voices heard', cx, HUD_Y + 102, { size: 24, font: F_HUD, color: '#f2e3b8' });
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(cx + 170 + i * 34, HUD_Y + 94, 11, 0, Math.PI * 2);
      ctx.fillStyle = i < state.voices ? '#f2c24a' : '#2a2a36'; ctx.fill();
      ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 2; ctx.stroke();
    }
    text(state.voices + '/3', cx + 282, HUD_Y + 102, { size: 24, font: F_HUD, color: '#f2e3b8' });

    // right: act label, phase, terrain under the cursor, End Turn
    const tinfo = TERRAIN_INFO[terrainAt(state.cur.col, state.cur.row)];
    const rx = 1230;
    text(state.act === 1 ? 'ACT I' : 'ACT II', rx, HUD_Y + 38, { size: 32, font: F_HEAD, weight: 'bold', color: '#f2e3b8' });
    text(state.phase === 'player' ? 'Player Phase' : 'Enemy Phase', rx, HUD_Y + 66, { size: 22, font: F_HUD, color: state.phase === 'player' ? '#8fb4ff' : '#ff8f8f' });
    text('Terrain: ' + tinfo.name + (tinfo.passable ? '' : ' (blocked)'), rx, HUD_Y + 92, { size: 20, font: F_HUD, color: '#b8bccc' });
    if (tinfo.note) text(tinfo.note, rx + 215, HUD_Y + 92, { size: 22, font: F_BODY, style: 'italic', color: '#b8bccc' });
    text('Esc: back · E: end phase · H: help · M: mute', rx, HUD_Y + 114, { size: 16, font: F_HUD, color: '#7c7c8c' });

    const can = state.phase === 'player' && !busy() && (state.mode === 'idle' || state.mode === 'move') && !state.over;
    const hot = can && inRect({ x: state.mouseX, y: state.mouseY }, END_BTN);
    ctx.fillStyle = can ? (hot ? '#c9a95a' : '#8a6f32') : '#2a2a34';
    ctx.fillRect(END_BTN.x, END_BTN.y, END_BTN.w, END_BTN.h);
    ctx.strokeStyle = can ? '#f2e3b8' : '#4a4a58'; ctx.lineWidth = 3; ctx.strokeRect(END_BTN.x, END_BTN.y, END_BTN.w, END_BTN.h);
    text('End Turn', END_BTN.x + END_BTN.w / 2, END_BTN.y + END_BTN.h / 2 + 1, { size: 32, font: F_HUD, color: can ? '#14110a' : '#6c6c7c', align: 'center', base: 'middle' });
  }

  /* ---------------- Dialogue overlay ---------------- */
  function drawNameTab(name, side, x) {
    ctx.font = 'normal bold 28px ' + F_HEAD;
    const w = Math.max(220, ctx.measureText(name).width + 48);
    const tx = side === 'left' ? x : x - w;
    ctx.fillStyle = '#b99a52'; ctx.fillRect(tx, BOX.y - 24, w, 46);
    text(name, tx + w / 2, BOX.y - 1, { size: 28, font: F_HEAD, weight: 'bold', color: '#14110a', align: 'center' });
  }

  function drawPortraitsUnderBox() {
    ['left', 'right'].forEach(side => {
      const sl = state.slots[side];
      if (!sl.img || sl.alpha <= 0.01) return;
      const size = 640;
      const x = side === 'left' ? 70 : W - 70 - size;
      ctx.save(); ctx.globalAlpha = sl.alpha;
      drawPortrait(sl.img, 0, 0, 512, 512, x, BOX.y + 70 - size, size, size, sl.facing);   // bust sits on the box
      ctx.restore();
    });
  }

  function drawDialogue() {
    const S = sc().cur;
    const showing = S && (S.t === 'dlg' || S.t === 'choice');
    const anyPortrait = state.slots.left.alpha > 0.01 || state.slots.right.alpha > 0.01;
    if (!showing && !anyPortrait) return;
    ctx.fillStyle = 'rgba(0,0,0,' + (showing ? 0.42 : 0.2) + ')'; ctx.fillRect(0, 0, W, MAP_H);
    drawPortraitsUnderBox();
    if (!showing) return;
    const line = S.t === 'dlg' ? S.lines[S.li] : S.line;
    ctx.fillStyle = '#0e0e16'; ctx.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);   // opaque, so the bust's bottom edge is hidden
    ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 3; ctx.strokeRect(BOX.x, BOX.y, BOX.w, BOX.h);
    const meta = S.meta;
    let tx = BOX.x + 50, maxW = 1100;
    if (meta) {
      if (meta.side === 'left') { tx = 740; maxW = 1080; }
      drawNameTab(meta.name, meta.side, meta.side === 'left' ? 70 : W - 70);
    } else { tx = BOX.x + 80; maxW = BOX.w - 160; }
    const font = (line.italic ? 'italic' : 'normal') + ' normal 34px ' + F_BODY;
    const lines = wrapLines(line.text, maxW, font);
    let remaining = S.revealed;
    lines.forEach((ln, i) => {
      if (remaining <= 0) return;
      const shown = ln.slice(0, remaining);
      remaining -= ln.length + 1;
      text(shown, tx, BOX.y + 78 + i * 40, { size: 34, style: line.italic ? 'italic' : 'normal', color: '#f0f0f4' });
    });
    if (state.voiceTune) {
      const vid = line.id || '(no id)';
      const has = line.id && AUDIO.voice.has(line.id);
      text('VOICE ' + vid + '   volume x' + AUDIO.voice.gain(line.id).toFixed(2) + (has ? '' : '  (no recording yet)'), BOX.x + 20, BOX.y + BOX.h - 40, { size: 22, font: F_HUD, color: '#7e8cff' });
      text('[-] quieter  [=] louder  [R] replay  [C] copy  [V] close', BOX.x + 20, BOX.y + BOX.h - 14, { size: 18, font: F_HUD, color: '#7e8cff' });
      if (state.tuneMsg && NOW - state.tuneMsg.t < 4000) text(state.tuneMsg.text, BOX.x + BOX.w - 20, BOX.y + 24, { size: 22, font: F_HUD, color: '#ffd24a', align: 'right' });
    }
    if (S.t === 'dlg') {
      if (S.revealed >= S.full && Math.floor(NOW / 450) % 2 === 0) text('▼', BOX.x + BOX.w - 40, BOX.y + BOX.h - 16, { size: 26, font: F_HUD, color: '#b99a52', align: 'right' });
      if (!state.voiceTune) text('Enter / Space / click', BOX.x + BOX.w - 80, BOX.y + BOX.h - 18, { size: 20, font: F_HUD, color: '#6c6c7c', align: 'right' });
    } else if (S.revealed >= S.full) {                 // choice buttons
      S.rects = [];
      const bw = 380, bh = 58, gap = 40;
      const total = S.options.length * bw + (S.options.length - 1) * gap;
      let bx = meta && meta.side === 'left' ? 740 : BOX.x + 50;
      if (bx + total > BOX.x + BOX.w - 20) bx = BOX.x + BOX.w - 20 - total;
      S.options.forEach((o, i) => {
        const R = { x: bx + i * (bw + gap), y: BOX.y + BOX.h - 74, w: bw, h: bh };
        S.rects.push(R);
        const on = i === S.sel;
        const hover = inRect({ x: state.mouseX, y: state.mouseY }, R);
        if (hover) S.sel = i;
        ctx.fillStyle = on ? '#c9a95a' : '#241f12'; ctx.fillRect(R.x, R.y, R.w, R.h);
        ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 3; ctx.strokeRect(R.x, R.y, R.w, R.h);
        text((i + 1) + '  ' + o.label, R.x + R.w / 2, R.y + R.h / 2 + 1, { size: 30, font: F_HUD, color: on ? '#14110a' : '#f2e3b8', align: 'center', base: 'middle' });
      });
    }
  }

  function drawBanner() {
    const S = sc().cur;
    if (!S || S.t !== 'banner' || S.t0 === null || S.t0 === undefined) return;
    const e = NOW - S.t0, ms = S.ms || 1200;
    const a = Math.min(1, e / 260) * Math.min(1, (ms - e) / 320);
    if (a <= 0) return;
    ctx.save();
    const art = !USE_PHASE_ART ? null : S.text === 'ENEMY PHASE' ? images.enemyPhase : S.text === 'PLAYER PHASE' ? images.playerPhase : null;   // art off by default (v7 look)
    ctx.globalAlpha = a * (art ? 0.9 : 0.78); ctx.fillStyle = art ? '#f1ead6' : '#000'; ctx.fillRect(0, 380, W, 200);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#b99a52'; ctx.fillRect(0, 380, W, 3); ctx.fillRect(0, 577, W, 3);
    if (art) { const h = 190, w = art.width * h / art.height; ctx.drawImage(art, (W - w) / 2, 480 - h / 2, w, h); ctx.restore(); return; }
    text(S.text, W / 2, S.sub ? 500 : 505, { size: 84, font: F_HEAD, weight: 'bold', color: S.text.indexOf('ENEMY') === 0 ? '#ff9a9a' : '#f2e3b8', align: 'center' });
    if (S.sub) text(S.sub, W / 2, 548, { size: 30, font: F_BODY, style: 'italic', color: '#d8d0b8', align: 'center' });
    ctx.restore();
  }

  /* ---------------- Battle forecast (Fire Emblem style) ---------------- */
  function portraitOf(u) { return CLASSES[u.cls].portrait; }

  function drawForecast() {
    const f = state.forecast;
    if (!f) return;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, MAP_H);
    let left = f.att, right = f.def;                       // desert on the left; same side: whoever stands further left
    if (f.att.side === 'forest' && f.def.side === 'desert') { left = f.def; right = f.att; }
    else if (f.att.side === f.def.side && f.att.col > f.def.col) { left = f.def; right = f.att; }
    const size = 600;
    drawPortrait(portraitOf(left), 0, 0, 512, 512, 70, BOX.y + 70 - size, size, size, 'right');
    drawPortrait(portraitOf(right), 0, 0, 512, 512, W - 70 - size, BOX.y + 70 - size, size, size, 'left');
    ctx.fillStyle = '#0e0e16'; ctx.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
    ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 3; ctx.strokeRect(BOX.x, BOX.y, BOX.w, BOX.h);

    const column = (u, x, align) => {
      const info = u === f.att ? f.atk : f.ctr;
      const name = CLASSES[u.cls].name || (sideLabel(u.side) + ' ' + CLASSES[u.cls].label);
      text(name, x, BOX.y + 56, { size: 36, font: F_HUD, color: '#f2e3b8', align });
      const bx = align === 'left' ? x : x - 320;
      hpBar(bx, BOX.y + 74, 320, 16, u.hp, u.maxHp);
      blockRow('HP', u.hp + ' / ' + u.maxHp, x, BOX.y + 124, align);
      if (info) {
        blockRow('HIT', info.hit + '%', x, BOX.y + 164, align);
        blockRow('DMG', info.dmg, x, BOX.y + 200, align, '#ff9a9a');
        blockRow('CRIT', info.crit + '%', x, BOX.y + 236, align, '#ffd24a');
      } else {
        text('Cannot counter', x, BOX.y + 180, { size: 28, font: F_HUD, color: '#8a8a9a', align });
        text('(out of its range)', x, BOX.y + 214, { size: 22, font: F_BODY, style: 'italic', color: '#8a8a9a', align });
      }
    };
    column(left, BOX.x + 40, 'left');
    column(right, BOX.x + BOX.w - 40, 'right');

    text('BATTLE', W / 2, BOX.y + 62, { size: 40, font: F_HEAD, weight: 'bold', color: '#f2e3b8', align: 'center' });
    const attName = CLASSES[f.att.cls].name || (sideLabel(f.att.side) + ' ' + CLASSES[f.att.cls].label);
    text(attName + ' attacks' + (f.dist === 2 ? ' from range' : ''), W / 2, BOX.y + 104, { size: 24, font: F_HUD, color: '#b8bccc', align: 'center' });
    [f.att, f.def].forEach((u, i) => {
      if (terrainAt(u.col, u.row) === 'O') text((u === f.att ? 'Attacker' : 'Defender') + ' stands on a Dodge tile (+' + RULES.dodgeBonus + ' evasion)', W / 2, BOX.y + 134 + i * 26, { size: 20, font: F_HUD, color: '#ffb060', align: 'center' });
    });
    text('Enter / click: Attack', W / 2, BOX.y + 206, { size: 26, font: F_HUD, color: '#f2e3b8', align: 'center' });
    text('Esc / right-click: Back', W / 2, BOX.y + 236, { size: 22, font: F_HUD, color: '#7c7c8c', align: 'center' });
  }

  /* ---------------- Screens ---------------- */
  function drawTitle() {
    if (images.titleScreen) ctx.drawImage(images.titleScreen, 0, 0, W, H);
    if (inStart({ x: state.mouseX, y: state.mouseY })) {
      ctx.fillStyle = '#b99a52'; ctx.fillRect(832, 730, 200, 4);
    }
  }

  function drawHowTo() {
    if (state.helpFromPlay) { drawPlay(NOW); } else if (images.titleScreen) ctx.drawImage(images.titleScreen, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.84)'; ctx.fillRect(0, 0, W, H);
    const x = 330, y = 50, w = 1260, h = 980;
    ctx.fillStyle = '#10101a'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#b99a52'; ctx.lineWidth = 4; ctx.strokeRect(x, y, w, h);
    text('HOW TO PLAY', W / 2, y + 78, { size: 56, font: F_HEAD, weight: 'bold', color: '#f2e3b8', align: 'center' });

    const L = x + 60;
    let yy = y + 142;
    const head = s => { text(s, L, yy, { size: 22, font: F_HUD, color: '#7e8cff' }); yy += 38; };
    const row = (label, desc) => { text(label, L, yy, { size: 28, font: F_HUD, color: '#b99a52' }); text(desc, L + 300, yy, { size: 29, color: '#e6e6ee' }); yy += 40; };
    head('CONTROLS');
    row('Move the cursor', 'Mouse, or Arrow keys / WASD');
    row('Select / confirm', 'Click, or Space / Enter');
    row('Cancel / go back', 'Right-click, or Esc');
    row('End your phase', 'End Turn button, or E');
    row('Help', 'H opens this screen again');
    yy += 10;
    head('YOUR TURN');
    row('1. Pick a unit', 'Click one of your units (blue ring)');
    row('2. Move it', 'Click a highlighted cell, or click the unit again to stay');
    row('3. Act', 'Choose Attack or Wait. Attacking ends its turn.');
    row('Battle screen', 'Shows hit chance, damage and crit for both sides');
    yy += 10;
    head('GOOD TO KNOW');
    row('Reach', 'Archers hit exactly 2 cells away; everyone else, adjacent');
    row('Speed', 'Fast units are harder to hit; slow units miss more');
    row('Conviction', 'Chance of a critical hit (double damage)');
    row('Terrain', 'Healing tile: +15% HP each phase. Dodge tile: +10 evasion');
    row('Blocking', 'Units cannot walk through other units');
    row('Rings', 'Blue = your side · Red = enemy · greyed = already acted');
    text(state.helpFromPlay ? 'Click or press Enter to return' : 'Click or press Enter to begin', W / 2, y + h - 28, { size: 30, font: F_HEAD, weight: 'bold', color: '#f2e3b8', align: 'center' });
  }

  function drawPlay(t) {
    ctx.save();
    if (state.shake) {                                // short screen shake on a critical hit
      const e = NOW - state.shake.t0;
      if (e > state.shake.dur) state.shake = null;
      else { const k = 1 - e / state.shake.dur; ctx.translate(Math.sin(e * 0.9) * 7 * k, Math.cos(e * 1.3) * 5 * k); }
    }
    if (images.Map) ctx.drawImage(images.Map, 0, 0, W, H);
    if (state.showTerrain) drawTerrainView();
    drawRange();
    units.slice().sort((a, b) => a.dr - b.dr).forEach(u => drawUnit(u, t));
    drawFx();
    if (state.showGrid) drawGrid();
    ctx.restore();
    drawMenu();
    drawForecast();
    drawDialogue();
    drawBanner();
    drawHUD();
    const quiet = scriptActive() || state.anim || state.combat || state.phase !== 'player' || state.mode === 'forecast' || state.mode === 'menu';
    if (!quiet || state.mode === 'target') drawSelector(t);
  }

  function drawEnding() {
    const E = state.ending;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (!E) return;
    const info = DIALOGUE.endings[E.n];
    const a = clamp((NOW - E.t0) / 1500, 0, 1);
    ctx.save(); ctx.globalAlpha = a;
    text(info.sub, W / 2, 400, { size: 32, font: F_HUD, color: '#b99a52', align: 'center' });
    text(info.title, W / 2, 500, { size: 88, font: F_HEAD, weight: 'bold', color: '#f2e3b8', align: 'center' });
    ctx.fillStyle = '#b99a52'; ctx.fillRect(W / 2 - 300, 540, 600, 3);
    if (NOW - E.t0 > 1800) text('Click or press Enter to play again', W / 2, 700, { size: 32, font: F_BODY, style: 'italic', color: '#d8d0b8', align: 'center' });
    ctx.restore();
  }

  function drawLoading() {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (failed.length) {
      text('Some files did not load:', W / 2, 400, { size: 40, weight: 'bold', color: '#ff8a8a', align: 'center' });
      failed.forEach((f, i) => text(f, W / 2, 470 + i * 40, { size: 30, color: '#ffffff', align: 'center' }));
      text('Check the file names in the assets folder (they are case-sensitive).', W / 2, 500 + failed.length * 40 + 30, { size: 26, color: '#a0a0b0', align: 'center' });
    } else {
      text('Loading…', W / 2, H / 2, { size: 48, color: '#f2e3b8', align: 'center' });
    }
  }

  /* ------------------------------------------------------------------ *
   *  Main loop
   * ------------------------------------------------------------------ */
  let lastNow = null;
  function frame(now) {
    requestAnimationFrame(frame);                    // schedule the next frame first, so one bad frame can never stop the game
    const dt = lastNow === null ? 16 : clamp(now - lastNow, 0, 100);
    lastNow = now; NOW = now;
    try {
      if (state.screen === 'play') {
        updateAnim(now);
        updateCombat(now);
        updateScript(now, dt);
        units.forEach(u => {                         // smooth bars, fade-ins
          const d = u.hp - u.hpShown;
          u.hpShown = Math.abs(d) < 0.05 ? u.hp : u.hpShown + d * Math.min(1, dt / 130);
          if (!u.fading && !u.dead && u.alpha < 1) u.alpha = Math.min(1, u.alpha + dt / 700);
        });
        aiTick();
      }
      ctx.imageSmoothingEnabled = false;             // keep pixel art crisp
      switch (state.screen) {
        case 'loading': drawLoading(); break;
        case 'title': drawTitle(); break;
        case 'howto': drawHowTo(); break;
        case 'play': drawPlay(now); break;
        case 'ending': drawEnding(); break;
      }
    } catch (err) {
      console.error('Frame error (recovered):', err);
      state.combat = null;
      units.forEach(u => { u.ox = 0; u.oy = 0; });
      finishAnim();                                  // never leave a half-finished move blocking input
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.filter = 'none';   // reset drawing state
    }
  }

  drawLoading();
  loadAll().then(() => {
    if (failed.length) { state.screen = 'loading'; return; }
    buildTintedSheets();
    newGame();
    state.screen = 'title';
  });
  requestAnimationFrame(frame);

  // handy for debugging in the console, and used by the automated tests
  window.__game = { AUDIO,
    state, RULES, CLASSES, DIALOGUE,
    get units() { return units; }, images,
    api: { newGame, startGame, startAct2, engage, startCombat, buildForecast, strikeInfo, planEnemy, startEnemyPhase,
           deathSteps, runScript, advanceScript, selectUnit, moveThenMenu, beginMenu, menuChoose, finishAction, makeUnit,
           healSide, computeReach, targetsFromCell, moveBudget, updatePrinceConv, busy, scriptActive, openForecast, confirmForecast },
  };
})();
