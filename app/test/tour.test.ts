import { afterEach, describe, expect, test } from "bun:test";
import { TOURS, markTourDone, nextVisible, tourDone, tourForPath, type TourStep } from "../src/lib/tour";

describe("tour", () => {
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  test("routes map to tours", () => {
    expect(tourForPath("/markets")).toBe("app");
    expect(tourForPath("/markets/A7TXK5nn5hZ7qhC4e11hXMeogCHCey49VR6FTsFbcwqZ")).toBe("market");
    expect(tourForPath("/create")).toBe("create");
    expect(tourForPath("/portfolio")).toBeNull();
    expect(tourForPath("/markets/x/y")).toBeNull();
  });

  test("completion is remembered per tour", () => {
    const m = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(tourDone("app")).toBe(false);
    markTourDone("app");
    expect(tourDone("app")).toBe(true);
    expect(tourDone("market")).toBe(false);
  });

  test("storage failures don't throw", () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(tourDone("create")).toBe(false);
    expect(() => markTourDone("create")).not.toThrow();
  });

  test("missing targets are skipped in both directions", () => {
    const steps: TourStep[] = ["a", "b", "c", "d"].map((t) => ({ targets: [t], title: t, body: t }));
    const on = (s: TourStep) => s.targets[0] !== "b" && s.targets[0] !== "c";
    expect(nextVisible(steps, -1, 1, on)).toBe(0);
    expect(nextVisible(steps, 0, 1, on)).toBe(3);
    expect(nextVisible(steps, 3, -1, on)).toBe(0);
    expect(nextVisible(steps, 3, 1, on)).toBe(-1);
  });

  test("every step names a target, and targets are unique within a tour", () => {
    for (const steps of Object.values(TOURS)) {
      const first = steps.map((s) => s.targets[0]);
      expect(steps.every((s) => s.targets.length > 0 && s.title && s.body)).toBe(true);
      expect(new Set(first).size).toBe(first.length);
    }
  });
});
