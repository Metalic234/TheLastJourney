/*
 * host/wilds_duel.c — the wilds' three keepers against a controller.
 *
 * The other host harness holds RIGHT and mashes the shard button, which says
 * nothing about whether a fight can be dodged. This one plays the way a
 * person does: it keeps its distance, jumps what runs along the road, steps
 * out of the columns that fall on it, taps the shard button instead of
 * holding it, only notices what is on screen, and thinks once every six
 * frames — a fifth of a second of reaction time.
 *
 *   ./build-host.sh --duel
 *   DUEL_DEBUG=1 ./build-host.sh --duel   (adds what was on screen at each blow)
 *   ./build-host.sh --shots               (writes the tide's frames as PPM)
 *
 * It plays each keeper alone with a whole bar, then the three of them in one
 * breath with her life carried from one to the next, and prints the frames
 * every fight took and what got through.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "game.h"

#define ARROWS_CAP 8
#define BOLTS_CAP 16
#define FIGHT_LIMIT 3600   /* two minutes a keeper, then we call it stuck */
#define THINK_EVERY 6      /* five decisions a second */
#define SHARD_TAP 9        /* the shard button is tapped every ninth frame */
#define STANDOFF 150.0f    /* the distance she likes to fight at */

static int want_dir;       /* -1 left, 0 stand, 1 right for this window */
static int want_jump;
static int wave_jump_frame = -1000;  /* when she last jumped a crest */
static int urgent;         /* hold the button and run */
static int think_every = THINK_EVERY;  /* reaction, in frames */
static int tap_every = SHARD_TAP;      /* how often the shard button is hit */

static const char *HIT_NAME[11] = {
  "an unnamed blow", "a poisoned arrow", "the fireball", "a thrown heart",
  "a poisoned kiss", "a fish out of the sky", "the great wave",
  "the tornado", "the tiger's claw", "the dragon's steam", "a spider",
};

/* ---- frames for the eye ------------------------------------------------ */
/* Set DUEL_SHOTS=<dir> and the solo fight with the tide keeps the best frame
 * of each of its attacks and writes them as PPM at the pocket's own 320x180,
 * so the two crests and the two rains are judged as pictures and not as
 * coordinates. */
static const char *shot_dir;
#define SHOT_SLOTS 5
static const char *SHOT_TAG[SHOT_SLOTS] = {
  "01_two_crests", "02_jump_crest", "03_tornado", "04_fish_first",
  "05_fish_doubled",
};
static uint16_t shot_fb[SHOT_SLOTS][GAME_W * GAME_H];
static int shot_score[SHOT_SLOTS];
static int shot_frame[SHOT_SLOTS];
static int pair_s1, pair_s2, pair_px;   /* the kept pair, in screen pixels */

static void write_fb(const uint16_t *fb, const char *tag, int frame) {
  char path[512];
  FILE *f;
  int x, y;
  snprintf(path, sizeof(path), "%s/ocean_%s_f%04d.ppm", shot_dir, tag, frame);
  f = fopen(path, "wb");
  if (!f) return;
  fprintf(f, "P6\n%d %d\n255\n", GAME_W, GAME_H);
  for (y = 0; y < GAME_H; y++) {
    for (x = 0; x < GAME_W; x++) {
      uint16_t c = fb[y * GAME_W + x];
      unsigned char rgb[3];
      rgb[0] = (unsigned char)(((c >> 11) & 0x1F) * 255 / 31);
      rgb[1] = (unsigned char)(((c >> 5) & 0x3F) * 255 / 63);
      rgb[2] = (unsigned char)((c & 0x1F) * 255 / 31);
      fwrite(rgb, 1, 3, f);
    }
  }
  fclose(f);
  printf("      shot %-15s frame %4d  %s\n", tag, frame, path);
}

/* keep the best frame so far for a slot; the score says what "best" means */
static void keep(int slot, int frame, int score) {
  if (!shot_dir || score <= shot_score[slot]) return;
  shot_score[slot] = score;
  shot_frame[slot] = frame;
  memcpy(shot_fb[slot], game_framebuffer(), sizeof(shot_fb[slot]));
}

static void dump_shots(void) {
  int i;
  if (!shot_dir) return;
  for (i = 0; i < SHOT_SLOTS; i++) {
    if (shot_score[i] <= 0) {
      printf("      no frame kept for %s\n", SHOT_TAG[i]);
      continue;
    }
    write_fb(shot_fb[i], SHOT_TAG[i], shot_frame[i]);
  }
}

/* how many fish are on the board and inside the frame right now */
static int fish_on_screen(void) {
  float bx[BOLTS_CAP], by[BOLTS_CAP], bvx[BOLTS_CAP], bvy[BOLTS_CAP];
  int bk[BOLTS_CAP], n, i, seen = 0;
  float cam = game_test_cam();
  n = game_test_bolts(bx, by, bvx, bvy, bk, BOLTS_CAP);
  for (i = 0; i < n; i++) {
    if (bk[i] != 2) continue;
    if (bx[i] - cam < 2.0f || bx[i] - cam > (float)GAME_W - 2.0f) continue;
    if (by[i] < 4.0f || by[i] > game_ground_at(bx[i]) - 12.0f) continue;
    seen++;
  }
  return seen;
}

/* Only what the camera shows reaches a player's eyes. */
static int visible(float wx) {
  float c = game_test_cam();
  return wx > c - 10.0f && wx < (float)GAME_W + c + 10.0f;
}

/* One decision, held for the next six frames. The order is the order a
 * person would take them in: the thing that is about to land, then the thing
 * that is settling in, then the distance she wants. */
static void think(float px, int frame) {
  float ax[ARROWS_CAP], ay[ARROWS_CAP];
  float bx[BOLTS_CAP], by[BOLTS_CAP], bvx[BOLTS_CAP], bvy[BOLTS_CAP];
  int bk[BOLTS_CAP];
  float bossx = game_test_boss_x();
  float fx, wx, sx;
  int wd = 0;
  float g = game_ground_at(px);
  int na, nb, i;
  int hazard = 0;

  want_dir = 0;
  want_jump = 0;
  urgent = 0;

  na = game_test_arrows(ax, ay, ARROWS_CAP);
  nb = game_test_bolts(bx, by, bvx, bvy, bk, BOLTS_CAP);

  /* what runs along the road: one jump clears the fireball and a crest. The
   * crest is read a little early, the way a person reads a swell coming, and
   * it is jumped once: a second press on the way down is how a body lands
   * square on the next crest. */
  if (game_test_fball(&fx, 0) && visible(fx) && fabsf(px - fx) < 60.0f)
    want_jump = 1;
  if (game_test_wave(&wx, &wd) && visible(wx) && fabsf(px - wx) < 88.0f
      && (wx - px) * (float)wd < 0.0f   /* coming at her, not already past */
      && frame - wave_jump_frame >= 24 && !game_test_player_air()) {
    want_jump = 1;
    wave_jump_frame = frame;        /* one jump per crest, arms again on the drop */
  }

  /* the tornado stands where she stood: standing still inside it is the only
   * way to lose to it */
  if (game_test_storm(&sx) && visible(sx) && fabsf(px - sx) < 46.0f) {
    want_dir = px < sx ? -1 : 1;
    urgent = 1;
    hazard = 1;
  }

  /* the rain of arrows falls in one band: step out of the band */
  if (!hazard) {
    float lo = 1e9f, hi = -1e9f;
    for (i = 0; i < na; i++) {
      if (!visible(ax[i])) continue;
      if (ax[i] < lo) lo = ax[i];
      if (ax[i] > hi) hi = ax[i];
    }
    if (lo <= hi && px > lo - 9.0f && px < hi + 9.0f) {
      want_dir = (px - lo) < (hi - px) ? -1 : 1;
      hazard = 1;
    }
  }

  /* the rain of fishes: seven columns and the gaps between them, falling
   * twice where they fell. Once the sky is open the gaps are written for
   * good, so the play is a short step into the nearest one and then no
   * walking at all until the second rain is down. */
  if (!hazard) {
    float col[BOLTS_CAP];
    int n = 0;
    float best = px, bestv = -1e9f;
    float d;
    for (i = 0; i < nb; i++)
      if (bk[i] == 2 && visible(bx[i]) && by[i] > -24.0f) col[n++] = bx[i];
    if (n > 0) {
      for (d = -30.0f; d <= 30.0f; d += 2.0f) {
        float cand = px + d, near = 1e9f;
        for (i = 0; i < n; i++) {
          float gap = fabsf(cand - col[i]);
          if (gap < near) near = gap;
        }
        if (near > 9.0f) near = 9.0f;   /* anywhere well inside a gap is as good */
        near -= 0.25f * fabsf(d);       /* but a short step is better than a long one */
        if (near > bestv) { bestv = near; best = cand; }
      }
      if (fabsf(best - px) > 2.0f) want_dir = best < px ? -1 : 1;
      hazard = 1;                       /* hold the gap until the rain is down */
    }
  }

  /* hearts fly flat at her chest, so a jump puts her under them; a kiss is
   * lobbed, so stepping in under the arc lets it sail over and land behind */
  if (!hazard) {
    int hearts = 0, kisses = 0;
    for (i = 0; i < nb; i++) {
      if (bk[i] == 2 || !visible(bx[i])) continue;
      if (by[i] > g) continue;                  /* already down on the road */
      if ((px < bx[i] && bvx[i] < 0.0f) || (px > bx[i] && bvx[i] > 0.0f)) {
        if (bk[i] == 0 && fabsf(px - bx[i]) < 56.0f) hearts = 1;
        if (bk[i] == 1 && fabsf(px - bx[i]) < 70.0f) kisses = 1;
      }
    }
    if (hearts) { want_jump = 1; hazard = 1; }
    else if (kisses) {
      want_dir = px < bossx ? 1 : -1;
      hazard = 1;
    }
  }

  /* nothing coming: hold the standoff, close in when the keeper kites and
   * back away when it crowds her */
  if (!hazard) {
    float ad = fabsf(px - bossx);
    if (ad < 108.0f) want_dir = px < bossx ? -1 : 1;
    else if (ad > STANDOFF + 50.0f) want_dir = px < bossx ? 1 : -1;
  }

  if (want_dir < 0 && px < 24.0f) want_dir = 0;
}

/* One frame of a person at the controls. */
static void drive(int frame) {
  GameInput in;
  memset(&in, 0, sizeof(in));
  if ((frame % think_every) == 0) think(game_player_x(), frame);
  in.left = want_dir < 0;
  in.right = want_dir > 0;
  in.jump = want_jump;
  in.action = urgent || ((frame % tap_every) == 0);
  game_update(1.0f / 30.0f, in);
}

/* ---- one keeper, whole bar --------------------------------------------- */
static void duel(int keeper, int kind, const char *name) {
  int f, hits0 = 0, hp0, last, death = 0, down = 0, first_hit = -1;
  int tally[11];
  int got_jump = 0, got_storm = 0, got_first_rain = 0;

  memset(tally, 0, sizeof(tally));
  game_test_warp(3, keeper);
  hp0 = game_hp();
  hits0 = game_test_hits();
  last = hits0;

  for (f = 0; f < FIGHT_LIMIT; f++) {
    if (game_state() == 2) { death = 1; break; }
    if (game_boss_kind() != kind) { down = 1; break; }   /* the next one stepped in */
    if (game_boss_hp() <= 0) { down = 1; break; }        /* the last one fell */
    drive(f);

    /* the tide's frames: the pair of crests, a crest being jumped, the column
     * she has just stepped out of, and the rain, once and doubled */
    if (shot_dir && kind == 5) {
      float x1 = 0.0f, x2 = 0.0f, sx = 0.0f, px = game_player_x();
      int d1 = 0, d2 = 0, nw, fish;
      float camv = game_test_cam();
      nw = game_test_waves(&x1, &d1, &x2, &d2);

      /* the pair, scored by how far both crests sit from the frame's edges:
       * the wider the better, and none of it cut off */
      if (nw == 2) {
        float s1 = x1 - camv, s2 = x2 - camv;
        float lo = s1 < s2 ? s1 : s2, hi = s1 > s2 ? s1 : s2;
        int margin = (int)(lo < (float)GAME_W - hi ? lo : (float)GAME_W - hi);
        if (margin > 0) {
          if (margin > shot_score[0]) {
            pair_s1 = (int)s1;
            pair_s2 = (int)s2;
            pair_px = (int)(px - camv);
          }
          keep(0, f, margin);
        }
      }

      /* a crest under her feet, late in the jump, with the road ahead clear */
      if (!got_jump && nw > 0 && game_test_player_air() && px > 24.0f) {
        float d = fabsf(px - x1);
        if (nw == 2 && fabsf(px - x2) < d) d = fabsf(px - x2);
        if (d < 18.0f && x1 - camv > 20.0f && x1 - camv < (float)GAME_W - 20.0f) {
          got_jump = 1;
          keep(1, f, 1);
        }
      }

      /* the column, with her one step clear of it and still on the board */
      if (!got_storm && game_test_storm(&sx)
          && sx - camv > 24.0f && sx - camv < (float)GAME_W - 24.0f
          && fabsf(px - sx) > 18.0f && fabsf(px - sx) < 40.0f) {
        got_storm = 1;
        keep(2, f, 1);
      }

      /* the rain: the first fall, then the most fish ever on the board at
       * once, which is the two falls sharing their columns */
      fish = fish_on_screen();
      if (fish >= 6 && !got_first_rain) {
        got_first_rain = 1;   /* a whole first fall of seven columns */
        keep(3, f, 1);
      }
      keep(4, f, fish);
    }

    if (game_test_hits() != last) {
      int src = game_test_last_hit();
      last = game_test_hits();
      if (src >= 0 && src < 11) tally[src]++;
      if (first_hit < 0) first_hit = f;
      if (getenv("DUEL_DEBUG")) {
        float wx = 0.0f, sx = 0.0f;
        int dr = 0, has = game_test_wave(&wx, &dr), st = game_test_storm(&sx);
        float px = game_player_x();
        fprintf(stderr, "    dbg f%d %s px%.0f air%d crest %.0f%s storm %.0f%s\n",
                f, HIT_NAME[src], (double)px, game_test_player_air(),
                (double)(has ? wx - px : 9999.0f), has ? "" : "-",
                (double)(st ? sx - px : 9999.0f), st ? "" : "-");
      }
    }
  }

  printf("  %-19s %4d frames %5.1f s   hp %d -> %d   %d blow%s",
         name, f, (double)f / 30.0, hp0, game_hp(),
         game_test_hits() - hits0, game_test_hits() - hits0 == 1 ? "" : "s");
  if (death) printf("   SHE FELL");
  else if (!down) printf("   STILL STANDING");
  printf("\n");
  {
    int i, any = 0;
    for (i = 0; i < 11; i++)
      if (tally[i]) { printf("      %d x %s\n", tally[i], HIT_NAME[i]); any = 1; }
    if (!any) printf("      nothing got through\n");
    if (first_hit >= 0)
      printf("      first blow at %.1f s\n", (double)first_hit / 30.0);
  }
  if (shot_dir && kind == 5) {
    if (shot_score[0] > 0)
      printf("      the pair: crests at screen x %d and %d, player x %d\n",
             pair_s1, pair_s2, pair_px);
    printf("      best crest margin %d px, most fish in frame at once %d\n",
           shot_score[0], shot_score[4]);
    dump_shots();
  }
}

/* ---- all three in one breath, her life carried ------------------------- */
static void chain(void) {
  int f, seg = 0, seg_start = 0, cur, hp_in, hits_in, death = 0, last_hit;
  int tally[11];
  struct { int kind, frames, hp_in, hp_out, hits; } s[3];
  static const char *NAME[3] = { 0, 0, 0 };
  static const char *n3 = "THE FOREST FAIRY", *n4 = "THE LOVE GODDESS",
                    *n5 = "THE OCEAN RAGE GOD";

  NAME[0] = n3; NAME[1] = n4; NAME[2] = n5;
  memset(s, 0, sizeof(s));
  memset(tally, 0, sizeof(tally));

  game_test_warp(3, 0);
  cur = game_boss_kind();
  hp_in = game_hp();
  hits_in = game_test_hits();
  last_hit = hits_in;

  for (f = 0; f < FIGHT_LIMIT * 3; f++) {
    int kind;
    if (game_state() == 2) {
      /* she fell in the middle of a keeper: that fight still counts */
      if (seg < 3) {
        s[seg].kind = cur;
        s[seg].frames = f - seg_start;
        s[seg].hp_in = hp_in;
        s[seg].hp_out = game_hp();
        s[seg].hits = game_test_hits() - hits_in;
        seg++;
      }
      death = 1;
      break;
    }
    kind = game_boss_kind();
    if (kind != cur) {
      s[seg].kind = cur;
      s[seg].frames = f - seg_start;
      s[seg].hp_in = hp_in;
      s[seg].hp_out = game_hp();
      s[seg].hits = game_test_hits() - hits_in;
      seg++;
      cur = kind;
      seg_start = f;
      hp_in = game_hp();
      hits_in = game_test_hits();
      if (seg >= 3) break;
    }
    if (kind == 5 && game_boss_hp() <= 0) {
      s[seg].kind = 5;
      s[seg].frames = f - seg_start;
      s[seg].hp_in = hp_in;
      s[seg].hp_out = game_hp();
      s[seg].hits = game_test_hits() - hits_in;
      seg++;
      break;
    }
    drive(f);
    if (game_test_hits() != last_hit) {
      int src = game_test_last_hit();
      last_hit = game_test_hits();
      if (src >= 0 && src < 11) tally[src]++;
    }
  }

  printf("  the three in one breath, no healing between:\n");
  {
    int i, total = 0, kept = 1;
    for (i = 0; i < seg; i++) {
      int k = s[i].kind >= 3 ? s[i].kind - 3 : 0;
      printf("    %-19s %4d frames %5.1f s   hp %d -> %d   %d blow%s\n",
             NAME[k], s[i].frames, (double)s[i].frames / 30.0,
             s[i].hp_in, s[i].hp_out, s[i].hits, s[i].hits == 1 ? "" : "s");
      total += s[i].frames;
    }
    if (death) kept = 0;
    printf("    %s after %d frames (%.1f s) on %d/%d hearts\n",
           death ? "SHE FELL" : (seg >= 3 ? "THE WILDS CLEARED" : "UNFINISHED"),
           total, (double)total / 30.0, game_hp(), game_max_hp());
    if (kept && seg >= 3 && game_hp() == 3)
      printf("    every blow was avoidable: a whole bar walked out\n");
    for (i = 0; i < 11; i++)
      if (tally[i]) printf("    %d x %s\n", tally[i], HIT_NAME[i]);
  }
}

int main(void) {
  static const int KIND[3] = { 3, 4, 5 };
  static const char *NAME[3] = {
    "THE FOREST FAIRY", "THE LOVE GODDESS", "THE OCEAN RAGE GOD",
  };
  static const int KEEP[3] = { 0, 1, 2 };
  int k;

  game_init();
  shot_dir = getenv("DUEL_SHOTS");
  printf("THE VERDANT WILDS - three keepers, one controller\n");
  printf("on-screen only, %d-frame reaction, shard tap every %d frames\n\n",
         THINK_EVERY, SHARD_TAP);

  printf("each keeper alone, whole bar:\n");
  for (k = 0; k < 3; k++) {
    duel(KEEP[k], KIND[k], NAME[k]);
    if (k == 2) shot_dir = 0;   /* only the tide's solo fight is captured */
  }

  printf("\n");
  chain();

  /* the same sequence with slower hands: a tenth of a second more to see
   * each thing, and the shard button hit a quarter as often as it can be */
  think_every = 12;
  tap_every = 12;
  printf("\nsame, with slower hands (%d-frame reaction, tap every %d):\n",
         think_every, tap_every);
  chain();
  return 0;
}
