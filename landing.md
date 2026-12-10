# Landing Page Design Specification (3D Interactive Postal Map)
**Theme:** Playful Tactile Diorama × Thailand Post Heritage (มีชีวิตชีวา, สนุก, จับต้องได้, เข้ากับธีมไปรษณีย์ไทย)  
**Anti-AI-Slop Mandate:** ห้ามใช้แผนที่ธีมมืด Cyberpunk เส้นนีออนเรืองแสง, ห้ามใช้ Floating Glass Cards เบลอๆ บังแผนที่, ห้ามใช้แอนิเมชันเด้งดึ๋งเกินงาม

---

## 1. แนวคิดการออกแบบ (Design Philosophy)
เปลี่ยนแผนที่โลจิสติกส์ให้เป็น **"โมเดลแผนที่จำลอง 3 มิติ (Tactile 3D Postal Diorama)"** ที่ได้แรงบันดาลใจจากตู้ไปรษณีย์สีแดง, แสตมป์, ซอง Airmail และรถขนส่งไปรษณีย์ไทย ให้ความรู้สึกสว่าง สดใส จับต้องได้ แต่ยังคงความแม่นยำของพิกัดจริงจากตาราง `post_offices`

---

## 2. ระบบสีและตัวอักษร (Color & Typography)
* **Map Base:** พื้นดิน `#F4EFE6` (ครีมกระดาษคราฟท์), แม่น้ำ `#CBE4F0` (ฟ้าพาสเทล), ถนน `#FFFFFF`
* **Route & 3D Markers:** เส้นทาง `#E30613` (แดงไปรษณีย์ไทย), หมุดที่ทำการสีแดง `#E30613` + เหลือง `#F5B700` + กรมท่า `#1D2B44`
* **UI Panels:** พื้นขาวนวลโปสการ์ด `#FFFDF9`, ขอบเส้นหนา `2px solid #1D2B44`, เงาแข็ง Retro-Print (`box-shadow: 4px 4px 0px #1D2B44`)
* **Typography:** `Anuphan` หรือ `Kanit` สำหรับหัวข้อและชื่อเส้นทาง, `IBM Plex Sans Thai` / `JetBrains Mono` สำหรับตัวเลขสัญญาและตารางเวลา

---

## 3. การแสดงผลแผนที่ 3 มิติ (ข้อ 2.1)
* **เทคโนโลยี:** `MapLibre GL JS` + `Three.js` (ดึงข้อมูลจาก `GET /api/map/active-routes`)
* **มุมกล้องเริ่มต้น:** Pitch `45° - 55°` ให้เห็นมิติความลึกของภูมิประเทศ
* **3D Post Offices:** ตำแหน่งจาก `post_offices.geom` แสดงเป็นโมเดล 3D ขนาดย่อมรูปตู้ไปรษณีย์สีแดงหรืออาคารหลังคาแดง
* **3D Animated Delivery Trucks:** โมเดลรถขนส่งไปรษณีย์สีแดง-ขาวแบบ Low-poly 3D วิ่งเคลื่อนที่ตามเส้นทางที่เชื่อมจุดจอด (`contract_stops.stop_order`) ของแต่ละสัญญาที่ `status = 'ACTIVE'`
* **Hover Effect:** เมื่อชี้ที่เส้นทาง เส้นจะยกตัวสูงขึ้นและหนาขึ้น พร้อมแสดง Tooltip ชื่อเส้นทาง (`routes.name`)

---

## 4. หน้าต่างรายละเอียดสัญญา (Contract Inspector - ข้อ 2.2)
เมื่อผู้ใช้ **คลิกที่เส้นทางหรือตัวรถบนแผนที่ 3D**:
1. กล้องแผนที่จะ **Smooth Fly-to** ครอบคลุมเส้นทางนั้น
2. เรียก `GET /api/contracts/{id}` และเปิดแผง **Slide-over Postal Card** จากด้านขวา (กว้าง ~440px)

### 4.1 องค์ประกอบภายในแผงข้อมูล (ครบทุกข้อใน 1.3)
* **Header:** แถบลาย **Airmail (แดง-ขาว-น้ำเงิน)** ด้านบน 4px พร้อมตราประทับ **Postmark Stamp** แสดงสถานะ `ACTIVE` และ `contract_type` (`มีสัญญา` / `ไม่มีสัญญา`)
* **ข้อมูลหลัก:** ชื่อเส้นทาง (`route_name`), เลขที่สัญญา (`contract_number`), คู่ค้า (`vendor_name`), ผู้ว่าจ้าง (`employer_name`)
* **Mini Ticket Grid (สรุปตัวเลขจาก `v_contracts_summary`):**
  * ค่าจ้าง/เดือน (`monthly_fee`) และ ค่าจ้างตลอดอายุสัญญา (`total_contract_fee`)
  * ระยะเวลาสัญญา (`duration_years` ปี `duration_months` เดือน) พร้อม `start_date` – `end_date`
  * ระยะทางไป-กลับ/วัน (`daily_distance_km`) และ ต่อเดือน (`monthly_distance_km`)
* **ยานพาหนะ:** จำนวนรถ (`vehicle_count`) และรายการ `contract_vehicles.license_plate` ในรูปแบบป้ายทะเบียนจำลอง
* **ตารางที่ทำการและเวลาเข้า-ออก (ข้อ 1.3.14):** แสดงเป็น **Vertical Route Timeline** สลับดู `เที่ยวไป (OUTBOUND)` / `เที่ยวกลับ (INBOUND)` แสดงชื่อที่ทำการ, `arrival_time`, `departure_time` (คลิกที่ชื่อที่ทำการเพื่อซูมกล้องแผนที่ไปยังจุดนั้นได้)
* **เอกสารสัญญา (ข้อ 1.3.15):** ปุ่มกดมีมิติ **[เปิดดูไฟล์สัญญา PDF]** เชื่อมไปยัง `GET /api/contracts/{id}/pdf`

---

## 5. ปุ่มควบคุมบนหน้าแผนที่ (Minimal Controls)
* **มุมซ้ายบน:** ช่องค้นหาเส้นทาง / เลขที่สัญญา / ชื่อที่ทำการ
* **มุมขวาบน:** ปุ่มสลับมุมมอง `2D / 3D`, ปุ่มรีเซ็ตกล้อง และปุ่ม **[เข้าสู่ระบบ Backoffice]**
* **มุมซ้ายล่าง:** Legend ขนาดเล็กอธิบายสัญลักษณ์บนแผนที่