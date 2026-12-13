import { useSoundSettings } from "../context/SoundContext";

/**
 * Sound effects preference.
 *
 * The switch plays its own confirmation, so it opts out of the delegated
 * click cue with data-sound="off". The test button does the same and plays a
 * preview itself, which also proves the device's volume is audible.
 */
export function SoundPreferences() {
  const sound = useSoundSettings();
  if (!sound) return null;

  const { enabled, volume, setEnabled, setVolume, playPreview } = sound;
  const percent = Math.round(volume * 100);

  return (
    <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-200/60">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900">Sound effects</h3>
          <p className="mt-1 max-w-xl text-xs text-slate-500">
            Short, quiet cues for buttons, navigation, menus and alerts. Saved
            on this device only.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Sound effects"
          data-sound="off"
          onClick={() => setEnabled(!enabled)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${
            enabled ? "bg-action" : "bg-slate-300 dark:bg-slate-300/60"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
              enabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      <div className={`mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end ${enabled ? "" : "opacity-50"}`}>
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sound-volume" className="text-xs font-semibold text-slate-600">
              Volume
            </label>
            <span className="text-[11px] font-semibold text-slate-500">{percent}%</span>
          </div>
          <input
            id="sound-volume"
            type="range"
            min="0"
            max="100"
            step="5"
            value={percent}
            disabled={!enabled}
            onChange={(event) => setVolume(Number(event.target.value) / 100)}
            onPointerUp={() => playPreview("click")}
            className="mt-1 w-full accent-brand-700 disabled:cursor-not-allowed"
          />
        </div>

        <button
          type="button"
          disabled={!enabled}
          data-sound="off"
          onClick={() => playPreview("success")}
          className="btn-secondary px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
        >
          Test sound
        </button>
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        Sound starts only after you interact with the page. Turn it off here at
        any time.
      </p>
    </div>
  );
}
