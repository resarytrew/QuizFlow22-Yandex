import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { updateHUD } from "../hud";
import { resetState, updateScore } from "../state";

describe("hud", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  beforeEach(() => {
    resetState();
    document.body.innerHTML = "";
  });

  it("does nothing when hud-score element is missing", () => {
    expect(() => updateHUD()).not.toThrow();
  });

  it("updates score display", () => {
    document.body.innerHTML = '<span id="hud-score">0</span>';
    updateScore("set", 42);

    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    updateHUD();
    expect(raf).toHaveBeenCalledOnce();
    expect(document.querySelector("#hud-score")?.classList.contains("hud-pulse")).toBe(true);
  });

  it("animates from current displayed value", async () => {
    document.body.innerHTML = '<span id="hud-score">10</span>';
    updateScore("set", 50);

    // Mock requestAnimationFrame to execute synchronously
    vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(performance.now() + 1000); // Jump to end
        return 0;
      });

    updateHUD();

    const el = document.getElementById("hud-score")!;
    expect(parseInt(el.textContent!, 10)).toBe(50);

  });

  it("does not animate when value unchanged", () => {
    document.body.innerHTML = '<span id="hud-score">42</span>';
    updateScore("set", 42);

    const rafSpy = vi.spyOn(window, "requestAnimationFrame");
    updateHUD();

    expect(rafSpy).not.toHaveBeenCalled();
  });
});
