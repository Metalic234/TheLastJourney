/* Host harness: check that a kept road comes back as it was.
 *   ./build-host.sh --save
 * The store is a buffer here; on the board the same three calls go to NVS.
 * A road is saved mid-fight, the engine is rebooted, and the run is resumed
 * through the boot menu, then every piece the save carries is compared.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "game.h"

static uint8_t g_save[GAME_SAVE_MAX];
static int g_save_n;
static int fails;

static int mem_write(const uint8_t *data, int len) {
  if (len <= 0 || len > GAME_SAVE_MAX) return 0;
  memcpy(g_save, data, (size_t)len);
  g_save_n = len;
  return len;
}

/* Like the board's store: copy at most cap bytes and report just those,
 * so a short header probe does not look like an empty slot. */
static int mem_read(uint8_t *data, int cap) {
  int n = g_save_n < cap ? g_save_n : cap;
  if (n <= 0) return 0;
  memcpy(data, g_save, (size_t)n);
  return n;
}

static void mem_clear(void) { g_save_n = 0; }

static const GameSaveStore STORE = { mem_write, mem_read, mem_clear };

static void step(GameInput in) { game_update(1.0f / 30.0f, in); }

static void idle(int frames) {
  GameInput in;
  memset(&in, 0, sizeof in);
  while (frames-- > 0) step(in);
}

static void check(int ok, const char *what) {
  printf("  %-46s %s\n", what, ok ? "ok" : "FAILED");
  if (!ok) fails++;
}

/* Press C once, from rest, and let the press land. */
static void press_action(void) {
  GameInput in;
  idle(2);
  memset(&in, 0, sizeof in);
  in.action = 1;
  step(in);
  idle(2);
}

static void road_check(void) {
  int boss_hp, souls, purse_left, x, hp;
  int spider_before;

  printf("A ROAD\n");

  memset(g_save, 0, sizeof g_save);
  g_save_n = 0;
  game_save_store(&STORE);
  game_init();
  check(game_state() == 4, "a fresh board opens at the first stall");
  check(!game_save_available(), "there is no kept road yet");

  game_test_warp(3, 2);            /* the Ocean Rage God, last of the wilds */
  game_test_hurt_boss(11);         /* a fight already under way */
  idle(2);
  game_test_kill_spider();
  souls = game_souls();
  purse_left = game_test_purse_left();
  boss_hp = game_boss_hp();
  x = (int)(game_player_x() + 0.5f);
  hp = game_hp();
  spider_before = game_test_spider_alive(0);
  check(game_stage() == 3, "warped onto the wilds");
  check(game_state() == 0, "the road is under way");
  check(boss_hp > 0 && boss_hp < 28, "the keeper is hurt");
  check(game_boss_kind() == 5, "the last of the three stands");
  check(spider_before == 0, "a foe is down before the save");

  check(game_save_now() == 1, "the road is kept");
  printf("  the slot holds %d bytes\n", g_save_n);
  {
    /* What game_save_available probes on the board: a four-byte header from
     * a slot far longer than the buffer must still read back as four. */
    uint8_t head[4];
    int got = STORE.read(head, 4);
    check(got == 4 && head[0] == 'T' && head[1] == 'L' && head[2] == 'J'
          && head[3] == 1, "a short header probe reads four bytes");
  }
  check(game_save_available(), "the slot reads as kept");
  check(game_load_saved() == 1, "the kept road loads straight away");

  /* A reboot: the board starts over, and the boot menu offers the road. */
  game_init();
  check(game_state() == 6, "a kept road opens the boot menu");
  press_action();

  check(game_state() == 0, "CONTINUE is back on the road");
  check(game_stage() == 3, "the same road");
  check(game_boss_kind() == 5, "the same keeper stands");
  check(game_boss_hp() == boss_hp, "the keeper keeps its wounds");
  check(game_test_spider_alive(0) == 0, "the fallen foe stays fallen");
  check(game_souls() == souls, "the purse is not refilled");
  check(game_test_purse_left() == purse_left, "the road still owes what it owed");
  check(abs((int)(game_player_x() + 0.5f) - x) <= 1, "she stands where she stood");
  check(game_hp() == hp, "her hearts are as they were");
  printf("  keeper %d hp, souls %d, payouts left %d, x %d\n",
         boss_hp, souls, purse_left, x);

  /* A corrupt blob is refused rather than half-applied. */
  g_save[20] ^= 0xFF;
  check(game_load_saved() == 0, "a damaged save is refused");
  g_save[20] ^= 0xFF;
}

static void garden_check(void) {
  int i, fight_on, hp0, hp1, x, y, souls;

  printf("THE LAST GATE\n");

  memset(g_save, 0, sizeof g_save);
  g_save_n = 0;
  game_save_store(&STORE);
  game_init();

  game_test_garden();
  check(game_topdown() == 1, "the garden is walked from above");

  /* walk to the gate: right and up, until the two wake */
  {
    GameInput in;
    memset(&in, 0, sizeof in);
    for (i = 0; i < 1200 && game_test_td_fight() == 0; i++) {
      in.right = 1;
      in.jump = 1;
      step(in);
    }
  }
  fight_on = game_test_td_fight();
  check(fight_on == 1, "red and yellow wake at the gate");

  /* let her X and the keepers' own fire take the two down a little */
  {
    GameInput in;
    memset(&in, 0, sizeof in);
    for (i = 0; i < 70; i++) step(in);
  }
  hp0 = game_test_td_boss_hp(0);
  hp1 = game_test_td_boss_hp(1);
  souls = game_souls();
  x = (int)(game_player_x() + 0.5f);
  y = (int)(game_test_player_y() + 0.5f);
  /* red starts with 60 breath and yellow with 40: both must be under it */
  check(hp0 < 60 && hp1 < 40, "both are already hurt");

  check(game_save_now() == 1, "the garden is kept");

  game_init();
  check(game_state() == 6, "the reboot offers the garden");
  press_action();

  check(game_state() == 0, "CONTINUE is back in the garden");
  check(game_topdown() == 1, "the garden, seen from above");
  check(game_test_td_fight() == 1, "the fight is still on");
  check(game_test_td_boss_hp(0) == hp0, "red keeps its wounds");
  check(game_test_td_boss_hp(1) == hp1, "yellow keeps its wounds");
  check(game_souls() == souls, "no souls paid out twice");
  check(abs((int)(game_player_x() + 0.5f) - x) <= 1
        && abs((int)(game_test_player_y() + 0.5f) - y) <= 1,
        "she stands where she stood");
  printf("  red %d hp, yellow %d hp, souls %d\n", hp0, hp1, souls);
}

int main(void) {
  road_check();
  garden_check();
  if (fails) {
    printf("%d CHECK(S) FAILED\n", fails);
    return 1;
  }
  printf("all checks passed\n");
  return 0;
}
