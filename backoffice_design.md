# Backoffice Design Specification
**Theme:** Institutional Logistics & Industrial Precision (จริงจัง, แม่นยำ, น่าเชื่อถือ, ใช้งานหนักได้จริง)  
**Anti-AI-Slop Mandate:** ห้ามใช้ Gradient สีม่วง-น้ำเงิน, ห้ามใช้ Glassmorphism เบลอๆ, ห้ามใช้การ์ดขอบมนยักษ์ (`rounded-3xl`) พร้อมเงาฟุ้งๆ, ห้ามใช้ไอคอนในวงกลมสีพาสเทล

---

## 1. แนวคิดการออกแบบ (Design Philosophy)
ออกแบบตามหลัก **Swiss Grid & Official Ledger** ให้ความรู้สึกเหมือนเครื่องมือควบคุมการเดินรถและระบบบัญชีสัญญาขององค์กรระดับประเทศ เน้นเส้นขอบคมชัด ความหนาแน่นของข้อมูลที่อ่านง่าย (High Information Density) และรองรับการทำงานด้วยคีย์บอร์ดอย่างรวดเร็ว

---

## 2. ระบบสีและตัวอักษร (Color & Typography)
* **Canvas Background:** `#F7F6F2` (สีกระดาษถนอมสายตา)
* **Surface / Table / Form:** `#FFFFFF` เส้นขอบ `1px solid #D6D3CE` (ใช้เส้นขอบแทน Drop Shadow)
* **Text:** `#18181B` (หลัก) / `#52525B` (รอง)
* **Brand Accent:** `#C8102E` (แดงไปรษณีย์ไทย — ใช้เฉพาะปุ่ม Primary Action และแถบ Active)
* **Status Badges:**
  * `ACTIVE`: `#ECFDF5` / `#065F46`
  * `REPLACED` & `EXPIRED`: `#F4F4F5` / `#52525B`
  * `DRAFT`: `#EFF6FF` / `#1E40AF`
* **Typography:** `IBM Plex Sans Thai` สำหรับภาษาไทย และ `JetBrains Mono` (`tabular-nums`) สำหรับเลขที่สัญญา, ตัวเลขเงิน, พิกัด Lat/Lng และเวลาเข้า-ออก

---

## 3. โครงสร้างหน้าจอหลัก (สอดคล้องกับ `function.md` และ `database.md`)

### 3.1 หน้า Login (ข้อ 1.1)
* Split-screen: ซ้าย 40% ฟอร์มกรอก `username` / `password` พื้นขาวสะอาด, ขวา 60% ลายเส้น Technical Blueprint ของโครงข่ายเส้นทางขนส่ง

### 3.2 Sidebar Navigation (ความกว้าง 240px พื้น `#18181B`)
1. **เส้นทางและสัญญา** (`/backoffice/routes`)
2. **ที่ทำการไปรษณีย์** (`/backoffice/post-offices`)
3. **เปิดแผนที่ 3D (Landing)** — เปิดหน้าหลักในแท็บใหม่

### 3.3 หน้าจัดการเส้นทางและประวัติสัญญา Career History (ข้อ 1.2 & 1.4)
เมื่อเลือก 1 เส้นทาง (`routes.id`) จะแสดง 2 ส่วนหลัก:
1. **Active Contract Banner:** สรุปสัญญาปัจจุบัน (`v_contracts_summary`) พร้อมปุ่ม **[ดูไฟล์ PDF]** และปุ่ม **[+ ต่อสัญญา / แทนที่สัญญาใหม่]** (เรียก `POST /api/backoffice/routes/{id}/contracts/replace`)
2. **Contract Career History Table (สไตล์ Football Manager):**
   * ตารางประวัติย้อนหลังเรียงจากสัญญาใหม่ไปเก่า:
     `| ช่วงเวลา (start-end) | เลขที่สัญญา | คู่ค้า | ระยะเวลา | ค่าจ้าง/เดือน | รวมตลอดสัญญา | รถ (คัน) | สถานะ | ไฟล์ |`
   * แถวล่างสุดเป็น **Career Total Summary** สรุปยอดงบประมาณรวมและระยะเวลารวมของเส้นทางนี้
   * คลิกแถวประวัติเดิม (`REPLACED` / `EXPIRED`) เพื่อเปิด Read-only Drawer ดูรายละเอียดทะเบียนรถและจุดจอดในอดีต

### 3.4 ฟอร์มเพิ่ม/แทนที่สัญญา (ข้อ 1.3)
แบ่งเป็น 4 Section เรียงแนวตั้งชัดเจนบนหน้าเดียว:
* **Section 1: ข้อมูลสัญญาและการเงิน** — กรอก `contract_number`, `contract_type` (`มีสัญญา` / `ไม่มีสัญญา`), `vendor_name`, `employer_name`, `start_date`, `end_date`, `monthly_fee` พร้อมช่องสีเทาอ่อนแสดงผลคำนวณ Real-time (`duration_years/months` และ `total_contract_fee`)
* **Section 2: ยานพาหนะและระยะทาง** — กรอก `vehicle_count`, เพิ่ม/ลบแถว `contract_vehicles` (`license_plate`, `vehicle_type`) และกรอก `daily_distance_km` พร้อมแสดง `monthly_distance_km` ($\times 30$) อัตโนมัติ
* **Section 3: ตารางจุดจอดและเวลาเข้า-ออก (ข้อ 1.3.14)** — สลับแท็บ `เที่ยวไป (OUTBOUND)` / `เที่ยวกลับ (INBOUND)` เลือกที่ทำการจาก `post_offices` แบบ Searchable Dropdown กรอก `arrival_time` / `departure_time` และลากสลับ `stop_order` ได้
* **Section 4: เอกสารแนบ (ข้อ 1.3.15)** — อัปโหลดไฟล์ `.pdf` แสดงชื่อไฟล์และปุ่มพรีวิว

### 3.5 หน้าจัดการที่ทำการไปรษณีย์ (ข้อ 1.5)
* แบ่งจอซ้าย-ขวา (50/50):
  * **ซ้าย:** ตารางรายการ `post_offices` พร้อมฟอร์มกรอก `office_code`, `name`, `latitude`, `longitude` (รองรับการวางพิกัดจาก Google Maps แล้วแยก Lat/Lng อัตโนมัติ)
  * **ขวา:** แผนที่ 2D สไตล์สะอาด คลิกปักหมุดเพื่อเติมค่า `latitude` และ `longitude` ลงฟอร์มได้ทันที