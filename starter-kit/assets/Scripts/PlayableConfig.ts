/**
 * PlayableConfig.ts — Contract template for Cocos Creator playable ads.
 *
 * USAGE BY CLAUDE:
 *   When onboarding a new game project, read the main gameplay script and adapt
 *   the PlayableConfig interface to match the actual property names used there.
 *   Copy this file into the project's assets/Scripts/ folder.
 *
 * CONTRACT (every game must implement):
 *   1. At start(), read window.__PLAYABLE_CONFIG and apply values to game properties
 *   2. console.log('DISPLAYED') when the board/level is fully ready
 *   3. console.log('CHALLENGE_STARTED') on first player interaction
 */

declare global {
  interface Window {
    __PLAYABLE_CONFIG: Partial<PlayableConfig>;
  }
}

// Adapt these properties to match the game's actual gameplay script.
// For HexaMerge, these are the correct property names.
// For a different game, replace with the properties that game reads.
export interface PlayableConfig {
  // Game-end trigger: number of taps
  enableGameEndClickCount: boolean;
  gameEndClickCount: number;

  // Game-end trigger: timer
  enableGameEndTimer: boolean;
  gameEndTimerSeconds: number;

  // Store CTA trigger: number of taps
  enableStoreClickCount: boolean;
  storeClickCount: number;

  // Store CTA trigger: timer
  enableStoreTimer: boolean;
  storeTimerSeconds: number;
}

/**
 * Read the injected config. Returns an empty object if no config was injected
 * (safe default — game uses its own hard-coded values).
 */
export function readPlayableConfig(): Partial<PlayableConfig> {
  return (typeof window !== 'undefined' && window.__PLAYABLE_CONFIG) || {};
}
