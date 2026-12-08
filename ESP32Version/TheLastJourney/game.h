#ifndef THE_LAST_JOURNEY_GAME_H
#define THE_LAST_JOURNEY_GAME_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define GAME_W 320
#define GAME_H 180

/* The save slot is one small blob. The board keeps the bytes (flash on the
 * ESP32, a file in the harness); the engine only turns its state into them
 * and back. */
#define GAME_SAVE_MAX 512

typedef struct {
  int (*write)(const uint8_t *data, int len);  /* bytes kept, 0 on failure */
  int (*read)(uint8_t *data, int cap);         /* bytes copied, 0 when empty */
  void (*clear)(void);
} GameSaveStore;

typedef struct {
  uint8_t left;
  uint8_t right;
  uint8_t jump;
  uint8_t action;
} GameInput;

/* Boot the pocket edition. Once a store is set, a kept road opens the boot
 * menu instead of the first road. */
void game_init(void);

/* Point the engine at the board's save storage. Set it before game_init(). */
void game_save_store(const GameSaveStore *store);
/* 1 when a road has been kept and can be resumed. */
int game_save_available(void);
/* Keep the road as it stands now. 1 when it was written. */
int game_save_now(void);
/* Resume the kept road. 1 when a road came back. */
int game_load_saved(void);

/* Advance one frame. dt is in seconds (clamped internally). */
void game_update(float dt, GameInput in);

/* 16-bit RGB565 framebuffer, GAME_W * GAME_H, top row first. */
const uint16_t *game_framebuffer(void);

int game_stage(void);
int game_hp(void);
int game_memories(void);
int game_total_memories(void);
int game_finished(void);
int game_topdown(void);
int game_state(void);
int game_purse(void);
int game_max_hp(void);
int game_auto_kill(void);
int game_boss_kind(void);
int game_boss_hp(void);
int game_shield(void);
int game_shield_owned(void);
int game_powers(void);
int game_bots_killed(void);
int game_souls(void);
int game_stamina(void);

#ifdef GAME_TEST
/* Host harness only: hand the run some souls so the wares can be exercised. */
void game_test_souls(int n);
/* Host harness only: jump to a road and one of its keepers (0..2). */
void game_test_warp(int stage, int keeper);
/* Host harness only: stand at the last gate, in the garden. */
void game_test_garden(void);
/* Host harness only: take a known bite out of the standing keeper. */
void game_test_hurt_boss(int dmg);
/* Host harness only: payouts still waiting on the road. */
int game_test_purse_left(void);
/* Host harness only: the first spider still standing. */
int game_test_spider_alive(int i);
/* Host harness only: put down the first spider still standing. */
void game_test_kill_spider(void);
/* Host harness only: one of the two at the last gate. */
int game_test_td_boss_hp(int i);
/* Host harness only: live hearts + kisses + fish (0), wave (1), storm (2),
 * hearts (3), kisses (4) or fish (5) on the board right now. */
int game_test_fx(int which);
/* Host harness only: the board as a controller can see it, so a bot can
 * fight the keepers with real input instead of standing still. */
float game_test_boss_x(void);
float game_test_player_y(void);   /* her feet, for checking a jump clear */
int game_test_player_air(void);   /* 1 while she is off the ground */
float game_test_cam(void);
int game_test_last_hit(void);   /* 0 none, 1 arrow, 2 fireball, 3 heart,
                                 * 4 kiss, 5 fish, 6 wave, 7 storm, 8 claw,
                                 * 9 steam, 10 a spider */
int game_test_hits(void);       /* blows that got through in all */
int game_test_fball(float *x, float *vx);
int game_test_wave(float *x, int *dir);
int game_test_waves(float *x1, int *d1, float *x2, int *d2); /* both crests */
int game_test_storm(float *x);
int game_test_td_fight(void);   /* 0 waiting, 1 both up, 2 both down */
int game_test_arrows(float *xs, float *ys, int cap);
int game_test_bolts(float *xs, float *ys, float *vxs, float *vys, int *kinds,
                    int cap);
#endif

/* Extras for host tools and tests. */
float game_ground_at(float x);
float game_player_x(void);

#ifdef __cplusplus
}
#endif

#endif
