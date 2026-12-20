import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { action } from "../src/lib/api";
import {
  mergeProgress,
  type ProgressRecord,
  useProgressSync,
} from "../src/lib/progressSync";

vi.mock("../src/lib/api", () => ({
  action: vi.fn(async () => ({ enabled: true, ok: true, records: [] })),
}));

function record(overrides: Partial<ProgressRecord> = {}): ProgressRecord {
  return {
    courseId: "course-1",
    episodeId: "episode-1",
    positionSeconds: 10,
    completed: false,
    updatedAt: "2026-11-10T00:00:00.000Z",
    ...overrides,
  };
}

it("keeps the newer position and a completed flag from either side", () => {
  const newer = mergeProgress(
    record({
      positionSeconds: 10,
      completed: true,
      updatedAt: "2026-11-10T00:00:00.000Z",
    }),
    record({
      positionSeconds: 15,
      completed: false,
      updatedAt: "2026-11-10T00:05:00.000Z",
    }),
  );
  expect(newer?.positionSeconds).toBe(15);
  expect(newer?.completed).toBe(true);

  const older = mergeProgress(
    record({ positionSeconds: 40, updatedAt: "2026-11-10T00:02:00.000Z" }),
    record({ positionSeconds: 5, updatedAt: "2026-11-10T00:01:00.000Z" }),
  );
  expect(older?.positionSeconds).toBe(40);

  const tie = mergeProgress(
    record({ positionSeconds: 10 }),
    record({ positionSeconds: 12 }),
  );
  expect(tie?.positionSeconds).toBe(12);

  const finished = mergeProgress(
    record(),
    record({
      positionSeconds: 80,
      completed: true,
      updatedAt: "2026-11-10T00:05:00.000Z",
    }),
  );
  expect(finished?.completed).toBe(true);
  expect(finished?.positionSeconds).toBe(80);
});

it("pushes the latest position during continuous playback and flushes on pause", async () => {
  vi.useFakeTimers();
  localStorage.clear();
  const { result, unmount } = renderHook(() =>
    useProgressSync({
      courseId: "course-1",
      episodeId: "episode-1",
      position: { current: 0 },
      element: { current: null },
      mediaReady: { current: true },
      duration: 300,
      legacyKey: "old",
      onRemote: () => {},
    }),
  );
  try {
    await vi.advanceTimersByTimeAsync(0); // Initial pull has settled.
    vi.mocked(action).mockClear();
    for (const seconds of [5, 10, 15, 20]) {
      result.current.current(seconds);
      await vi.advanceTimersByTimeAsync(5000);
    }
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "progressPush", positionSeconds: 20 }),
    );
    result.current.current(25);
    result.current.current(27, { flush: true });
    expect(action).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "progressPush", positionSeconds: 27 }),
    );
    await vi.advanceTimersByTimeAsync(20000);
    expect(action).toHaveBeenCalledTimes(2);
  } finally {
    unmount();
    vi.useRealTimers();
    localStorage.clear();
  }
});
