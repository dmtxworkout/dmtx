import { useSyncExternalStore } from 'react';
import { File, Paths } from 'expo-file-system';

// How the member likes the guided player (the gear in its top bar). Kept on
// disk, the same for every rutina.
export interface PlayerSettings {
  /** A timed exercise or a rest moves on by itself when its time is up. */
  autoForward: boolean;
  /** Ask for the reps / weight / distance done (strength always asks). */
  logMarks: boolean;
  /** The exercise's demo video; off shows its picture. */
  showVideo: boolean;
  muteVideo: boolean;
  /** A few seconds to get in position before a timed exercise starts. */
  prepTime: boolean;
  /** How the marks are entered: wheels to scroll, or typed. Remembered once switched. */
  marksInput: 'wheel' | 'pad';
}

export const PREP_SECONDS = 5;

const DEFAULTS: PlayerSettings = { autoForward: true, logMarks: false, showVideo: true, muteVideo: true, prepTime: false, marksInput: 'wheel' };

let settings: PlayerSettings | null = null;
const listeners = new Set<() => void>();
const file = () => new File(Paths.document, 'player-settings.json');

function load(): PlayerSettings {
  if (settings) return settings;
  try {
    const f = file();
    settings = { ...DEFAULTS, ...(f.exists ? (JSON.parse(f.textSync()) as Partial<PlayerSettings>) : {}) };
  } catch {
    settings = DEFAULTS;
  }
  return settings;
}

export function setPlayerSetting<K extends keyof PlayerSettings>(key: K, value: PlayerSettings[K]) {
  settings = { ...load(), [key]: value };
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(settings));
  } catch {
    // Disk trouble: kept in memory for this session.
  }
  listeners.forEach((l) => l());
}

export function usePlayerSettings(): PlayerSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    load,
  );
}
