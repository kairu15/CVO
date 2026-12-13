import { load, press, setPath } from "button-sounds";

/**
 * Central UI sound engine.
 *
 * `button-sounds` ships recorded button and toggle clicks. Its files are
 * self-hosted under /sounds/button-sounds because the production CSP allows
 * media from this origin only. The package has no success, error or
 * notification chimes, so those three cues are short Web Audio tones in the
 * same engine — a click recording would say "pressed", not "saved".
 *
 * Rules:
 * - nothing plays before a real pointer or keyboard interaction;
 * - one sound starts at a time, with a small gap, so fast clicking does not
 *   stack samples;
 * - the user's enabled/volume choice comes from SoundProvider;
 * - every failure is swallowed: sound is polish, never a reason to break UI.
 */

const SOUND_PATH = `${(import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")}/sounds/button-sounds`;
setPath(SOUND_PATH);

const PACKAGE_SOUNDS = {
  click: { name: "hi75-soft", gain: 0.9, rate: 1 },
  navigation: { name: "asus-kbd-soft", gain: 0.8, rate: 1.02 },
  menuOpen: { name: "hi75-medium", gain: 0.8, rate: 1.04 },
  menuClose: { name: "hi75-medium", gain: 0.72, rate: 0.96 },
  toggleOn: { name: "guitar-toggle-on", gain: 0.85, rate: 1 },
  toggleOff: { name: "guitar-toggle-off", gain: 0.78, rate: 1 },
  submit: { name: "ps5-dull", gain: 0.85, rate: 1 },
  // A search bar is entered, not pressed: a medium sample at a low gain.
  search: { name: "hi75-medium", gain: 0.5, rate: 1.1 },
  // Lighter and quieter: a hint that the pointer is over a control, not a
  // press. Runs on the same soft sample a step up in pitch.
  hover: { name: "hi75-soft", gain: 0.3, rate: 1.14 },
  modalOpen: { name: "lock-open", gain: 0.65, rate: 1 },
  modalClose: { name: "lock-closed", gain: 0.6, rate: 0.98 },
};

const TONE_CUES = {
  success: {
    type: "sine",
    gain: 0.22,
    notes: [
      { frequency: 659.25, offset: 0, length: 0.16 },
      { frequency: 987.77, offset: 0.08, length: 0.22 },
    ],
  },
  error: {
    type: "sine",
    gain: 0.17,
    notes: [
      { frequency: 233.08, offset: 0, length: 0.18 },
      { frequency: 185, offset: 0.09, length: 0.24 },
    ],
  },
  notification: {
    type: "triangle",
    gain: 0.13,
    notes: [{ frequency: 783.99, offset: 0, length: 0.18 }],
  },
};

const GLOBAL_GAP_MS = 75;
const QUEUED_KINDS = new Set([
  "modalOpen",
  "modalClose",
  "success",
  "error",
  "notification",
]);
const QUEUE_GAP_MS = {
  modalOpen: 180,
  modalClose: 180,
  success: 120,
  error: 120,
  notification: 120,
};
const PRELOAD_NAMES = ["hi75-soft"];
const COOLDOWN_MS = {
  click: 90,
  navigation: 110,
  menuOpen: 160,
  menuClose: 160,
  toggleOn: 120,
  toggleOff: 120,
  submit: 500,
  search: 200,
  hover: 130,
  modalOpen: 220,
  modalClose: 220,
  success: 450,
  error: 600,
  notification: 400,
};

const DEFAULT_SETTINGS = Object.freeze({ enabled: true, volume: 0.4 });
let settings = { ...DEFAULT_SETTINGS };
let unlocked = false;
let lastPlayedAt = 0;
let pendingTimer = null;
let audioContext = null;
const lastPlayedByKind = new Map();

function clamp01(value) {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.volume;
  return Math.min(1, Math.max(0, value));
}

/** Apply the saved user preference. Called by SoundProvider. */
export function configureSound(next = {}) {
  settings = {
    enabled: next.enabled ?? settings.enabled,
    volume: clamp01(next.volume ?? settings.volume),
  };

  if (!settings.enabled && pendingTimer) {
    window.clearTimeout(pendingTimer);
    pendingTimer = null;
  }
}

/**
 * Preload only the most common cue. The rest load on first use, which keeps
 * the initial page weight small; the package plays them once ready.
 */
export function preloadSoundEffects() {
  if (!settings.enabled || typeof window === "undefined") return;

  for (const name of PRELOAD_NAMES) {
    try {
      load(name);
    } catch {
      // An unavailable sample must not affect the interaction.
    }
  }
}

function getAudioContext() {
  const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContextClass) return null;

  try {
    if (!audioContext || audioContext.state === "closed") {
      audioContext = new AudioContextClass();
    }

    if (audioContext.state === "suspended") {
      audioContext.resume().catch(() => {});
    }

    return audioContext;
  } catch {
    return null;
  }
}

function playToneCue(cue) {
  const context = getAudioContext();
  if (!context) return;

  const master = Math.min(0.65, settings.volume) * cue.gain;

  for (const note of cue.notes) {
    try {
      const start = context.currentTime + 0.015 + note.offset;
      const oscillator = context.createOscillator();
      const volume = context.createGain();

      oscillator.type = cue.type;
      oscillator.frequency.setValueAtTime(note.frequency, start);
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(master, start + 0.01);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + note.length);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + note.length + 0.03);
    } catch {
      // Web Audio can be blocked or unavailable; the action still succeeds.
    }
  }
}

function playPackageCue(cue) {
  try {
    load(cue.name);
    press(cue.name, {
      volume: Math.min(0.65, settings.volume * cue.gain),
      playbackRate: cue.rate,
    });
  } catch {
    // Audio is optional feedback.
  }
}

/**
 * Play one cue. `force` lets the settings toggle confirm itself while the
 * saved preference is still off. A real interaction is still required.
 */
export function playSound(kind, { force = false } = {}) {
  const packageCue = PACKAGE_SOUNDS[kind];
  const toneCue = TONE_CUES[kind];

  if ((!packageCue && !toneCue) || typeof window === "undefined") return false;
  if (!unlocked) return false;
  if (!settings.enabled && !force) return false;
  if (settings.volume <= 0) return false;

  const now = Date.now();
  // A hover tick must never swallow the click that follows it, so it skips
  // the shared gap and only has to respect its own cooldown.
  const quiet = kind === "hover";

  if (now - (lastPlayedByKind.get(kind) ?? 0) < (COOLDOWN_MS[kind] ?? 80)) {
    return false;
  }

  if (!quiet) {
    const elapsed = now - lastPlayedAt;

    if (elapsed < GLOBAL_GAP_MS) {
      if (QUEUED_KINDS.has(kind) && !pendingTimer) {
        // Give a modal or alert cue enough room to start after the click it
        // belongs to, rather than layering two samples on one another.
        const targetGap = Math.max(GLOBAL_GAP_MS, QUEUE_GAP_MS[kind] ?? 0);
        pendingTimer = window.setTimeout(() => {
          pendingTimer = null;
          playSound(kind, { force });
        }, targetGap - elapsed + 8);
      }
      return false;
    }

    lastPlayedAt = now;
  }

  lastPlayedByKind.set(kind, now);

  if (packageCue) playPackageCue(packageCue);
  else playToneCue(toneCue);

  return true;
}

const INTERACTIVE_SELECTOR = [
  "button",
  "a[href]",
  "[role='button']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='switch']",
  "[role='option']",
  "summary",
  "select",
  "input[type='checkbox']",
  "input[type='radio']",
  "input[type='submit']",
  "input[type='button']",
  // Every search bar in the app is an input[type=search], the shared
  // SearchField and the header and sidebar boxes alike.
  "input[type='search']",
  "[role='searchbox']",
].join(",");

const SEARCH_SELECTOR = "input[type='search'], [role='searchbox']";

/**
 * What gets the hover tick: the sidebar rail, and only the three Account
 * settings links in the account menu (not its theme buttons, profile card or
 * Log out).
 */
const HOVER_SCOPE =
  ".cvo-sidebar, #account-menu-panel nav[aria-label='Account settings'] a";

function interactiveFrom(target) {
  if (typeof Element === "undefined" || !(target instanceof Element)) return null;
  if (target.closest("[data-sound='off']")) return null;

  const element = target.closest(INTERACTIVE_SELECTOR);
  if (!element) return null;
  if (element.matches(":disabled")) return null;
  if (element.closest("[aria-disabled='true'], [inert]")) return null;

  return element;
}

/** Decide which cue a control deserves from its own semantics. */
function interactionFor(element) {
  const type = (element.getAttribute("type") ?? "").toLowerCase();

  if (element.tagName === "INPUT" && (type === "checkbox" || type === "radio")) {
    return null; // the change event knows the new state
  }

  if (element.matches(SEARCH_SELECTOR)) return "search";

  if (element.tagName === "SELECT") return "menuOpen";

  if (element.matches(".cvo-theme-toggle")) {
    return document.documentElement.classList.contains("dark") ? "toggleOff" : "toggleOn";
  }

  if (element.matches("[role='switch']")) {
    return element.getAttribute("aria-checked") === "true" ? "toggleOff" : "toggleOn";
  }

  const expanded = element.getAttribute("aria-expanded");
  if (expanded !== null) return expanded === "true" ? "menuClose" : "menuOpen";
  if (element.hasAttribute("aria-haspopup")) return "menuOpen";

  if (element.tagName === "SUMMARY") {
    return element.parentElement?.open ? "menuClose" : "menuOpen";
  }

  if (element.matches(".segment-button, [role='tab']")) return "navigation";

  if (
    (element.tagName === "BUTTON" && element.type === "submit" && element.closest("form")) ||
    (element.tagName === "INPUT" && type === "submit")
  ) {
    return "submit";
  }

  if (element.matches("a[href]")) return "navigation";

  return "click";
}

function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  // Creating the context inside the gesture is what lets the later success
  // and error tones play after an async request finishes.
  getAudioContext();
}

function onPointerDown(event) {
  if (event.button > 0 || event.isPrimary === false) return;

  unlockAudio();
  if (!settings.enabled) return;

  const element = interactiveFrom(event.target);
  if (!element) return;

  const kind = interactionFor(element);
  if (kind) playSound(kind);
}

function onKeyDown(event) {
  if (event.repeat) return;
  if (event.key !== "Enter" && event.key !== " ") return;

  unlockAudio();
  if (!settings.enabled) return;

  const element = interactiveFrom(event.target);
  if (!element) return;
  if (element.tagName === "SELECT") return;
  if (element.tagName === "INPUT" && !["submit", "button"].includes(element.type)) return;
  if (event.key === " " && element.tagName === "A") return;

  const kind = interactionFor(element);
  if (kind) playSound(kind);
}

/**
 * A soft tick when the pointer lands on a navigation control in the sidebar,
 * in the account menu's settings list, or on a name in a records table.
 *
 * Mouse only (a finger has no hover), sidebar only (a tick on every card and
 * chip in the app would be noise), and silent until the page has had a real
 * gesture — browsers block audio before that anyway.
 */
function onPointerOver(event) {
  if (event.pointerType !== "mouse") return;
  if (!unlocked || !settings.enabled) return;
  if (!(event.target instanceof Element)) return;

  // Names in the Monitoring Records and Beneficiaries tables mark themselves.
  const named = event.target.closest("[data-sound-hover]");
  if (named) {
    if (event.relatedTarget instanceof Node && named.contains(event.relatedTarget)) return;
    playSound("hover");
    return;
  }

  const element = interactiveFrom(event.target);
  if (!element) return;
  // Sidebar controls, the account settings links, and any search bar.
  if (!element.closest(HOVER_SCOPE) && !element.matches(SEARCH_SELECTOR)) return;

  // Moving between a link's own icon and label is still one hover.
  if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;

  playSound("hover");
}

/**
 * A search bar reached by keyboard (Tab) or by the Ctrl+K hotkey gets the
 * same tick a click gives it. Typing letters stays silent: no input or
 * keypress listener plays anything.
 */
function onFocusIn(event) {
  if (!unlocked || !settings.enabled) return;
  if (!(event.target instanceof Element)) return;
  if (event.target.closest("[data-sound='off']")) return;

  const element = event.target.closest(SEARCH_SELECTOR);
  if (!element || element.matches(":disabled")) return;

  playSound("search");
}

function onChange(event) {
  unlockAudio();
  if (!settings.enabled) return;

  const element = event.target;
  if (!(element instanceof Element)) return;

  if (element.matches("input[type='checkbox']")) {
    playSound(element.checked ? "toggleOn" : "toggleOff");
    return;
  }

  if (element.matches("input[type='radio']")) {
    if (element.checked) playSound("toggleOn");
    return;
  }

  if (element.tagName === "SELECT") playSound("click");
}

function onSubmit(event) {
  unlockAudio();
  if (!settings.enabled) return;

  if (event.target instanceof HTMLFormElement) playSound("submit");
}

function onInvalid() {
  unlockAudio();
  if (!settings.enabled) return;

  playSound("error");
}

/**
 * Attach the app-wide delegated listeners. One set for the whole document,
 * so new buttons, menus and forms are covered without per-component wiring.
 * Returns a cleanup function for React StrictMode and tests.
 */
export function installGlobalSoundEffects() {
  if (typeof document === "undefined") return () => {};

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("pointerover", onPointerOver, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("change", onChange, true);
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("invalid", onInvalid, true);

  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerover", onPointerOver, true);
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("change", onChange, true);
    document.removeEventListener("submit", onSubmit, true);
    document.removeEventListener("invalid", onInvalid, true);
  };
}
