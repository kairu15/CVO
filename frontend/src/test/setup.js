import { webcrypto } from "node:crypto";
import { TextEncoder, TextDecoder } from "node:util";

import "@testing-library/jest-dom/vitest";

// jsdom ships no WebCrypto; the offline queue encrypts exports at rest.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}
if (!globalThis.TextEncoder) globalThis.TextEncoder = TextEncoder;
if (!globalThis.TextDecoder) globalThis.TextDecoder = TextDecoder;

// Initialise i18next so components using useTranslation resolve English
// strings in tests, exactly as the app does on a fresh visit.
import "../i18n";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// RTL's act() needs this global flag — without it React warns the
// environment is "not configured to support act(...)".
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Fresh DOM between tests.
afterEach(() => {
  cleanup();
});

// jsdom lacks matchMedia — the useMediaQuery hook needs it.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });
}

// jsdom lacks the WebGL context MapLibre needs; map components are mocked
// (or not rendered) in the tests, so no further setup is required here.
window.scrollTo = vi.fn();
