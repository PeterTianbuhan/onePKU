import { useState } from "react";
import { MapPin } from "lucide-react";
import {
  useResource,
  money,
  expiry,
  transactionAmount,
  openOfficial,
} from "../lib/api";
import { Button, Empty, Resource, Pager, type Login } from "../components/ui";
type Card = {
  name: string;
  balance: number;
  lost: boolean;
  frozen: boolean;
  expires: string;
};
type Transactions = {
  records: {
    resume: string;
    tranamt: number;
    cardBalance: number;
    effectdateStr: string;
    turnoverType: string;
    icon: string | null;
  }[];
  pages: number;
  total: number;
};
type Room = { room: string; capacity: string; occupied: boolean[] };

/** 校园卡只回答两件事：还剩多少，最近花在哪。余额就是这一页的标题。 */
export function CardPage({ login }: { login: Login }) {
  const [page, setPage] = useState(1);
  const card = useResource<Card[]>({ kind: "card" });
  const transactions = useResource<Transactions>({
    kind: "transactions",
    page,
  });
  const cards = card.data?.data ?? [];
  // 一个刷新键同时刷余额和明细，两者本来就是同一次查看。
  const both = {
    ...transactions,
    isFetching: transactions.isFetching || card.isFetching,
    refetch: () => (void card.refetch(), transactions.refetch()),
  };
  return (
    <Resource
      title="校园卡"
      heading={
        <div className="card-balance">
          {cards.length
            ? cards.map((c, i) => (
                <span
                  key={i}
                  title={
                    c.expires ? `有效期至 ${expiry(c.expires)}` : undefined
                  }
                >
                  <strong>¥{money(c.balance)}</strong>
                  {(c.lost || c.frozen) && (
                    <span className="overdue">
                      {c.lost ? "已挂失" : "已冻结"}
                    </span>
                  )}
                </span>
              ))
            : card.data && <span className="subtle">暂无校园卡</span>}
        </div>
      }
      extra={
        <Button onClick={() => void openOfficial("campuscard")}>
          充值与支付
        </Button>
      }
      className="resource-plain transaction-list"
      q={both}
      login={login}
      service="campuscard"
    >
      {(data) =>
        data.records.length ? (
          <>
            <table>
              <tbody>
                {data.records.map((r, i) => (
                  <tr key={i}>
                    <td>
                      {r.resume?.replace(/-电子账户消费$/, "") ||
                        r.turnoverType ||
                        "校园卡交易"}
                    </td>
                    <td className="subtle">
                      <time title={r.effectdateStr}>
                        {r.effectdateStr.slice(5, 16)}
                      </time>
                    </td>
                    <td
                      className={`numeric ${["recharge", "subsidy", "refund"].includes(r.icon ?? "") ? "success" : ""}`}
                      title={`交易后余额 ¥${money(r.cardBalance)}`}
                    >
                      {transactionAmount(r.tranamt, r.icon)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(data.pages > 1 || page > 1) && (
              <Pager
                page={page}
                onChange={setPage}
                hasNext={page < data.pages}
                busy={transactions.isFetching}
              />
            )}
          </>
        ) : (
          <Empty>暂无收支明细</Empty>
        )
      }
    </Resource>
  );
}

// 北大作息：第 n 节的开始时刻（分钟）。只用来标出「现在」那一列。
const periodStarts = [
  480, 540, 610, 670, 780, 840, 910, 970, 1030, 1120, 1180, 1240,
];
function currentPeriod() {
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .split(":")
    .map(Number);
  const now = h * 60 + m;
  return periodStarts.findIndex((start) => now < start + 50);
}
const buildings = [
  "一教",
  "二教",
  "三教",
  "四教",
  "理教",
  "文史",
  "哲学",
  "地学",
  "国关",
  "政管",
];

/** 空闲教室只回答一件事：这栋楼哪间什么时候空着。 */
export function Rooms({ login }: { login: Login }) {
  const [building, setBuilding] = useState("一教");
  const [day, setDay] = useState("today");
  const q = useResource<Room[]>({ kind: "rooms", building, day });
  const now = day === "today" ? currentPeriod() : -1;
  return (
    <Resource
      title={`${building}空闲教室`}
      className="resource-plain"
      heading={
        <div className="room-pickers">
          <select
            aria-label="教学楼"
            value={building}
            onChange={(e) => setBuilding(e.target.value)}
          >
            {buildings.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <select
            aria-label="日期"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          >
            <option value="today">今天</option>
            <option value="tomorrow">明天</option>
            <option value="day-after">后天</option>
          </select>
        </div>
      }
      q={q}
      login={login}
    >
      {(data) =>
        data.length ? (
          <div className="table-scroll">
            <table className="room-table">
              <thead>
                <tr>
                  <th />
                  {Array.from({ length: 12 }, (_, i) => (
                    <th key={i} className={i === now ? "now" : ""}>
                      {i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.room}>
                    <th title={r.capacity ? `${r.capacity} 座` : undefined}>
                      {r.room}
                    </th>
                    {r.occupied.map((o, i) => (
                      <td
                        key={i}
                        className={`${o ? "" : "free"} ${i === now ? "now" : ""}`}
                        title={`第 ${i + 1} 节${o ? "占用" : "空闲"}`}
                        aria-label={`第 ${i + 1} 节${o ? "占用" : "空闲"}`}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<MapPin />}>暂无教室信息</Empty>
        )
      }
    </Resource>
  );
}
