# System Specification & Functional Architecture
**Project:** ระบบบริหารจัดการเส้นทางและสัญญาขนส่งไปรษณีย์ (Postal Logistics & Contract Management)  
**Tech Stack:** Rust (`axum`, `sqlx`, `tokio`, `chrono`, `argon2`) + PostgreSQL 16+ (`postgis`)

---

## 1. ภาพรวมสถาปัตยกรรมระบบ (System Architecture)
* **Backend API:** Rust (`axum` สำหรับ REST API และ Multipart Upload, `sqlx` สำหรับ Compile-time checked SQL, `tower-http` สำหรับ Auth Middleware และ Static Files)
* **Database:** PostgreSQL + PostGIS (อ้างอิงโครงสร้างทั้งหมดจาก `database.md`)
* **Authentication:** Session-based (HTTP-only Secure Cookie) เข้ารหัสรหัสผ่านด้วย `argon2`
* **File Storage:** Local Storage แยกโฟลเดอร์ตามปีและรหัสเส้นทาง เช่น `/storage/contracts/{year}/{contract_id}.pdf`

---

## 2. การเชื่อมโยงข้อมูลและ Business Logic (อ้างอิง `database.md`)

### 2.1 ระบบยืนยันตัวตน (ข้อ 1.1)
* `POST /api/auth/login` — ตรวจสอบ `users.username` และ `users.password_hash`
* `POST /api/auth/logout` — ล้าง Session Cookie
* `GET /api/auth/me` — ตรวจสอบสถานะการเข้าสู่ระบบและ `users.role` (`ADMIN`, `OPERATOR`, `VIEWER`)
* ทุก Endpoint ภายใต้ `/api/backoffice/*` ต้องผ่าน Auth Middleware

### 2.2 การจัดการที่ทำการไปรษณีย์ (ข้อ 1.5)
* **ตารางที่เกี่ยวข้อง:** `post_offices`
* **Endpoints:**
  * `GET /api/backoffice/post-offices?q=` — ค้นหาด้วย `office_code` หรือ `name`
  * `POST /api/backoffice/post-offices` — เพิ่มที่ทำการ (`office_code`, `name`, `latitude`, `longitude`) โดย PostgreSQL จะสร้างค่า `geom` อัตโนมัติ
  * `PUT /api/backoffice/post-offices/{id}` / `DELETE /api/backoffice/post-offices/{id}` (ลบไม่ได้หากถูกอ้างอิงใน `contract_stops`)

### 2.3 การจัดการเส้นทางขนส่ง (ข้อ 1.2)
* **ตารางที่เกี่ยวข้อง:** `routes`
* **Endpoints:**
  * `GET /api/backoffice/routes` — แสดงรายการเส้นทางทั้งหมดพร้อมข้อมูลสัญญาปัจจุบัน (`active_contract_id`) และสถานะวันหมดอายุ
  * `POST /api/backoffice/routes` — เพิ่มเส้นทางใหม่ (`route_code`, `name`)
  * `PUT /api/backoffice/routes/{id}` — แก้ไขชื่อเส้นทาง

### 2.4 การจัดการสัญญาขนส่งและการคำนวณอัตโนมัติ (ข้อ 1.3)
* **ตารางที่เกี่ยวข้อง:** `contracts`, `contract_vehicles`, `contract_stops`
* **ฟิลด์และการคำนวณฝั่ง Backend (Rust) & Database View (`v_contracts_summary`):**
  1. `contract_number` (1.3.1) — เลขที่สัญญา
  2. `monthly_fee` (1.3.2) — ค่าจ้าง (บาท/เดือน)
  3. `vendor_name` (1.3.3) — คู่ค้า
  4. `start_date` (1.3.4) — วันเริ่มสัญญา
  5. `end_date` (1.3.5) — วันสิ้นสุดสัญญา (ต้อง $\ge$ `start_date`)
  6. **ระยะเวลาสัญญา (1.3.6):** คำนวณจาก `start_date` ถึง `end_date` แยกเป็น `duration_years` (ปี), `duration_months` (เดือนเศษ) และ `total_months` (จำนวนเดือนรวมทั้งหมด)
  7. **ค่าจ้างตลอดอายุสัญญา (1.3.7):** คำนวณจาก `monthly_fee` (ข้อ 1.3.2) $\times$ `total_months` (ข้อ 1.3.6) เช่น $5,000 \times 36 = 180,000$ บาท
  8. `vehicle_count` (1.3.8) — จำนวนรถ (คัน)
  9. `vehicles[]` (1.3.9) — รายการทะเบียนรถใน `contract_vehicles` (`license_plate`, `vehicle_type`) รองรับ 1:N
  10. `daily_distance_km` (1.3.10) — ระยะทางไป-กลับ/วัน (กม.)
  11. **ระยะทางไป-กลับ/เดือน (1.3.11):** คำนวณจาก `daily_distance_km` $\times 30$
  12. `employer_name` (1.3.12) — ผู้ว่าจ้าง
  13. `contract_type` (1.3.13) — `WITH_CONTRACT` (มีสัญญา) หรือ `WITHOUT_CONTRACT` (ไม่มีสัญญา)
  14. `stops[]` (1.3.14) — รายการจุดจอดใน `contract_stops` อ้างอิง `post_office_id` พร้อม `stop_order`, `direction` (`OUTBOUND`/`INBOUND`), `arrival_time`, `departure_time`
  15. `pdf_file_path` (1.3.15) — อัปโหลดผ่าน `POST /api/backoffice/contracts/{id}/pdf` ตรวจสอบ Magic Bytes (`%PDF-`) และให้บริการดูไฟล์ผ่าน `GET /api/contracts/{id}/pdf`

### 2.5 ระบบประวัติสัญญาแบบ Career History (ข้อ 1.4)
* **Endpoint:** `POST /api/backoffice/routes/{route_id}/contracts/replace`
* **Transaction Flow ใน PostgreSQL:**
  1. สร้าง Record สัญญาใหม่ใน `contracts` ด้วยสถานะ `ACTIVE`
  2. หากเส้นทางมี `active_contract_id` เดิมอยู่ ให้เปลี่ยนสถานะสัญญาเดิมเป็น `REPLACED` และบันทึก `replaced_by_contract_id = new_contract_id`
  3. อัปเดต `routes.active_contract_id = new_contract_id`
  4. สัญญาที่มีสถานะ `REPLACED` หรือ `EXPIRED` จะถูกล็อกเป็น **Read-only** และแสดงผลเรียงลำดับย้อนหลังผ่าน `GET /api/backoffice/routes/{route_id}/history`

### 2.6 API สำหรับหน้าแรกแผนที่ 3D (ข้อ 2.1 & 2.2)
* `GET /api/map/active-routes` — ส่งออกข้อมูลเส้นทางที่มีสัญญา `ACTIVE` พร้อมพิกัดจุดจอดตามลำดับ (`post_offices.latitude`, `longitude`, `contract_stops.stop_order`) ในรูปแบบ GeoJSON เพื่อวาดเส้นทางและรถวิ่งบนแผนที่ 3D
* `GET /api/contracts/{id}` — ดึงรายละเอียดสัญญาครบถ้วนตามข้อ 1.3 (รวมทะเบียนรถ, จุดจอด/เวลาเข้า-ออก, ยอดคำนวณ และลิงก์ PDF) เมื่อผู้ใช้คลิกที่เส้นทางบนแผนที่