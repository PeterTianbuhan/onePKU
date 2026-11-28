import { beforeEach, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({ action: vi.fn(() => Promise.resolve()) }));

import { syncStorageKey, writeSyncRecord } from "../src/lib/progressSync";
import { isWatched, setWatched } from "../src/lib/watched";

beforeEach(() => localStorage.clear());

it("an untick survives a completed flag synced from the phone", () => {
  writeSyncRecord(syncStorageKey("c", "e"), {
    courseId: "c",
    episodeId: "e",
    positionSeconds: 30,
    completed: true,
    updatedAt: "2026-11-10T00:00:00.000Z",
  });
  expect(isWatched("c", "e")).toBe(true);
  setWatched("c", "e", false, true);
  expect(isWatched("c", "e")).toBe(false);
});

it("ticking keeps the resume position for the phone", () => {
  writeSyncRecord(syncStorageKey("c", "e"), {
    courseId: "c",
    episodeId: "e",
    positionSeconds: 1234,
    completed: false,
    updatedAt: "2026-11-10T00:00:00.000Z",
  });
  setWatched("c", "e", true, true);
  const stored = JSON.parse(localStorage.getItem(syncStorageKey("c", "e"))!);
  expect(stored).toMatchObject({ completed: true, positionSeconds: 1234 });
});
