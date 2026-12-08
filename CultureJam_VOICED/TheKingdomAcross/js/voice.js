/* ---------------------------------------------------------------------------
 *  VOICE ACTING DATA  (edit this file to tune voice volume)
 *
 *  files : the line IDs that have a recording in assets/audio/voice/<ID>.mp3
 *  master: overall voice volume, 0 to 1
 *  gain  : per-line volume multiplier on top of master. 1 = unchanged, 1.2 = louder, 0.8 = quieter.
 *          Lines are already loudness-matched; only list the ones that still need a nudge, e.g.  '3B.2': 1.2
 *          (master x gain can never go above 1, so raise master's headroom by keeping it at 0.85 or lower)
 * ------------------------------------------------------------------------- */
window.VOICE_DATA = {
  master: 0.85,
  duck: 0.25,            // music volume while any dialogue is on screen (0.25 = a quarter of normal)
  files: ["1.1", "1.2", "1.3", "1.4", "2.1a", "2.1b", "2.1c", "2.2a", "2.2b", "2.2c", "2.3a", "2.3b", "2.3c", "3A.1", "3B.1", "3B.2", "3B.3", "3B.4", "3B.5", "4.1", "4.2", "4.3", "4.4a", "4.4b", "4.5", "5.1a", "5.1b", "5.1c", "5.2a", "5.2b", "5.2c", "5.3a", "5.3b", "5.3c", "5.4a", "5.4b", "5.5", "5.6a", "5.6b", "6.2", "6.3", "6.4a", "6.4b", "6.4c"],
  gain: {
    // '2.1a': 1.0,
  },
};
