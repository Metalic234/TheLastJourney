/*
 * The Last Journey — Pocket Edition
 *
 * A small, self-contained C port of the game for microcontrollers with a
 * colour TFT (ESP32 and friends). It keeps the shape of the story: run the
 * four roads, gather the memories, and reach the end. Rendering goes to a
 * 320x180 RGB565 framebuffer that is pushed to the display once per frame.
 *
 * No dynamic allocation, no floating point display code, no libc drawing.
 */

#include "game.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define W GAME_W
#define H GAME_H
#define MAX_SPIDERS 10
#define MAX_SHARDS 10
#define MAX_MEM 4
#define MAX_ARROWS 8
#define MAX_CLONES 2
#define MAX_BOLTS 16
#define MAX_FISH 7
#define KEEPERS 3
#define GND_STEP 2
#define GND_MAX 1600

/* ---- the stone garden: the last stage, seen from above ----------------- */
/* A flat world larger than the screen, walked in four directions. It is not
 * a side road: the screen has turned to look down on it, so up and down are
 * hers to walk instead of only to jump. */
#define TD_W 720.0f
#define TD_H 460.0f
#define TD_CELL 46

static int td_on;
static float td_gate_x, td_gate_y;
static float td_camx, td_camy;
static float td_kx[3], td_ky[3];
static int td_kf[3];
static float td_kanim[3];

/* Red and yellow ran from the last street. They wait at the last gate, and
 * this time neither waits their turn: red throws one big ball of fire while
 * yellow keeps her range and throws. */
typedef struct {
  float x, y, hp, max_hp;
  float cd, windup, dash, vx, vy, flash;
} TdBoss;

typedef struct {
  float x, y, vx, vy, life;
  int kind;   /* 0 yellow bolt, 1 her shard */
  int live;
} TdShot;

#define TD_SHOTS 18
static TdBoss td_boss[2];
static TdShot td_shot[TD_SHOTS];
static int td_fight;       /* 0 waiting, 1 both up, 2 both down */
static float td_invuln, td_hurt_t, td_down_t;
static float td_shard_cd, td_bolt_cd;
static int td_shard_turn;
/* the keepers' ward over her, and the brown one's own quarrel with yellow */
static float td_ward, td_brown_cd, td_brown_t;

static uint16_t fb[W * H];

/* ---- palette ----------------------------------------------------------- */
static uint16_t to565(uint32_t c) {
  return (uint16_t)(((c >> 8) & 0xF800) | ((c >> 5) & 0x07E0) | ((c >> 3) & 0x001F));
}

typedef struct {
  float x0, x1;
} Gap;

typedef struct {
  const char *name;
  float length;
  int gap_count;
  Gap gaps[4];
  uint32_t sky_top, sky_bot, hill_far, hill_near, dirt, grass, stone;
  /* The last road ends on a bridge over the sea; the span cuts the water in
   * two and the keeper rides either half of it. 0/0 = no bridge. */
  float bridge_x0, bridge_x1;
} StageCfg;

static const StageCfg STAGES[4] = {
  {
    "THE ENCHANTED FOREST", 2100.0f, 2,
    { { 640, 686 }, { 1080, 1126 } },
    0x101A33, 0x51708F, 0x18301F, 0x24452C, 0x2A1E14, 0x4C7A3A, 0x1B120C,
    0.0f, 0.0f
  },
  {
    "THE DROWNED RUINS", 2400.0f, 3,
    { { 520, 566 }, { 900, 946 }, { 1320, 1366 } },
    0x1C1226, 0x7A4A5A, 0x261E33, 0x392C46, 0x2E2836, 0x67607A, 0x1A1620,
    0.0f, 0.0f
  },
  {
    "THE BURNING CITY", 2700.0f, 4,
    { { 430, 476 }, { 760, 806 }, { 1150, 1196 }, { 1560, 1606 } },
    0x160B10, 0x8A3A26, 0x24161A, 0x3B2020, 0x2A1A18, 0x8A4A2A, 0x140C0A,
    2050.0f, 2270.0f
  },
  {
    /* The forest past the cliffs: a green roof, two green walls of trees and
     * a road of living bushes. It is the longest road of the four. */
    "THE VERDANT WILDS", 2900.0f, 3,
    { { 700, 748 }, { 1240, 1288 }, { 1980, 2028 } },
    0x08261A, 0x6FCB6A, 0x123A1E, 0x1E5A2C, 0x2A1C12, 0x4FE060, 0x16200E,
    0.0f, 0.0f
  },
};

/* ---- level data -------------------------------------------------------- */
static int16_t gnd[GND_MAX];
static int8_t hill_far[GND_MAX];
static int8_t hill_near[GND_MAX];
static int gnd_n;
static int stage_i;
static float stage_len;
/* the bridge over the last road's sea */
static float bridge_x0, bridge_x1, arena_y;
static int has_bridge;

static uint16_t sky_row[H];
static uint16_t col_hill_far, col_hill_near, col_dirt, col_grass, col_stone;

/* ---- entities ---------------------------------------------------------- */
typedef struct {
  float x, y, vx, vy;
  int on_ground, facing, hp, invuln;
  float shoot_cd, anim;
  float stamina;   /* her breath: running spends it */
  int winded;
} Player;

typedef struct {
  float x, home;
  int dir, alive;
} Spider;

typedef struct {
  float x;
  int y, taken;
} Memory;

typedef struct {
  float x, y, vx;
  int live;
  float life;
  float dmg;     /* what this shard takes off whatever it hits */
} Shard;

static Player p;
static Spider spiders[MAX_SPIDERS];
static int spider_n;
static Memory mems[MAX_MEM];
static int mem_n, mem_taken;
static Shard shards[MAX_SHARDS];

/* ---- the keepers ------------------------------------------------------ */
/* Stage one ends with the tiger of the ruins, the third road with the water
 * dragon, and the wilds with three of them one after another: the Forest
 * Fairy, the Love Goddess and the Ocean Rage God. -1 = no keeper left. */
static const int BOSS_KIND[4][KEEPERS] = {
  { 0, -1, -1 },
  { 1, -1, -1 },
  { 2, -1, -1 },
  { 3, 4, 5 },
};
static int boss_qi;    /* which of the road's keepers stands there now */
static float keeper_t; /* the note under the bar when the glade changes hands */

typedef struct {
  int kind;              /* 1 tiger, 2 dragon, 3 fairy */
  float x, home, base_y;
  /* damage is paid in fractions now: her X powers bite by percentages */
  float hp, max_hp;
  int alive, active, facing;
  float intro, cd, claw_t, pounce_t, pounce_x;
  float hop_t, hop_from, hop_to, lift, steam_t, steam_burst;
  float bob;             /* the slow swell it rides while it stands */
  float burn_t, ice_t, shock_t;
  int hops;
  float flash;
  /* the Forest Fairy's own weather */
  float rain_t;
  int rot;               /* which of her powers comes next */
  /* the love goddess and the ocean god gather before they cast */
  float cast_t;
  int spell;
} Boss;

static Boss boss;

/* ---- the Forest Fairy's weather --------------------------------------- */
/* Eight falling arrows, one rolling fireball and two shadow clones are all
 * the wilds need: 8 * 12 + 20 + 2 * 12 = 140 bytes of state. */
typedef struct {
  float x, y, vy;
  int live;
} Arrow;

typedef struct {
  float x, y, vx, life;
  int live;
} Fireball;

typedef struct {
  float x, life, fire_cd;
} Clone;

static Arrow arrows[MAX_ARROWS];
static Fireball fball;
static Clone clones[MAX_CLONES];

/* ---- the love and the tide -------------------------------------------- */
/* Sixteen bolts in all: the Love Goddess' hearts and kisses and the ocean's
 * fish share one pool, because only one keeper of the three ever stands. Two
 * rains of seven fishes are what the tide throws at its worst. */
typedef struct {
  float x, y, vx, vy, life;
  int kind;   /* 0 heart, 1 kiss, 2 fish */
  int live;
} Bolt;

typedef struct {
  float x, life;
  int dir, live, hit;
} Wave;

typedef struct {
  float x, life, tick;
  int live;
} Storm;

static Bolt bolts[MAX_BOLTS];
/* The great wave comes in two crests: the swell and the backwash behind it.
 * One jump clears one crest and lands in the trough, so the second crest is
 * a second jump, never a wall. */
static Wave wave, wave2;
static Storm storm;
/* The rain of fishes is aimed once and falls twice in the same columns, so
 * the gap between them is the answer both times. */
static float fish_col[MAX_FISH];
static int fish_n;
static float fish_t;

static float cam;
static int state; /* 0 play, 1 clear, 2 dead, 3 end, 4 shop, 5 menu, 6 boot */
static int pause_sel;
static int boot_sel;
static float saved_t;   /* a warm line after the road has been kept */
static float state_t;
static float banner;
static int finished;

/* ---- the soul peddler -------------------------------------------------- */
/* Souls are the purse: they come off the bots she puts down, they add up
 * across the run, and the stall at the first of every road spends them. */
/* Four wares for her body and her X: a ward, and fire, ice and the charge.
 * The road's own powers still sit behind them. */
#define SHOP_ROWS 7
#define SHOP_ITEMS 6
static int souls;
static int purse;      /* souls this road will pay in all: 35-80 */
static int purse_start;/* the purse as it was filled, to spot the lone hundred */
static int purse_left; /* payouts still waiting on the road */
static int max_hp = 3;
static int shop_sel;
static int auto_kill;
static int bots_killed;
static float shop_t;
static float shop_flash;   /* a warm frame after she has paid for something */
static float zap_t, zap_x, zap_cd;
/* her ward: one blow taken for her, back at the start of every road */
static int shield_on, shield_hp;
/* the peddler's elements: fire burns, ice slows, the charge bites harder */
static int pw_fire, pw_ice, pw_elec;

static const char *SHOP_NAME[SHOP_ITEMS] = {
  "A WARD OF HER OWN", "FIRE IN HER X", "ICE IN HER X",
  "ELECTRIC IN HER X", "AUTOMATIC GUARDIAN", "REFILL HER HEALTH",
};
static const int SHOP_COST[SHOP_ITEMS] = { 50, 50, 50, 50, 150, 10 };
static const char *SHOP_DESC[SHOP_ITEMS] = {
  "A BAR ABOVE HER LIFE. BUY IT BACK WHEN IT BREAKS.",
  "SHARDS BITE 15% HARDER AND BURN 2% A SECOND.",
  "SHARDS BITE 14% HARDER AND SLOW WHAT THEY TOUCH.",
  "SHARDS BITE 18% HARDER AND THE CHARGE JUMPS.",
  "TWO SHADOWS KILL NEARBY BOTS. NEVER A BOSS.",
  "HER LIFE FILLS TO THE BRIM AGAIN.",
};

/* A road pays 35 to 80 souls in all, split across the spiders standing on it:
 * each kill takes its share of the purse. One road in two hundred is a lone
 * hundred instead, paid in one go at its first kill, and spends the purse. */
static int roll_souls(void) {
  int share, jitter, amount;
  if (purse <= 0) return 0;
  if (purse_left <= 0) purse_left = 1;
  if (purse == purse_start && (rand() % 200) == 0) {
    purse = 0;
    purse_left = 0;
    return 100;
  }
  if (purse_left <= 1) {
    amount = purse; /* the last kill takes whatever is left, to the soul */
  } else {
    share = purse / purse_left;
    jitter = share / 5;
    amount = share + (jitter > 0 ? (rand() % (2 * jitter + 1)) - jitter : 0);
    if (amount < 1) amount = 1;
    if (amount > purse) amount = purse;
  }
  purse -= amount;
  purse_left--;
  return amount;
}

/* ---- helpers ----------------------------------------------------------- */
static void mem_str(char *b, int n);
static void draw_boss(void);
static void draw_weather(void);
static void clear_weather(void);
static void setup_boss(int kind);

static float clampf(float v, float a, float b) {
  return v < a ? a : (v > b ? b : v);
}

static int keeper_count(int idx) {
  int i, n = 0;
  for (i = 0; i < KEEPERS; i++) if (BOSS_KIND[idx][i] >= 0) n++;
  return n;
}

/* What her X is worth once the peddler's elements are in it. Any two feed
 * each other; all three vaporize. */
static int power_count(void) {
  return (pw_fire ? 1 : 0) + (pw_ice ? 1 : 0) + (pw_elec ? 1 : 0);
}

static float power_mult(void) {
  float m = 1.0f;
  int n = power_count();
  if (pw_fire) m += 0.15f;
  if (pw_ice) m += 0.14f;
  if (pw_elec) m += 0.18f;
  if (n == 2) m += 0.10f;
  if (n == 3) m += 0.25f;
  return m;
}

static int gi(float x) {
  int i = (int)(x * (1.0f / GND_STEP));
  if (i < 0) i = 0;
  if (i >= gnd_n) i = gnd_n - 1;
  return i;
}

static float ground_y(float x) {
  return (float)gnd[gi(x)];
}

static void px(int x, int y, uint16_t c) {
  if ((unsigned)x < (unsigned)W && (unsigned)y < (unsigned)H) fb[y * W + x] = c;
}

static void rect(int x, int y, int w, int h, uint16_t c) {
  int yy, xx;
  if (y < 0) { h += y; y = 0; }
  if (y + h > H) h = H - y;
  if (x < 0) { w += x; x = 0; }
  if (x + w > W) w = W - x;
  for (yy = y; yy < y + h; yy++) {
    uint16_t *row = &fb[yy * W];
    for (xx = x; xx < x + w; xx++) row[xx] = c;
  }
}

static void disc(int cx, int cy, int r, uint16_t c) {
  int y, x;
  for (y = -r; y <= r; y++) {
    int span = (int)sqrtf((float)(r * r - y * y));
    for (x = -span; x <= span; x++) px(cx + x, cy + y, c);
  }
}

/* ---- 3x5 font ---------------------------------------------------------- */
static const char *FONT[41] = {
  "111101111101101", /* A */
  "110101110101110", /* B */
  "111100100100111", /* C */
  "110101101101110", /* D */
  "111100111100111", /* E */
  "111100111100100", /* F */
  "111100101101111", /* G */
  "101101111101101", /* H */
  "111010010010111", /* I */
  "001001001101111", /* J */
  "101101110101101", /* K */
  "100100100100111", /* L */
  "101111111101101", /* M */
  "101111111111101", /* N */
  "111101101101111", /* O */
  "111101111100100", /* P */
  "111101101111001", /* Q */
  "111101110101101", /* R */
  "111100111001111", /* S */
  "111010010010010", /* T */
  "101101101101111", /* U */
  "101101101101010", /* V */
  "101101111111101", /* W */
  "101101010101101", /* X */
  "101101010010010", /* Y */
  "111001010100111", /* Z */
  "111101101101111", /* 0 */
  "010110010010111", /* 1 */
  "111001111100111", /* 2 */
  "111001111001111", /* 3 */
  "101101111001001", /* 4 */
  "111100111001111", /* 5 */
  "111100111101111", /* 6 */
  "111001001001001", /* 7 */
  "111101111101111", /* 8 */
  "111101111001111", /* 9 */
  "001001010100100", /* / */
  "000010000010000", /* : */
  "000000000000010", /* . */
  "010010010000010", /* ! */
  "110001010100011", /* % */
};

static int glyph(char c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= '0' && c <= '9') return 26 + (c - '0');
  if (c == '/') return 36;
  if (c == ':') return 37;
  if (c == '.') return 38;
  if (c == '!') return 39;
  if (c == '%') return 40;
  return -1;
}

static int text_w(const char *s, int scale) {
  int n = (int)strlen(s);
  return n > 0 ? n * 4 * scale - scale : 0;
}

static void text(const char *s, int x, int y, int scale, uint16_t col) {
  int i;
  for (i = 0; s[i]; i++) {
    int g = glyph(s[i]);
    if (g >= 0) {
      int r, c;
      const char *bits = FONT[g];
      for (r = 0; r < 5; r++) {
        for (c = 0; c < 3; c++) {
          if (bits[r * 3 + c] == '1') {
            rect(x + c * scale, y + r * scale, scale, scale, col);
          }
        }
      }
    }
    x += 4 * scale;
  }
}

static void text_center(const char *s, int y, int scale, uint16_t col) {
  text(s, (W - text_w(s, scale)) / 2, y, scale, col);
}

/* ---- world reset ------------------------------------------------------- */
/* One keeper takes the end of the road. The wilds call this again the moment
 * the one before it falls, so the glade never stands empty. */
static void setup_boss(int kind) {
  boss.kind = kind;
  /* The wilds' three are the long fight: each asks for more than the tiger's
   * nine hits, and the tide more than the green. The ladder is set from the
   * duel harness: a keeper that dies before it has cast three times teaches
   * nothing, and one that outlasts her patience is a wall. */
  boss.max_hp = kind == 5 ? 28.0f : kind == 4 ? 24.0f
              : kind == 3 ? 22.0f : (kind ? 9.0f : 0.0f);
  boss.hp = boss.max_hp;
  boss.alive = kind ? 1 : 0;
  boss.active = 0;
  boss.x = stage_len * 0.80f;
  boss.home = boss.x;
  /* the dragon keeps to the planks, at the near end of its bridge */
  if (kind == 2 && has_bridge) boss.x = bridge_x0 + 22.0f;
  boss.base_y = 0.0f;
  boss.facing = -1;
  boss.intro = 1.2f;
  boss.cd = 1.5f;
  boss.claw_t = 0.0f;
  boss.pounce_t = 0.0f;
  boss.pounce_x = boss.x;
  boss.hop_t = 0.0f;
  boss.hop_from = boss.x;
  boss.hop_to = boss.x;
  boss.lift = 0.0f;
  boss.steam_t = 0.0f;
  boss.steam_burst = 0.0f;
  boss.hops = 0;
  boss.bob = 0.0f;
  boss.flash = 0.0f;
  boss.burn_t = 0.0f;
  boss.ice_t = 0.0f;
  boss.shock_t = 0.0f;
  boss.rain_t = 0.0f;
  boss.rot = 0;
  boss.cast_t = 0.0f;
  boss.spell = 0;
}

/* One cell of the garden's scatter. A cell holds a green bush, a red bush, a
 * dark stone or nothing at all; the hash makes every cell the same object on
 * every frame and on every board, and lets collision and drawing agree. */
static unsigned td_hash(int cx, int cy, int salt) {
  unsigned h = (unsigned)cx * 374761393u + (unsigned)cy * 668265263u
             + (unsigned)salt * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}

/* How far a point is from the worn path, which runs from where she comes in
 * to the foot of the gate. The path is one straight band at this size. */
static float td_path_dist(float x, float y) {
  float ax = 64.0f, ay = TD_H - 64.0f;
  float vx = td_gate_x - ax, vy = (td_gate_y + 18.0f) - ay;
  float wx = x - ax, wy = y - ay;
  float t = (wx * vx + wy * vy) / (vx * vx + vy * vy);
  if (t < 0.0f) t = 0.0f;
  if (t > 1.0f) t = 1.0f;
  wx = ax + vx * t - x;
  wy = ay + vy * t - y;
  return sqrtf(wx * wx + wy * wy);
}

/* 0 green bush, 1 red bush, 2 dark stone, -1 bare earth. */
static int td_cell_at(int cx, int cy, float *ox, float *oy, float *r) {
  unsigned h = td_hash(cx, cy, 7);
  unsigned k = (h >> 16) % 10u;
  float x = (float)(cx * TD_CELL) + 8.0f + (float)(h % 30u);
  float y = (float)(cy * TD_CELL) + 8.0f + (float)((h >> 8) % 30u);
  if (td_path_dist(x, y) < 27.0f) return -1;
  if (x > td_gate_x - 52.0f && x < td_gate_x + 52.0f && y < td_gate_y + 66.0f) return -1;
  if (hypotf(x - 64.0f, y - (TD_H - 64.0f)) < 52.0f) return -1;
  if (k < 3u) {
    *ox = x; *oy = y; *r = 6.0f + (float)(h % 5u);
    return 0;
  }
  if (k < 5u) {
    *ox = x; *oy = y; *r = 6.0f + (float)(h % 5u);
    return 1;
  }
  if (k < 7u) {
    *ox = x; *oy = y; *r = 4.0f + (float)(h % 4u);
    return 2;
  }
  return -1;
}

/* The stones are solid; the bushes part for her boots. */
static void td_collide(float *x, float *y) {
  int cx = (int)(*x / TD_CELL), cy = (int)(*y / TD_CELL), i, j;
  for (j = cy - 1; j <= cy + 1; j++) {
    for (i = cx - 1; i <= cx + 1; i++) {
      float ox = 0.0f, oy = 0.0f, r = 0.0f;
      float dx, dy, d, rr;
      if (td_cell_at(i, j, &ox, &oy, &r) != 2) continue;
      dx = *x - ox;
      dy = *y - oy;
      d = sqrtf(dx * dx + dy * dy);
      rr = r + 5.0f;
      if (d < rr && d > 0.01f) {
        *x = ox + dx / d * rr;
        *y = oy + dy / d * rr;
      }
    }
  }
}

static void td_enter(void) {
  int i;
  td_on = 1;
  td_shard_turn = 0;
  td_gate_x = TD_W - 76.0f;
  td_gate_y = 58.0f;
  p.x = 64.0f;
  p.y = TD_H - 64.0f;
  p.vx = 0.0f;
  p.vy = 0.0f;
  p.facing = 1;
  p.anim = 0.0f;
  p.invuln = 0.0f;
  p.on_ground = 1;
  td_camx = clampf(p.x - W * 0.5f, 0.0f, TD_W - W);
  td_camy = clampf(p.y - H * 0.58f, 0.0f, TD_H - H);
  td_kx[0] = p.x - 12.0f; td_ky[0] = p.y + 28.0f;
  td_kx[1] = p.x - 26.0f; td_ky[1] = p.y + 50.0f;
  td_kx[2] = p.x + 12.0f; td_ky[2] = p.y + 74.0f;
  for (i = 0; i < 3; i++) { td_kf[i] = 1; td_kanim[i] = 0.0f; }
  /* A whole breath before the last gate, and the two of them not yet up.
   * Their health is set once here so a retry starts the duel over. */
  p.hp = max_hp;
  td_fight = 0;
  td_invuln = 0.0f;
  td_hurt_t = 0.0f;
  td_down_t = 0.0f;
  td_shard_cd = 0.4f;
  td_bolt_cd = 0.9f;
  td_ward = 0.0f;
  td_brown_cd = 1.2f;
  td_brown_t = 0.0f;
  for (i = 0; i < 2; i++) {
    td_boss[i].hp = 0.0f;
    /* red is the strong one: more than anything on the roads */
    td_boss[i].max_hp = i ? 40.0f : 60.0f;
    td_boss[i].flash = 0.0f;
  }
  for (i = 0; i < TD_SHOTS; i++) td_shot[i].live = 0;
  clear_weather();
  state = 0;
  state_t = 0;
  banner = 2.8f;
  keeper_t = 0.0f;
}

/* ---- the two at the last gate ------------------------------------------ */
static void td_fight_begin(void) {
  int i;
  td_fight = 1;
  banner = 2.4f;
  td_boss[0].x = td_gate_x - 66.0f;
  td_boss[0].y = td_gate_y + 116.0f;
  td_boss[1].x = td_gate_x + 78.0f;
  td_boss[1].y = td_gate_y + 100.0f;
  for (i = 0; i < 2; i++) {
    td_boss[i].hp = td_boss[i].max_hp;
    td_boss[i].cd = i ? 1.0f : 1.8f;
    td_boss[i].windup = 0.0f;
    td_boss[i].dash = 0.0f;
    td_boss[i].vx = 0.0f;
    td_boss[i].vy = 0.0f;
    td_boss[i].flash = 0.0f;
  }
  td_ward = 0.0f;
  td_brown_cd = 1.2f;
  td_brown_t = 0.0f;
}

/* The three of them stand between her and the fire. The ward takes the ball,
 * so a hit that big costs her nothing at all: three hearts cannot pay for it. */
static void td_block_fire(void) {
  if (td_fight == 2 || td_down_t > 0.0f) return;
  td_ward = 1.0f;
  td_hurt_t = 0.6f;
}

/* One blow is one heart. Her ward still takes the first of them. */
static void td_hurt(void) {
  if (td_fight == 2 || td_down_t > 0.0f || td_invuln > 0.0f) return;
  td_invuln = 1.1f;
  td_hurt_t = 1.0f;
  if (shield_on && shield_hp > 0) {
    shield_hp = 0;
    return;
  }
  p.hp -= 1;
  if (p.hp <= 0) { p.hp = 0; td_down_t = 1.7f; }
}

static void td_boss_damage(TdBoss *b, float dmg) {
  b->hp -= dmg;
  b->flash = 1.0f;
  if (b->hp > 0.0f) return;
  b->hp = 0.0f;
  souls += 25;
  if (td_boss[0].hp <= 0.0f && td_boss[1].hp <= 0.0f) {
    td_fight = 2;
    banner = 2.6f;
  }
}

static void td_fire_shard(void) {
  int i, pick = -1, tries;
  /* Alternate between them, so neither is left whole while the other falls. */
  for (tries = 0; tries < 2; tries++) {
    int want = (td_shard_turn + tries) & 1;
    if (td_boss[want].hp > 0.0f) { pick = want; break; }
  }
  td_shard_turn ^= 1;
  if (pick < 0) return;
  for (i = 0; i < TD_SHOTS; i++) {
    TdShot *s = &td_shot[i];
    float dx, dy, d, sd;
    if (s->live) continue;
    dx = td_boss[pick].x - p.x;
    dy = (td_boss[pick].y - 14.0f) - (p.y - 12.0f);
    d = sqrtf(dx * dx + dy * dy);
    if (d < 1.0f) d = 1.0f;
    sd = ((i % 3) - 1) * 0.10f;
    s->x = p.x;
    s->y = p.y - 12.0f;
    s->vx = (dx / d) * 250.0f + sd * 200.0f;
    s->vy = (dy / d) * 250.0f + sd * 120.0f;
    s->life = 2.0f;
    s->kind = 1;
    s->live = 1;
    return;
  }
}

static void td_update_fight(float dt) {
  int i, k;
  float gx = td_gate_x, gy = td_gate_y + 52.0f;
  if (td_invuln > 0.0f) td_invuln -= dt;
  if (td_hurt_t > 0.0f) td_hurt_t -= dt * 2.4f;
  if (td_ward > 0.0f) td_ward -= dt * 2.0f;
  if (td_brown_t > 0.0f) td_brown_t -= dt;

  for (i = 0; i < 2; i++) {
    TdBoss *b = &td_boss[i];
    float dx, dy, d;
    if (b->hp <= 0.0f) continue;
    if (b->flash > 0.0f) b->flash -= dt * 4.0f;
    dx = p.x - b->x;
    dy = p.y - b->y;
    d = sqrtf(dx * dx + dy * dy);
    if (d < 1.0f) d = 1.0f;

    if (i == 0) {
      /* Red gathers one big ball of fire and throws it. It turns with her,
       * so no step of hers outruns it: the keepers take it on the ward. */
      if (b->windup > 0.0f) {
        b->windup -= dt;
        if (b->windup <= 0.0f) {
          for (k = 0; k < TD_SHOTS; k++) {
            TdShot *s = &td_shot[k];
            if (s->live) continue;
            s->x = b->x;
            s->y = b->y - 20.0f;
            s->vx = 0.0f;
            s->vy = 0.0f;
            s->life = 6.0f;
            s->kind = 2;
            s->live = 1;
            break;
          }
          b->cd = 3.2f;
        }
      } else {
        if (d > 150.0f) {
          b->x = clampf(b->x + dx / d * 26.0f * dt, 20.0f, TD_W - 20.0f);
          b->y = clampf(b->y + dy / d * 26.0f * dt, 30.0f, TD_H - 10.0f);
        }
        b->cd -= dt;
        if (b->cd <= 0.0f) b->windup = 0.9f;
      }
    } else {
      /* Yellow keeps her range and throws while red is still coming. */
      if (b->windup > 0.0f) {
        b->windup -= dt;
        if (b->windup <= 0.0f) {
          int k;
          float aim = atan2f((p.y - 8.0f) - (b->y - 16.0f), p.x - b->x);
          for (k = -1; k <= 1; k++) {
            int j;
            for (j = 0; j < TD_SHOTS; j++) {
              TdShot *s = &td_shot[j];
              float a;
              if (s->live) continue;
              a = aim + (float)k * 0.15f;
              s->x = b->x;
              s->y = b->y - 16.0f;
              s->vx = cosf(a) * 78.0f;
              s->vy = sinf(a) * 78.0f;
              s->life = 4.0f;
              s->kind = 0;
              s->live = 1;
              break;
            }
          }
          b->cd = 2.5f;
        }
      } else {
        b->cd -= dt;
        if (d < 130.0f) {
          b->x -= dx / d * 30.0f * dt;
          b->y -= dy / d * 30.0f * dt;
        } else if (d > 210.0f) {
          b->x += dx / d * 26.0f * dt;
          b->y += dy / d * 26.0f * dt;
        }
        b->x = clampf(b->x, 16.0f, TD_W - 16.0f);
        b->y = clampf(b->y, 26.0f, TD_H - 10.0f);
        if (b->cd <= 0.0f) b->windup = 0.5f;
      }
    }
  }

  /* Her X fires itself here: four buttons have no room for a fifth, and the
   * garden is walked, not aimed. The volley alternates between the two. */
  td_shard_cd -= dt;
  if (td_shard_cd <= 0.0f) {
    td_shard_cd = 0.38f;
    td_fire_shard();
  }
  td_bolt_cd -= dt;
  if (td_bolt_cd <= 0.0f) {
    int pick = -1;
    float best = -1.0f;
    td_bolt_cd = 1.15f;
    /* the keepers answer the one of them that is still whole */
    for (i = 0; i < 2; i++) {
      float frac;
      if (td_boss[i].hp <= 0.0f) continue;
      frac = td_boss[i].hp / td_boss[i].max_hp;
      if (frac > best) { best = frac; pick = i; }
    }
    if (pick >= 0) td_boss_damage(&td_boss[pick], 2.4f);
  }

  /* The brown one fights yellow by itself. While yellow is in sight it
   * strikes him on its own clock, from behind her shoulder. */
  td_brown_cd -= dt;
  if (td_boss[1].hp > 0.0f && td_brown_cd <= 0.0f) {
    float sx = td_boss[1].x - td_camx;
    float sy = td_boss[1].y - td_camy;
    if (sx > -16.0f && sx < W + 16.0f && sy > -20.0f && sy < H + 20.0f) {
      td_brown_cd = 0.7f;
      td_brown_t = 0.2f;
      td_boss_damage(&td_boss[1], 1.4f);
    }
  }

  for (i = 0; i < TD_SHOTS; i++) {
    TdShot *s = &td_shot[i];
    if (!s->live) continue;
    s->life -= dt;
    if (s->life <= 0.0f) { s->live = 0; continue; }
    s->x += s->vx * dt;
    s->y += s->vy * dt;
    if (s->kind == 0) {
      if (hypotf(s->x - p.x, s->y - (p.y - 8.0f)) < 9.0f) {
        s->live = 0;
        td_hurt();
      }
    } else if (s->kind == 2) {
      /* the big fire: it turns with her, and the ward meets it */
      float bx = p.x - s->x, by = (p.y - 10.0f) - s->y;
      float bd = sqrtf(bx * bx + by * by);
      float sp = 50.0f + (6.0f - s->life) * 22.0f;
      if (bd < 1.0f) bd = 1.0f;
      if (sp > 118.0f) sp = 118.0f;
      s->vx += (bx / bd * sp - s->vx) * clampf(dt * 3.0f, 0.0f, 1.0f);
      s->vy += (by / bd * sp - s->vy) * clampf(dt * 3.0f, 0.0f, 1.0f);
      if (bd < 10.0f) {
        s->live = 0;
        td_block_fire();
        continue;
      }
    } else {
      int t, found = -1;
      float best = 1e9f;
      for (t = 0; t < 2; t++) {
        float dx, dy, d;
        if (td_boss[t].hp <= 0.0f) continue;
        dx = td_boss[t].x - s->x;
        dy = (td_boss[t].y - 14.0f) - s->y;
        d = dx * dx + dy * dy;
        if (d < best) { best = d; found = t; }
      }
      if (found >= 0) {
        float tx = td_boss[found].x, ty = td_boss[found].y - 14.0f;
        float dx = tx - s->x, dy = ty - s->y;
        float d = sqrtf(dx * dx + dy * dy);
        if (d < 1.0f) d = 1.0f;
        s->vx += (dx / d * 250.0f - s->vx) * clampf(dt * 6.0f, 0.0f, 1.0f);
        s->vy += (dy / d * 250.0f - s->vy) * clampf(dt * 6.0f, 0.0f, 1.0f);
        if (d < 10.0f) {
          td_boss_damage(&td_boss[found], 2.2f);
          s->live = 0;
        }
      }
    }
    if (s->x < -20.0f || s->x > TD_W + 20.0f || s->y < -20.0f || s->y > TD_H + 20.0f) s->live = 0;
  }

  (void)gx; (void)gy;
}

static void update_topdown(float dt, GameInput in) {
  float dx, dy;
  if (td_down_t > 0.0f) {
    /* She is on the ground. The garden takes a breath and starts again. */
    td_down_t -= dt;
    if (td_down_t <= 0.0f) td_enter();
    return;
  }
  dx = (in.right ? 1.0f : 0.0f) - (in.left ? 1.0f : 0.0f);
  dy = (in.action ? 1.0f : 0.0f) - (in.jump ? 1.0f : 0.0f);
  float nx, ny, ddx, ddy, d, want, step;
  int i;
  if (dx != 0.0f && dy != 0.0f) { dx *= 0.70710678f; dy *= 0.70710678f; }
  p.vx = dx * 70.0f;
  p.vy = dy * 70.0f;
  if (dx != 0.0f) p.facing = dx > 0.0f ? 1 : -1;
  nx = p.x + p.vx * dt;
  ny = p.y + p.vy * dt;
  td_collide(&nx, &ny);
  p.x = clampf(nx, 12.0f, TD_W - 12.0f);
  p.y = clampf(ny, 26.0f, TD_H - 10.0f);
  p.anim += (fabsf(p.vx) + fabsf(p.vy)) * dt * 0.25f;

  /* the three walk behind her, each one behind the one before */
  for (i = 0; i < 3; i++) {
    float lx = i ? td_kx[i - 1] : p.x;
    float ly = i ? td_ky[i - 1] : p.y;
    ddx = lx - td_kx[i];
    ddy = ly - td_ky[i];
    d = sqrtf(ddx * ddx + ddy * ddy);
    want = 20.0f + (float)i * 4.0f;
    if (d > want) {
      step = d - want;
      if (step > 130.0f * dt) step = 130.0f * dt;
      td_kx[i] += ddx / d * step;
      td_ky[i] += ddy / d * step;
      td_kanim[i] += dt * 5.0f;
      if (fabsf(ddx) > 1.0f) td_kf[i] = ddx > 0.0f ? 1 : -1;
    }
    td_kx[i] = clampf(td_kx[i], 8.0f, TD_W - 8.0f);
    td_ky[i] = clampf(td_ky[i], 12.0f, TD_H - 6.0f);
  }

  /* The two who ran are between her and the gate. They wake when she comes
   * near, and both of them act on their own clock from the first frame. */
  if (td_fight == 0 && hypotf(p.x - td_gate_x, p.y - (td_gate_y + 52.0f)) < 200.0f)
    td_fight_begin();
  if (td_fight == 1) td_update_fight(dt);

  /* The gate is barred until both are down. It shoulders her back, not past. */
  if (td_fight < 2 && p.y < td_gate_y + 98.0f && fabsf(p.x - td_gate_x) < 58.0f)
    p.y = td_gate_y + 98.0f;

  td_camx = clampf(td_camx + (p.x - W * 0.5f - td_camx) * clampf(dt * 4.0f, 0.0f, 1.0f),
                   0.0f, TD_W - W);
  td_camy = clampf(td_camy + (p.y - H * 0.58f - td_camy) * clampf(dt * 4.0f, 0.0f, 1.0f),
                   0.0f, TD_H - H);

  if (td_fight == 2 && hypotf(p.x - td_gate_x, p.y - (td_gate_y + 44.0f)) < 20.0f) {
    /* She walks into an open gate, and the journey is over. The garden stays
     * on the board behind the ending card. */
    state = 3;
    finished = 1;
    state_t = 0.0f;
  }
}

static void reset_stage(int idx) {
  const StageCfg *cfg;
  int i;
  td_on = 0;
  stage_i = idx;
  cfg = &STAGES[idx];
  stage_len = cfg->length;
  gnd_n = (int)(stage_len / GND_STEP) + 1;
  if (gnd_n > GND_MAX) gnd_n = GND_MAX;

  for (i = 0; i < gnd_n; i++) {
    float wx = i * (float)GND_STEP;
    float y = 138.0f + sinf(wx * 0.010f + idx * 1.7f) * 9.0f
                        + sinf(wx * 0.027f + idx) * 3.0f;
    int g;
    for (g = 0; g < cfg->gap_count; g++) {
      if (wx >= cfg->gaps[g].x0 && wx <= cfg->gaps[g].x1) y = 999.0f;
    }
    gnd[i] = (int16_t)y;
    hill_far[i] = (int8_t)(14.0f + sinf(wx * 0.008f + idx) * 7.0f
                                + sinf(wx * 0.019f) * 3.0f);
    hill_near[i] = (int8_t)(10.0f + sinf(wx * 0.013f + idx * 2.0f) * 6.0f);
  }

  bridge_x0 = cfg->bridge_x0;
  bridge_x1 = cfg->bridge_x1;
  has_bridge = bridge_x1 > bridge_x0 + 1.0f;
  arena_y = 0.0f;
  if (has_bridge) {
    int bx;
    /* The last span is only a bridge: the cliff, one cut, and a level deck
     * across it. No bays, no water at either end of the planks. */
    arena_y = ground_y((bridge_x0 + bridge_x1) * 0.5f);
    if (arena_y > 300.0f) arena_y = ground_y(bridge_x0 - 2.0f);
    for (bx = (int)bridge_x0; bx <= (int)bridge_x1; bx++)
      gnd[gi((float)bx)] = (int16_t)arena_y;
  }

  col_hill_far = to565(cfg->hill_far);
  col_hill_near = to565(cfg->hill_near);
  col_dirt = to565(cfg->dirt);
  col_grass = to565(cfg->grass);
  col_stone = to565(cfg->stone);

  {
    uint16_t top = to565(cfg->sky_top);
    uint16_t bot = to565(cfg->sky_bot);
    int rt = (top >> 11) & 0x1F, gt = (top >> 5) & 0x3F, bt = top & 0x1F;
    int rb = (bot >> 11) & 0x1F, gb = (bot >> 5) & 0x3F, bb = bot & 0x1F;
    for (i = 0; i < H; i++) {
      int r = rt + (rb - rt) * i / H;
      int g = gt + (gb - gt) * i / H;
      int b = bt + (bb - bt) * i / H;
      sky_row[i] = (uint16_t)((r << 11) | (g << 5) | b);
    }
  }

  p.x = 26.0f;
  p.y = ground_y(p.x);
  p.vx = 0;
  p.vy = 0;
  p.on_ground = 1;
  p.facing = 1;
  p.invuln = 0;
  p.shoot_cd = 0;
  p.anim = 0;
  p.stamina = 100.0f;
  p.winded = 0;
  zap_t = 0.0f;
  zap_cd = 0.0f;

  mem_n = MAX_MEM;
  mem_taken = 0;
  {
    static const float frac[4] = { 0.22f, 0.44f, 0.66f, 0.86f };
    for (i = 0; i < MAX_MEM; i++) {
      float mx = stage_len * frac[i];
      if (ground_y(mx) > 300.0f) mx += 70.0f;
      mems[i].x = mx;
      mems[i].y = (int)ground_y(mx) - 12;
      mems[i].taken = 0;
    }
  }

  spider_n = 5 + idx;
  if (spider_n > MAX_SPIDERS) spider_n = MAX_SPIDERS;
  /* the purse for this road, filled before she takes a step */
  purse = 35 + rand() % 46;
  purse_start = purse;
  purse_left = spider_n + keeper_count(idx);
  {
    static const float sfrac[10] = {
      0.22f, 0.34f, 0.46f, 0.56f, 0.66f, 0.74f, 0.80f, 0.84f, 0.88f, 0.92f
    };
    for (i = 0; i < spider_n; i++) {
      float sx = stage_len * sfrac[i];
      if (ground_y(sx) > 300.0f) sx += 50.0f;
      spiders[i].x = sx;
      spiders[i].home = sx;
      spiders[i].dir = (i & 1) ? -1 : 1;
      spiders[i].alive = 1;
    }
  }
  for (i = 0; i < MAX_SHARDS; i++) shards[i].live = 0;
  clear_weather();

  boss_qi = 0;
  keeper_t = 0.0f;
  setup_boss(BOSS_KIND[idx][0]);
  /* The ward is spent, not mended: a road that finds it used leaves it used. */

  cam = 0;
  /* The peddler is set up where the road begins: the window opens first. */
  state = 4;
  state_t = 0;
  shop_sel = 0;
  shop_t = 0.0f;
  banner = 2.6f;
}

/* ---- the save slot ----------------------------------------------------- */
/* One blob, well under half a kilobyte: the road she stands on, the purse it
 * still owes her, every foe still standing, the keeper's wounds and the two
 * at the last gate. The board keeps the bytes (flash on the ESP32, a file in
 * the harness); the engine only turns its state into them and back. */
#define SAVE_MAGIC0 'T'
#define SAVE_MAGIC1 'L'
#define SAVE_MAGIC2 'J'
#define SAVE_VERSION 1

static const GameSaveStore *save_store;

typedef struct {
  uint8_t *p;
  int n, cap, ok;
} SaveOut;

typedef struct {
  const uint8_t *p;
  int n, at, ok;
} SaveIn;

static void s8(SaveOut *o, unsigned v) {
  if (o->n >= o->cap) { o->ok = 0; return; }
  o->p[o->n++] = (uint8_t)(v & 0xFF);
}

static void s16(SaveOut *o, unsigned v) {
  s8(o, v & 0xFF);
  s8(o, (v >> 8) & 0xFF);
}

static void s32(SaveOut *o, uint32_t v) {
  s16(o, v & 0xFFFF);
  s16(o, v >> 16);
}

static void sf(SaveOut *o, float v) {
  uint32_t u;
  memcpy(&u, &v, sizeof u);
  s32(o, u);
}

static unsigned g8(SaveIn *r) {
  if (r->at >= r->n) { r->ok = 0; return 0; }
  return r->p[r->at++];
}

static unsigned g16(SaveIn *r) {
  unsigned a = g8(r);
  return a | (g8(r) << 8);
}

static uint32_t g32(SaveIn *r) {
  uint32_t a = g16(r);
  return a | ((uint32_t)g16(r) << 16);
}

static float gf(SaveIn *r) {
  uint32_t u = g32(r);
  float f;
  memcpy(&f, &u, sizeof f);
  return f;
}

static unsigned save_sum(const uint8_t *b, int n) {
  unsigned s = 0;
  int i;
  for (i = 0; i < n; i++) s = (s + b[i] * 131u + (unsigned)i) & 0xFFFF;
  return s;
}

static int clamp_int(int v, int a, int b) {
  return v < a ? a : (v > b ? b : v);
}

void game_save_store(const GameSaveStore *store) { save_store = store; }

int game_save_available(void) {
  uint8_t head[4];
  int n;
  if (!save_store || !save_store->read) return 0;
  n = save_store->read(head, 4);
  return n >= 4 && head[0] == SAVE_MAGIC0 && head[1] == SAVE_MAGIC1
      && head[2] == SAVE_MAGIC2 && head[3] == SAVE_VERSION;
}

int game_save_now(void) {
  uint8_t buf[GAME_SAVE_MAX];
  SaveOut o;
  unsigned sum, m;
  int i;

  if (!save_store || !save_store->write) return 0;
  o.p = buf;
  o.n = 0;
  o.cap = GAME_SAVE_MAX - 2; /* the checksum takes the last two */
  o.ok = 1;

  s8(&o, SAVE_MAGIC0);
  s8(&o, SAVE_MAGIC1);
  s8(&o, SAVE_MAGIC2);
  s8(&o, SAVE_VERSION);
  s8(&o, (unsigned)clamp_int(stage_i, 0, 3));
  s8(&o, td_on ? 1 : 0);
  s8(&o, (unsigned)clamp_int(max_hp, 1, 5));
  s8(&o, shield_on ? 1 : 0);
  s8(&o, (unsigned)clamp_int(shield_hp, 0, 1));
  s8(&o, pw_fire ? 1 : 0);
  s8(&o, pw_ice ? 1 : 0);
  s8(&o, pw_elec ? 1 : 0);
  s8(&o, auto_kill ? 1 : 0);
  s16(&o, (unsigned)clamp_int(bots_killed, 0, 65535));
  s32(&o, (uint32_t)clamp_int(souls, 0, 1000000));
  s16(&o, (unsigned)clamp_int(purse, 0, 65535));
  s16(&o, (unsigned)clamp_int(purse_start, 0, 65535));
  s16(&o, (unsigned)clamp_int(purse_left, 0, 65535));

  sf(&o, p.x);
  sf(&o, p.y);
  sf(&o, p.vx);
  sf(&o, p.vy);
  s8(&o, (unsigned)clamp_int(p.hp, 0, 255));
  s8(&o, p.facing < 0 ? 0 : 1);
  sf(&o, p.stamina);
  s8(&o, p.winded ? 1 : 0);

  s8(&o, (unsigned)clamp_int(mem_n, 0, MAX_MEM));
  s8(&o, (unsigned)clamp_int(mem_taken, 0, MAX_MEM));
  m = 0;
  for (i = 0; i < mem_n && i < 8; i++) if (mems[i].taken) m |= 1u << i;
  s8(&o, m);

  s8(&o, (unsigned)clamp_int(spider_n, 0, MAX_SPIDERS));
  for (i = 0; i < spider_n && i < MAX_SPIDERS; i++) {
    sf(&o, spiders[i].x);
    sf(&o, spiders[i].home);
    s8(&o, spiders[i].dir < 0 ? 0 : 1);
    s8(&o, spiders[i].alive ? 1 : 0);
  }

  s8(&o, (unsigned)clamp_int(boss_qi, 0, KEEPERS - 1));
  s8(&o, (unsigned)clamp_int(boss.kind, 0, 5));
  sf(&o, boss.hp);
  sf(&o, boss.max_hp);
  sf(&o, boss.x);
  sf(&o, boss.home);
  sf(&o, boss.intro);
  sf(&o, boss.cd);
  sf(&o, boss.burn_t);
  sf(&o, boss.ice_t);
  sf(&o, boss.shock_t);
  sf(&o, boss.cast_t);
  sf(&o, boss.hop_t);
  sf(&o, boss.hop_from);
  sf(&o, boss.hop_to);
  sf(&o, boss.lift);
  s8(&o, boss.alive ? 1 : 0);
  s8(&o, boss.active ? 1 : 0);
  s8(&o, (unsigned)clamp_int(boss.rot, 0, 255));
  s16(&o, (unsigned)clamp_int(boss.hops, 0, 65535));

  s8(&o, (unsigned)clamp_int(td_fight, 0, 2));
  s8(&o, td_shard_turn ? 1 : 0);
  for (i = 0; i < 3; i++) {
    sf(&o, td_kx[i]);
    sf(&o, td_ky[i]);
    s8(&o, td_kf[i] < 0 ? 0 : 1);
  }
  for (i = 0; i < 2; i++) {
    sf(&o, td_boss[i].x);
    sf(&o, td_boss[i].y);
    sf(&o, td_boss[i].hp);
    sf(&o, td_boss[i].max_hp);
    sf(&o, td_boss[i].cd);
    sf(&o, td_boss[i].windup);
    sf(&o, td_boss[i].dash);
    sf(&o, td_boss[i].vx);
    sf(&o, td_boss[i].vy);
  }

  if (!o.ok) return 0;
  sum = save_sum(buf, o.n);
  buf[o.n] = (uint8_t)(sum & 0xFF);
  buf[o.n + 1] = (uint8_t)(sum >> 8);
  if (o.n + 2 > GAME_SAVE_MAX) return 0;
  return save_store->write(buf, o.n + 2) == o.n + 2;
}

int game_load_saved(void) {
  uint8_t buf[GAME_SAVE_MAX];
  SaveIn r;
  unsigned want, m;
  int n, i, stage, kept_spiders, kind;

  if (!save_store || !save_store->read) return 0;
  n = save_store->read(buf, GAME_SAVE_MAX);
  if (n < 8 || n > GAME_SAVE_MAX) return 0;
  if (buf[0] != SAVE_MAGIC0 || buf[1] != SAVE_MAGIC1
      || buf[2] != SAVE_MAGIC2 || buf[3] != SAVE_VERSION) return 0;
  want = (unsigned)buf[n - 2] | ((unsigned)buf[n - 1] << 8);
  if (save_sum(buf, n - 2) != want) return 0;

  stage = buf[4];
  if (stage > 3 || buf[5] > 1) return 0;

  /* Rebuild the road she stood on (ground, sky, palette), then put every
   * living thing back exactly where the save left it. */
  reset_stage(stage);
  clear_weather();

  r.p = buf;
  r.n = n - 2;
  r.at = 4;
  r.ok = 1;

  stage = (int)g8(&r);
  td_on = g8(&r) ? 1 : 0;
  max_hp = clamp_int((int)g8(&r), 1, 5);
  shield_on = g8(&r) ? 1 : 0;
  shield_hp = clamp_int((int)g8(&r), 0, 1);
  pw_fire = g8(&r) ? 1 : 0;
  pw_ice = g8(&r) ? 1 : 0;
  pw_elec = g8(&r) ? 1 : 0;
  auto_kill = g8(&r) ? 1 : 0;
  bots_killed = (int)g16(&r);
  souls = (int)g32(&r);
  if (souls > 1000000) souls = 1000000;
  purse = (int)g16(&r);
  purse_start = (int)g16(&r);
  purse_left = (int)g16(&r);

  p.x = clampf(gf(&r), 8.0f, stage_len - 8.0f);
  p.y = gf(&r);
  p.vx = gf(&r);
  p.vy = gf(&r);
  p.hp = clamp_int((int)g8(&r), 0, max_hp);
  p.facing = g8(&r) ? 1 : -1;
  p.stamina = clampf(gf(&r), 0.0f, 100.0f);
  p.winded = g8(&r) ? 1 : 0;
  p.invuln = 0.0f;
  p.shoot_cd = 0.0f;
  p.on_ground = 1;

  mem_n = clamp_int((int)g8(&r), 0, MAX_MEM);
  mem_taken = clamp_int((int)g8(&r), 0, mem_n);
  m = g8(&r);
  for (i = 0; i < MAX_MEM; i++) mems[i].taken = (i < mem_n && ((m >> i) & 1u)) ? 1 : 0;

  kept_spiders = clamp_int((int)g8(&r), 0, MAX_SPIDERS);
  spider_n = kept_spiders;
  for (i = 0; i < kept_spiders; i++) {
    spiders[i].x = gf(&r);
    spiders[i].home = gf(&r);
    spiders[i].dir = g8(&r) ? 1 : -1;
    spiders[i].alive = g8(&r) ? 1 : 0;
  }
  for (; i < MAX_SPIDERS; i++) spiders[i].alive = 0;

  boss_qi = clamp_int((int)g8(&r), 0, KEEPERS - 1);
  kind = clamp_int((int)g8(&r), 0, 5);
  boss.kind = kind;
  boss.hp = gf(&r);
  boss.max_hp = gf(&r);
  boss.x = gf(&r);
  boss.home = gf(&r);
  boss.intro = gf(&r);
  boss.cd = gf(&r);
  boss.burn_t = gf(&r);
  boss.ice_t = gf(&r);
  boss.shock_t = gf(&r);
  boss.cast_t = gf(&r);
  boss.hop_t = gf(&r);
  boss.hop_from = gf(&r);
  boss.hop_to = gf(&r);
  boss.lift = gf(&r);
  boss.alive = g8(&r) ? 1 : 0;
  boss.active = g8(&r) ? 1 : 0;
  boss.rot = (int)g8(&r);
  boss.hops = (int)g16(&r);
  boss.claw_t = 0.0f;
  boss.pounce_t = 0.0f;
  boss.pounce_x = boss.x;
  boss.steam_t = 0.0f;
  boss.steam_burst = 0.0f;
  boss.bob = 0.0f;
  boss.flash = 0.0f;
  boss.rain_t = 0.0f;
  boss.base_y = 0.0f;

  td_fight = clamp_int((int)g8(&r), 0, 2);
  td_shard_turn = g8(&r) ? 1 : 0;
  for (i = 0; i < 3; i++) {
    td_kx[i] = clampf(gf(&r), 8.0f, TD_W - 8.0f);
    td_ky[i] = clampf(gf(&r), 12.0f, TD_H - 6.0f);
    td_kf[i] = g8(&r) ? 1 : -1;
  }
  for (i = 0; i < 2; i++) {
    td_boss[i].x = clampf(gf(&r), 12.0f, TD_W - 12.0f);
    td_boss[i].y = clampf(gf(&r), 26.0f, TD_H - 10.0f);
    td_boss[i].hp = gf(&r);
    td_boss[i].max_hp = gf(&r);
    td_boss[i].cd = gf(&r);
    td_boss[i].windup = gf(&r);
    td_boss[i].dash = gf(&r);
    td_boss[i].vx = gf(&r);
    td_boss[i].vy = gf(&r);
    td_boss[i].flash = 0.0f;
  }
  for (i = 0; i < TD_SHOTS; i++) td_shot[i].live = 0;
  td_invuln = 0.0f;
  td_hurt_t = 0.0f;
  td_down_t = 0.0f;
  td_shard_cd = 0.4f;
  td_bolt_cd = 0.9f;
  td_gate_x = TD_W - 76.0f;
  td_gate_y = 58.0f;
  td_camx = clampf(p.x - W * 0.5f, 0.0f, TD_W - W);
  td_camy = clampf(p.y - H * 0.58f, 0.0f, TD_H - H);
  if (!td_on) {
    for (i = 0; i < 3; i++) { td_kx[i] = p.x; td_ky[i] = p.y; td_kf[i] = 1; }
    td_fight = 0;
  }

  if (!r.ok) { reset_stage(0); p.hp = max_hp; return 0; }

  cam = clampf(p.x - 110.0f, 0.0f, stage_len - W);
  keeper_t = 0.0f;
  saved_t = 0.0f;
  shop_sel = 0;
  shop_flash = 0.0f;
  finished = 0;
  banner = 1.2f;
  state = 0;
  state_t = 0;
  return 1;
}

void game_init(void) {
  finished = 0;
  td_on = 0;
  souls = 0;
  max_hp = 3;
  auto_kill = 0;
  bots_killed = 0;
  shield_on = 0;
  shield_hp = 0;
  pw_fire = 0;
  pw_ice = 0;
  pw_elec = 0;
  shop_sel = 0;
  memset(fb, 0, sizeof(fb));
  reset_stage(0);
  p.hp = max_hp;
  saved_t = 0.0f;
  /* A kept road opens on the boot menu, where LOAD lives on the desktop. */
  if (game_save_available()) {
    state = 6;
    boot_sel = 0;
  }
}

/* ---- rules ------------------------------------------------------------- */
/* Which attack is which, for the source a blow is booked against. They cost
 * nothing: only the host tools ever look at the code. */
#define HIT_ARROW 1
#define HIT_FBALL 2
#define HIT_HEART 3
#define HIT_KISS 4
#define HIT_FISH 5
#define HIT_WAVE 6
#define HIT_STORM 7
#define HIT_CLAW 8
#define HIT_STEAM 9
#define HIT_SPIDER 10
#ifdef GAME_TEST
/* Host tools only: which attack landed the last blow, and how many have
 * landed in all. A firmware build pays nothing for any of it. */
static int last_hit_src, hits_taken;
#endif

/* src names the attack for the host tools; the board itself does not care. */
static void hurt_from(int dmg, int src) {
  (void)src;
#ifdef GAME_INVINCIBLE
  (void)dmg;
  return;
#endif
  if (p.invuln > 0 || state != 0) return;
  if (shield_hp > 0) {
    shield_hp = 0;
    p.invuln = 1.2f;
    p.vy = -70.0f;
    p.vx = -p.facing * 40.0f;
    return;
  }
  p.hp -= dmg;
#ifdef GAME_TEST
  last_hit_src = src;
  hits_taken++;
#endif
  p.invuln = 1.2f;
  p.vy = -70.0f;
  p.vx = -p.facing * 40.0f;
  if (p.hp <= 0) {
    state = 2;
    state_t = 1.4f;
  }
}

static void shoot(void) {
  /* While a keeper stands her aim is already on it: the shards leave her in
   * both directions, so whichever way she runs the boss is still in reach. */
  int dirs = (boss.alive && boss.active) ? 2 : 1;
  int d, i;
  for (d = 0; d < dirs; d++) {
    float dir = d == 0 ? (float)p.facing : -(float)p.facing;
    for (i = 0; i < MAX_SHARDS; i++) {
      if (!shards[i].live) {
        shards[i].x = p.x + dir * 7.0f;
        shards[i].y = p.y - 11.0f;
        shards[i].vx = dir * 250.0f;
        shards[i].life = 1.6f;
        shards[i].dmg = power_mult();
        shards[i].live = 1;
        break;
      }
    }
  }
  p.shoot_cd = 0.28f;
}

/* ---- the keepers' rules ------------------------------------------------ */
/* A keeper's death: paid out of the road's purse, like everything else. */
static void boss_die(void) {
  boss.hp = 0.0f;
  boss.alive = 0;
  clear_weather();
  souls += roll_souls();
  /* The glade changes hands: the next keeper steps out of the green. */
  {
    int qi = boss_qi + 1;
    while (qi < KEEPERS && BOSS_KIND[stage_i][qi] < 0) qi++;
    if (qi < KEEPERS && BOSS_KIND[stage_i][qi] >= 0) {
      boss_qi = qi;
      setup_boss(BOSS_KIND[stage_i][qi]);
      boss.intro = 1.6f;
      keeper_t = 2.4f;
    }
  }
}

/* ---- the fairy's weather ----------------------------------------------- */
static void clear_weather(void) {
  int i;
  for (i = 0; i < MAX_ARROWS; i++) arrows[i].live = 0;
  for (i = 0; i < MAX_CLONES; i++) clones[i].life = 0.0f;
  for (i = 0; i < MAX_BOLTS; i++) bolts[i].live = 0;
  fball.live = 0;
  wave.live = 0;
  wave2.live = 0;
  storm.live = 0;
  fish_n = 0;
  fish_t = 0.0f;
}

static void bolt_spawn(int kind, float x, float y, float vx, float vy, float life) {
  int i;
  for (i = 0; i < MAX_BOLTS; i++) {
    if (bolts[i].live) continue;
    bolts[i].kind = kind;
    bolts[i].x = x;
    bolts[i].y = y;
    bolts[i].vx = vx;
    bolts[i].vy = vy;
    bolts[i].life = life;
    bolts[i].live = 1;
    return;
  }
}

/* SHOOTING LOVE: three hearts fanned at her, and a poisoned kiss thrown
 * underhand so it arcs. Two powers, no more: the glade is narrow.
 *
 * The fan is three hearts at her chest, a hand's width apart, so one jump
 * takes all three and standing still takes all three: the fan is a wall to
 * be jumped, not a spread to be threaded. The kiss is lobbed over that
 * wall — it is aimed high and falls, so it lands where she stood and a step
 * aside is its whole answer. */
static void love_cast(void) {
  float ey = ground_y(boss.x) - 26.0f;
  float hand = boss.x + (p.x > boss.x ? 10.0f : -10.0f);
  if (boss.spell == 0) {
    float base = atan2f((p.y - 12.0f) - ey, p.x - boss.x);
    int i;
    for (i = -1; i <= 1; i++) {
      float a = base + (float)i * 0.07f;
      bolt_spawn(0, hand, ey, cosf(a) * 104.0f, sinf(a) * 104.0f, 4.0f);
    }
  } else {
    float a = atan2f((p.y - 12.0f) - ey, p.x - boss.x) + 0.12f;
    bolt_spawn(1, hand, ey, cosf(a) * 128.0f, sinf(a) * 128.0f - 24.0f, 3.4f);
  }
  boss.spell = 0;
}

/* THE GREAT WAVE runs the glade low and comes back for her; THE TORNADO
 * takes a column of the glade away for a while; THE RAIN OF FISHES falls
 * twice in the same seven columns. Every one of the three still has one
 * answer she can always give: jump a crest, step out of the column, stand in
 * a gap. */
static void ocean_cast(void) {
  int i;
  if (boss.spell == 0) {
    float from;
    /* The swell, then the sea throwing it back a breath later. The crests
     * are 236 px apart, a second and three fifths: one jump clears one crest
     * and lands with the road clear before the backwash reaches her, so the
     * wave is two jumps and never one jump that is half a beat short. */
    from = boss.x + (float)boss.facing * 18.0f;
    /* A crest is never born in her lap: if the tide has closed on her, or
     * catches her in the air, the swell starts a full second out so she
     * always has the landing and the jump in hand. */
    if (fabsf(from - p.x) < 150.0f) from = p.x - (float)boss.facing * 150.0f;
    wave.x = clampf(from, 8.0f, stage_len - 8.0f);
    wave.dir = boss.facing;
    wave.life = 3.4f;
    wave.hit = 0;
    wave.live = 1;
    wave2.x = clampf(wave.x - (float)boss.facing * 236.0f, 8.0f, stage_len - 8.0f);
    wave2.dir = boss.facing;
    wave2.life = 5.0f;
    wave2.hit = 0;
    wave2.live = 1;
  } else if (boss.spell == 1) {
    /* It takes the road where she stands and keeps it for five seconds: the
     * column opens ten pixels off her feet, on the side away from him, so
     * the seventeen it reaches either side still cover her and standing
     * still is what gets a heart taken. One step is the whole answer — the
     * first blow is held to the half second, and a walk covers forty pixels
     * in that time — so the step is always there to be taken. Staying in it
     * is paid for at almost two hits a second. */
    storm.x = clampf(p.x + (p.x > boss.x ? 10.0f : -10.0f), 20.0f, stage_len - 20.0f);
    storm.life = 5.0f;
    storm.tick = 0.55f;
    storm.live = 1;
  } else {
    /* Seven columns, twenty-eight apart, straight down: a gap of fourteen
     * clear pixels held for the whole fall. The same seven fall again 0.6 s
     * later, so the gap is the answer twice and a step out of it is not. */
    fish_n = MAX_FISH;
    for (i = 0; i < MAX_FISH; i++) {
      float fx = clampf(p.x - 84.0f + (float)i * 28.0f, 14.0f, stage_len - 14.0f);
      fish_col[i] = fx;
      bolt_spawn(2, fx, -12.0f - (float)(i & 1) * 9.0f, 0.0f,
                 170.0f + (float)(i % 3) * 20.0f, 4.5f);
    }
    fish_t = 0.62f;
  }
  boss.spell = 0;
}

/* A crest runs the glade low: it is jumped, never outrun. */
static void step_wave(Wave *w, float dt) {
  float crest;
  w->x += (float)w->dir * 148.0f * dt;
  w->life -= dt;
  crest = ground_y(w->x) - 6.0f;
  if (!w->hit && p.invuln <= 0.0f && fabsf(p.x - w->x) < 13.0f
      && p.y > crest - 4.0f) {
    w->hit = 1;
    hurt_from(1, HIT_WAVE);
  }
  if (w->life <= 0.0f || w->x < 6.0f || w->x > stage_len - 6.0f
      || ground_y(w->x) > 300.0f) w->live = 0;
}

/* Poisoned arrows fall where she stands, the fireball rolls along the ground
 * and the clones loose an arrow whenever they are ready. */
static void update_weather(float dt) {
  int i;
  for (i = 0; i < MAX_ARROWS; i++) {
    Arrow *a = &arrows[i];
    if (!a->live) continue;
    a->y += a->vy * dt;
    if (p.invuln <= 0.0f && fabsf(p.x - a->x) < 7.0f
        && a->y > p.y - 20.0f && a->y < p.y + 2.0f) {
      a->live = 0;
      hurt_from(1, HIT_ARROW);
      continue;
    }
    if (a->y > ground_y(a->x) + 2.0f || a->y > (float)H + 8.0f) a->live = 0;
  }
  if (fball.live) {
    fball.x += fball.vx * dt;
    fball.life -= dt;
    fball.y = ground_y(fball.x) - 8.0f;
    if (p.invuln <= 0.0f && fabsf(p.x - fball.x) < 11.0f && p.y > fball.y - 6.0f) {
      hurt_from(1, HIT_FBALL);
      fball.live = 0;
    } else if (fball.life <= 0.0f || fball.x < 8.0f || fball.x > stage_len - 8.0f
               || ground_y(fball.x) > 300.0f) {
      fball.live = 0;
    }
  }
  for (i = 0; i < MAX_CLONES; i++) {
    Clone *c = &clones[i];
    if (c->life <= 0.0f) continue;
    c->life -= dt;
    c->fire_cd -= dt;
    if (c->fire_cd <= 0.0f) {
      int k;
      for (k = 0; k < MAX_ARROWS; k++) {
        if (arrows[k].live) continue;
        arrows[k].x = c->x;
        arrows[k].y = ground_y(c->x) - 34.0f;
        arrows[k].vy = 150.0f;
        arrows[k].live = 1;
        break;
      }
      c->fire_cd = 1.4f;
    }
  }

  /* the second rain, falling in the columns the first one chose */
  if (fish_t > 0.0f) {
    fish_t -= dt;
    if (fish_t <= 0.0f) {
      for (i = 0; i < fish_n; i++)
        bolt_spawn(2, fish_col[i], -18.0f - (float)(i & 1) * 9.0f, 0.0f,
                   176.0f + (float)(i % 3) * 20.0f, 4.5f);
      fish_n = 0;
    }
  }

  /* the love and the tide share the bolt pool */
  for (i = 0; i < MAX_BOLTS; i++) {
    Bolt *b = &bolts[i];
    if (!b->live) continue;
    b->x += b->vx * dt;
    b->y += b->vy * dt;
    b->life -= dt;
    if (b->kind == 1) b->vy += 90.0f * dt;       /* the kiss arcs */
    else if (b->kind == 2) b->vy += 40.0f * dt;  /* the fish falls harder */
    if (p.invuln <= 0.0f && fabsf(p.x - b->x) < 7.0f
        && b->y > p.y - 20.0f && b->y < p.y + 3.0f) {
      b->live = 0;
      hurt_from(1, HIT_HEART + b->kind);
      continue;
    }
    if (b->life <= 0.0f || b->x < 4.0f || b->x > stage_len - 4.0f
        || b->y > ground_y(b->x) + 2.0f || b->y > (float)H + 8.0f) b->live = 0;
  }
  if (wave.live) step_wave(&wave, dt);
  if (wave2.live) step_wave(&wave2, dt);
  if (storm.live) {
    storm.life -= dt;
    storm.tick -= dt;
    if (storm.tick <= 0.0f && p.invuln <= 0.0f
        && fabsf(p.x - storm.x) < 17.0f
        && p.y > ground_y(storm.x) - 26.0f) {
      storm.tick = 0.85f;
      hurt_from(1, HIT_STORM);
    }
    if (storm.life <= 0.0f) storm.live = 0;
  }
}

static void update_boss(float dt) {
  float ad, sdt;
  if (!boss.alive) return;
  if (!boss.active) {
    /* The keeper of the last bridge sees her from the approach, not from
     * inside its own chest. */
    float seen = boss.x - 150.0f;
    if (boss.kind == 2 && has_bridge) seen = bridge_x0 - 120.0f;
    if (p.x > seen) boss.active = 1;
    else return;
  }
  if (boss.flash > 0.0f) boss.flash -= dt;
  if (boss.steam_burst > 0.0f) boss.steam_burst -= dt;
  boss.bob += dt;
  /* fire keeps eating at it: two percent of everything it has, every second */
  if (boss.burn_t > 0.0f) {
    boss.burn_t -= dt;
    boss.hp -= boss.max_hp * 0.02f * dt;
    if (boss.hp <= 0.0f) { boss_die(); return; }
  }
  if (boss.ice_t > 0.0f) boss.ice_t -= dt;
  if (boss.shock_t > 0.0f) boss.shock_t -= dt;
  /* frost in its blood: everything it does comes slower */
  sdt = boss.ice_t > 0.0f ? dt * 0.55f : dt;
  boss.base_y = (boss.kind == 2 && has_bridge) ? arena_y : ground_y(boss.x);
  if (boss.intro > 0.0f) { boss.intro -= dt; return; }
  boss.facing = (p.x < boss.x) ? -1 : 1;
  ad = fabsf(p.x - boss.x);
  if (boss.kind >= 3) update_weather(dt);

  if (boss.kind == 1) {
    /* the tiger: closes the gap on two legs, swipes, and leaps at her mark */
    if (boss.claw_t > 0.0f) {
      boss.claw_t -= sdt;
      if (boss.claw_t <= 0.0f && ad < 40.0f) hurt_from(1, HIT_CLAW);
      return;
    }
    if (boss.pounce_t > 0.0f) {
      boss.pounce_t -= sdt;
      boss.x += (boss.pounce_x - boss.x) * clampf(sdt * 6.0f, 0.0f, 1.0f);
      boss.lift = sinf((1.0f - boss.pounce_t / 0.5f) * 3.14159f) * 14.0f;
      if (boss.pounce_t <= 0.0f) {
        boss.lift = 0.0f;
        if (fabsf(p.x - boss.x) < 24.0f) hurt_from(1, HIT_CLAW);
        boss.cd = 1.0f;
      }
      return;
    }
    boss.lift = 0.0f;
    if (ad > 44.0f) boss.x += (p.x > boss.x ? 1.0f : -1.0f) * (ad > 120.0f ? 72.0f : 34.0f) * sdt;
    boss.cd -= sdt;
    if (boss.cd <= 0.0f) {
      if (ad < 62.0f) boss.claw_t = 0.4f;
      else { boss.pounce_t = 0.5f; boss.pounce_x = p.x; }
      boss.cd = 1.5f;
    }
  } else if (boss.kind == 3) {
    /* the Forest Fairy: she hovers out of reach and lets the wood fight for
     * her — poisoned arrows out of the canopy, a fireball that rolls the
     * ground, and two shadow clones that shoot while she hides among them */
    int i;
    boss.lift = 12.0f + sinf(boss.bob * 3.0f) * 2.0f;
    if (boss.rain_t > 0.0f) boss.rain_t -= sdt;
    if (ad > 112.0f) boss.x += (p.x > boss.x ? 1.0f : -1.0f) * 24.0f * sdt;
    else if (ad < 68.0f) boss.x -= (p.x > boss.x ? 1.0f : -1.0f) * 20.0f * sdt;
    boss.x = clampf(boss.x, boss.home - 90.0f, boss.home + 90.0f);
    boss.cd -= sdt;
    if (boss.cd <= 0.0f) {
      if (boss.rot == 0) {
        /* The rain of poisoned arrows: eight of them strung across her mark,
         * even to either side, so a step left or right clears the band. The
         * band is 56 wide and the fall is a full second, which leaves a
         * player who only just saw it time to walk out either way. */
        for (i = 0; i < MAX_ARROWS; i++) {
          arrows[i].x = clampf(p.x - 28.0f + (float)i * 8.0f, 12.0f, stage_len - 12.0f);
          arrows[i].y = 14.0f - (float)(i & 1) * 6.0f;
          arrows[i].vy = 110.0f + (float)(i & 1) * 14.0f;
          arrows[i].live = 1;
        }
        boss.rain_t = 1.1f;
        boss.cd = 2.0f;
      } else if (boss.rot == 1) {
        /* the fireball: it rolls low, so a jump clears it */
        fball.x = boss.x + (p.x > boss.x ? 10.0f : -10.0f);
        fball.y = ground_y(fball.x) - 8.0f;
        fball.vx = (p.x > boss.x ? 1.0f : -1.0f) * 92.0f;
        fball.life = 4.0f;
        fball.live = 1;
        boss.cd = 1.9f;
      } else {
        /* the shadow clones: only one of the three is real */
        for (i = 0; i < MAX_CLONES; i++) {
          clones[i].x = clampf(boss.x + (i == 0 ? -34.0f : 34.0f), 14.0f, stage_len - 14.0f);
          clones[i].life = 6.5f;
          clones[i].fire_cd = 0.5f + (float)i * 0.35f;
        }
        boss.cd = 2.3f;
      }
      boss.rot = (boss.rot + 1) % 3;
    }
  } else if (boss.kind == 4) {
    /* the Love Goddess: she hovers just off the ground, fans hearts at her
     * mark and throws kisses that arc and come down poisoned */
    boss.lift = 4.0f + sinf(boss.bob * 1.6f) * 2.0f;
    if (boss.cast_t > 0.0f) {
      boss.cast_t -= sdt;
      if (boss.cast_t <= 0.0f) love_cast();
      else return;
    }
    if (ad > 150.0f) boss.x += (p.x > boss.x ? 1.0f : -1.0f) * 26.0f * sdt;
    else if (ad < 84.0f) boss.x -= (p.x > boss.x ? 1.0f : -1.0f) * 22.0f * sdt;
    boss.x = clampf(boss.x, boss.home - 90.0f, boss.home + 90.0f);
    boss.cd -= sdt;
    if (boss.cd <= 0.0f) {
      boss.spell = boss.rot & 1;  /* hearts, then the kiss, then hearts */
      boss.cast_t = 0.75f;
      boss.cd = 1.3f;
      boss.rot = (boss.rot + 1) % 2;
    }
  } else if (boss.kind == 5) {
    /* the Ocean Rage God: the great wave, the tornado and a sky of fishes */
    boss.lift = 0.0f;
    if (boss.cast_t > 0.0f) {
      boss.cast_t -= sdt;
      if (boss.cast_t <= 0.0f) ocean_cast();
      else return;
    }
    if (ad > 150.0f) boss.x += (p.x > boss.x ? 1.0f : -1.0f) * 22.0f * sdt;
    else if (ad < 100.0f) boss.x -= (p.x > boss.x ? 1.0f : -1.0f) * 30.0f * sdt;
    boss.x = clampf(boss.x, boss.home - 90.0f, boss.home + 90.0f);
    boss.cd -= sdt;
    if (boss.cd <= 0.0f) {
      boss.spell = boss.rot;
      boss.cast_t = 0.80f;
      boss.cd = 0.78f;
      boss.rot = (boss.rot + 1) % 3;
    }
  } else {
    /* the water dragon: leaps from the sea on one side of the bridge into the
     * sea on the other, and every second landing breathes */
    if (boss.steam_t > 0.0f) {
      boss.steam_t -= sdt;
      if (boss.steam_t <= 0.0f) {
        boss.steam_burst = 0.5f;
        /* It runs the whole span, so neither end of the bridge is safe. It
         * rolls low along the planks, though: a jump clears it. */
        if (p.on_ground) {
          if (has_bridge) {
            if (p.x > bridge_x0 - 20.0f && p.x < bridge_x1 + 20.0f) hurt_from(1, HIT_STEAM);
          } else if (ad < 170.0f) {
            hurt_from(1, HIT_STEAM);
          }
        }
      }
      return;
    }
    if (boss.hop_t > 0.0f) {
      float k;
      boss.hop_t -= sdt;
      k = 1.0f - boss.hop_t / 0.9f;
      boss.x = boss.hop_from + (boss.hop_to - boss.hop_from) * k;
      /* One long arc from end to end of the deck, so the leap clears the
       * whole span instead of skimming the boards at either end. */
      boss.lift = powf(sinf(k * 3.14159f), 0.72f) * 44.0f;
      if (boss.hop_t <= 0.0f) {
        boss.lift = 0.0f;
        boss.hops++;
        if (boss.hops % 3 == 0) boss.steam_t = 0.85f;
        boss.cd = 0.8f;
      }
      return;
    }
    boss.lift = 0.0f;
    boss.cd -= sdt;
    if (boss.cd <= 0.0f) {
      boss.hop_from = boss.x;
      if (has_bridge) {
        /* end to end of the deck, never off it */
        boss.hop_to = (boss.x < (bridge_x0 + bridge_x1) * 0.5f)
          ? bridge_x1 - 22.0f : bridge_x0 + 22.0f;
      } else {
        boss.hop_to = (boss.x < boss.home) ? boss.home + 132.0f : boss.home - 132.0f;
      }
      boss.hop_to = clampf(boss.hop_to, 24.0f, stage_len - 24.0f);
      boss.hop_t = 0.9f;
      boss.cd = 0.8f;
    }
  }
}

static void reset_stage(int idx);

static void leave_shop(void) {
  /* The stall is the first thing on every road: leaving it is stepping on. */
  state = 0;
  state_t = 0;
  banner = 1.4f;
}

static void update_shop(int left_pressed, int right_pressed, int jump_pressed, int action_pressed) {
  int paid = souls;
  if (left_pressed) shop_sel = (shop_sel + SHOP_ROWS - 1) % SHOP_ROWS;
  if (right_pressed) shop_sel = (shop_sel + 1) % SHOP_ROWS;
  if (jump_pressed) { leave_shop(); return; }
  if (!action_pressed) return;

  if (shop_sel >= SHOP_ITEMS) { leave_shop(); return; }
  if (shop_sel == 0) {
    /* The ward is hers for good, but a spent one is bought back here: the
     * road does not mend it, and neither does anything else. */
    if (shield_hp <= 0 && souls >= SHOP_COST[0]) {
      souls -= SHOP_COST[0];
      shield_on = 1;
      shield_hp = 1;
    }
  } else if (shop_sel == 1) {
    if (!pw_fire && souls >= SHOP_COST[1]) { souls -= SHOP_COST[1]; pw_fire = 1; }
  } else if (shop_sel == 2) {
    if (!pw_ice && souls >= SHOP_COST[2]) { souls -= SHOP_COST[2]; pw_ice = 1; }
  } else if (shop_sel == 3) {
    if (!pw_elec && souls >= SHOP_COST[3]) { souls -= SHOP_COST[3]; pw_elec = 1; }
  } else if (shop_sel == 4) {
    if (!auto_kill && souls >= SHOP_COST[4]) {
      souls -= SHOP_COST[4];
      auto_kill = 1;
      bots_killed = 0;
    }
  } else if (shop_sel == 5) {
    if (p.hp < max_hp && souls >= SHOP_COST[5]) {
      souls -= SHOP_COST[5];
      p.hp = max_hp;
    }
  }
  /* Make the buy land: the window flashes warm and the soul count settles. */
  if (souls != paid) {
    shop_flash = 1.0f;
    shop_t = 0.0f;
  }
}

static void update_play(float dt, GameInput in, int jump_pressed, int action_pressed) {
  int dir = (in.right ? 1 : 0) - (in.left ? 1 : 0);
  float gy;
  int i;
  /* Holding the shard button while she moves makes her run. The sprint
   * spends her breath; a shard does not. */
  int running = 0;

  if (dir != 0) p.facing = dir;

  running = in.action && dir != 0 && p.on_ground && p.stamina > 0.0f && !p.winded;
  if (running) {
    p.stamina -= 34.0f * dt;
    if (p.stamina <= 0.0f) { p.stamina = 0.0f; p.winded = 1; }
  } else {
    p.stamina += 22.0f * dt;
    if (p.stamina > 100.0f) p.stamina = 100.0f;
    if (p.winded && p.stamina >= 35.0f) p.winded = 0;
  }
  p.vx += (dir * (running ? 118.0f : 74.0f) - p.vx) * clampf(dt * 9.0f, 0.0f, 1.0f);
  if (jump_pressed && p.on_ground) {
    p.vy = -184.0f;
    p.on_ground = 0;
  }
  p.vy += 430.0f * dt;
  p.x = clampf(p.x + p.vx * dt, 8.0f, stage_len - 8.0f);
  p.y += p.vy * dt;

  gy = ground_y(p.x);
  if (gy < 300.0f && p.y >= gy) {
    p.y = gy;
    p.vy = 0;
    p.on_ground = 1;
  } else {
    p.on_ground = 0;
  }
  if (p.y > H + 24) {
    p.hp = 0;
    state = 2;
    state_t = 1.4f;
    return;
  }
  if (p.invuln > 0) p.invuln = fmaxf(0.0f, p.invuln - dt);
  if (p.shoot_cd > 0) p.shoot_cd -= dt;
  if (action_pressed && p.shoot_cd <= 0) shoot();
  p.anim += fabsf(p.vx) * dt * 0.35f;

  for (i = 0; i < MAX_SHARDS; i++) {
    Shard *s = &shards[i];
    if (!s->live) continue;
    s->x += s->vx * dt;
    s->life -= dt;
    if (s->life <= 0) s->live = 0;
  }

  if (zap_t > 0.0f) zap_t -= dt;
  if (zap_cd > 0.0f) zap_cd -= dt;
  if (auto_kill && zap_cd <= 0.0f) {
    int best = -1;
    float bd = 60.0f;
    int k;
    for (k = 0; k < spider_n; k++) {
      float d;
      if (!spiders[k].alive) continue;
      d = fabsf(spiders[k].x - p.x);
      if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) {
      zap_x = spiders[best].x;
      zap_t = 0.22f;
      zap_cd = 0.55f;
      spiders[best].alive = 0;
      bots_killed++;
      souls += roll_souls();
    }
  }

  for (i = 0; i < spider_n; i++) {
    Spider *sp = &spiders[i];
    if (!sp->alive) continue;
    sp->x += sp->dir * 20.0f * dt;
    if (sp->x > sp->home + 30.0f) sp->dir = -1;
    if (sp->x < sp->home - 30.0f) sp->dir = 1;

    if (p.invuln <= 0) {
      float sp_gy = ground_y(sp->x);
      if (fabsf(p.x - sp->x) < 9.0f && p.y > sp_gy - 14.0f && p.y < sp_gy + 2.0f) {
        hurt_from(1, HIT_SPIDER);
      }
    }
    {
      int k;
      for (k = 0; k < MAX_SHARDS; k++) {
        if (!shards[k].live) continue;
        if (fabsf(shards[k].x - sp->x) < 9.0f
            && shards[k].y > ground_y(sp->x) - 16.0f
            && shards[k].y < ground_y(sp->x) + 2.0f) {
          sp->alive = 0;
          shards[k].live = 0;
          souls += roll_souls();
          break;
        }
      }
    }
  }

  update_boss(dt);
  if (boss.alive && boss.active) {
    /* The keeper holds the end of the road: she cannot walk past it. */
    if (p.x > boss.home + 70.0f) p.x = boss.home + 70.0f;
    {
      float bhit_y = boss.base_y - 20.0f - boss.lift;
      for (i = 0; i < MAX_SHARDS; i++) {
        if (!shards[i].live) continue;
        if (fabsf(shards[i].x - boss.x) < 24.0f && fabsf(shards[i].y - bhit_y) < 30.0f) {
          shards[i].live = 0;
          boss.hp -= shards[i].dmg;
          boss.flash = 0.12f;
          if (pw_fire) boss.burn_t = 4.0f;
          if (pw_ice) boss.ice_t = 3.2f;
          if (pw_elec) boss.shock_t = 1.4f;
          if (boss.hp <= 0.0f) boss_die();
        }
      }
    }
  }

  for (i = 0; i < mem_n; i++) {
    if (mems[i].taken) continue;
    if (fabsf(p.x - mems[i].x) < 9.0f
        && p.y > mems[i].y - 2 && p.y < mems[i].y + 18) {
      mems[i].taken = 1;
      mem_taken++;
    }
  }

  cam = clampf(p.x - 110.0f, 0.0f, stage_len - W);

  if (p.x > stage_len - 34.0f && mem_taken >= mem_n && !boss.alive) {
    state = 1;
    state_t = 2.0f;
  }
}

/* ---- drawing ----------------------------------------------------------- */
/* The wilds wear their green above the road as well: a scalloped canopy, tall
 * trunks behind the walk, and bushes, flowers and giant carnivore plants on
 * it. Everything here is a few dozen short runs, so the frame stays cheap. */
static void draw_jungle_back(void) {
  int x, tx;
  float off = fmodf(cam * 0.6f, 96.0f);

  for (x = 0; x < W; x++) {
    int h = 12 + (int)(sinf((cam + x) * 0.05f) * 4.0f)
                + (int)(sinf((cam + x) * 0.13f + 1.7f) * 3.0f);
    rect(x, 0, 1, h, to565(0x0B3320));
    px(x, h, to565(0x1E6A34));
  }

  for (tx = -(int)off; tx < W + 96; tx += 96) {
    int gy = 128 - hill_near[gi(cam * 0.6f + tx)] / 2;
    rect(tx, 20, 4, gy - 20, to565(0x15321A));
    rect(tx - 1, 20, 6, 3, to565(0x0E2A16));
    disc(tx + 1, 18, 10, to565(0x1B5A2C));
    disc(tx - 6, 22, 6, to565(0x226B34));
    disc(tx + 8, 22, 6, to565(0x226B34));
  }
}

/* Plants and flowers stand at the road's own speed. */
static void draw_jungle_ground(void) {
  int x;
  for (x = 0; x < W; x++) {
    float wx = cam + x;
    int g = gnd[gi(wx)];
    int m;
    if (g >= H || g >= 300) continue;
    m = (int)wx % 150;
    if (m == 0) {
      /* a giant carnivore plant: stem, bulb, mouth and teeth */
      rect(x - 1, g - 20, 3, 20, to565(0x2E6A2A));
      disc(x, g - 26, 7, to565(0x7A1E4A));
      disc(x, g - 27, 4, to565(0x2A0618));
      px(x - 4, g - 28, to565(0xFFFFFF));
      px(x + 3, g - 28, to565(0xFFFFFF));
      px(x - 2, g - 24, to565(0xFFFFFF));
      px(x + 1, g - 24, to565(0xFFFFFF));
      rect(x - 5, g - 32, 4, 2, to565(0x3FC24A));
      rect(x + 2, g - 33, 4, 2, to565(0x3FC24A));
    } else if (m % 40 == 0) {
      /* a bush with two flowers in it */
      disc(x, g - 4, 5, to565(0x1E5A2C));
      disc(x + 5, g - 3, 4, to565(0x2E7A3A));
      px(x - 2, g - 8, to565(0xFFB0D8));
      px(x + 5, g - 7, to565(0xFFF0A0));
    } else if (m % 7 == 0) {
      px(x, g - 1, to565(0x9FFFB0));
    }
  }
}

/* The three who walk behind her. The first two are the knights; the third is
 * the brown one who held the last street, and follows her now. */
static void td_draw_keeper(int i) {
  int x = (int)(td_kx[i] - td_camx);
  int y = (int)(td_ky[i] - td_camy);
  int step;
  if (x < -14 || x > W + 14 || y < -20 || y > H + 20) return;
  disc(x, y + 1, 6, to565(0x2A1C10));
  step = ((int)td_kanim[i]) & 1;
  if (i == 2) {
    /* the brown guardian: broad, horned, and hers now */
    rect(x - 5, y - 13, 10, 11, to565(0xB07A4A));
    rect(x - 4, y - 17, 8, 5, to565(0xC89058));
    rect(x - 6, y - 18, 2, 3, to565(0x8A5A32));
    rect(x + 4, y - 18, 2, 3, to565(0x8A5A32));
    px(x - 2, y - 15, to565(0x1A0F08));
    px(x + 2, y - 15, to565(0x1A0F08));
    rect(x - 6, y - 8, 12, 3, to565(0x8A5A32));
    rect(x - 3, y - 2 - step, 2, 4 + step, to565(0x3A2414));
    rect(x + 1, y - 2 - (1 - step), 2, 4 + (1 - step), to565(0x3A2414));
  } else if (i == 1) {
    /* the lady of hearts */
    disc(x, y - 13, 6, to565(0x7A1E4A));
    disc(x, y - 12, 4, to565(0xE8C0A0));
    disc(x - 5, y - 16, 2, to565(0xFFB0D8));
    disc(x + 5, y - 16, 2, to565(0xFFB0D8));
    rect(x - 4, y - 9, 8, 8, to565(0xFF7AB0));
    rect(x - 5, y - 2, 10, 2, to565(0xFFB0D8));
    px(x - 1, y - 13, to565(0x1A1020));
    px(x + 2, y - 13, to565(0x1A1020));
  } else {
    /* the fairy of the green */
    disc(x, y - 13, 6, to565(0x226B3A));
    disc(x, y - 12, 4, to565(0xE8C0A0));
    disc(x - 5, y - 16, 2, to565(0xBFF0C0));
    disc(x + 5, y - 16, 2, to565(0xBFF0C0));
    rect(x - 4, y - 9, 8, 8, to565(0x3FC24A));
    rect(x - 5, y - 2, 10, 2, to565(0x7DE08A));
    px(x - 1, y - 13, to565(0x1A2A12));
    px(x + 2, y - 13, to565(0x1A2A12));
  }
}

static void td_draw_girl(void) {
  int x = (int)(p.x - td_camx);
  int y = (int)(p.y - td_camy);
  int step = (int)p.anim & 1;
  disc(x, y + 1, 6, to565(0x2A1C10));
  rect(x - 3, y - 13, 6, 7, to565(0xD8D2C4));
  rect(x - 2, y - 18, 5, 5, to565(0xE8C0A0));
  rect(x - 3, y - 19, 7, 3, to565(0x3A2A2A));
  rect(x - 3 + p.facing, y - 13, 3, 2, to565(0xB03A3A));
  rect(x - 2, y - 6 + step, 2, 6 - step, to565(0x2A2438));
  rect(x + 1, y - 6 + (1 - step), 2, 6 - (1 - step), to565(0x2A2438));
  /* the keepers' ward: a pale ring, bright when it takes the fire */
  if (td_fight == 1 && td_ward > 0.0f) {
    int a;
    for (a = 0; a < 16; a++) {
      int rx = (int)(cosf((float)a * 0.3927f) * 10.0f);
      int ry = (int)(sinf((float)a * 0.3927f) * 11.0f);
      px(x + rx, y - 9 + ry, to565(0xFFFFFF));
    }
  }
}

/* Red and yellow, at the last gate. Flat sprites, a shadow, and an aura that
 * flares when they are gathering their next blow. */
static void td_draw_boss(int i) {
  TdBoss *b = &td_boss[i];
  int x = (int)(b->x - td_camx);
  int y = (int)(b->y - td_camy);
  uint16_t body = i == 0 ? to565(0xFF5A6A) : to565(0xFFD166);
  uint16_t dark = i == 0 ? to565(0x7A2028) : to565(0x8A6A1A);
  int k;
  if (b->hp <= 0.0f) return;
  disc(x, y + 1, 12, to565(0x2A1810));
  if (b->windup > 0.0f) {
    if (i == 0) {
      /* the ball of fire gathering over red, growing until it is thrown */
      int r = 2 + (int)((1.0f - clampf(b->windup / 0.9f, 0.0f, 1.0f)) * 4.0f);
      disc(x, y - 40, r + 2, to565(0xFF6A2A));
      disc(x, y - 40, r, to565(0xFFB055));
      disc(x - 1, y - 41, r / 2 + 1, to565(0xFFF0C0));
    } else {
      /* the mark on the ground before the blow lands */
      for (k = 0; k < 12; k++) {
        int a = k * 30;
        int rx = (int)(cosf(a * 0.01745f) * 24.0f);
        int ry = (int)(sinf(a * 0.01745f) * 10.0f);
        px(x + rx, y + ry, body);
      }
    }
  }
  /* the long coat, the shoulders, the pale head and a late crown of hair */
  rect(x - 6, y - 26, 12, 22, dark);
  rect(x - 5, y - 26, 10, 20, body);
  rect(x - 9, y - 27, 4, 8, dark);
  rect(x + 5, y - 27, 4, 8, dark);
  disc(x, y - 31, 5, to565(0xE8C0A0));
  rect(x - 6, y - 35, 12, 4, dark);
  /* her eye-light, the only bright thing on her */
  px(x - 2, y - 31, to565(0xFFF0D0));
  if (b->flash > 0.0f) disc(x, y - 20, 8, to565(0xFFFFFF));
}

static void td_draw_shots(void) {
  int i;
  for (i = 0; i < TD_SHOTS; i++) {
    TdShot *s = &td_shot[i];
    int x, y;
    if (!s->live) continue;
    x = (int)(s->x - td_camx);
    y = (int)(s->y - td_camy);
    if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
    if (s->kind == 0) {
      disc(x, y, 2, to565(0xFFD166));
      px(x, y, to565(0xFFF2C0));
    } else if (s->kind == 1) {
      /* Her X, and the three of them in it: the white halo is the ghosts' */
      disc(x, y, 3, to565(0xD8E4FF));
      disc(x, y, 2, to565(0xFFFFFF));
      px(x, y, to565(0xFFFFFF));
    } else {
      /* the big fire: too large to step past */
      disc(x, y, 7, to565(0xFF6A2A));
      disc(x, y, 5, to565(0xFFB055));
      disc(x - 1, y - 1, 2, to565(0xFFF0C0));
    }
  }
  /* the brown keeper's strike, from behind her shoulder onto yellow */
  if (td_fight == 1 && td_brown_t > 0.0f && td_boss[1].hp > 0.0f) {
    float x0 = td_kx[2] - td_camx, y0 = td_ky[2] - 14.0f - td_camy;
    float x1 = td_boss[1].x - td_camx, y1 = td_boss[1].y - 16.0f - td_camy;
    int n;
    for (n = 1; n < 12; n++) {
      float u = (float)n / 12.0f;
      px((int)(x0 + (x1 - x0) * u), (int)(y0 + (y1 - y0) * u),
         to565(n & 1 ? 0xFFE9C8 : 0xE0A868));
    }
  }
}

/* The garden from above: brown earth, a worn path, green and red bushes, dark
 * stones, and the last gate. Everything stands on the ground it covers and is
 * given a shadow, which is all the false depth the frame needs. */
static void draw_topdown(void) {
  int x, y, i;
  float gx = td_gate_x - td_camx;
  float gy = td_gate_y + 52.0f - td_camy;

  /* the earth, in bands of two browns so the ground has a grain */
  for (y = 0; y < H; y++) {
    int wy = (int)td_camy + y;
    uint16_t c = ((wy / 24) & 1) ? to565(0x5C4229) : to565(0x553C25);
    uint16_t *row = &fb[y * W];
    for (x = 0; x < W; x++) row[x] = c;
  }

  /* the worn path: one band from where she came in to the gate's foot */
  for (x = 0; x < W; x++) {
    float wx = td_camx + (float)x;
    float t = (wx - 64.0f) / (td_gate_x - 64.0f);
    float py;
    int sy;
    if (t < 0.0f || t > 1.0f) continue;
    py = (TD_H - 64.0f) + ((td_gate_y + 18.0f) - (TD_H - 64.0f)) * t;
    sy = (int)(py - td_camy);
    rect(x, sy - 16, 1, 33, to565(0x6D4C2C));
    rect(x, sy - 10, 1, 21, to565(0x86633C));
    rect(x, sy - 3, 1, 7, to565(0x9A7649));
  }

  /* specks of dust, fixed to the ground instead of the screen */
  for (y = 0; y < H; y += 18) {
    for (x = 0; x < W; x += 20) {
      unsigned h = td_hash(((int)td_camx + x) / 20, ((int)td_camy + y) / 18, 99);
      if ((h % 3u) == 0u)
        px(x + (int)(h % 20u), y + (int)((h >> 5) % 18u), to565(0x49331F));
    }
  }

  /* the scatter, cell by cell, far to near */
  {
    int cx0 = (int)(td_camx / TD_CELL) - 1;
    int cy0 = (int)(td_camy / TD_CELL) - 1;
    int cx1 = (int)((td_camx + W) / TD_CELL) + 1;
    int cy1 = (int)((td_camy + H) / TD_CELL) + 1;
    for (y = cy0; y <= cy1; y++) {
      for (x = cx0; x <= cx1; x++) {
        float ox = 0.0f, oy = 0.0f, r = 0.0f;
        int kind = td_cell_at(x, y, &ox, &oy, &r);
        int sx, sy, rr;
        if (kind < 0) continue;
        sx = (int)(ox - td_camx);
        sy = (int)(oy - td_camy);
        rr = (int)r;
        if (sx < -14 || sx > W + 14 || sy < -20 || sy > H + 20) continue;
        disc(sx, sy + 1, rr + 2, to565(0x3A2818));
        if (kind == 2) {
          disc(sx, sy - rr / 2, rr, to565(0x3A2A1B));
          disc(sx - 1, sy - rr, rr * 3 / 4, to565(0x4A3524));
          px(sx - 2, sy - rr - 1, to565(0x6A4D31));
        } else {
          uint16_t base = kind == 1 ? to565(0x8A2F2A) : to565(0x28592C);
          uint16_t lit = kind == 1 ? to565(0xB5453A) : to565(0x3F8A3F);
          disc(sx, sy - rr / 2, rr, base);
          disc(sx - rr / 2, sy - rr, rr * 2 / 3, lit);
          if (kind == 1) px(sx + 1, sy - rr, to565(0xE8C46A));
          else px(sx - 2, sy - rr - 1, to565(0xA6E294));
        }
      }
    }
  }

  /* the gate: two piers, a lintel, and a seam of light */
  if (gx > -70.0f && gx < W + 70.0f) {
    int igx = (int)gx, igy = (int)gy;
    disc(igx - 28, igy + 2, 10, to565(0x3E2C1A));
    disc(igx + 28, igy + 2, 10, to565(0x3E2C1A));
    rect(igx - 34, igy - 48, 11, 49, to565(0x3A2A1B));
    rect(igx - 32, igy - 48, 4, 49, to565(0x5F452D));
    rect(igx + 23, igy - 48, 11, 49, to565(0x3A2A1B));
    rect(igx + 25, igy - 48, 4, 49, to565(0x5F452D));
    rect(igx - 40, igy - 60, 80, 13, to565(0x3A2A1B));
    rect(igx - 38, igy - 58, 76, 5, to565(0x5F452D));
    /* the doorway itself: a dark opening with a seam of warm light in it */
    rect(igx - 22, igy - 46, 44, 46, to565(0x1E1409));
    rect(igx - 18, igy - 44, 4, 43, to565(0x4A3018));
    rect(igx + 14, igy - 44, 4, 43, to565(0x4A3018));
    rect(igx - 3, igy - 44, 6, 43, to565(0xE8B860));
    rect(igx - 1, igy - 44, 2, 43, to565(0xFFF0C0));
    for (i = 0; i < 5; i++)
      px(igx - 16 + i * 8, igy - 42 + (i & 1) * 4, to565(0xFFD9A0));
    if (td_fight == 1) {
      /* barred: the gate is shut while red and yellow still stand */
      for (i = 1; i <= 4; i++)
        rect(igx - 22 + i * 9, igy - 46, 3, 46, to565(0x241708));
      rect(igx - 22, igy - 26, 44, 3, to565(0x5F452D));
    }
    text_center(td_fight == 2 ? "THE GATE IS OPEN" : "THE LAST GATE", igy - 72, 1,
                to565(0xF0DCB4));
  }

  /* the whole party, back to front: the three keepers, the girl, and - once
   * they are up - red and yellow, each drawn on the ground it stands on */
  {
    int order[6] = { 0, 1, 2, 3, 4, 5 };
    float yy[6];
    int a, b;
    yy[0] = td_ky[0]; yy[1] = td_ky[1]; yy[2] = td_ky[2]; yy[3] = p.y;
    yy[4] = td_boss[0].hp > 0.0f ? td_boss[0].y : 9999.0f;
    yy[5] = td_boss[1].hp > 0.0f ? td_boss[1].y : 9999.0f;
    for (a = 0; a < 5; a++) {
      for (b = a + 1; b < 6; b++) {
        if (yy[order[b]] < yy[order[a]]) {
          int tmp = order[a]; order[a] = order[b]; order[b] = tmp;
        }
      }
    }
    for (a = 0; a < 6; a++) {
      int idx = order[a];
      if (idx == 3) td_draw_girl();
      else if (idx == 4) td_draw_boss(0);
      else if (idx == 5) td_draw_boss(1);
      else td_draw_keeper(idx);
    }
  }
  td_draw_shots();

  /* her hurt flash, over the whole frame */
  if (td_hurt_t > 0.0f) {
    int a = (int)(td_hurt_t * 8.0f);
    if (a > 6) a = 6;
    {
      int yy2, xx;
      for (yy2 = 0; yy2 < H; yy2++) {
        uint16_t *row = &fb[yy2 * W];
        for (xx = 0; xx < W; xx++) {
          uint16_t c = row[xx];
          int r = (c >> 11) & 0x1F, g = (c >> 5) & 0x3F, b = c & 0x1F;
          r += a; if (r > 31) r = 31;
          row[xx] = (uint16_t)((r << 11) | (g << 5) | b);
        }
      }
    }
  }
  if (td_down_t > 0.0f) {
    text_center("SHE FALLS", 82, 2, to565(0xF08080));
    text_center("THE GARDEN BEGINS AGAIN", 104, 1, to565(0xD0B0B0));
  }
}

static void draw_world(void) {
  int x, i;

  if (td_on) { draw_topdown(); return; }

  for (i = 0; i < H; i++) {
    uint16_t *row = &fb[i * W];
    for (x = 0; x < W; x++) row[x] = sky_row[i];
  }

  disc(W - 64, 42, 13, to565(0xF2D8A0));

  if (stage_i == 3) draw_jungle_back();

  for (x = 0; x < W; x++) {
    int idx = gi(cam * 0.35f + x);
    int top = 120 - hill_far[idx];
    rect(x, top, 1, 150 - top, col_hill_far);
  }
  for (x = 0; x < W; x++) {
    int idx = gi(cam * 0.6f + x);
    int top = 134 - hill_near[idx];
    rect(x, top, 1, 162 - top, col_hill_near);
  }

  for (x = 0; x < W; x++) {
    float wx = cam + x;
    int g;
    if (has_bridge && wx >= bridge_x0 - 1.0f && wx <= bridge_x1 + 1.0f) continue;
    g = gnd[gi(wx)];
    if (g >= H || g >= 300) continue;
    rect(x, g, 1, H - g, col_dirt);
    px(x, g, col_grass);
    if ((((int)wx / 2) % 17) == 0) px(x, g + 5, col_stone);
  }

  if (stage_i == 3) draw_jungle_ground();

  if (has_bridge) {
    /* The span rides over one cut: dark air under the planks, and nothing
     * at either end of the bridge but the cliff it lands on. */
    int bx0 = (int)(bridge_x0 - cam);
    int bx1 = (int)(bridge_x1 - cam);
    int deck = (int)arena_y;
    for (x = bx0 - 1; x < bx1 + 1; x++) {
      if (x < 0 || x >= W) continue;
      rect(x, deck + 4, 1, H - deck - 4, to565(0x08141A));
    }
    for (x = bx0; x < bx1; x++) {
      if (x < 0 || x >= W) continue;
      rect(x, deck - 2, 1, 4, ((x >> 1) & 1) ? to565(0x6A4A2A) : to565(0x8A6238));
      if ((x % 11) == 0) {
        rect(x, deck - 8, 1, 6, to565(0x3A2A1A));
        px(x, deck - 9, to565(0x9AB07A));
      }
    }
  }

  for (i = 0; i < mem_n; i++) {
    int mx, my;
    if (mems[i].taken) continue;
    mx = (int)(mems[i].x - cam);
    my = mems[i].y + (int)(sinf(mems[i].x * 0.1f) * 2.0f);
    if (mx < -8 || mx > W + 8) continue;
    px(mx, my, to565(0xFFFFFF));
    px(mx - 1, my, to565(0x9FE8FF));
    px(mx + 1, my, to565(0x9FE8FF));
    px(mx, my - 1, to565(0x9FE8FF));
    px(mx, my + 1, to565(0x9FE8FF));
  }

  for (i = 0; i < spider_n; i++) {
    int sx, sy;
    if (!spiders[i].alive) continue;
    sx = (int)(spiders[i].x - cam);
    if (sx < -16 || sx > W + 16) continue;
    sy = (int)ground_y(spiders[i].x);
    rect(sx - 6, sy - 9, 12, 6, to565(0x140E16));
    rect(sx - 4, sy - 11, 8, 3, to565(0x1E1520));
    px(sx - 3, sy - 9, to565(0xD04040));
    px(sx + 3, sy - 9, to565(0xD04040));
    px(sx - 7, sy - 8, to565(0x140E16));
    px(sx + 7, sy - 8, to565(0x140E16));
    px(sx - 6, sy - 5, to565(0x140E16));
    px(sx + 6, sy - 5, to565(0x140E16));
  }

  draw_boss();

  /* the fairy's weather, drawn over the road she stands on */
  for (i = 0; i < MAX_ARROWS; i++) {
    int ax, ay;
    if (!arrows[i].live) continue;
    ax = (int)(arrows[i].x - cam);
    ay = (int)arrows[i].y;
    if (ax < -4 || ax > W + 4) continue;
    px(ax, ay, to565(0x7DE08A));
    px(ax, ay + 1, to565(0x9FFFB0));
    px(ax - 1, ay + 2, to565(0x2E7A4A));
    px(ax - 1, ay - 1, to565(0xFFB0D8));
  }
  if (fball.live) {
    int fx = (int)(fball.x - cam), fy = (int)fball.y;
    rect(fx - 12, fy + 1, 5, 1, to565(0x8A3A10));
    disc(fx, fy, 8, to565(0xB03A12));
    disc(fx, fy, 6, to565(0xFF8A3C));
    disc(fx + 1, fy, 3, to565(0xFFD166));
    disc(fx + 2, fy, 2, to565(0xFFF6D8));
  }
  for (i = 0; i < MAX_CLONES; i++) {
    int cx, cy, wing;
    if (clones[i].life <= 0.0f) continue;
    if (clones[i].life < 1.2f && sinf(clones[i].life * 20.0f) < 0.0f) continue;
    cx = (int)(clones[i].x - cam);
    cy = (int)ground_y(clones[i].x) - 12;
    wing = (int)(sinf(clones[i].life * 12.0f) * 2.0f);
    disc(cx, cy - 8, 7, to565(0x1B4A2A));
    disc(cx - 6, cy - 12 + wing, 4, to565(0x2E7A4A));
    disc(cx + 6, cy - 12 - wing, 4, to565(0x2E7A4A));
    rect(cx - 4, cy - 8, 8, 9, to565(0x2A5A34));
    rect(cx - 3, cy - 13, 6, 5, to565(0x2E7A4A));
    px(cx - 2, cy - 11, to565(0x9FFFB0));
    px(cx + 2, cy - 11, to565(0x9FFFB0));
  }

  draw_weather();

  /* Her X wears whatever the peddler put in it: flame, a violet bolt, the
   * same white shard she started with — and a look of its own once two or
   * three elements are in it. */
  {
    int xlook, n = power_count();
    uint16_t scol = to565(0x9FE8FF);
    if (n >= 3) xlook = 7;                                   /* vapour */
    else if (n == 2) xlook = (pw_fire && pw_ice) ? 4         /* mist */
                          : (pw_fire ? 5 : 6);              /* plasma, storm */
    else if (pw_fire) xlook = 1;
    else if (pw_elec) xlook = 3;
    else if (pw_ice) xlook = 2;
    else xlook = 0;
    if (xlook == 1) scol = to565(0xFF8A3C);
    else if (xlook == 3) scol = to565(0xC9A6FF);
    else if (xlook == 2) scol = to565(0xBFE6FF);
    for (i = 0; i < MAX_SHARDS; i++) {
      int sx, sy;
      if (!shards[i].live) continue;
      sx = (int)(shards[i].x - cam);
      sy = (int)shards[i].y;
      if (xlook == 1) {
        /* a small ball of flame with its tail behind it */
        rect(sx - 3, sy, 3, 1, scol);
        px(sx, sy, to565(0xFFD166));
        px(sx + 1, sy, to565(0xFFF6D8));
      } else if (xlook == 3) {
        /* a violet bolt, jagged end to end */
        px(sx, sy - 1, scol);
        px(sx + 1, sy, to565(0xF3E8FF));
        px(sx + 2, sy - 1, scol);
      } else if (xlook == 4) {
        /* hot mist: a soft pale cloud with the ember still in it */
        px(sx - 4, sy, to565(0xCFC4C4));
        rect(sx - 3, sy - 1, 2, 1, to565(0xDCE6EC));
        px(sx, sy, to565(0xEFE6E0));
        px(sx + 1, sy - 1, to565(0xFFFFFF));
        px(sx + 1, sy + 1, to565(0xFF8A3C));
      } else if (xlook == 5) {
        /* plasma: the charge sheathed in flame */
        rect(sx - 3, sy, 2, 1, to565(0xFF8A3C));
        px(sx, sy - 1, to565(0xC9A6FF));
        px(sx + 1, sy, to565(0xFFFFFF));
        px(sx + 2, sy - 1, to565(0xC9A6FF));
      } else if (xlook == 6) {
        /* storm: cold lightning with a crystal riding on it */
        px(sx, sy - 1, to565(0x5CC0FF));
        px(sx + 1, sy, to565(0xEAFAFF));
        px(sx + 2, sy - 1, to565(0x5CC0FF));
        px(sx + 2, sy - 3, to565(0xDFF3FF));
      } else if (xlook == 7) {
        /* all three: the flame tail, the violet charge, the cold head */
        rect(sx - 4, sy, 2, 1, to565(0xFF8A3C));
        px(sx - 2, sy + 1, to565(0xDCE6EC));
        px(sx, sy - 1, to565(0xC9A6FF));
        px(sx + 1, sy, to565(0xFFFFFF));
        px(sx + 2, sy - 1, to565(0xBFE6FF));
      } else {
        rect(sx, sy, 3, 1, to565(0xFFFFFF));
        px(sx - 2, sy, scol);
      }
    }
  }

  if (p.invuln <= 0 || sinf(p.invuln * 28.0f) > 0) {
    int px0 = (int)(p.x - cam);
    int py0 = (int)p.y;
    int step = (int)p.anim & 1;
    /* Her dress is nearly the same pale cream as the brightest band winding
     * up the tornado, so inside the seventeen pixels the wind reaches she
     * gets a dark rim: the step out is the answer, and she has to be seen to
     * take it. The rim is drawn only while the blow can land. */
    if (storm.live && fabsf(p.x - storm.x) < 17.0f) {
      uint16_t rim = to565(0x101C28);
      rect(px0 - 4, py0 - 20, 9, 5, rim);   /* hair */
      rect(px0 - 3, py0 - 19, 7, 7, rim);   /* head */
      rect(px0 - 4, py0 - 14, 8, 9, rim);   /* dress */
      rect(px0 - 3, py0 - 7, 3, 8, rim);    /* boots */
      rect(px0 + 1, py0 - 7, 3, 8, rim);
    }
    rect(px0 - 3, py0 - 13, 6, 7, to565(0xD8D2C4));
    rect(px0 - 2, py0 - 18, 5, 5, to565(0xE8C0A0));
    rect(px0 - 3, py0 - 19, 7, 3, to565(0x3A2A2A));
    rect(px0 - 3 + p.facing, py0 - 13, 3, 2, to565(0xB03A3A));
    if (p.on_ground) {
      rect(px0 - 2, py0 - 6 + step, 2, 6 - step, to565(0x2A2438));
      rect(px0 + 1, py0 - 6 + (1 - step), 2, 6 - (1 - step), to565(0x2A2438));
    } else {
      rect(px0 - 2, py0 - 6, 2, 4, to565(0x2A2438));
      rect(px0 + 1, py0 - 5, 2, 4, to565(0x2A2438));
    }
  }

  /* the guardians' strike: two cold lines out of nowhere */
  if (zap_t > 0.0f) {
    int x0 = (int)(p.x - cam);
    int y0 = (int)p.y - 18;
    int x1 = (int)(zap_x - cam);
    int y1 = (int)ground_y(zap_x) - 9;
    int dx = abs(x1 - x0), dy = abs(y1 - y0);
    int steps = dx > dy ? dx : dy;
    int s;
    for (s = 0; s <= steps; s++) {
      int xx = x0 + (steps ? (x1 - x0) * s / steps : 0);
      int yy = y0 + (steps ? (y1 - y0) * s / steps : 0);
      px(xx, yy, to565(0xCFE8FF));
      px(xx, yy + 1, to565(0x6F9FC8));
    }
  }
}

static void draw_boss(void) {
  int bx, by, i;
  if (!boss.alive) return;
  bx = (int)(boss.x - cam);
  if (bx < -60 || bx > W + 60) return;
  by = (int)(((boss.kind == 2 && boss.base_y > 1.0f) ? boss.base_y : ground_y(boss.x)) - boss.lift);
  if (boss.kind == 1) {
    rect(bx - 9, by - 30, 18, 22, to565(0xB4651C));
    rect(bx - 7, by - 34, 14, 8, to565(0xD08634));
    rect(bx - 5, by - 30, 10, 13, to565(0xE8CFA4));
    rect(bx - 3, by - 44, 12, 11, to565(0xD08634));
    px(bx - 2, by - 42, to565(0xFFD47A));
    px(bx + 4, by - 42, to565(0xFFD47A));
    px(bx - 1, by - 40, to565(0x1A0F08));
    px(bx + 3, by - 40, to565(0x1A0F08));
    rect(bx + 5, by - 39, 5, 3, to565(0xF0DCB4));
    for (i = 0; i < 3; i++) rect(bx - 9 + i * 5, by - 28, 2, 5, to565(0x3A2210));
    rect(bx - 11, by - 26, 3, 10, to565(0xA85A18));
    rect(bx + 8, by - 26, 3, 10, to565(0xA85A18));
    rect(bx - 6, by - 10, 4, 10, to565(0x3A2414));
    rect(bx + 2, by - 10, 4, 10, to565(0x3A2414));
    if (boss.claw_t > 0.0f) rect(bx - 20, by - 30, 9, 4, to565(0xD89A4C));
  } else if (boss.kind == 3) {
    /* the Forest Fairy: a glow with wings, a green dress and a wand */
    int wing = (int)(sinf(boss.bob * 9.0f) * 2.0f);
    disc(bx, by - 14, 13, to565(0x16422A));
    disc(bx, by - 14, 10, to565(0x226B3A));
    disc(bx - 8, by - 18 + wing, 5, to565(0xBFF0C0));
    disc(bx + 8, by - 18 - wing, 5, to565(0xBFF0C0));
    rect(bx - 5, by - 12, 10, 12, to565(0x3FC24A));
    rect(bx - 6, by - 14, 12, 3, to565(0x7DE08A));
    rect(bx - 4, by - 19, 8, 6, to565(0xE8C0A0));
    rect(bx - 5, by - 20, 10, 3, to565(0x8AE060));
    px(bx - 2, by - 16, to565(0x1A2A12));
    px(bx + 2, by - 16, to565(0x1A2A12));
    px(bx, by - 22, to565(0xFFF0A0));
    px(bx - 2, by - 22, to565(0xFFE060));
    px(bx + 2, by - 22, to565(0xFFE060));
    rect(bx + 7, by - 18, 1, 9, to565(0x8A6238));
    px(bx + 7, by - 19, to565(0xFFF0A0));
    /* while the rain is strung, a green line gathers over her */
    if (boss.rain_t > 0.0f) rect(bx - 7, by - 27, 15, 2, to565(0x9FFFB0));
  } else if (boss.kind == 4) {
    /* the Love Goddess: pink, crowned, with her heart already in her hand */
    int wing = (int)(sinf(boss.bob * 5.0f) * 2.0f);
    disc(bx, by - 22, 14, to565(0x4A1230));
    disc(bx, by - 22, 11, to565(0x7A1E4A));
    disc(bx - 10, by - 26 + wing, 5, to565(0xFFB0D8));
    disc(bx + 10, by - 26 - wing, 5, to565(0xFFB0D8));
    rect(bx - 6, by - 18, 12, 18, to565(0xFF7AB0));
    rect(bx - 8, by - 6, 16, 3, to565(0xFFB0D8));
    rect(bx - 5, by - 26, 10, 9, to565(0xE8C0A0));
    rect(bx - 8, by - 28, 16, 4, to565(0x8A2A50));
    rect(bx - 8, by - 25, 3, 12, to565(0x8A2A50));
    rect(bx + 6, by - 25, 3, 12, to565(0x8A2A50));
    px(bx - 2, by - 22, to565(0x1A1020));
    px(bx + 2, by - 22, to565(0x1A1020));
    px(bx - 3, by - 20, to565(0xFF5A96));
    px(bx + 3, by - 20, to565(0xFF5A96));
    for (i = -5; i <= 5; i += 5) rect(bx + i, by - 31, 3, 3, to565(0xFFD166));
    px(bx, by - 33, to565(0xFF5A96));
    /* the heart she is holding out */
    disc(bx + 9, by - 18, 2, to565(0xFF5A96));
    disc(bx + 13, by - 18, 2, to565(0xFF5A96));
    rect(bx + 8, by - 17, 7, 2, to565(0xFF5A96));
    px(bx + 10, by - 14, to565(0xFFB0D8));
    /* while she gathers, the heart in her hand swells */
    if (boss.cast_t > 0.0f) disc(bx + 12, by - 18, 5, to565(0xFFB0D8));
  } else if (boss.kind == 5) {
    /* the Ocean Rage God: a tall figure of the tide, coral on his brow and
     * a trident in his hand */
    int k;
    disc(bx, by - 34, 15, to565(0x0E3A48));
    disc(bx, by - 34, 12, to565(0x1D6A7A));
    rect(bx - 10, by - 30, 20, 30, to565(0x1D5A60));
    rect(bx - 13, by - 24, 26, 6, to565(0x2A8AA0));
    rect(bx - 7, by - 30, 14, 10, to565(0x8FC9BF));
    rect(bx - 6, by - 40, 12, 11, to565(0x9FD8C8));
    px(bx - 3, by - 36, to565(0x0A2030));
    px(bx + 3, by - 36, to565(0x0A2030));
    rect(bx - 5, by - 38, 10, 2, to565(0xC9F0E4));
    for (k = 0; k < 3; k++) {
      int cx = bx - 5 + k * 5;
      rect(cx, by - 45, 1, 6, to565(0xE0607A));
      px(cx + 1, by - 46, to565(0xFF9AC8));
    }
    /* the trident */
    rect(bx + 15, by - 46, 2, 40, to565(0x8A6238));
    rect(bx + 12, by - 50, 8, 2, to565(0xCFEAE4));
    rect(bx + 11, by - 48, 2, 3, to565(0xCFEAE4));
    rect(bx + 19, by - 48, 2, 3, to565(0xCFEAE4));
    rect(bx + 15, by - 52, 2, 3, to565(0xCFEAE4));
    rect(bx - 8, by - 8, 6, 8, to565(0x143A48));
    rect(bx + 2, by - 8, 6, 8, to565(0x143A48));
    for (k = 0; k < 3; k++) {
      int sw = 18 - k * 4;
      rect(bx - sw / 2, by - 2 + k, sw, 1, to565(0x2A8AA0));
    }
    if (boss.cast_t > 0.0f) disc(bx + 26, by - 46, 4, to565(0xEAFAFF));
  } else {
    rect(bx - 16, by - 22, 30, 12, to565(0x1D5A60));
    rect(bx - 14, by - 25, 24, 6, to565(0x8FC9BF));
    rect(bx - 24, by - 30, 8, 5, to565(0x123A40));
    rect(bx + 8, by - 31, 13, 9, to565(0x24707A));
    rect(bx + 13, by - 27, 9, 4, to565(0x7A2A2E));
    for (i = 0; i < 4; i++) px(bx + 15 + i * 2, by - 26, to565(0xD96A72));
    px(bx + 11, by - 32, to565(0xDFF7F2));
    for (i = 0; i < 3; i++) px(bx + 9 + i * 3, by - 35, to565(0xCFEAE4));
    rect(bx - 8, by - 10, 3, 10, to565(0x16424A));
    rect(bx + 4, by - 10, 3, 10, to565(0x16424A));
    if (boss.steam_t > 0.0f) disc(bx + 23, by - 24, 3, to565(0xDFF8F4));
    if (boss.steam_burst > 0.0f) {
      /* It rolls along the planks, so it is hung off the deck and not off the
       * waterline: the wall stands on the boards instead of under them. */
      int dk = (int)((has_bridge && boss.base_y > 1.0f) ? arena_y : boss.base_y - 26.0f);
      for (i = 0; i < 3; i++) {
        int bw = 120 + i * 40;
        int top = dk - 30 - i * 6;
        rect(bx - bw / 2, top, bw, dk - 2 - top, i == 2 ? to565(0xDFF8F4) : to565(0xCFEAE4));
      }
    }
  }
  if (boss.flash > 0.0f) rect(bx - 18, by - 46, 36, 46, to565(0xFFFFFF));
}

/* The love and the tide, over the road she stands on. Hearts, kisses and fish
 * come out of one pool, and there is never more than two crests and one
 * storm. */
/* the height of the water c pixels along the crest from its peak: a long
 * climb from behind, then a short steep face that ends in the road, which is
 * what leaves the air for the lip to hang over */
static int wave_h(int c) {
  if (c <= 6) return 24 - (6 - c) * 2 / 3;
  return 24 - (c - 6) * (c - 6) / 2;
}

static void draw_one_wave(const Wave *w) {
  static const signed char SPRAY[9][2] = {
    { 12, -27 }, { 17, -24 }, { 22, -20 }, { 15, -30 }, { 26, -16 },
    {  9, -22 }, { 20, -29 }, { 25, -30 }, { 29, -24 },
  };
  int wx = (int)(w->x - cam);
  int wy = (int)ground_y(w->x);
  int d = w->dir >= 0 ? 1 : -1;
  int c, k;
  if (wx < -46 || wx > W + 46) return;

  /* The water itself: a long swell climbing from behind to the peak, then a
   * short steep face. Nothing is drawn where the face has run out, so the lip
   * below hangs over open air: a mound has no such gap, and the gap is what
   * makes this read as water instead of as a hill. */
  for (c = -24; c <= 22; c++) {
    int h = wave_h(c);
    if (h < 3) continue;
    rect(wx + d * c, wy - h, 1, h, to565(0x0C3450));
    rect(wx + d * c, wy - h + 1, 1, h - 1,
         c < -4 ? to565(0x1E5C86) : to565(0x2F8CBC));
  }

  /* Lighter bands running with the swell inside the water, so the blue mass
   * is moving water and not a filled triangle. */
  for (k = 0; k < 3; k++) {
    for (c = -18 + k; c <= 16; c++) {
      int h = wave_h(c);
      int yy = wy - h + 4 + k * 5;
      if (h > 3 && yy < wy - 3) px(wx + d * c, yy, to565(0x4FA0C8));
    }
  }

  /* The foam on the peak itself, so the lip below grows out of white water
   * and not out of nothing. */
  for (c = -4; c <= 7; c++) {
    int h = wave_h(c);
    if (h < 3) continue;
    rect(wx + d * c, wy - h, 1, 2, to565(0xF2FFFF));
  }

  /* The lip, thrown forward off the peak and hooking out over open air. It is
   * three pixels thick and outlined, because at this size a one-pixel edge of
   * white reads as a scratch on the screen. Water falls off its underside in
   * two curtains, which ties it to the face below without closing the gap. */
  for (k = -3; k <= 18; k++) {
    int lx = wx + d * (2 + k);
    int ly = wy - 25 + (k * k) / 34;
    px(lx, ly - 1, to565(0x0C3450));            /* its edge against the sky */
    px(lx, ly, to565(0xF2FFFF));                /* foam along it */
    px(lx, ly + 1, to565(0xF2FFFF));
    px(lx, ly + 2, to565(0xBFE3F4));
    if (k == 8 || k == 14) {                    /* the two curtains */
      int j;
      for (j = 3; j < 9; j++)
        if (j % 2) px(lx, ly + j, to565(0xDFF4FF));
        else px(lx, ly + j, to565(0x9FD4E8));
    }
  }
  /* foam spilling off the end of the lip */
  for (k = 0; k < 5; k++)
    px(wx + d * (21 + k), wy - 15 + k * 2, k < 2 ? to565(0xF2FFFF) : to565(0xBFE3F4));

  /* Foam torn off the lip and thrown on ahead of it. */
  for (k = 0; k < 9; k++) {
    int sx2 = wx + d * SPRAY[k][0], sy2 = wy + SPRAY[k][1];
    rect(sx2, sy2, k < 4 ? 2 : 1, k < 4 ? 2 : 1,
         k < 4 ? to565(0xF2FFFF) : to565(0xBFE3F4));
  }
  /* and the water it is breaking on at the foot */
  disc(wx + d * 6, wy - 1, 3, to565(0xE8FAFF));
}

static void draw_weather(void) {
  int i;
  for (i = 0; i < MAX_BOLTS; i++) {
    int bx, by;
    const Bolt *b = &bolts[i];
    if (!b->live) continue;
    bx = (int)(b->x - cam);
    by = (int)b->y;
    if (bx < -10 || bx > W + 10) continue;
    if (b->kind == 0) {
      /* a thrown heart: two lobes over a point, with the poison on it */
      disc(bx - 2, by - 1, 2, to565(0xFF5A96));
      disc(bx + 2, by - 1, 2, to565(0xFF5A96));
      rect(bx - 3, by, 7, 1, to565(0xFF5A96));
      rect(bx - 2, by + 1, 5, 1, to565(0xFF8AC0));
      px(bx, by + 2, to565(0xFFB0D8));
      px(bx, by + 3, to565(0xFFB0D8));
      px(bx - 1, by + 4, to565(0x9FFFB0));
    } else if (b->kind == 1) {
      /* a blown kiss: lips, and a green vapour trailing behind */
      rect(bx - 3, by, 3, 2, to565(0xFF5A96));
      rect(bx + 1, by, 3, 2, to565(0xFF5A96));
      px(bx - 1, by + 1, to565(0xB0264E));
      px(bx + 1, by + 1, to565(0xB0264E));
      px(bx - 6, by + 1, to565(0x7DE08A));
      px(bx - 5, by - 1, to565(0x4FB06A));
    } else {
      /* a fish out of the sky: body, tail and one bright eye */
      rect(bx - 4, by - 1, 6, 3, to565(0x7FD8FF));
      rect(bx - 3, by - 2, 4, 1, to565(0xBFE9FF));
      px(bx + 3, by - 2, to565(0x7FD8FF));
      px(bx + 3, by + 1, to565(0x7FD8FF));
      px(bx + 4, by, to565(0xBFE9FF));
      px(bx + 1, by, to565(0x0A2030));
    }
  }
  if (wave.live) draw_one_wave(&wave);
  if (wave2.live) draw_one_wave(&wave2);
  if (storm.live) {
    int sx = (int)(storm.x - cam);
    int sy = (int)ground_y(storm.x);
    int top = sy - 30;
    int k;
    if (sx > -26 && sx < W + 26) {
      /* The column owns exactly the seventeen pixels either side of storm.x
       * that she is hurt in, and it is solid from the road to higher than she
       * stands, so the picture and the blow are the same object. Rain drags
       * round it; a cloud sits over it, wider than the column, and the road
       * it is tearing at shows at the foot. */
      rect(sx - 18, top - 1, 37, 32, to565(0x0C3450));
      /* The water in the column turns: two bands wind up it, opening out as
       * they rise. Every row is filled to the full width first, so the column
       * is one solid piece of weather and not a stack of dashes. */
      for (k = 0; k < 30; k++) {
        int yy = sy - 1 - k;
        int amp = 5 + (30 - k) / 2;
        float a = (float)k * 0.30f + storm.life * 5.0f;
        int o1 = (int)(sinf(a) * (float)amp);
        int o2 = (int)(sinf(a + 2.4f) * (float)amp);
        rect(sx - 17, yy, 35, 1, to565(0x1E5C86));
        rect(sx + o1 - 7, yy, 9, 1, to565(0x4FA0C8));
        rect(sx + o1 - 7, yy, 3, 1, to565(0x9FE0F0));
        rect(sx + o2 - 2, yy, 6, 1, to565(0x2C7CA8));
      }
      /* the road it is tearing at, and grit coming up off it */
      rect(sx - 14, sy - 3, 29, 3, to565(0x9FC0CC));
      for (k = 0; k < 8; k++) {
        int gx = sx - 17 + k * 5, gy = sy - 4 - ((k * k) % 9);
        px(gx, gy, to565(0xC8E8F0));
        if (k & 1) px(gx + 1, gy + 1, to565(0x58A8C8));
      }
      /* the cloud it hangs from: three puffs, wider than the column, so the
       * column cannot be mistaken for the whole of the thing */
      disc(sx - 13, top - 1, 11, to565(0x0C3450));
      disc(sx, top - 3, 13, to565(0x0C3450));
      disc(sx + 13, top - 1, 11, to565(0x0C3450));
      disc(sx - 13, top - 2, 9, to565(0x6FB4D0));
      disc(sx, top - 4, 11, to565(0x6FB4D0));
      disc(sx + 13, top - 2, 9, to565(0x6FB4D0));
      disc(sx - 15, top - 6, 5, to565(0x8FCCE4));
      disc(sx + 15, top - 5, 4, to565(0x8FCCE4));
      disc(sx - 2, top - 7, 6, to565(0xCFEFFF));
    }
  }
}

/* Her life runs purple at full, then blue, green, yellow, orange and red.
 * At nothing there is no colour left: the pips go black. */
static uint16_t hp_colour(float frac) {
  if (frac <= 0.001f) return to565(0x050505);
  if (frac >= 0.999f) return to565(0xB06CFF);
  if (frac > 0.75f) return to565(0x4F8DFF);
  if (frac > 0.5f) return to565(0x4FD06A);
  if (frac > 0.3f) return to565(0xFFD84F);
  if (frac > 0.15f) return to565(0xFF9838);
  return to565(0xFF4A3C);
}

/* The line under the road: what is already on the board first, and then what
 * the keeper is gathering. Both come before the blow, so every attack has a
 * word on the screen before it can land. */
static const char *hud_hint(void) {
  int i;
  if (!boss.alive || !boss.active) return 0;
  if (boss.kind == 2 && boss.steam_t > 0.0f) return "STEAM COMING - JUMP IT";
  if (fball.live) return "FIREBALL - JUMP IT";
  if (wave.live || wave2.live) return "THE WAVE - JUMP EACH CREST";
  if (storm.live) return "TORNADO - STEP OUT OF IT";
  for (i = 0; i < MAX_BOLTS; i++)
    if (bolts[i].live && bolts[i].kind == 2) return "FISH - MIND THE GAPS";
  for (i = 0; i < MAX_BOLTS; i++)
    if (bolts[i].live && bolts[i].kind == 0) return "HEARTS - JUMP THEM";
  for (i = 0; i < MAX_BOLTS; i++)
    if (bolts[i].live && bolts[i].kind == 1) return "A KISS - STEP ASIDE";
  if (boss.cast_t > 0.0f) {
    if (boss.kind == 4)
      return boss.spell ? "A KISS GATHERS" : "HEARTS GATHER";
    if (boss.kind == 5) {
      if (boss.spell == 0) return "THE WAVE GATHERS - TWICE";
      if (boss.spell == 1) return "A TORNADO GATHERS - RUN";
      return "THE SKY GATHERS FISH";
    }
  }
  return 0;
}

static void draw_hud(void) {
  char buf[16];
  int i;
  float hfrac = max_hp > 0 ? (float)p.hp / (float)max_hp : 0.0f;
  uint16_t hcol = hp_colour(hfrac);

  /* her ward: its own bar, set above her life, and only once she owns it */
  if (shield_on) {
    rect(6, 1, 44, 3, to565(0x101018));
    if (shield_hp > 0) rect(7, 2, 42, 1, to565(0x7FD0FF));
  }

  for (i = 0; i < max_hp && i < 5; i++) {
    uint16_t c = i < p.hp ? hcol : to565(0x141414);
    int hx = 6 + i * 7;
    px(hx, 6, c);
    px(hx + 1, 5, c);
    px(hx + 2, 6, c);
    px(hx + 1, 7, c);
    px(hx + 1, 8, c);
  }

  /* her breath, under the hearts */
  rect(6, 12, 44, 3, to565(0x101018));
  {
    int fill = (int)(p.stamina * 0.44f);
    uint16_t bc = p.winded ? to565(0x6B6478) : (p.stamina > 30.0f ? to565(0x8FD0FF) : to565(0xFFB066));
    rect(7, 13, fill, 1, bc);
  }

  if (boss.alive && boss.active) {
    int bw = W - 120;
    rect(60, 20, bw, 4, to565(0x30202A));
    rect(60, 20, bw * boss.hp / boss.max_hp, 4, to565(0xE05050));
    px(60, 20, to565(0xFFD9A0));
  }

  /* the garden's two, each with a bar, because both are up at once. The
   * ending card keeps the garden behind it, not the fight's health bars. */
  if (td_on && td_fight && state == 0) {
    int bw = 82;
    for (i = 0; i < 2; i++) {
      int bx = 34 + i * (bw + 34);
      text(i == 0 ? "RED" : "YELLOW", bx, 15, 1,
           i == 0 ? to565(0xFF8A96) : to565(0xFFE0A0));
      rect(bx, 22, bw, 4, to565(0x30202A));
      if (td_boss[i].hp > 0.0f)
        rect(bx, 22, (int)(bw * td_boss[i].hp / td_boss[i].max_hp), 4,
             i == 0 ? to565(0xFF5A6A) : to565(0xFFD166));
    }
  }

  mem_str(buf, souls);
  text(buf, W - 6 - text_w(buf, 1), 5, 1, to565(0xFFD9A0));
  buf[0] = 'M'; buf[1] = 'E'; buf[2] = 'M'; buf[3] = ' ';
  buf[4] = (char)('0' + mem_taken);
  buf[5] = '/';
  buf[6] = (char)('0' + mem_n);
  buf[7] = 0;
  text(buf, W - 6 - text_w(buf, 1), 13, 1, to565(0x9FB4C4));

  {
    const char *hint = hud_hint();
    if (hint) text_center(hint, H - 12, 1, to565(0xFFE0A0));
  }

  if (banner > 0.0f) {
    text_center(td_on ? "THE STONE GARDEN" : STAGES[stage_i].name, 56, 1, to565(0xF0ECDC));
    text_center(td_on ? (td_fight == 1 ? "BOTH OF THEM, AT ONCE" : td_fight == 2 ? "WALK INTO THE GATE" : "THE KEEPERS WALK BEHIND HER") : "COLLECT THE MEMORIES", 66, 1, to565(0x9FB4C4));
    if (stage_i == 0 && banner > 1.2f) {
      text_center("LEFT RIGHT MOVE   X JUMP   C SHARD", H - 22, 1, to565(0xB8C4D0));
      text_center("HOLD C TO RUN - IT SPENDS HER BREATH", H - 12, 1, to565(0x8D869F));
      text_center("LEFT+RIGHT: THE MENU", H - 32, 1, to565(0x8D869F));
    }
  }
  if (keeper_t > 0.0f) text_center("THE GLADE CHANGES HANDS", 84, 1, to565(0xFFD9A0));
  if (td_on && state == 0) {
    if (td_fight == 1)
      text_center("RED CHARGES - YELLOW THROWS - KEEP MOVING", H - 12, 1,
                  to565(0xFFE0A0));
    else if (td_fight == 2)
      text_center("THE GATE IS OPEN - WALK INTO IT", H - 12, 1, to565(0xA8F0C0));
    else
      text_center("ALL FOUR WAYS - X SHARDS FIRE ON THEIR OWN", H - 12, 1,
                  to565(0xFFE0A0));
  }

  if (state == 1) {
    text_center("STAGE CLEAR", 78, 2, to565(0xFFF2C0));
  } else if (state == 2) {
    text_center("SHE FALLS", 78, 2, to565(0xF08080));
    text_center("TRY AGAIN", 96, 1, to565(0xD0B0B0));
  } else if (state == 3) {
    text_center("THE END", 66, 3, to565(0xFFF0D8));
    text_center(td_on ? "THE GATE OPENED ON QUIET AIR" : "THE ROAD GOES ON", 92, 1,
                to565(0xC8C0B0));
    if (td_on) text_center("THREE KEEPERS WALK BEHIND HER", 106, 1, to565(0xE8C8A0));
    text_center("PRESS X TO WALK IT AGAIN", 112, 1, to565(0x8FA0B0));
  }
}


/* ---- the peddler's window ---------------------------------------------- */
static void mem_str(char *b, int n) {
  int i = 0;
  b[i++] = 'S'; b[i++] = 'O'; b[i++] = 'U'; b[i++] = 'L'; b[i++] = ' ';
  if (n >= 100) b[i++] = (char)('0' + (n / 100) % 10);
  if (n >= 10) b[i++] = (char)('0' + (n / 10) % 10);
  b[i++] = (char)('0' + (n % 10));
  b[i] = 0;
}

static void cost_str(char *b, int cost) {
  int i = 0;
  if (cost >= 100) b[i++] = (char)('0' + (cost / 100) % 10);
  if (cost >= 10) b[i++] = (char)('0' + (cost / 10) % 10);
  b[i++] = (char)('0' + (cost % 10));
  b[i++] = ' ';
  b[i++] = 'S'; b[i++] = 'O'; b[i++] = 'U'; b[i++] = 'L';
  b[i] = 0;
}

/* Half-brightness copy of the road, so a window can be read over it. */
static void dim_screen(void) {
  int i, x;
  for (i = 0; i < H; i++) {
    uint16_t *row = &fb[i * W];
    for (x = 0; x < W; x++) {
      uint16_t c = row[x];
      int r = (c >> 11) & 0x1F, g = (c >> 5) & 0x3F, b = c & 0x1F;
      row[x] = (uint16_t)(((r >> 1) << 11) | ((g >> 1) << 5) | (b >> 1));
    }
  }
}

static void draw_shop(void) {
  char buf[16];
  int i, y;

  /* dim the road behind the window */
  dim_screen();

  rect(24, 8, W - 48, H - 16, to565(0x161220));
  rect(24, 8, W - 48, 1, to565(0x8E7FB0));
  rect(24, H - 9, W - 48, 1, to565(0x8E7FB0));
  rect(24, 8, 1, H - 16, to565(0x8E7FB0));
  rect(W - 25, 8, 1, H - 16, to565(0x8E7FB0));
  if (shop_flash > 0.0f) {
    /* a warm frame after a purchase, brightest on the frame it lands */
    uint16_t fc = shop_flash > 0.5f ? to565(0xFFE0A0) : to565(0xA07A48);
    rect(26, 10, W - 52, 1, fc);
    rect(26, H - 11, W - 52, 1, fc);
    rect(26, 10, 1, H - 20, fc);
    rect(W - 27, 10, 1, H - 20, fc);
  }

  text_center("THE SOUL PEDDLER", 14, 1, to565(0xF0E8F8));
  mem_str(buf, souls);
  text(buf, W - 30 - text_w(buf, 1), 24, 1, to565(0xD8C9A8));

  for (i = 0; i < SHOP_ROWS; i++) {
    int owned = 0;
    const char *label;
    y = 36 + i * 15;
    if (i == shop_sel) {
      rect(28, y - 3, W - 56, 11, to565(0x2A2140));
      px(30, y + 1, to565(0xFFD9A0));
      px(30, y + 2, to565(0xFFD9A0));
      px(31, y + 2, to565(0xFFD9A0));
      px(30, y + 3, to565(0xFFD9A0));
    }
    if (i == SHOP_ITEMS) {
      text("LEAVE THE STALL", 38, y, 1, shop_sel == i ? to565(0xFFFFFF) : to565(0xB9B2C8));
      text("WALK ON", W - 60, y, 1, to565(0x8A8296));
      continue;
    }
    label = SHOP_NAME[i];
    if (i == 0) owned = shield_hp > 0 ? 2 : 0;
    else if (i == 1) owned = pw_fire;
    else if (i == 2) owned = pw_ice;
    else if (i == 3) owned = pw_elec;
    else if (i == 4) owned = auto_kill;
    else owned = (p.hp >= max_hp) ? 2 : 0;

    if (owned) {
      uint16_t col = i == 0 ? to565(0x8FD8FF) : i == 1 ? to565(0xFF7A3C)
                   : i == 2 ? to565(0x9FD8FF) : i == 3 ? to565(0xC9A6FF)
                   : i == 4 ? to565(0xA9C8FF) : to565(0xFF8A9A);
      const char *tag = owned == 2 ? (i == 0 ? "WARDED" : "WHOLE") : "OWNED";
      int tagw = text_w(tag, 1);
      /* the name keeps its own colour, and a lit pip marks the row hers */
      rect(31, y, 3, 3, col);
      text(label, 38, y, 1, col);
      /* a hand-drawn check, because the font is only letters */
      px(W - 36 - tagw, y + 2, to565(0xFFD9A0));
      px(W - 35 - tagw, y + 3, to565(0xFFD9A0));
      px(W - 34 - tagw, y + 2, to565(0xFFD9A0));
      px(W - 33 - tagw, y, to565(0xFFD9A0));
      text(tag, W - 30 - tagw, y, 1, to565(0xFFD9A0));
      continue;
    }
    text(label, 38, y, 1, souls >= SHOP_COST[i] ? to565(0xF6E2C0) : to565(0x8A8296));
    cost_str(buf, SHOP_COST[i]);
    text(buf, W - 30 - text_w(buf, 1), y, 1,
         souls >= SHOP_COST[i] ? to565(0xFFD9A0) : to565(0x8A8296));
  }

  if (shop_sel < SHOP_ITEMS) text_center(SHOP_DESC[shop_sel], 142, 1, to565(0xC9C1D6));
  else text_center("SHE TAKES HER SOULS WITH HER.", 142, 1, to565(0xC9C1D6));

  if (shop_t > 0.25f) {
    text_center("LEFT RIGHT CHOOSE   C BUY   X GO", H - 12, 1, to565(0x8D869F));
  }
}

/* ---- the pause menu ---------------------------------------------------- */
/* Four buttons have no room for a fifth, so both directions at once opens
 * this. It holds the road as it stands (SAVE GAME), the two things a bad
 * fight needs — the same road from its beginning and the whole journey from
 * its first — and the way back in. There is no sound here, so the desktop
 * menu's SOUND row has nothing to do on this board. */
#define PAUSE_ROWS 4
static const char *PAUSE_NAME[PAUSE_ROWS] = {
  "RESUME", "SAVE GAME", "RESTART THIS ROAD", "BEGIN AGAIN",
};

static void draw_pause(void) {
  int i, y;

  dim_screen();
  rect(64, 34, W - 128, 112, to565(0x161220));
  rect(64, 34, W - 128, 1, to565(0x8E7FB0));
  rect(64, 145, W - 128, 1, to565(0x8E7FB0));
  rect(64, 34, 1, 112, to565(0x8E7FB0));
  rect(W - 65, 34, 1, 112, to565(0x8E7FB0));

  text_center("PAUSED", 42, 2, to565(0xF0ECDC));
  text_center(STAGES[stage_i].name, 60, 1, to565(0x9089A2));

  for (i = 0; i < PAUSE_ROWS; i++) {
    y = 76 + i * 15;
    if (i == pause_sel) {
      rect(70, y - 3, W - 140, 11, to565(0x2A2140));
      px(72, y + 1, to565(0xFFD9A0));
      px(72, y + 2, to565(0xFFD9A0));
      px(73, y + 2, to565(0xFFD9A0));
      px(72, y + 3, to565(0xFFD9A0));
    }
    text(PAUSE_NAME[i], 80, y, 1, i == pause_sel ? to565(0xFFFFFF) : to565(0xB9B2C8));
  }

  if (saved_t > 0.0f)
    text_center("THE ROAD IS KEPT", 132, 1, to565(0xC8E6A0));
  else
    text_center("LEFT RIGHT CHOOSE   C GO   X BACK", 132, 1, to565(0x8D869F));
  text_center("LEFT RIGHT CHOOSE   C GO   X BACK", H - 12, 1, to565(0x8D869F));
}

/* ---- the boot menu ----------------------------------------------------- */
/* The board has no title screen of its own, so a saved road brings one with
 * it: the way back into it, or the first road from its first step. */
#define BOOT_ROWS 2
static const char *BOOT_NAME[BOOT_ROWS] = {
  "CONTINUE YOUR JOURNEY", "BEGIN A NEW ONE",
};

static void draw_boot(void) {
  int i, y;

  dim_screen();
  rect(40, 40, W - 80, 100, to565(0x161220));
  rect(40, 40, W - 80, 1, to565(0x8E7FB0));
  rect(40, 139, W - 80, 1, to565(0x8E7FB0));
  rect(40, 40, 1, 100, to565(0x8E7FB0));
  rect(W - 41, 40, 1, 100, to565(0x8E7FB0));

  text_center("THE LAST JOURNEY", 50, 2, to565(0xF0ECDC));
  text_center("A ROAD IS KEPT", 72, 1, to565(0x9089A2));

  for (i = 0; i < BOOT_ROWS; i++) {
    y = 92 + i * 16;
    if (i == boot_sel) {
      rect(48, y - 3, W - 96, 11, to565(0x2A2140));
      px(50, y + 1, to565(0xFFD9A0));
      px(50, y + 2, to565(0xFFD9A0));
      px(51, y + 2, to565(0xFFD9A0));
      px(50, y + 3, to565(0xFFD9A0));
    }
    text(BOOT_NAME[i], 60, y, 1, i == boot_sel ? to565(0xFFFFFF) : to565(0xB9B2C8));
  }

  text_center("LEFT RIGHT CHOOSE   C GO", 128, 1, to565(0x8D869F));
}

static void update_boot(int left_pressed, int right_pressed, int action_pressed) {
  if (left_pressed) boot_sel = (boot_sel + BOOT_ROWS - 1) % BOOT_ROWS;
  if (right_pressed) boot_sel = (boot_sel + 1) % BOOT_ROWS;
  if (!action_pressed) return;
  if (boot_sel == 0 && game_load_saved()) return;
  /* No road came back (or she chose the first road): begin at the start. */
  reset_stage(0);
  p.hp = max_hp;
}

static void update_pause(int left_pressed, int right_pressed, int jump_pressed, int action_pressed) {
  if (left_pressed) pause_sel = (pause_sel + PAUSE_ROWS - 1) % PAUSE_ROWS;
  if (right_pressed) pause_sel = (pause_sel + 1) % PAUSE_ROWS;
  if (jump_pressed) { state = 0; return; }
  if (!action_pressed) return;

  if (pause_sel == 0) {
    state = 0;
  } else if (pause_sel == 1) {
    /* The road as it stands, foes and purse included, goes to the slot. */
    saved_t = game_save_now() ? 1.6f : 0.0f;
  } else if (pause_sel == 2) {
    /* The road again from its first step, her breath whole, and everything
     * she has bought still hers — the stall is waiting at the start of it.
     * In the garden this is the garden again, not the road before it. */
    p.hp = max_hp;
    if (td_on) td_enter();
    else reset_stage(stage_i);
  } else {
    game_init();
    /* BEGIN AGAIN means the first road now, not the boot menu. */
    if (state == 6) state = 4;
  }
}

/* ---- public API -------------------------------------------------------- */
void game_update(float dt, GameInput in) {
  static GameInput prev;
  int jump_pressed = in.jump && !prev.jump;
  int action_pressed = in.action && !prev.action;
  int left_pressed = in.left && !prev.left;
  int right_pressed = in.right && !prev.right;
  /* both directions at once: the way into the menu */
  int menu_pressed = in.left && in.right && !(prev.left && prev.right);
  prev = in;

  if (dt <= 0) dt = 0.016f;
  if (dt > 0.1f) dt = 0.1f;
  if (banner > 0.0f) banner -= dt;
  if (keeper_t > 0.0f) keeper_t -= dt;
  if (saved_t > 0.0f) saved_t -= dt;

  if (state == 1) {
    state_t -= dt;
    if (state_t <= 0) {
      /* The next road begins at the peddler's stall. There is no fifth road:
       * the last one opens onto the garden, seen from above. */
      if (stage_i < 3) reset_stage(stage_i + 1);
      else td_enter();
    }
  } else if (state == 4) {
    shop_t += dt;
    if (shop_flash > 0.0f) shop_flash -= dt * 2.4f;
    update_shop(left_pressed, right_pressed, jump_pressed, action_pressed);
  } else if (state == 2) {
    state_t -= dt;
    if (state_t <= 0) {
      p.hp = max_hp;   /* a retry is a fresh start, not a slow death */
      if (td_on) td_enter();
      else reset_stage(stage_i);
    }
  } else if (state == 3) {
    if (action_pressed) { finished = 0; reset_stage(0); }
  } else if (state == 5) {
    update_pause(left_pressed, right_pressed, jump_pressed, action_pressed);
  } else if (state == 6) {
    update_boot(left_pressed, right_pressed, action_pressed);
  } else {
    if (menu_pressed) {
      state = 5;
      pause_sel = 0;
    } else if (td_on) {
      update_topdown(dt, in);
    } else {
      update_play(dt, in, jump_pressed, action_pressed);
    }
  }

  draw_world();
  draw_hud();
  if (state == 4) draw_shop();
  else if (state == 5) draw_pause();
  else if (state == 6) draw_boot();
}

const uint16_t *game_framebuffer(void) { return fb; }
int game_stage(void) { return stage_i; }
int game_hp(void) { return p.hp; }
int game_memories(void) { return mem_taken; }
int game_total_memories(void) { return mem_n; }
int game_finished(void) { return finished; }
int game_topdown(void) { return td_on; }
int game_test_td_fight(void) { return td_fight; }
int game_state(void) { return state; }
int game_purse(void) { return souls; }
int game_souls(void) { return souls; }
int game_stamina(void) { return (int)p.stamina; }
int game_max_hp(void) { return max_hp; }
int game_auto_kill(void) { return auto_kill; }
int game_boss_kind(void) { return boss.kind; }
int game_boss_hp(void) { return (int)(boss.hp + 0.5f); }
int game_shield(void) { return shield_hp; }
int game_shield_owned(void) { return shield_on; }
int game_powers(void) { return power_count(); }
int game_bots_killed(void) { return bots_killed; }

#ifdef GAME_TEST
void game_test_souls(int n) { souls += n; }

/* Host harness only: jump straight to a road and one of its keepers, with a
 * whole heart bar, so each keeper's weather can be watched on its own. */
void game_test_warp(int stage, int keeper) {
  int qi = 0;
  reset_stage(stage);
  while (qi < keeper && qi + 1 < KEEPERS) {
    if (BOSS_KIND[stage][qi + 1] < 0) break;
    qi++;
    boss_qi = qi;
  }
  setup_boss(BOSS_KIND[stage][qi] >= 0 ? BOSS_KIND[stage][qi] : 0);
  boss.intro = 0.2f;
  p.hp = max_hp;
  p.x = clampf(boss.home - 120.0f, 8.0f, stage_len - 8.0f);
  p.y = ground_y(p.x);
  p.vx = 0;
  p.vy = 0;
  p.on_ground = 1;
  state = 0;
  state_t = 0;
  keeper_t = 0.0f;
  banner = 1.0f;
}

/* Host harness only: stand at the last gate, in the garden. */
void game_test_garden(void) {
  stage_i = 3;
  td_enter();
}

/* Host harness only: take a known bite out of the standing keeper. */
void game_test_hurt_boss(int dmg) {
  boss.hp -= (float)dmg;
  if (boss.hp < 1.0f) boss.hp = 1.0f;
  boss.flash = 0.12f;
}

/* Host harness only: the parts of the road a save has to bring back. */
int game_test_purse_left(void) { return purse_left; }
int game_test_spider_alive(int i) {
  return (i >= 0 && i < spider_n) ? spiders[i].alive : 0;
}
void game_test_kill_spider(void) {
  int i;
  for (i = 0; i < spider_n; i++) {
    if (spiders[i].alive) { spiders[i].alive = 0; return; }
  }
}
int game_test_td_boss_hp(int i) {
  return (i >= 0 && i < 2) ? (int)(td_boss[i].hp + 0.5f) : 0;
}

/* Host harness only: what of a keeper's weather is on the board right now. */
/* Host tools only: the board as a controller can see it. The duel harness
 * plays with these the way a person plays with their eyes. */
float game_test_boss_x(void) { return boss.x; }
float game_test_player_y(void) { return p.y; }
int game_test_player_air(void) { return !p.on_ground; }
float game_test_cam(void) { return cam; }
int game_test_last_hit(void) { return last_hit_src; }
int game_test_hits(void) { return hits_taken; }

int game_test_fball(float *x, float *vx) {
  if (!fball.live) return 0;
  if (x) *x = fball.x;
  if (vx) *vx = fball.vx;
  return 1;
}

int game_test_wave(float *x, int *dir) {
  /* whichever crest is nearest her: that is the one her eyes are on */
  const Wave *w = 0;
  if (wave.live && wave2.live)
    w = fabsf(p.x - wave.x) <= fabsf(p.x - wave2.x) ? &wave : &wave2;
  else if (wave.live) w = &wave;
  else if (wave2.live) w = &wave2;
  if (!w) return 0;
  if (x) *x = w->x;
  if (dir) *dir = w->dir;
  return 1;
}

int game_test_waves(float *x1, int *d1, float *x2, int *d2) {
  /* both crests of the tide, so a host tool can check the pair reads as a
   * pair on a 320 px board */
  int n = 0;
  if (wave.live) {
    if (x1) *x1 = wave.x;
    if (d1) *d1 = wave.dir;
    n++;
  }
  if (wave2.live) {
    if (x2) *x2 = wave2.x;
    if (d2) *d2 = wave2.dir;
    n++;
  }
  return n;
}

int game_test_storm(float *x) {
  if (!storm.live) return 0;
  if (x) *x = storm.x;
  return 1;
}

int game_test_arrows(float *xs, float *ys, int cap) {
  int i, n = 0;
  for (i = 0; i < MAX_ARROWS && n < cap; i++) {
    if (!arrows[i].live) continue;
    xs[n] = arrows[i].x;
    ys[n] = arrows[i].y;
    n++;
  }
  return n;
}

int game_test_bolts(float *xs, float *ys, float *vxs, float *vys, int *kinds,
                    int cap) {
  int i, n = 0;
  for (i = 0; i < MAX_BOLTS && n < cap; i++) {
    if (!bolts[i].live) continue;
    xs[n] = bolts[i].x;
    ys[n] = bolts[i].y;
    vxs[n] = bolts[i].vx;
    vys[n] = bolts[i].vy;
    kinds[n] = bolts[i].kind;
    n++;
  }
  return n;
}

int game_test_fx(int which) {
  int i, n = 0;
  if (which == 1) return wave.live || wave2.live;
  if (which == 2) return storm.live;
  for (i = 0; i < MAX_BOLTS; i++) {
    if (!bolts[i].live) continue;
    if (which == 0) n++;
    else if (which == 3 && bolts[i].kind == 0) n++;
    else if (which == 4 && bolts[i].kind == 1) n++;
    else if (which == 5 && bolts[i].kind == 2) n++;
  }
  return n;
}
#endif

/* Extras for host tools and tests. */
float game_ground_at(float x) { return ground_y(x); }
float game_player_x(void) { return p.x; }
