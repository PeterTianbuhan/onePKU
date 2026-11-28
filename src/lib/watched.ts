import { action } from "./api";
import {
  mergeProgress,
  readSyncRecord,
  syncStorageKey,
  writeSyncRecord,
  type ProgressRecord,
} from "./progressSync";

// 回放列表上的「看过」勾。先看手动勾选，没勾过就看播放进度里的「看完」。
// 进度同步的「看完」一旦为真就不会变回假（手机端同一口径），所以取消勾选只记在本机，
// 盖在同步记录上面；勾上时顺带把「看完」写进同步记录，手机上也能看到。
const MARKS_KEY = "onepku.replay.watched.v1";

function readMarks(): Record<string, boolean> {
  try {
    const parsed = JSON.parse(localStorage.getItem(MARKS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function isWatched(course: string, episode: string) {
  const mark = readMarks()[`${course}.${episode}`];
  if (typeof mark === "boolean") return mark;
  return readSyncRecord(syncStorageKey(course, episode))?.completed ?? false;
}

/** sync 只在课次有好学课程标识时为真：只有那种身份手机端认得。 */
export function setWatched(
  course: string,
  episode: string,
  value: boolean,
  sync: boolean,
) {
  try {
    localStorage.setItem(
      MARKS_KEY,
      JSON.stringify({ ...readMarks(), [`${course}.${episode}`]: value }),
    );
  } catch {
    /* 记不住就算了，不影响播放。 */
  }
  if (!value || !sync) return;
  const key = syncStorageKey(course, episode);
  const previous = readSyncRecord(key);
  // 位置沿用原来的，免得把手机上的续播点冲回开头。
  const record: ProgressRecord = {
    courseId: course,
    episodeId: episode,
    positionSeconds: previous?.positionSeconds ?? 0,
    completed: true,
    updatedAt: new Date().toISOString(),
  };
  writeSyncRecord(key, mergeProgress(previous, record) ?? record);
  void action({ kind: "progressPush", ...record }).catch(() => {});
}

/** 打开回放列表时拉一次同步记录，手机上看完的课在这里也打上勾。 */
export async function pullWatched() {
  try {
    const data = await action<{ ok?: boolean; records?: ProgressRecord[] }>({
      kind: "progressPull",
    });
    if (!data?.ok || !Array.isArray(data.records)) return false;
    for (const remote of data.records) {
      const key = syncStorageKey(remote.courseId, remote.episodeId);
      const merged = mergeProgress(readSyncRecord(key), remote);
      if (merged) writeSyncRecord(key, merged);
    }
    return data.records.length > 0;
  } catch {
    return false;
  }
}
