import { formatTimeShort } from "../utils/contractCalc";
import type { ContractDetail } from "../types";

export type ScheduleViewMode = "BOTH" | "OUTBOUND" | "INBOUND";

function DirectionTable({
  title,
  dir,
  list,
}: {
  title: string;
  dir: "OUTBOUND" | "INBOUND";
  list: ContractDetail["stops"];
}) {
  return (
    <div
      style={{
        border: "1px solid #D6D3CE",
        background: "#FFFFFF",
        borderRadius: 2,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "6px 10px",
          background: "#F7F6F2",
          borderBottom: "1px solid #D6D3CE",
          fontSize: 12,
          fontWeight: 700,
          color: "#18181B",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 1,
              background: dir === "OUTBOUND" ? "#C8102E" : "#18181B",
              display: "inline-block",
            }}
          />
          <span>{title}</span>
        </span>
        <span className="mono-num" style={{ fontSize: 11, color: "#52525B" }}>
          {list.length} จุดจอด
        </span>
      </div>

      {list.length === 0 ? (
        <div
          style={{
            padding: "14px 10px",
            textAlign: "center",
            fontSize: 12,
            color: "#71717A",
          }}
        >
          ไม่มีข้อมูลจุดจอด
        </div>
      ) : (
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            fontSize: 12.5,
          }}
        >
          <thead>
            <tr
              style={{
                borderBottom: "1px solid #E4E4E7",
                color: "#52525B",
                fontSize: 11,
                textAlign: "left",
              }}
            >
              <th style={{ padding: "5px 8px", width: 34, textAlign: "center" }}>
                #
              </th>
              <th style={{ padding: "5px 8px" }}>ที่ทำการไปรษณีย์</th>
              <th style={{ padding: "5px 8px", width: 64, textAlign: "center" }}>
                เข้า
              </th>
              <th style={{ padding: "5px 8px", width: 64, textAlign: "center" }}>
                ออก
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((s, idx) => {
              const arr = formatTimeShort(s.arrival_time);
              const dep = formatTimeShort(s.departure_time);
              return (
                <tr
                  key={s.id ?? `${dir}-${idx}`}
                  style={{
                    borderBottom:
                      idx === list.length - 1 ? "none" : "1px solid #F4F4F5",
                    background: idx % 2 === 0 ? "#FFFFFF" : "#FAF9F6",
                  }}
                >
                  <td
                    className="mono-num"
                    style={{
                      padding: "6px 8px",
                      textAlign: "center",
                      fontWeight: 700,
                      color:
                        idx === 0
                          ? "#C8102E"
                          : idx === list.length - 1
                          ? "#18181B"
                          : "#52525B",
                    }}
                  >
                    {s.stop_order}
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <span style={{ fontWeight: 600, color: "#18181B" }}>
                      {s.office_name}
                    </span>{" "}
                    <span
                      className="mono-num"
                      style={{ fontSize: 11, color: "#71717A" }}
                    >
                      {s.office_code}
                    </span>
                  </td>
                  <td
                    className="mono-num"
                    style={{
                      padding: "6px 8px",
                      textAlign: "center",
                      fontWeight: arr === "--:--" ? 400 : 600,
                      color: arr === "--:--" ? "#A1A1AA" : "#18181B",
                    }}
                  >
                    {arr}
                  </td>
                  <td
                    className="mono-num"
                    style={{
                      padding: "6px 8px",
                      textAlign: "center",
                      fontWeight: dep === "--:--" ? 400 : 600,
                      color: dep === "--:--" ? "#A1A1AA" : "#C8102E",
                    }}
                  >
                    {dep}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface Props {
  stops: ContractDetail["stops"];
  view: ScheduleViewMode;
}

export function ScheduleStopsTable({ stops, view }: Props) {
  const outbound = stops
    .filter((s) => s.direction === "OUTBOUND")
    .sort((a, b) => a.stop_order - b.stop_order);
  const inbound = stops
    .filter((s) => s.direction === "INBOUND")
    .sort((a, b) => a.stop_order - b.stop_order);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns:
          view === "BOTH" ? "repeat(auto-fit, minmax(310px, 1fr))" : "1fr",
        gap: 12,
      }}
    >
      {(view === "BOTH" || view === "OUTBOUND") && (
        <DirectionTable
          title="เที่ยวไป (OUTBOUND)"
          dir="OUTBOUND"
          list={outbound}
        />
      )}
      {(view === "BOTH" || view === "INBOUND") && (
        <DirectionTable
          title="เที่ยวกลับ (INBOUND)"
          dir="INBOUND"
          list={inbound}
        />
      )}
    </div>
  );
}

