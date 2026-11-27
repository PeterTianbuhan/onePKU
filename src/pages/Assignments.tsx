import { Fragment, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import {
  useResource,
  openOfficial,
  fmtTime,
  type Assignment,
} from "../lib/api";
import { Button, Empty, Resource, type Login } from "../components/ui";
import { AssignmentDetails } from "../components/AssignmentDetails";
import { usePageParams } from "../lib/navigation";

export function assignmentStatus(a: Assignment, now = Date.now()) {
  if (a.detail_error) return "unknown";
  if (a.last_attempt) return "submitted";
  if (a.deadline && Date.parse(a.deadline) < now) return "overdue";
  return "pending";
}
// 分类与安卓端同一套判据：没有截止时间就不算已截止，一律按待交处理；
// 「状态待核对」（详情读不到）的作业也按同样的判据归类，只在行上标出来。
// 不用切换：待交排最前，已截止其次，已提交跟在最后。
function bucket(a: Assignment, now = Date.now()) {
  if (a.last_attempt) return 2;
  const deadline = a.deadline ? Date.parse(a.deadline) : Infinity;
  return deadline < now ? 1 : 0;
}
const bucketNames = ["待交", "已截止", "已提交"];
export function AssignmentWorkspace({
  login,
  course,
  selected,
  onSelect,
  extra,
}: {
  login: Login;
  course?: string;
  selected?: string;
  onSelect?: (id?: string) => void;
  extra?: ReactNode;
}) {
  const q = useResource<Assignment[]>(
    course ? { kind: "courseAssignments", course } : { kind: "assignments" },
  );
  const [localSelected, setLocalSelected] = useState<string>();
  const activeId = onSelect ? selected : localSelected;
  const select = onSelect ?? setLocalSelected;
  const data = q.data?.data ?? [];
  const rows = data
    .map((a) => ({ a, b: bucket(a) }))
    .sort((x, y) => {
      const soonest = (a: Assignment) =>
        a.deadline ? Date.parse(a.deadline) : Infinity;
      const latest = (a: Assignment) =>
        a.deadline ? Date.parse(a.deadline) : 0;
      // 待交按截止时间由近到远；已截止、已提交反过来，最近的排前面。
      const byDeadline =
        x.b === 0
          ? soonest(x.a) - soonest(y.a)
          : latest(y.a) - latest(x.a) || soonest(x.a) - soonest(y.a);
      return (
        x.b - y.b || byDeadline || x.a.title.localeCompare(y.a.title, "zh-CN")
      );
    });
  if (activeId)
    return (
      <section className="assignment-full">
        <Button
          variant="quiet"
          className="back-link"
          onClick={() => select(undefined)}
        >
          <ArrowLeft size={17} />
          作业列表
        </Button>
        <Resource
          title="作业详情"
          q={q}
          service="course"
          login={login}
          className="resource-page"
        >
          {(assignments) => {
            const active = assignments.find((a) => a.hash_id === activeId);
            return active ? (
              <AssignmentDetails
                key={active.hash_id}
                assignment={active}
                login={login}
              />
            ) : (
              <Empty>当前列表未找到这项作业，请返回列表刷新。</Empty>
            );
          }}
        </Resource>
      </section>
    );
  return (
    <>
      <Resource
        title="作业列表"
        q={q}
        service="course"
        login={login}
        className="resource-plain"
        heading={<span />}
        extra={extra}
      >
        {() =>
          rows.length ? (
            <div className="assignment-index">
              {rows.map(({ a, b }, i) => {
                const state = assignmentStatus(a);
                return (
                  <Fragment key={a.hash_id}>
                    {(i === 0 || rows[i - 1].b !== b) && (
                      <h3 className="assignment-bucket">
                        {bucketNames[b]}
                        <span className="subtle">
                          {rows.filter((r) => r.b === b).length}
                        </span>
                      </h3>
                    )}
                    <button
                      className={`assignment-choice ${b === 2 ? "done" : ""}`}
                      onClick={() => select(a.hash_id)}
                    >
                      <strong>{a.title}</strong>
                      <small>
                        {a.course_name}
                        {a.score ? ` · 分数 ${a.score}` : ""}
                      </small>
                      <span
                        className={state === "overdue" ? "overdue" : "subtle"}
                      >
                        {state === "unknown"
                          ? "状态待核对"
                          : a.deadline
                            ? fmtTime(a.deadline)
                            : null}
                      </span>
                    </button>
                  </Fragment>
                );
              })}
            </div>
          ) : (
            <Empty>本次查询未列出作业</Empty>
          )
        }
      </Resource>
    </>
  );
}
export default function Assignments({ login }: { login: Login }) {
  const [params, navigate] = usePageParams("作业");
  const selected = params.get("assignment") ?? undefined;
  return (
    <>
      <AssignmentWorkspace
        extra={
          <Button onClick={() => void openOfficial("course")}>
            打开教学网
          </Button>
        }
        login={login}
        selected={selected}
        onSelect={(id) => navigate({ assignment: id ?? null })}
      />
    </>
  );
}
