THE LAST JOURNEY — Pocket Edition (ESP32 / TFT)
===============================================

A small C version of the game for microcontrollers with a colour TFT.
It runs on an ESP32 with no operating system, no browser and no network:
the engine draws into a 320x180 RGB565 framebuffer and pushes it to the
display about 30 times a second.

WHAT IT IS (AND IS NOT)
-----------------------
This is the pocket edition, not a byte-for-byte port of the desktop game.
It keeps the shape of the story — four roads, memory shards to collect,
spiders on the path, a keeper at the end of the last three roads (three of
them hold the last), a death that restarts the stage, and an ending — but it
runs with simplified art,
no voyage and no sound. The full game stays on Android, Windows and the
web.

CONTROLS
--------
  LEFT / RIGHT   walk
  JUMP           jump (hold does nothing here; it is a plain jump)
  SHARD          throw a shard. Spiders die in one hit; touching one costs
                 a heart. She throws down an empty road too: the shard flies
                 the way she faces and burns out by itself.
                 HOLD SHARD while walking and she runs: the sprint
                 spends her breath (the thin bar under the hearts) and it
                 comes back while she walks. While a keeper is standing she
                 throws in BOTH directions, so the aim is on it either way.
  Collect all four memories on a road, then reach its end to continue.
  Falling into a gap costs the whole run of that road.

  In THE STONE GARDEN, the last stage, the screen turns over and the
  four buttons become four ways to walk: LEFT and RIGHT walk sideways,
  JUMP walks up and SHARD walks down. There is no jump there. Her X and
  the three keepers fire on their own at the two bosses, so the buttons
  stay on the walking; the line under the picture says so.

  LEFT + RIGHT       open the menu. It holds RESUME, SAVE GAME, RESTART
                     THIS ROAD and BEGIN AGAIN, which is what a title
                     screen would do: a road restarts from its first step
                     with her breath whole and everything she has bought
                     still hers, and the stall waiting at the start of it.
                     There is no sound on this board, so there is no SOUND
                     row. In the menu LEFT / RIGHT choose, C takes the row
                     and JUMP steps back out.

KEEPING A ROAD
--------------
SAVE GAME writes the road as it stands to the board's flash: the stage
and the spot she stands on, her hearts and breath, her souls and wares,
the purse and how much of it the road still owes, every spider still
standing, the keeper's wounds and which of the wilds' three holds the
glade, and — in the garden — the fight at the last gate, the three who
walk behind her, and Red's and Yellow's health. A save that held only the
road and the purse handed a cut-down keeper back whole and a purse
already paid back full; a kept road now resumes exactly where it was left,
and no foe pays twice.

A kept road opens the game on a two-row boot menu instead of the first
road: CONTINUE YOUR JOURNEY resumes it, BEGIN A NEW ONE starts the first
road. One slot; saving again replaces it. The bytes sit in the board's own
flash (NVS, namespace "tlj", key "slot"), so a power cycle keeps the road
and only a new upload wipes it. BEGIN A NEW ONE leaves the slot alone: it
is replaced the next time SAVE GAME is chosen.

The slot costs 48 bytes of static state and a 512-byte buffer on the stack;
the blob itself is 298 bytes on a road (318 at most, with all ten spiders),
against a board that already carries a 115,200-byte framebuffer.

At boot the sketch prints one line to the serial monitor at 115,200 baud:
the number of bytes in the slot and whether the engine reads it as kept,
for example `TLJ save slot: 298 bytes, kept (CONTINUE at boot)`. An empty
slot reads `0 bytes, not kept (no CONTINUE)`; a slot that holds bytes but
is refused prints that length with `not kept`, which is what a damaged
blob looks like. So a power cycle can be checked from the monitor without
touching the buttons.

THE KEEPERS
-----------
The last three roads end in a fight. The keeper holds the end of the road
and cannot be walked past.

  THE TIGER OF THE RUINS   ends the drowned ruins. It stalks her on two
                           legs, swipes when close, and leaps at her.
  THE WATER DRAGON         ends the burning city. The last road ends in
                           nothing but cliff and one plank bridge across a
                           single dark cut: no water, no bays, no wells at
                           either end of the span. The dragon keeps to the
                           planks, stands at one end of the deck, leaps the
                           whole span, and comes down on the boards at the
                           far end. It sees her from the approach, long
                           before she reaches its chest.
                           Every third landing a Steam Blast runs the span
                           and takes a heart — unless she is in the air:
                           it rolls low along the planks, so a jump clears
                           it.
  THE VERDANT WILDS        ends in three keepers, one after another, all
                           in the same glade: the Forest Fairy, then the
                           Love Goddess, then the Ocean Rage God. Killing
                           one does not open the road; the next steps out
                           of the green as the one before it falls, and
                           their weather is wiped with them.

  THE FOREST FAIRY         first of the three. She
                           hovers out of reach and lets the wood fight for
                           her:
                             POISONED ARROWS   eight of them come out of the
                                               canopy over wherever she
                                               stands, even to either side,
                                               and fall for a full second.
                                               Standing still is what gets
                                               her hit: a walk out of the
                                               band, either way, clears it.
                             A FIREBALL        rolls along the ground after
                                               her and takes a heart unless
                                               she is in the air — jump it,
                                               the way the dragon's blast
                                               is jumped.
                             SHADOW CLONES     two dark copies of her stand
                                               beside her and each looses
                                               an arrow every second and a
                                               half. Only the bright one
                                               takes a shard.
                           Her bar is longer than the first two keepers':
                           twenty-two hits against their nine.

  THE LOVE GODDESS         second of the three. She hovers just off the
                           ground, crowned and pink, and throws:
                             SHOOTING LOVE     three hearts in a fan, aimed
                                               at her chest. The fan is a
                                               wall, not a spread to thread:
                                               standing still takes all
                                               three, and one jump takes the
                                               whole fan over.
                             A POISONED KISS   one kiss, lobbed over that
                                               wall, so it arcs high and
                                               comes down on her mark. Its
                                               vapour is green, and a step
                                               aside is its whole answer.
                           Twenty-four hits.

  THE OCEAN RAGE GOD       last of the three, and the longest bar of the
                           game at twenty-eight hits. He stands on the road with
                           a coral crown and a trident, and calls the whole
                           weather at once:
                             THE GREAT WAVE    two walls of water, the swell
                                               and then the sea throwing it
                                               back a second and three fifths
                                               later. Each runs the glade low
                                               and a jump clears one crest;
                                               the crests are set far enough
                                               apart that one jump is never
                                               asked to take both.
                             THE TORNADO       a spinning column takes the
                                               road she is standing on, ten
                                               pixels off her feet on the side
                                               away from him, and holds it for
                                               five seconds. Standing still in
                                               it costs a heart at the half
                                               second, then one every four
                                               fifths of a second; one step
                                               clear of the column is the whole
                                               answer, and the half second is
                                               always long enough for that
                                               step.
                             THE RAIN OF FISHES seven fish fall in seven
                                               columns with a gap between
                                               each, and the same seven fall
                                               again half a second later.
                                               Stand in a gap, never on a
                                               column, and stay there until
                                               both rains are down.
                           He gathers for four fifths of a second and casts
                           every second and a half, faster than either
                           keeper before him, so his weathers overlap: a crest
                           can arrive while the sky is still open. Every
                           attack still has its one written answer, and no
                           crest is ever born closer than a full second of
                           travel from her, so the answer is always on the
                           screen before it is needed.

Shards wear a keeper down; its health bar sits at the top of the screen.
Each of them is worth a payout from the road's soul purse, and the road
only opens once the last keeper of it is down.

THE SOUL PEDDLER
----------------
At the FIRST of every road a stall stands, and its window opens before she
takes a step: souls in, power out.

  LEFT / RIGHT   choose a ware
  C              buy the chosen ware (souls are spent, not borrowed)
  X              leave the stall and take the road

  A WARD OF HER OWN     50 souls  a shield bar above her hearts. It takes
                                  the first blow of the run; a new road does
                                  not mend it, and only the stall fills it.
                                  Once broken it is sold back at the price.
  FIRE IN HER X         50 souls  shards bite 15 percent harder and set
                                  the keeper burning: 2 percent a second.
  ICE IN HER X          50 souls  shards bite 14 percent harder and the
                                  cold slows whatever they touch.
  ELECTRIC IN HER X     50 souls  shards bite 18 percent harder and the
                                  charge jumps to another bot nearby.
  AUTOMATIC GUARDIAN   150 souls  two shadows kill any spider that comes
                                  near her, without a button. Bought once.
  REFILL HER HEALTH     10 souls  her hearts fill to the brim again.
                                  Buy it whenever she is hurt.
  LEAVE THE STALL                 walk on

A bought row keeps its own colour, wears a lit pip and a diamond, and reads
OWNED (or WARDED / WHOLE when the ware is filled). The window's frame
flashes warm for a moment after the souls are spent, so a purchase is
impossible to miss on a small screen.

Any two elements mix (fire + ice = hot mist, fire + electric = plasma,
ice + electric = storm); all three vaporize, with shock and mist at once.
Each mix has a look of its own in her X: a pale cloud with the ember still
in it, the violet bolt sheathed in flame, cold lightning with a crystal on
it, and all three at once. One element on its own looks as it always did.
Her hearts run purple at full, then blue, green, yellow, orange and red,
and go black when there is nothing left.

Souls come off the spiders she puts down (the guardian's kills pay too) and
they never vanish between roads. Each road pays 35 to 80 souls in all, split
across the spiders standing on it, so no road is a jackpot. One kill in two
hundred is a lone hundred instead, and spends that road's purse at once.
Her hearts do NOT refill at the start of a new road — only the stall mends
her. A retry after a fall starts that road with a whole heart bar.

HARDWARE
--------
  - ESP32 dev board (classic ESP32 or ESP32-S3 both work; PSRAM helps)
  - ILI9341 320x240 SPI TFT (ST7796 480x320 also works with a different
    rotation and offset)
  - four momentary buttons to GND

Wiring used by the sketch:

  TFT (via TFT_eSPI User_Setup.h)     Buttons
  ------------------------------      -----------------
  SCK   -> GPIO 18                    LEFT   -> GPIO 32
  MOSI  -> GPIO 23                    RIGHT  -> GPIO 33
  CS    -> GPIO 15                    JUMP   -> GPIO 25
  DC    -> GPIO 2                     SHARD  -> GPIO 26
  RST   -> GPIO 4                     (other leg of each button -> GND)
  BL    -> 3V3 (or a transistor)

Change the pins in TheLastJourney.ino to match your board.

SOFTWARE
--------
  - Arduino IDE with the "ESP32 by Espressif" board package
  - TFT_eSPI library (Bodmer), configured in its User_Setup.h for your
    panel, or with the User_Setup_Select.h approach

Open ESP32Version/TheLastJourney/TheLastJourney.ino, pick your board and
upload. The sketch folder already contains game.c and game.h, which the
IDE compiles along with it.

MEMORY AND SPEED
----------------
The framebuffer is 320 x 180 x 2 bytes = 115,200 bytes of static RAM.
On a classic ESP32 that is a large but workable slice; keep Wi-Fi and
Bluetooth off in your sketch, and prefer a board with PSRAM if you add
anything else. If RAM is tight, shrink GAME_W/GAME_H in game.h and scale
the image when pushing it, or switch the panel offset.

At 40 MHz SPI the display update is roughly 25 ms, so the game is capped
at 30 fps in the sketch. Lower FRAME_TIME to taste.

The fourth road did not need a bigger board. As `size` reports it on the
host build, static state is 123,552 bytes of .bss — 115,200 of them the
framebuffer — plus 868 bytes of initialised data. The whole game, every
road and all
five keepers ask for 288 bytes more than the three-road build did (the
wilds' stage record, eight falling arrows, one fireball and two shadow
clones), and the Love Goddess and the Ocean Rage God add 576 bytes on top of
that: sixteen shared bolts for hearts, kisses and fish, two crests, one storm
and the little they need to gather a spell. Their attacks were trimmed to
the board: three hearts at a time, one kiss, seven fish falling twice in the
same columns, two crests and one tornado, which is what a 320x180 screen can
show and what 576 bytes can hold.

TRY IT WITHOUT HARDWARE
-----------------------
The engine is plain C99 with no Arduino dependencies. A host harness runs
it on a desktop, plays a scripted run and writes PPM frames:

  cd ESP32Version
  ./build-host.sh            # needs cc; writes ./frames/frame_*.ppm

That is how this port was tested: it compiles warning-free with
-Wall -Wextra, the scripted runner clears all four roads — the tiger, the
dragon and the three keepers of the wilds among them, in order — and
reaches the ending (frame dumps show the title cards, the pits, the
spiders, the memories, the burning city, the wilds and THE END).

Each keeper was also watched on its own in the glade, with no shards
thrown: the hearts fan, the arcing kiss, the rolling wave, the tornado and
the rain of fishes all appeared on the board, and everything that reached
her took a heart — the column too, since it opens on the road she stands
on: left standing in the glade, she loses a heart to it at the half second
after it opens.

Watching is not playing, though, and a target that never moves makes every
keeper look safe. A second harness fights them for real:

  ./build-host.sh --duel

Its bot only notices what the camera shows, thinks five times a second (a
fifth of a second of reaction), holds a fighting distance, jumps what runs
along the road, steps out of the columns that fall on it, steps aside from
the lobbed kiss and taps the shard button instead of holding it. It plays
each keeper alone with a whole bar, then the three of them in one breath
with her life carried from one to the next, then does the sequence again
with slower hands (a tenth of a second more to see each thing, and the
button hit a quarter as often).

The save slot is checked the same way, with a buffer standing in for the
board's flash:

  ./build-host.sh --save

It hurts a keeper, puts a spider down, keeps the road, reboots the engine
and resumes through the boot menu, then compares the stage, the keeper and
its wounds, the fallen foe, the souls, the payouts still waiting, her spot
and her hearts. A second pass does the same in the garden with Red and
Yellow already hurt, and a deliberately damaged blob must be refused
rather than half-applied.

To see the tide rather than its numbers:

  ./build-host.sh --shots

which plays the same duel and keeps the best frame of each of the tide's
attacks — the pair of crests at its widest on the screen, a crest under her
as she jumps it, the column with her a step clear of it, the first fall of
fishes and the moment the most of them are in the air — and writes them to
frames/ocean/ as PPM at the pocket's own 320x180. It prints where the pair
sits on the board too: at its best the two crests are 41 pixels clear of
the frame's edges, and eight fishes are in the air at once.

Those frames are what the tide's art is judged on, and the first pass of it
failed at this size: the crest was a pale symmetrical mound that read as a
snowdrift, and the tornado a faint dome with dots above it. Both were redrawn
without touching a single hit window. The crest is now a breaking wave — a
long swell behind, a short steep face, and a three-pixel foam lip thrown
forward over open air with water falling off it, dark-outlined so it holds
off the bright glade. The tornado is drawn solid across the seventeen pixels
either side of its centre that she is actually hurt in, and its rain winds up
the column in two bands under a cloud wider than the column itself, so the
picture and the blow are the same size. Her dress is the same pale cream as
the brightest of those bands, and at six pixels wide she disappeared into it
wherever the column crossed her, so while she is inside the seventeen pixels
she now carries a one-pixel dark rim; it is drawn by the same window the
blow uses, and the half second and the reach are untouched. Nothing about
the timing, the two hundred and thirty-six pixels between the crests or the
fourteen-pixel fish gaps moved: the duel's numbers are the same to the
frame.

The numbers it reports are the ones the tuning was set from:

  clean hands   fairy     199 frames  6.6 s
                goddess   236 frames  7.9 s
                ocean     281 frames  9.4 s
                the three: 712 frames, 23.7 s, all 3 hearts whole
                           (every attack answered)

  slower hands  fairy     280 frames  9.3 s
                goddess   296 frames  9.9 s   (one kiss)
                ocean     374 frames 12.5 s   (two fishes) SHE FELL
                the three: 950 frames, 31.7 s, out at the tide

The clean run is never touched by the tide: played properly the last keeper
is dodgeable end to end, a whole bar walked out, and he still takes the
longest of the three — a third again the fairy's fight. The slower run dies
there, which is the point of putting him last.

Every attack has a written answer that works, the answers are different for
each of them (a jump for each crest, a step out of the tornado's column, a
stand in a fish gap), and the line under the road says which one is coming
before it can land. What gets a person is missing the answer under pressure,
not an attack with no answer: the tide is the peak because it asks for two
jumps in a row, a step, and a held gap inside ten seconds, not because any
of its attacks is impossible.

The tuning that came out of it: the wilds' bars are twenty-two, twenty-four
and twenty-eight hits; the fairy casts every two seconds; the goddess
gathers for three quarters of a second and casts every two; the ocean god
gathers for four fifths of a second and casts every second and a half.
The fairy's arrow band was narrowed to 56 pixels and slowed to a full-second
fall, because at its first width and speed a player caught in the middle
could not walk out in time. The hearts' fan was tightened to a hand's width
and the kiss re-aimed: it had been thrown slightly downward and landed short
of her every time. The tide's crests are set 236 pixels apart (a jump takes
one, lands, and the backwash still gives half a second), no crest is born
closer than 150 pixels to her, and the fish columns are 28 pixels apart so
the gap between them is 14 clear pixels, wide enough to stand in and wide
enough to see. The tornado opens ten pixels off her feet, close enough that
a player who stands still is inside it, while the first blow waits the half
second it takes a walk to leave the seventeen pixels the column reaches.

THE STONE GARDEN
----------------
Past the wilds' three keepers the last stage turns the screen over. It
looks down on a walled garden: warm brown earth, a worn path, green and
red bushes, dark brown stones, and THE LAST GATE in the far corner.

She is walked all four ways here — LEFT/RIGHT sideways, JUMP up, SHARD
down — and there is no jump. The stones are solid; the bushes part. The
three keepers walk behind her in a line: the Forest Fairy, the Love
Goddess and the brown one who held the last street, who is her third
protector now.

RED AND YELLOW ARE WAITING AT THE GATE. The two who fled the last street
stand under it together, and this time neither waits their turn: red is
stronger than anything on the roads and throws one big ball of fire, while
yellow keeps her range and throws, both on their own clocks, each with a
bar at the top of the screen.

Her X fires itself, and it is not hers alone: every shard leaves with a
white halo, and that halo is the three keepers. Red's fire turns with her,
so no step of hers outruns it. The keepers answer with a pale ring of ward
over her: the ball breaks on it and costs her no heart at all, and the ring
flares white each time.

The brown one does not wait for the others. While yellow is in sight it
strikes him on its own clock, a dotted line of earth-light from behind her
shoulder to the yellow bar.

The gate is barred until both are down; her bought ward still takes the
first blow. Then the bars lift, and walking into the gate ends the run.

FILES
-----
  TheLastJourney/game.c        engine, levels, physics, drawing
  TheLastJourney/game.h        public API and framebuffer size
  TheLastJourney/TheLastJourney.ino   ESP32 + TFT_eSPI wrapper
  host/main_host.c             desktop harness and frame dumper
  host/wilds_duel.c            a controller that fights the three keepers
  host/save_check.c            keeps a road, reboots and resumes it
  build-host.sh                builds and runs any of the harnesses
