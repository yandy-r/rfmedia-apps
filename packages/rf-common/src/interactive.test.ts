import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setJsonMode } from "./logger.js";
import {
  isInteractiveEnvironment,
  requireInteractiveMode,
  restoreStdinAfterInk,
} from "./interactive.js";

function setTTY(value: boolean | undefined): void {
  Object.defineProperty(process.stdin, "isTTY", { value, writable: true, configurable: true });
}

describe("interactive", () => {
  let originalIsTTY: boolean | undefined;
  let originalSetRawMode: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalIsTTY = process.stdin.isTTY;
    originalSetRawMode = Object.getOwnPropertyDescriptor(process.stdin, "setRawMode");
    setJsonMode(false);
  });

  afterEach(() => {
    setTTY(originalIsTTY);
    if (originalSetRawMode) {
      Object.defineProperty(process.stdin, "setRawMode", originalSetRawMode);
    } else {
      Reflect.deleteProperty(process.stdin, "setRawMode");
    }
    setJsonMode(false);
    vi.restoreAllMocks();
  });

  describe("isInteractiveEnvironment", () => {
    it("is true on a TTY without JSON mode", () => {
      setTTY(true);
      expect(isInteractiveEnvironment()).toBe(true);
    });

    it("is false when stdin is not a TTY", () => {
      setTTY(false);
      expect(isInteractiveEnvironment()).toBe(false);
      setTTY(undefined);
      expect(isInteractiveEnvironment()).toBe(false);
    });

    it("is false in JSON mode", () => {
      setTTY(true);
      setJsonMode(true);
      expect(isInteractiveEnvironment()).toBe(false);
    });
  });

  describe("requireInteractiveMode", () => {
    it("passes on a TTY without JSON mode", () => {
      setTTY(true);
      expect(() => requireInteractiveMode()).not.toThrow();
    });

    it("throws a TTY error when stdin is not a TTY", () => {
      setTTY(undefined);
      expect(() => requireInteractiveMode()).toThrow(/requires a TTY terminal/);
    });

    it("throws a JSON error in JSON mode", () => {
      setTTY(true);
      setJsonMode(true);
      expect(() => requireInteractiveMode()).toThrow(/cannot be used with --json/);
    });
  });

  describe("restoreStdinAfterInk", () => {
    it("does nothing when stdin is not a TTY", async () => {
      setTTY(false);
      const resume = vi.spyOn(process.stdin, "resume");
      await restoreStdinAfterInk(0);
      expect(resume).not.toHaveBeenCalled();
    });

    it("exits raw mode, drains buffered input, then pauses stdin", async () => {
      setTTY(true);
      const setRawMode = vi.fn();
      Object.defineProperty(process.stdin, "setRawMode", {
        value: setRawMode,
        writable: true,
        configurable: true,
      });
      const resume = vi.spyOn(process.stdin, "resume").mockReturnValue(process.stdin);
      const pause = vi.spyOn(process.stdin, "pause").mockReturnValue(process.stdin);
      const listenersBefore = process.stdin.listenerCount("data");

      await restoreStdinAfterInk(0);

      expect(setRawMode).toHaveBeenCalledWith(false);
      expect(resume).toHaveBeenCalled();
      expect(pause).toHaveBeenCalled();
      expect(process.stdin.listenerCount("data")).toBe(listenersBefore);
    });

    it("swallows stdin errors", async () => {
      setTTY(true);
      Object.defineProperty(process.stdin, "setRawMode", {
        value: () => {
          throw new Error("bad terminal");
        },
        writable: true,
        configurable: true,
      });
      await expect(restoreStdinAfterInk(0)).resolves.toBeUndefined();
    });
  });
});
