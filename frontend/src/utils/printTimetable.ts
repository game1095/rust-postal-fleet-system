import type { ContractDetail } from "../types";
import { swal } from "./swal";
import {
  formatDateThaiShort,
  formatNumber,
  formatTimeShort,
  groupStopsBySchedule,
} from "./contractCalc";

function esc(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? "" : String(raw);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Open a clean A4 print-ready timetable window for a contract (supports multiple schedules).
 */
export function printContractTimetable(contract: ContractDetail): void {
  const schedules = groupStopsBySchedule(contract.stops);
  const printedAt = new Date().toLocaleString("th-TH", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const plates =
    contract.vehicles.length > 0
      ? contract.vehicles
          .map((v) =>
            v.vehicle_type
              ? `${v.license_plate} (${v.vehicle_type})`
              : v.license_plate
          )
          .join(", ")
      : "-";

  const renderDirTable = (
    title: string,
    accent: string,
    list: ContractDetail["stops"]
  ) => {
    const rowsHtml =
      list.length === 0
        ? `<tr><td colspan="4" class="empty">ไม่มีข้อมูลจุดจอดในทิศทางนี้</td></tr>`
        : list
            .map(
              (s) => `
          <tr>
            <td class="num center">${s.stop_order}</td>
            <td><strong>${esc(s.office_name)}</strong> <span class="code">${esc(s.office_code)}</span></td>
            <td class="num center">${esc(formatTimeShort(s.arrival_time))}</td>
            <td class="num center dep">${esc(formatTimeShort(s.departure_time))}</td>
          </tr>`
            )
            .join("");

    return `
      <div class="dir-box">
        <div class="dir-head" style="border-left: 4px solid ${accent};">
          <span>${esc(title)}</span>
          <span class="num">${list.length} จุดจอด</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:32px;text-align:center;">#</th>
              <th>ที่ทำการไปรษณีย์</th>
              <th style="width:66px;text-align:center;">เวลาเข้า</th>
              <th style="width:66px;text-align:center;">เวลาออก</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  };

  const schedulesHtml =
    schedules.length === 0
      ? `<div class="empty-box">ยังไม่มีข้อมูลตารางเวลาเข้า–ออกในสัญญานี้</div>`
      : schedules
          .map(
            (g) => `
        <section class="sched-block">
          <div class="sched-title">
            <span>${esc(g.schedule_name)}</span>
            <span class="num">เที่ยวไป ${g.outbound.length} จุด · เที่ยวกลับ ${g.inbound.length} จุด</span>
          </div>
          <div class="dir-grid">
            ${renderDirTable("เที่ยวไป (OUTBOUND)", "#C8102E", g.outbound)}
            ${renderDirTable("เที่ยวกลับ (INBOUND)", "#18181B", g.inbound)}
          </div>
        </section>`
          )
          .join("");

  const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ตารางเดินรถ [${esc(contract.route_code)}] ${esc(contract.route_name)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "IBM Plex Sans Thai", "Sarabun", system-ui, -apple-system, sans-serif;
      color: #18181B;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.45;
    }
    .num { font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .center { text-align: center; }
    .dep { color: #C8102E; font-weight: 700; }
    .code { color: #52525B; font-size: 10.5px; }
    .header {
      border-top: 4px solid #C8102E;
      border-bottom: 1.5px solid #18181B;
      padding: 10px 0 10px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .eyebrow {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #C8102E;
    }
    h1 {
      margin: 2px 0 0;
      font-size: 17px;
      line-height: 1.25;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      border: 1px solid #D4D4D8;
      background: #FAF9F6;
      padding: 8px 10px;
      margin-bottom: 14px;
      font-size: 11.5px;
    }
    .meta-label { font-size: 10px; color: #52525B; }
    .meta-val { font-weight: 700; color: #18181B; }
    .sched-block {
      margin-bottom: 16px;
      page-break-inside: avoid;
    }
    .sched-title {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 5px 10px;
      background: #18181B;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 12px;
      margin-bottom: 8px;
    }
    .dir-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .dir-box {
      border: 1px solid #A1A1AA;
    }
    .dir-head {
      display: flex;
      justify-content: space-between;
      padding: 5px 8px;
      background: #F4F4F5;
      border-bottom: 1px solid #A1A1AA;
      font-weight: 700;
      font-size: 11.5px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
    }
    th {
      background: #FAF9F6;
      border-bottom: 1px solid #D4D4D8;
      padding: 4px 6px;
      text-align: left;
      font-size: 10.5px;
      color: #52525B;
    }
    td {
      border-bottom: 1px solid #E4E4E7;
      padding: 4px 6px;
    }
    tr:last-child td { border-bottom: none; }
    .empty, .empty-box {
      padding: 14px;
      text-align: center;
      color: #71717A;
    }
    .footer {
      margin-top: 18px;
      padding-top: 10px;
      border-top: 1px dashed #A1A1AA;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #52525B;
    }
    .no-print {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 10px;
    }
    .no-print button {
      padding: 6px 14px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      border: 1px solid #18181B;
      background: #C8102E;
      color: #FFFFFF;
    }
    @media print {
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <button onclick="window.print()">พิมพ์ / บันทึกเป็น PDF (A4)</button>
  </div>

  <div class="header">
    <div>
      <div class="eyebrow">THAILAND POST LOGISTICS · OFFICIAL TIMETABLE SHEET</div>
      <h1>[${esc(contract.route_code)}] ${esc(contract.route_name)}</h1>
    </div>
    <div style="text-align:right;font-size:11px;">
      <div><strong>เลขที่สัญญา:</strong> <span class="num">${esc(contract.contract_number)}</span></div>
      <div><strong>ระยะเวลา:</strong> <span class="num">${esc(formatDateThaiShort(contract.start_date))} – ${esc(formatDateThaiShort(contract.end_date))}</span></div>
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-label">ผู้ว่าจ้าง</div>
      <div class="meta-val">${esc(contract.employer_name)}</div>
    </div>
    <div>
      <div class="meta-label">ผู้รับจ้าง (คู่ค้า)</div>
      <div class="meta-val">${esc(contract.vendor_name)}</div>
    </div>
    <div>
      <div class="meta-label">ยานพาหนะ &amp; ระยะทาง</div>
      <div class="meta-val num">${contract.vehicle_count} คัน · ${esc(formatNumber(contract.daily_distance_km))} กม./วัน</div>
    </div>
    <div style="grid-column: 1 / -1;">
      <div class="meta-label">ทะเบียนรถประจำสัญญา</div>
      <div class="meta-val num">${esc(plates)}</div>
    </div>
  </div>

  ${schedulesHtml}

  <div class="footer">
    <span>เอกสารตารางเวลาเดินรถขนส่งไปรษณีย์ (พิมพ์จากระบบควบคุมเส้นทางขนส่ง)</span>
    <span>พิมพ์เมื่อ: ${esc(printedAt)}</span>
  </div>

  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 180);
    });
  </script>
</body>
</html>`;

  const win = window.open("", "_blank", "width=920,height=980");
  if (!win) {
    void swal.warning(
      "เบราว์เซอร์บล็อกหน้าต่างพิมพ์",
      "กรุณาอนุญาตการเปิดหน้าต่างป๊อปอัป (Pop-up) เพื่อพิมพ์ใบตารางเดินรถ A4"
    );
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

