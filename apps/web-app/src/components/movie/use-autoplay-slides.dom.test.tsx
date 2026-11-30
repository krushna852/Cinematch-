// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOPLAY_INTERVAL_MS, useAutoplaySlides } from "./use-autoplay-slides";

function mockMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"), media: q,
    addEventListener: () => {}, removeEventListener: () => {},
  }));
}
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("useAutoplaySlides (fake clock)", () => {
  beforeEach(() => { vi.useFakeTimers(); mockMotion(false); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("advances exactly once per 6.5 s and wraps around", () => {
    const { result } = renderHook(() => useAutoplaySlides(3));
    expect(AUTOPLAY_INTERVAL_MS).toBe(6500);
    tick(6499); expect(result.current.index).toBe(0);
    tick(1); expect(result.current.index).toBe(1);
    tick(6500); expect(result.current.index).toBe(2);
    tick(6500); expect(result.current.index).toBe(0);
    expect(result.current.manual).toBe(false); // automatic changes are never announced
  });
  it("never starts a timer for a single slide", () => {
    const { result } = renderHook(() => useAutoplaySlides(1));
    expect(vi.getTimerCount()).toBe(0);
    tick(30000); expect(result.current.index).toBe(0);
  });
  it("manual navigation restarts the countdown and marks the change as announceable", () => {
    const { result } = renderHook(() => useAutoplaySlides(4));
    tick(6000);
    act(() => result.current.next());
    expect(result.current.index).toBe(1);
    expect(result.current.manual).toBe(true);
    tick(6000); expect(result.current.index).toBe(1); // a stale timer would have fired here
    tick(500); expect(result.current.index).toBe(2);
    expect(result.current.manual).toBe(false);
    act(() => result.current.previous());
    expect(result.current.index).toBe(1);
  });
  it("pauses on hover and focus, then resumes", () => {
    const { result } = renderHook(() => useAutoplaySlides(3));
    act(() => result.current.interaction.onMouseEnter());
    tick(20000); expect(result.current.index).toBe(0);
    act(() => result.current.interaction.onMouseLeave());
    tick(6500); expect(result.current.index).toBe(1);
    act(() => result.current.interaction.onFocusCapture());
    tick(20000); expect(result.current.index).toBe(1);
  });
  it("toggle pauses and resumes; leaves no duplicate timers", () => {
    const { result } = renderHook(() => useAutoplaySlides(3));
    expect(vi.getTimerCount()).toBe(1);
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    tick(20000); expect(result.current.index).toBe(0);
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
  });
  it("does not advance while the tab is hidden", () => {
    const { result } = renderHook(() => useAutoplaySlides(3));
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    tick(13000); expect(result.current.index).toBe(0);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    tick(6500); expect(result.current.index).toBe(1);
  });
  it("clears its timer on unmount", () => {
    const { unmount } = renderHook(() => useAutoplaySlides(3));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("reduced motion: starts paused, Play is an explicit opt-in, manual navigation works", () => {
    mockMotion(true);
    const { result } = renderHook(() => useAutoplaySlides(3));
    expect(result.current.playing).toBe(false);
    tick(20000); expect(result.current.index).toBe(0);
    act(() => result.current.next());
    expect(result.current.index).toBe(1);
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    tick(6500); expect(result.current.index).toBe(2);
  });
});
