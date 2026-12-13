import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  configureSound,
  installGlobalSoundEffects,
  playSound,
  preloadSoundEffects,
} from "../lib/sound";

/**
 * Sound preference, app-wide.
 *
 * The saved choice is per device (localStorage), which is the honest scope:
 * speakers and headphones belong to the device, not the signed-in account.
 * The engine itself lives in lib/sound.js so Modal and Toast can play feedback
 * without React context, including in isolated tests.
 */

export const SOUND_ENABLED_KEY = "cvo.soundEnabled";
export const SOUND_VOLUME_KEY = "cvo.soundVolume";

const DEFAULT_ENABLED = true;
const DEFAULT_VOLUME = 0.4;
const SoundContext = createContext(null);

function readEnabled() {
  try {
    const stored = localStorage.getItem(SOUND_ENABLED_KEY);
    return stored === null ? DEFAULT_ENABLED : stored !== "false";
  } catch {
    return DEFAULT_ENABLED;
  }
}

function readVolume() {
  try {
    const stored = Number.parseFloat(localStorage.getItem(SOUND_VOLUME_KEY) ?? "");
    if (!Number.isFinite(stored)) return DEFAULT_VOLUME;
    return Math.min(1, Math.max(0, stored));
  } catch {
    return DEFAULT_VOLUME;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode can block storage; the choice still applies this session.
  }
}

export function SoundProvider({ children }) {
  const [enabled, setEnabledState] = useState(readEnabled);
  const [volume, setVolumeState] = useState(readVolume);
  const enabledRef = useRef(enabled);
  const volumeRef = useRef(volume);

  // Configure before paint so the first interaction already has the latest
  // preference, then keep the engine in step with every change.
  useEffect(() => {
    configureSound({ enabled, volume });
  }, [enabled, volume]);

  useEffect(() => installGlobalSoundEffects(), []);

  useEffect(() => {
    if (enabled) preloadSoundEffects();
  }, [enabled]);

  const setEnabled = useCallback((next) => {
    const value = Boolean(next);

    // Confirm the change using the old state: turning off still has sound,
    // and turning on is forced through while the saved preference is off.
    playSound(value ? "toggleOn" : "toggleOff", { force: value });

    enabledRef.current = value;
    configureSound({ enabled: value, volume: volumeRef.current });
    setEnabledState(value);
    persist(SOUND_ENABLED_KEY, String(value));

    if (value) preloadSoundEffects();
  }, []);

  const setVolume = useCallback((next) => {
    const value = Math.min(1, Math.max(0, Number(next) || 0));

    volumeRef.current = value;
    configureSound({ enabled: enabledRef.current, volume: value });
    setVolumeState(value);
    persist(SOUND_VOLUME_KEY, String(value));
  }, []);

  const playPreview = useCallback((kind = "click") => {
    playSound(kind);
  }, []);

  const value = useMemo(
    () => ({ enabled, volume, setEnabled, setVolume, playPreview }),
    [enabled, volume, setEnabled, setVolume, playPreview],
  );

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

/** Null outside the provider, so presentational tests stay provider-free. */
export function useSoundSettings() {
  return useContext(SoundContext);
}
