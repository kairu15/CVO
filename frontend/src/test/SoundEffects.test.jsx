import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const soundPackage = vi.hoisted(() => ({
  load: vi.fn(),
  press: vi.fn(),
  setPath: vi.fn(),
}));

vi.mock("button-sounds", () => soundPackage);

import { SoundPreferences } from "../components/SoundPreferences";
import {
  SOUND_ENABLED_KEY,
  SOUND_VOLUME_KEY,
  SoundProvider,
} from "../context/SoundContext";
import { configureSound, installGlobalSoundEffects } from "../lib/sound";

let removeListeners;
let now = 0;
let clock = 0;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = "";

  // Move the clock forward for every case so module-level cooldowns from the
  // previous test cannot suppress the first interaction.
  clock += 1_000_000;
  now = clock;
  vi.spyOn(Date, "now").mockImplementation(() => now);

  configureSound({ enabled: true, volume: 0.4 });
  removeListeners = installGlobalSoundEffects();
});

afterEach(() => {
  removeListeners?.();
  removeListeners = null;
  vi.restoreAllMocks();
  configureSound({ enabled: true, volume: 0.4 });
});

function append(markup) {
  document.body.insertAdjacentHTML("beforeend", markup);
  return document.body.lastElementChild;
}

function advance(ms = 300) {
  now += ms;
}

function pointer(element) {
  fireEvent.pointerDown(element, { button: 0, isPrimary: true });
}

function lastPress() {
  return soundPackage.press.mock.calls.at(-1);
}

describe("sound effects", () => {
  it("maps controls to the right cues", () => {
    const button = append('<button type="button">Save</button>');
    pointer(button);
    expect(lastPress()[0]).toBe("hi75-soft");

    advance();
    const link = append('<a href="#">Monitoring</a>');
    pointer(link);
    expect(lastPress()[0]).toBe("asus-kbd-soft");

    advance();
    const menu = append('<button type="button" aria-expanded="false">Filters</button>');
    pointer(menu);
    expect(lastPress()[0]).toBe("hi75-medium");
    expect(lastPress()[1]).toMatchObject({ playbackRate: 1.04 });

    advance();
    menu.setAttribute("aria-expanded", "true");
    pointer(menu);
    expect(lastPress()[1]).toMatchObject({ playbackRate: 0.96 });

    advance();
    const form = append('<form><button type="submit">Save</button></form>');
    pointer(form.querySelector("button"));
    expect(lastPress()[0]).toBe("ps5-dull");

    advance();
    const checkbox = append('<input type="checkbox" />');
    checkbox.checked = true;
    fireEvent.change(checkbox);
    expect(lastPress()[0]).toBe("guitar-toggle-on");

    advance();
    checkbox.checked = false;
    fireEvent.change(checkbox);
    expect(lastPress()[0]).toBe("guitar-toggle-off");
  });

  it("stays silent for disabled and opted-out controls", () => {
    const blocked = append('<button type="button" disabled>Delete</button>');
    pointer(blocked);
    expect(soundPackage.press).not.toHaveBeenCalled();

    const optedOut = append('<button type="button" data-sound="off">Preview</button>');
    pointer(optedOut);
    expect(soundPackage.press).not.toHaveBeenCalled();

    configureSound({ enabled: false });
    const button = append('<button type="button">Save</button>');
    pointer(button);
    expect(soundPackage.press).not.toHaveBeenCalled();

    configureSound({ enabled: true });
    advance();
    pointer(button);
    expect(soundPackage.press).toHaveBeenCalledTimes(1);
  });

  it("does not stack rapid clicks", () => {
    const button = append('<button type="button">Save</button>');

    pointer(button);
    expect(soundPackage.press).toHaveBeenCalledTimes(1);

    advance(20);
    pointer(button);
    expect(soundPackage.press).toHaveBeenCalledTimes(1);

    advance(200);
    pointer(button);
    expect(soundPackage.press).toHaveBeenCalledTimes(2);
  });

  it("ticks softly when the pointer enters a sidebar control", () => {
    const sidebar = append('<div class="cvo-sidebar"><a href="#">Monitoring</a></div>');
    const link = sidebar.querySelector("a");

    // Audio is already unlocked by the earlier tests in this file.
    pointer(link);
    soundPackage.press.mockClear();
    advance();

    fireEvent.pointerOver(link, { pointerType: "mouse", relatedTarget: sidebar });
    expect(lastPress()[0]).toBe("hi75-soft");
    expect(lastPress()[1]).toMatchObject({ playbackRate: 1.14 });

    // The account menu's three settings links tick.
    soundPackage.press.mockClear();
    advance();
    const panel = append(
      '<div id="account-menu-panel"><nav aria-label="Account settings">' +
        '<a href="#security">Password &amp; security</a></nav>' +
        '<button type="button">Log out</button></div>',
    );
    fireEvent.pointerOver(panel.querySelector("a"), { pointerType: "mouse" });
    expect(lastPress()[0]).toBe("hi75-soft");

    // The rest of that menu stays quiet.
    soundPackage.press.mockClear();
    advance();
    fireEvent.pointerOver(panel.querySelector("button"), { pointerType: "mouse" });
    expect(soundPackage.press).not.toHaveBeenCalled();

    // A name in the records tables ticks (Monitoring Records, Beneficiaries).
    soundPackage.press.mockClear();
    advance();
    const table = append(
      '<table><tbody><tr><td><span data-sound-hover="farmer-name">Maria Santos</span></td></tr></tbody></table>',
    );
    fireEvent.pointerOver(table.querySelector("span"), { pointerType: "mouse" });
    expect(lastPress()[0]).toBe("hi75-soft");

    // Outside those panels there is no hover cue.
    soundPackage.press.mockClear();
    advance();
    const pageButton = append('<button type="button">Save</button>');
    fireEvent.pointerOver(pageButton, { pointerType: "mouse" });
    expect(soundPackage.press).not.toHaveBeenCalled();
  });

  it("gives a search bar a cue but stays silent while typing", () => {
    const field = append('<input type="search" aria-label="Search records" />');

    pointer(field);
    expect(lastPress()[0]).toBe("hi75-medium");
    expect(lastPress()[1]).toMatchObject({ playbackRate: 1.1 });

    advance();
    soundPackage.press.mockClear();

    // Typing must not tick: no per-keystroke feedback.
    fireEvent.change(field, { target: { value: "maria" } });
    fireEvent.keyDown(field, { key: "a" });
    fireEvent.keyDown(field, { key: "Backspace" });
    expect(soundPackage.press).not.toHaveBeenCalled();
  });

  it("persists the sound switch and volume", () => {
    render(
      <SoundProvider>
        <SoundPreferences />
      </SoundProvider>,
    );

    const toggle = screen.getByRole("switch", { name: "Sound effects" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(localStorage.getItem(SOUND_ENABLED_KEY)).toBe("false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.change(screen.getByLabelText("Volume"), { target: { value: "65" } });
    expect(screen.getByText("65%")).toBeInTheDocument();
    expect(localStorage.getItem(SOUND_VOLUME_KEY)).toBe("0.65");
  });

  it("restores a saved preference", () => {
    localStorage.setItem(SOUND_ENABLED_KEY, "false");
    localStorage.setItem(SOUND_VOLUME_KEY, "0.7");

    render(
      <SoundProvider>
        <SoundPreferences />
      </SoundProvider>,
    );

    expect(screen.getByRole("switch", { name: "Sound effects" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByLabelText("Volume")).toHaveValue("70");
  });
});
