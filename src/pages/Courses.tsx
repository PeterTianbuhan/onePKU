import ReplayPlayer, { type Replay } from "../components/ReplayPlayer";
import { useEffect, useState } from "react";
import { AssignmentWorkspace } from "./Assignments";
import CourseNotices from "../components/CourseNotices";
import LearningGrades from "../components/LearningGrades";
import LocalMaterials from "../components/LocalMaterials";
import CourseReviews from "../components/CourseReviews";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Circle,
  CircleCheck,
} from "lucide-react";
import {
  action,
  connectHaoxue,
  openOfficial,
  useResource,
  type Course,
} from "../lib/api";
import {
  Button,
  Empty,
  Resource,
  AttachmentRow,
  type Login,
} from "../components/ui";
import { usePageParams } from "../lib/navigation";
import { isWatched, pullWatched, setWatched } from "../lib/watched";
export default function Courses({ login }: { login: Login }) {
  const courses = useResource<Course[]>({ kind: "allCourses" });
  const [params, navigate] = usePageParams("课程");
  const selected = params.get("course");
  if (selected) {
    return (
      <Resource
        title="课程"
        q={courses}
        login={login}
        service="course"
        className="resource-page"
      >
        {(data) => {
          const course = data.find((c) => c.id === selected);
          return course ? (
            <CourseDetail
              key={course.id}
              course={course}
              onClose={() => navigate({ course: null })}
              login={login}
            />
          ) : (
            <>
              <Button
                variant="quiet"
                onClick={() => navigate({ course: null })}
              >
                <ArrowLeft size={17} />
                返回课程
              </Button>
              <Empty>当前账号未找到这门课程，请返回列表刷新。</Empty>
            </>
          );
        }}
      </Resource>
    );
  }
  return (
    <>
      <Resource
        title="我的课程"
        q={courses}
        login={login}
        service="course"
        className="resource-plain"
        heading={<span />}
        extra={
          <Button onClick={() => void openOfficial("course")}>
            打开教学网
          </Button>
        }
      >
        {(data) => {
          const grouped = new Map<string, Course[]>();
          for (const course of data) {
            const term = course.semester?.trim() || "未标注学期";
            const group = grouped.get(term) ?? [];
            group.push(course);
            grouped.set(term, group);
          }
          const terms = [...grouped.entries()].sort(([a], [b]) => {
            if (a === "未标注学期") return 1;
            if (b === "未标注学期") return -1;
            return b.localeCompare(a, "zh-CN", { numeric: true });
          });
          return terms.length ? (
            <div className="course-semesters">
              {terms.map(([term, rows], termIndex) => (
                <section
                  className="course-semester"
                  key={term}
                  aria-label={term}
                >
                  <details className="semester-group" open={termIndex === 0}>
                    <summary className="course-semester-heading">
                      <h3>
                        {term}
                        {rows.some((c) => c.current) && (
                          <span className="badge">本学期</span>
                        )}
                      </h3>
                      <span>{rows.length} 门课程</span>
                    </summary>
                    <div className="course-grid">
                      {rows.map((c) => (
                        <button
                          className="course-tile"
                          key={c.id}
                          onClick={() => navigate({ course: c.id })}
                        >
                          <h4>{c.name}</h4>
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </details>
                </section>
              ))}
            </div>
          ) : (
            <Empty icon={<BookOpen />}>暂无课程</Empty>
          );
        }}
      </Resource>
    </>
  );
}
function CourseDetail({
  course,
  onClose,
  login,
}: {
  course: Course;
  onClose: () => void;
  login: Login;
}) {
  const [params, navigate] = usePageParams("课程");
  // 与安卓端一致：默认落在课程通知；只有深链带着回放参数时才直接进回放。
  const tab = params.get("tab") ?? (params.get("video") ? "videos" : "notices");
  const setTab = (value: string) => navigate({ tab: value, video: null });

  return (
    <section className="course-detail">
      <header className="page-heading course-page-heading">
        <div>
          <Button variant="quiet" className="back-link" onClick={onClose}>
            <ArrowLeft size={17} />
            课程
          </Button>
          <h1>{course.name}</h1>
        </div>
        <div className="heading-actions">
          <CourseReviews course={course.name} />
          <Button variant="quiet" onClick={() => void openOfficial("course")}>
            打开教学网
          </Button>
        </div>
      </header>
      <div className="tabs">
        <button
          className={tab === "notices" ? "active" : ""}
          onClick={() => setTab("notices")}
        >
          课程通知
        </button>
        <button
          className={tab === "assignments" ? "active" : ""}
          onClick={() => setTab("assignments")}
        >
          作业
        </button>
        <button
          className={tab === "materials" ? "active" : ""}
          onClick={() => setTab("materials")}
        >
          课程资料
        </button>
        <button
          className={tab === "videos" ? "active" : ""}
          onClick={() => setTab("videos")}
        >
          课程回放
        </button>
        <button
          className={tab === "grades" ? "active" : ""}
          onClick={() => setTab("grades")}
        >
          教学网成绩
        </button>
      </div>
      {tab === "assignments" ? (
        <AssignmentWorkspace login={login} course={course.id} />
      ) : tab === "materials" ? (
        <LocalMaterials course={course.id} login={login} />
      ) : tab === "notices" ? (
        <CourseNotices course={course.id} login={login} />
      ) : tab === "grades" ? (
        <LearningGrades course={course.id} login={login} />
      ) : (
        <Videos course={course} login={login} />
      )}
    </section>
  );
}

type Candidate = {
  courseId: string;
  name: string;
  teacher: string;
  college: string;
  term: string;
};

function Videos({ course, login }: { course: Course; login: Login }) {
  const [params, navigate] = usePageParams("课程");
  const extraSource = params.get("source") !== "course";
  const q = useResource<Replay[]>(
    extraSource
      ? { kind: "videos", course: course.name }
      : { kind: "courseVideos", course: course.id },
  );
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [playing, setPlaying] = useState<{
    video: Replay;
    generation: string;
  }>();

  const videoId = params.get("video");
  const ambiguous = q.data?.error?.code === "haoxueAmbiguous";
  const candidates = useResource<Candidate[]>(
    { kind: "haoxueCandidates", name: course.name },
    ambiguous,
  );
  const [pickError, setPickError] = useState("");
  // 勾选存在本机，改完只需要让列表重画一次。
  const [, redraw] = useState(0);
  useEffect(() => {
    let live = true;
    void pullWatched().then(
      (changed) => live && changed && redraw((n) => n + 1),
    );
    return () => {
      live = false;
    };
  }, []);
  function pick(candidate: Candidate) {
    setPickError("");
    void action({
      kind: "setHaoxueCourse",
      name: course.name,
      id: candidate.courseId,
    })
      .then(() => void q.refetch())
      .catch(() => setPickError("选择未能保存，请重试"));
  }
  useEffect(() => {
    setPlaying((current) => {
      if (!videoId) return undefined;
      // A list refresh must not end an already-open playback session. Keep its
      // snapshot until navigation or an account change selects another session.
      const generation = q.data?.generation;
      if (
        current?.video.hash_id === videoId &&
        (!generation || current.generation === generation)
      )
        return current;
      const video = q.data?.data?.find((item) => item.hash_id === videoId);
      return video ? { video, generation: generation ?? "" } : undefined;
    });
  }, [videoId, q.data?.data, q.data?.generation]);
  function connect() {
    setConnectError("");
    setConnecting(true);
    void connectHaoxue()
      .catch((error: unknown) =>
        setConnectError(
          error instanceof Error ? error.message : "无法打开认证窗口",
        ),
      )
      .finally(() => {
        setConnecting(false);
        // 列表也可能停在「课堂实录登录已失效」上，连上就重新取一次。
        void q.refetch();
      });
  }
  if (ambiguous) {
    return (
      <section className="resource resource-plain" aria-label="同名课程选择">
        <div className="resource-head">
          <h2>课程回放</h2>
          <Button onClick={() => navigate({ source: "course", video: null })}>
            查看教学网回放
          </Button>
        </div>
        <p>
          好学上有几门同名的「{course.name}
          」，认一次你上的那一门就好，以后会直接用这一门：
        </p>
        <Resource
          title="同名候选"
          q={candidates}
          login={login}
          className="resource-plain"
        >
          {(rows) =>
            rows.length ? (
              <div className="video-list">
                {rows.map((c) => (
                  <button
                    key={c.courseId}
                    className="assignment-choice"
                    onClick={() => pick(c)}
                  >
                    <strong>{c.name}</strong>
                    <small>
                      {[c.teacher, c.college, c.term]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </button>
                ))}
              </div>
            ) : (
              <Empty>候选列表暂不可用，请刷新重试</Empty>
            )
          }
        </Resource>
        {pickError && (
          <p className="inline-error" role="alert">
            {pickError}
          </p>
        )}
      </section>
    );
  }
  return (
    <>
      {playing && (
        <ReplayPlayer
          key={`${playing.video.courseId ?? course.id}:${playing.video.hash_id}:${playing.generation}`}
          course={course.id}
          video={playing.video}
          generation={playing.generation}
          close={() => {
            setPlaying(undefined);
            navigate({ video: null });
          }}
        />
      )}
      {!playing && (
        <Resource
          title="课程回放"
          q={q}
          login={login}
          className="resource-plain"
          heading={
            <span className="subtle">
              {extraSource ? "课堂实录" : "教学网"} ·{" "}
              {q.data?.data?.length ?? 0} 节回放
            </span>
          }
          extra={
            <>
              <Button
                onClick={() =>
                  navigate({
                    source: extraSource ? "course" : null,
                    video: null,
                  })
                }
              >
                {extraSource ? "查看教学网回放" : "查看课堂实录回放"}
              </Button>
              {q.data?.error?.code === "haoxueAuth" ? (
                <Button
                  variant="primary"
                  disabled={connecting}
                  onClick={() => void connect()}
                >
                  连接课堂实录
                </Button>
              ) : undefined}
            </>
          }
        >
          {(videos) =>
            videos.length ? (
              <div className="video-list">
                {videos.map((v) => {
                  const lesson = v.courseId ?? course.id;
                  const watched = isWatched(lesson, v.hash_id);
                  return (
                    <div key={v.hash_id} className={watched ? "watched" : ""}>
                      <AttachmentRow
                        file={{ name: replayLabel(v) }}
                        icon={
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={watched}
                            aria-label={`${replayLabel(v)} 已看过`}
                            title={
                              watched ? "已看过，点一下取消" : "标为已看过"
                            }
                            className="watch-mark"
                            onClick={() => {
                              setWatched(
                                lesson,
                                v.hash_id,
                                !watched,
                                Boolean(v.courseId),
                              );
                              redraw((n) => n + 1);
                            }}
                          >
                            {watched ? (
                              <CircleCheck size={18} />
                            ) : (
                              <Circle size={18} />
                            )}
                          </button>
                        }
                        request={{
                          kind: "downloadVideo",
                          course: v.courseId ?? course.id,
                          video: v.hash_id,
                        }}
                        extra={
                          <Button
                            variant={watched ? "" : "primary"}
                            onClick={() => navigate({ video: v.hash_id })}
                          >
                            播放
                          </Button>
                        }
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty>
                {extraSource
                  ? "本次课堂实录查询未找到可播放回放。"
                  : "教学网暂未列出回放，可以查看课堂实录回放的额外目录。"}
              </Empty>
            )
          }
        </Resource>
      )}
      {connectError && (
        <p className="inline-error" role="alert">
          {connectError}
        </p>
      )}
    </>
  );
}

function replayLabel(video: Replay) {
  const match = video.title.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  if (match)
    return `${Number(match[2])}月${Number(match[3])}日${match[4] ? ` · ${match[4]}` : ""}`;
  const date = video.time.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return date
    ? `${Number(date[2])}月${Number(date[3])}日 · ${video.title}`
    : video.title;
}
