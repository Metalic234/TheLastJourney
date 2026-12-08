/*
 * The Last Journey — Pocket Edition (ESP32 + TFT)
 *
 * Wiring (change the pins below to match yours):
 *   TFT via SPI, configured in TFT_eSPI's User_Setup.h
 *   Button LEFT   -> GPIO 32 -> GND
 *   Button RIGHT  -> GPIO 33 -> GND
 *   Button JUMP   -> GPIO 25 -> GND   (UP in the garden)
 *   Button SHARD  -> GPIO 26 -> GND   (DOWN in the garden)
 * Buttons use the internal pull-ups, so they read LOW when pressed.
 * In the last stage the screen looks down on the garden: the four buttons
 * become four ways to walk, LEFT/RIGHT and JUMP(up)/SHARD(down).
 *
 * The game renders into a 320x180 RGB565 buffer; the display shows it
 * letterboxed in the middle of a 320x240 panel.
 */

#include <TFT_eSPI.h>
#include <Preferences.h>

extern "C" {
#include "game.h"
}

TFT_eSPI tft = TFT_eSPI();

static const int PIN_LEFT = 32;
static const int PIN_RIGHT = 33;
static const int PIN_JUMP = 25;
static const int PIN_ACTION = 26;

static const int Y_OFFSET = (240 - GAME_H) / 2;
static const float FRAME_TIME = 1.0f / 30.0f;

static uint32_t lastFrame = 0;

/* The save slot lives in the board's own flash (NVS), so a road kept from
 * the pause menu survives a power cycle. One namespace, one blob. */
static Preferences prefs;
static const char *SAVE_NAMESPACE = "tlj";
static const char *SAVE_KEY = "slot";

static int pocket_save_write(const uint8_t *data, int len) {
  size_t kept;
  if (!prefs.begin(SAVE_NAMESPACE, false)) return 0;
  kept = prefs.putBytes(SAVE_KEY, data, (size_t)len);
  prefs.end();
  return kept == (size_t)len ? len : 0;
}

static int pocket_save_read(uint8_t *data, int cap) {
  size_t kept;
  int got = 0;
  if (cap <= 0) return 0;
  if (!prefs.begin(SAVE_NAMESPACE, true)) return 0;
  kept = prefs.getBytesLength(SAVE_KEY);
  if (kept > 0) got = (int)prefs.getBytes(SAVE_KEY, data, (size_t)cap);
  prefs.end();
  return got;
}

static void pocket_save_clear(void) {
  if (!prefs.begin(SAVE_NAMESPACE, false)) return;
  prefs.remove(SAVE_KEY);
  prefs.end();
}

static const GameSaveStore POCKET_STORE = {
  pocket_save_write, pocket_save_read, pocket_save_clear
};

/* Boot report: what the slot holds and whether the engine will offer it.
 * Prints once, so the serial monitor alone tells a power cycle apart from
 * an empty or unreadable slot. */
static void pocket_save_report(void) {
  unsigned len = 0;
  int kept;
  if (prefs.begin(SAVE_NAMESPACE, true)) {
    len = (unsigned)prefs.getBytesLength(SAVE_KEY);
    prefs.end();
  }
  kept = game_save_available();
  Serial.print("TLJ save slot: ");
  Serial.print(len);
  Serial.print(" bytes, ");
  Serial.println(kept ? "kept (CONTINUE at boot)" : "not kept (no CONTINUE)");
}

void setup() {
  Serial.begin(115200);
  delay(200);                  /* let the monitor attach before the line */

  pinMode(PIN_LEFT, INPUT_PULLUP);
  pinMode(PIN_RIGHT, INPUT_PULLUP);
  pinMode(PIN_JUMP, INPUT_PULLUP);
  pinMode(PIN_ACTION, INPUT_PULLUP);

  tft.init();
  tft.setRotation(1);          /* landscape, 320x240 on an ILI9341 */
  tft.fillScreen(TFT_BLACK);

  game_save_store(&POCKET_STORE);
  pocket_save_report();
  game_init();
  lastFrame = micros();
}

void loop() {
  uint32_t now = micros();
  float dt = (now - lastFrame) / 1000000.0f;
  if (dt < FRAME_TIME) {
    delay(1);
    return;
  }
  lastFrame = now;

  GameInput in;
  in.left = digitalRead(PIN_LEFT) == LOW;
  in.right = digitalRead(PIN_RIGHT) == LOW;
  in.jump = digitalRead(PIN_JUMP) == LOW;
  in.action = digitalRead(PIN_ACTION) == LOW;

  game_update(dt, in);

  tft.pushImage(0, Y_OFFSET, GAME_W, GAME_H, (uint16_t *)game_framebuffer());
}
