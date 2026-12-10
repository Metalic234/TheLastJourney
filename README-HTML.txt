THE LAST JOURNEY — Browser Edition
==================================

Version 2.2.16 — the same number the Android and Windows builds carry.

The full game, in a canvas. index.html, styles.css and the ES modules in
src/ are the whole thing: no build step, no dependencies, no network, no
install. The same source is bundled into the Android and Windows builds, so
this folder is the version every other one is cut from.

RUN IT
------
Browsers refuse to load ES modules from a bare file:// page, so serve the
folder and open it over http:

  python3 -m http.server 8000
  # then open http://localhost:8000/

Any static server will do (npx serve, php -S, a web server on a real host).
The page is index.html at the root. The canvas is 480x270 and is scaled to
the window in whole steps, so it stays sharp; resizing keeps the pixel grid
square.

If the keyboard seems dead, click the page once: the game focuses the
window on click, and audio may only start after an interaction.

CONTROLS
--------
  Left/Right or A/D     walk
  Up / W / Space        jump (hold in mid-air to glide once learned)
  Down / S              duck
  E or Enter            interact / talk / collect / continue
  Shift or J            hold to run (from the first step); tap to dash
                        once Blue and Brown have awakened it
  X                     white shards (once unlocked)
  C                     light beam (hold; once unlocked)
  K                     sit above the ghosts (first-road gift)
  F                     fly with the ghosts (first-road gift)
  P or Escape           pause
  M                     mute / unmute
  R                     restart (while paused)

The pause screen is a menu: RESUME, SAVE GAME, RESTART THIS ROAD, SOUND,
QUIT TO THE MENU. W/S or the arrows choose, E takes a row, ESC steps back
out.

THE MAIN MENU
-------------
The game opens on a menu now, over the title art: START NEW, LOAD, OPTIONS
and EXIT. W/S or the arrows choose, E takes a row.

- LOAD brings back the road she saved: the stage, the spot she stood on,
  her souls, memories, wares and breath — and the road itself: the fallen
  stay fallen, a hurt keeper keeps its wounds, and the purse is not refilled.
  It reads EMPTY until a road has been kept.
- SAVE GAME is in the pause menu. Pause a road, choose SAVE GAME, and that
  is the road LOAD returns to. There is one slot; saving replaces it.
- OPTIONS holds SOUND and DEVELOPER MODE. Developer mode asks for a
  three-digit code: 234. The right code opens STAGE SELECT, a window with
  every road and THE STONE GARDEN on it. Pick one and it begins at once,
  with endless souls — the purse never empties and the stall still sells.
  Choose DEVELOPER MODE again to switch it off.
- EXIT closes the window. Browsers will not let a page close itself, so
  here it shows THE ROAD ENDS HERE; ESC walks back in.

The save lives in the browser's localStorage under thelastjourney.save.v1;
clearing site data clears the saved road.

THE ROADS
---------
Nine roads and then the last stage, in order:

  THE ENCHANTED FOREST      spiders, and the first of the powers
  THE FORGOTTEN DESERT      black dogs
  THE FROZEN MOUNTAIN       THE SNOW GIANT, and the glide
  THE LOST CIVILIZATION     THE TIGER OF THE RUINS
  THE LAST CITY             the street where Blue and Brown wait
  THE LAST PORT             the harbour where the voyage begins
  THE MAINLAND DESERT       dogs and crabs
  THE GREEN CLIFFS          THE WATER DRAGON on its plank bridge
  THE VERDANT WILDS         THE FOREST FAIRY, THE LOVE GODDESS and
                            THE OCEAN RAGE GOD, one after another
  THE STONE GARDEN          the last stage, seen from above: four-way
                            walking, three keepers behind her, and RED
                            and YELLOW waiting together at the gate

Every road pays 35 to 80 souls, split across the memories and bots standing
on it; one pickup in two hundred is a lone hundred instead. Souls never
vanish between roads.

THE PEDDLER
-----------
A stall stands at the start of every road. A/D or the arrows choose, E buys,
Esc leaves.

A buy lands hard: the window jumps, the frame flashes gold and a ring comes
off the row she paid for. What is already hers is impossible to mistake —
the row keeps its own colour, carries a lit pip and a diamond, and reads
OWNED (or WHOLE for a ward already filled). The wares she carries also sit
as coloured pips beside her breath bar, so the road shows what the stall
sold her.

  A WARD OF HER OWN     50 souls  a shield bar that takes the first blow;
                                  it is spent, not mended, and only the
                                  stall fills it again
  FIRE IN HER X         50 souls  +15 percent, and the foe burns
  ICE IN HER X          50 souls  +14 percent, and the cold slows it
  ELECTRIC IN HER X     50 souls  +18 percent, and the charge jumps
  AUTOMATIC GUARDIAN   150 souls  two shadows kill nearby bots by themselves
  REFILL HER HEALTH     10 souls  fills her hearts again

Any two elements mix (hot mist, plasma, storm); all three vaporize. Her
hearts run purple at full, then blue, green, yellow, orange, red, and black
when there is nothing left. Wounds carry from road to road; a retry after
death starts that road with a whole bar.

THE WILDS' THREE KEEPERS
------------------------
One glade, three fights. Killing one does not open the road: the next steps
out of the green as the one before it falls, and the weather the fallen one
left behind goes with it.

  THE FOREST FAIRY (170)   poisoned arrows out of the canopy over wherever
                           she stands; a house-sized fireball rolled along
                           the ground; two shadow copies that each loose an
                           arrow. Only the bright one takes a shard.
  THE LOVE GODDESS (190)   three hearts in a fan aimed at her chest, and a
                           poisoned kiss lobbed over it. Jump the fan, step
                           aside from the kiss.
  THE OCEAN RAGE GOD (230) the great wave; the tornado; the rain of fishes.

What the tide actually does, as src/game.js has it:

  THE GREAT WAVE    a wall of water that runs the glade low for 14. One
                    jump clears the crest.
  THE TORNADO       a column cast fifty pixels in front of him that walks
                    after her at thirty-two pixels a second for five and a
                    half seconds, taking 5 every seven tenths of a second
                    it is within twenty-six pixels of her. No jump answers
                    it; walking out of it does.
  THE RAIN OF FISH  ten fish scattered across the glade, 7 each, falling
                    with a little drift.

He gathers for a second and casts roughly every two and a half seconds —
the slowest of the three — but the tornado stands for five and a half
seconds and the wave runs on, so his weathers overlap. Every attack still
has its answer.

THE STONE GARDEN
----------------
The journey does not end on the last road. Past the wilds' three keepers
the screen turns to look down on a walled garden, and for the first time
she can walk all four ways: the arrows (or WASD) move her up, down, left
and right, and there is no jump to make.

The ground is warm brown. A worn path winds from where she arrives to the
gate in the far corner; green and red bushes stand across the earth and
dark brown stones are scattered over it. The stones are solid, the bushes
part for her. The three who followed her here walk behind her in a line —
the two shadow knights and the brown one who held the last street, who is
her third protector now.

RED AND YELLOW WAIT AT THE GATE. The two who fled the last street are
standing under it, and neither waits their turn this time: red is stronger
than anything on the roads and yellow keeps her range and throws, both on
their own clocks, with a bar each at the top of the screen.

Her X is the one way she fights here, and it is not hers alone. Every shard
leaves her with a white halo, and that halo is the three keepers: one press
is the girl and the ghosts together, and it hits harder than her hand alone.

Red throws one big ball of fire instead of charging. It turns with her, so
no step of hers gets away from it. The keepers answer with a pale ward held
over her: the ball breaks on it and her breath drops by almost nothing. The
ward flares white each time it takes the fire.

The brown one does not wait for the others. While yellow is in sight it
strikes at him on its own clock, a thick line of earth-light from behind her
shoulder to the yellow bar.

The gate is barred until both bars are empty; her own ward still takes the
first blow.

With both of them down the bars come off the gate and it opens. Walk into
THE LAST GATE and the journey ends. There is nothing past it.

FILES
-----
  index.html            the page: one canvas, 480x270
  styles.css            page and canvas sizing
  src/main.js           boots the game and scales the canvas to the window
  src/game.js           the engine: physics, combat, bosses, drawing
  src/levels.js         the nine roads, their bot layouts and their keepers
  src/sprites.js        every sprite, drawn in code
  src/audio.js          the score and the sound effects (Web Audio)
  src/font.js           the bitmap font
  src/input.js          keyboard mapping, and the bridge for touch buttons
  src/shop.js           the peddler's window
  src/util.js           small maths helpers

The Android and Windows builds bundle this same src/ with esbuild; they add
only their own shell (touch buttons on Android, a Neutralino window on
Windows). The ESP32 pocket edition is a separate 320x180 C port: it draws
her six pixels wide, so while the tornado's column covers her it rims her
dark to keep her readable inside the bright water. See
../AndroidVersion/README-Android.txt, ../WindowsVersion/README-Windows.txt
and ../ESP32Version/README-ESP32.txt.
