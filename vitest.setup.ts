import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom has no media stack, so HTMLMediaElement.play()/pause()/load() throw
// "Not implemented" and pollute the test output. The player only needs the
// methods to exist so its effects can call them.
if (typeof HTMLMediaElement !== "undefined") {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};
}

afterEach(() => {
  cleanup();
});
