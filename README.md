# Rust Postal Fleet System

ระบบบริหารจัดการเส้นทางเดินรถขนส่งไปรษณีย์ สัญญาจ้าง และแผนที่จำลองโครงข่ายขนส่งแบบ 3 มิติ (Interactive 3D Postal Map & Backoffice)

- **Backend:** Rust (`edition = "2024"`) + Axum + SQLx + PostgreSQL
- **Frontend:** React + TypeScript + Vite + MapLibre GL JS + Three.js

---

## ความสามารถหลักของระบบ

- **หน้าแรก (`/` — Landing Page 3D Map):**
  - แสดงแผนที่ 3 มิติพร้อมโมเดลที่ทำการไปรษณีย์และรถขนส่ง 3D เคลื่อนที่ตามเส้นทางจริง (OSRM)
  - รองรับการกรองตามผู้ว่าจ้าง, ค้นหาเส้นทาง/เลขสัญญา/ที่ทำการ, ซ่อน/แสดงรถยนต์บนแผนที่, ปุ่มซูมเข้า-ออก และสลับมุมมอง 2D/3D
  - เลือกดูหลายเส้นทางพร้อมกัน (แยกสีชัดเจน + ลายสลับสีตรงช่วงทางร่วม + ป๊อปอัปเลือกเส้นทางเมื่อคลิกจุดที่ซ้อนทับกัน + ปุ่มซ่อนเส้นทางอื่น)
  - เปิดดูรายละเอียดสัญญา, ทะเบียนรถ, ตารางเวลาเข้า-ออก เที่ยวไป/เที่ยวกลับ และไฟล์สัญญา PDF
- **ระบบจัดการข้อมูล (`/backoffice`):**
  - `/backoffice/login` — เข้าสู่ระบบ (Cookie Session + Argon2 password hash)
  - `/backoffice/routes` — จัดการเส้นทาง, สร้าง/ต่ออายุสัญญา, ทะเบียนรถ, จุดจอด-เวลาเข้าออก และอัปโหลด PDF
  - `/backoffice/contracts-summary` — ตารางสรุปสัญญาทุกเส้นทาง, มูลค่าสัญญา, สถานะวันหมดอายุ และสถานะการลงตารางเวลาเข้า-ออก
  - `/backoffice/post-offices` — จัดการฐานข้อมูลที่ทำการไปรษณีย์และพิกัด Lat/Lng

---

## โครงสร้างโปรเจกต์

```text
rust-postal-fleet-system/
├── src/                    # โค้ด Backend (Rust / Axum)
│   ├── main.rs             # จุดเริ่มต้นเซิร์ฟเวอร์ + สร้างตาราง sessions และ route_geometry_cache อัตโนมัติ
│   ├── app.rs              # Router (/api/* และเสิร์ฟไฟล์จาก frontend/dist)
│   ├── auth.rs             # ระบบ Login / Session / Role guard
│   ├── seed.rs             # สร้างผู้ใช้เริ่มต้น และข้อมูลตัวอย่าง (--seed-demo)
│   └── handlers/           # API handlers (map, routes, contracts, post_offices)
├── frontend/               # โค้ด Frontend (React + Vite)
│   ├── src/
│   └── dist/               # ไฟล์ build ของ Frontend (ถูกเสิร์ฟโดย Rust server)
├── migrations/
│   └── 001_init.sql        # สคริปต์สร้างตารางฐานข้อมูล PostgreSQL
├── database.md             # สคริปต์ SQL สำหรับสร้างฐานข้อมูลและตารางทั้งหมด
├── .env.example            # ตัวอย่างไฟล์ตั้งค่าตัวแปรสภาพแวดล้อม
└── Cargo.toml              # ไฟล์จัดการ dependencies ของ Rust (คล้าย package.json)
```

---

## ขั้นตอนการติดตั้งตั้งแต่เริ่มต้น (สำหรับผู้ที่ไม่เคยใช้ Rust)

> **ทำความเข้าใจ Rust สั้น ๆ:**
> โปรเจกต์นี้ใช้ **Rust** เป็น Backend โดยมีคำสั่งหลักชื่อ `cargo` (ทำหน้าที่คล้าย `npm` ของฝั่ง Node.js คือใช้ดาวน์โหลด library, build โปรแกรม และรันเซิร์ฟเวอร์) ส่วนการติดตั้ง Rust จะทำผ่านเครื่องมือชื่อ `rustup`

### ขั้นตอนที่ 1: ติดตั้งโปรแกรมที่ต้องใช้ (Prerequisites)

ต้องติดตั้งโปรแกรม 3 อย่างนี้บนเครื่องก่อน:

1. **PostgreSQL** (เวอร์ชัน 14 ขึ้นไป)
   - ดาวน์โหลดได้จาก [postgresql.org/download](https://www.postgresql.org/download/)
   - แนะนำติดตั้ง **DBeaver** หรือ **pgAdmin** เพื่อช่วยจัดการฐานข้อมูลได้ง่ายขึ้น
2. **Node.js** (เวอร์ชัน 18 / 20 / 22 LTS ขึ้นไป — จะมาพร้อมคำสั่ง `npm`)
   - ดาวน์โหลดได้จาก [nodejs.org](https://nodejs.org/)
3. **Rust (ต้องเป็นเวอร์ชัน 1.85 ขึ้นไป)** เนื่องจากโปรเจกต์ใช้ Rust `edition = "2024"`

#### วิธีติดตั้ง Rust ตามระบบปฏิบัติการ

<details>
<summary><b>Windows (คลิกเพื่อดูวิธีติดตั้ง)</b></summary>

1. ดาวน์โหลดตัวติดตั้ง `rustup-init.exe` จาก [rustup.rs](https://rustup.rs/) หรือรันผ่าน PowerShell:
   ```powershell
   winget install Rustlang.Rustup
   ```
2. ระหว่างติดตั้ง หากตัวติดตั้งแจ้งเตือนเรื่อง **Visual Studio C++ Build tools**:
   - ให้เลือกติดตั้ง **Visual Studio Build Tools** โดยติ๊กเลือก workload **"Desktop development with C++"** (จำเป็นสำหรับใช้ compile ไฟล์ฝั่ง Windows)
3. ปิดและเปิด Terminal / PowerShell ใหม่ แล้วตรวจสอบว่าติดตั้งสำเร็จ:
   ```powershell
   rustc --version
   cargo --version
   ```
   *(ควรเห็นเวอร์ชัน `1.85.0` ขึ้นไป)*

</details>

<details>
<summary><b>macOS (คลิกเพื่อดูวิธีติดตั้ง)</b></summary>

1. ติดตั้ง Xcode Command Line Tools (ถ้ายังไม่มี):
   ```bash
   xcode-select --install
   ```
2. ติดตั้ง Rust ผ่าน `rustup`:
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
   *(กด `1` เพื่อเลือกติดตั้งแบบมาตรฐาน)*
3. โหลดค่า PATH เข้า Terminal:
   ```bash
   source "$HOME/.cargo/env"
   rustc --version
   cargo --version
   ```

</details>

<details>
<summary><b>Ubuntu / Debian Linux (คลิกเพื่อดูวิธีติดตั้ง)</b></summary>

1. ติดตั้ง C compiler และเครื่องมือพื้นฐานสำหรับ build:
   ```bash
   sudo apt update
   sudo apt install -y build-essential pkg-config libssl-dev curl
   ```
2. ติดตั้ง Rust ผ่าน `rustup`:
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
   *(กด `1` เพื่อเลือกติดตั้งแบบมาตรฐาน)*
3. โหลดค่า PATH และตรวจสอบเวอร์ชัน:
   ```bash
   source "$HOME/.cargo/env"
   rustc --version
   cargo --version
   ```

</details>

*(หากเครื่องเคยติดตั้ง Rust ไว้นานแล้ว ให้รัน `rustup update` เพื่ออัปเดตเป็นเวอร์ชันล่าสุด)*

---

### ขั้นตอนที่ 2: ดาวน์โหลดโค้ดโปรเจกต์

```bash
git clone <URL_ของ_REPOSITORY_นี้>
cd rust-postal-fleet-system
```

---

### ขั้นตอนที่ 3: สร้างฐานข้อมูล PostgreSQL

1. สร้างฐานข้อมูลชื่อ `postal_logistics` (สามารถสร้างผ่าน DBeaver / pgAdmin หรือคำสั่ง `psql`):
   ```sql
   CREATE DATABASE postal_logistics
       WITH
       ENCODING = 'UTF8'
       LC_COLLATE = 'en_US.UTF-8'
       LC_CTYPE = 'en_US.UTF-8'
       TEMPLATE = template0;
   ```
   *(หมายเหตุ: บน Windows หากไม่มี locale `en_US.UTF-8` สามารถสร้างฐานข้อมูลด้วย `CREATE DATABASE postal_logistics ENCODING 'UTF8';` ผ่าน DBeaver/pgAdmin ได้เลย)*
2. เปิดฐานข้อมูล `postal_logistics` แล้วรันสคริปต์ทั้งหมดในไฟล์ `migrations/001_init.sql` (หรือคัดลอกส่วน `DO $$ ... END $$;` จากไฟล์ `database.md`)

   ตัวอย่างถ้ารันผ่าน command line (`psql`):
   ```bash
   psql -U postgres -d postal_logistics -f migrations/001_init.sql
   ```
   > **หมายเหตุ:** ตาราง `sessions` และ `route_geometry_cache` ไม่ต้องสร้างเอง ระบบ Rust จะสร้างให้อัตโนมัติเมื่อเปิดเซิร์ฟเวอร์

---

### ขั้นตอนที่ 4: ตั้งค่าไฟล์ `.env`

คัดลอกไฟล์ `.env.example` มาเป็น `.env` ที่โฟลเดอร์หลักของโปรเจกต์:

```bash
# Linux / macOS
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

เปิดไฟล์ `.env` แล้วแก้ไขค่าให้ตรงกับ PostgreSQL ของคุณ (โดยเฉพาะรหัสผ่านหลัง `postgres:`):

```env
DATABASE_URL=postgresql://postgres:1234@localhost:5432/postal_logistics
SERVER_ADDR=127.0.0.1:3000
STORAGE_DIR=./storage
FRONTEND_DIST_DIR=./frontend/dist
```

---

### ขั้นตอนที่ 5: Build หน้าเว็บ Frontend

เซิร์ฟเวอร์ Rust จะเสิร์ฟหน้าเว็บจากโฟลเดอร์ `frontend/dist` โดยตรง จึงต้อง build frontend ก่อน:

```bash
cd frontend
npm install
npm run build
cd ..
```

---

### ขั้นตอนที่ 6: รันเซิร์ฟเวอร์ Backend (Rust)

กลับมาที่โฟลเดอร์หลัก (`rust-postal-fleet-system`) แล้วเลือกวิธีรันอย่างใดอย่างหนึ่ง:

#### แบบที่ A: รันพร้อมข้อมูลตัวอย่าง (แนะนำสำหรับการเปิดดูครั้งแรก)
```bash
cargo run -- --seed-demo
```
*(คำสั่งนี้จะสร้างบัญชีผู้ใช้เริ่มต้น + ที่ทำการไปรษณีย์ + เส้นทาง + สัญญาตัวอย่าง + แคชเส้นทางถนนให้อัตโนมัติ หากฐานข้อมูลยังว่างอยู่)*

#### แบบที่ B: รันแบบฐานข้อมูลเปล่า (สร้างเฉพาะบัญชีผู้ใช้เริ่มต้น)
```bash
cargo run
```

> **ข้อควรทราบสำหรับการรันครั้งแรก:**
> ครั้งแรกที่รัน `cargo run` ระบบจะดาวน์โหลดและ compile library ทั้งหมดของ Rust ซึ่งอาจใช้เวลา **2–5 นาที** (ขึ้นอยู่กับความเร็วเครื่อง) แต่การรันครั้งถัดไปจะเร็วมากเพียงไม่กี่วินาที

เมื่อเห็นข้อความลักษณะนี้ใน Terminal แสดงว่าเซิร์ฟเวอร์พร้อมใช้งานแล้ว:
```text
Postal Logistics server listening on http://127.0.0.1:3000
```

เปิดเบราว์เซอร์ไปที่:
- **หน้าแผนที่ 3 มิติ (Landing Page):** http://127.0.0.1:3000
- **หน้าจัดการ Backoffice:** http://127.0.0.1:3000/backoffice

---

## บัญชีผู้ใช้เริ่มต้น (Default Users)

เมื่อรันเซิร์ฟเวอร์ครั้งแรกโดยที่ตาราง `users` ยังไม่มีข้อมูล ระบบจะสร้างบัญชีเริ่มต้นให้ 3 บัญชีโดยอัตโนมัติ:

| Username | Password | Role | สิทธิ์การใช้งาน |
| :--- | :--- | :--- | :--- |
| `admin` | `admin1234` | `ADMIN` | จัดการข้อมูลทั้งหมด |
| `operator` | `operator1234` | `OPERATOR` | เพิ่ม/แก้ไขข้อมูลเส้นทาง สัญญา และที่ทำการ |
| `viewer` | `viewer1234` | `VIEWER` | ดูข้อมูลอย่างเดียว |

*(แนะนำให้เปลี่ยนรหัสผ่านหรือลบผู้ใช้งานทดสอบออกเมื่อนำไปใช้งานจริง)*

---

## สำหรับการพัฒนาหรือนำไปใช้งานจริง (Production)

### โหมดพัฒนา Frontend (Hot Reload)
หากต้องการแก้ไขโค้ด React ใน `frontend/` และเห็นผลทันทีโดยไม่ต้อง `npm run build` ทุกรอบ ให้เปิด Terminal 2 หน้าต่าง:
1. **Terminal 1 (Backend พอร์ต `3000`):**
   ```bash
   cargo run
   ```
2. **Terminal 2 (Frontend Dev Server พอร์ต `5173`):**
   ```bash
   npm --prefix frontend run dev
   ```
   แล้วเปิดเบราว์เซอร์ที่ `http://localhost:5173` (ตัว Vite จะ proxy คำขอ `/api/*` ไปที่ `http://127.0.0.1:3000` ให้อัตโนมัติ)

### Build สำหรับ Production (`--release`)
โหมด release จะ compile ให้โปรแกรมทำงานเร็วกว่าโหมด debug มาก:
```bash
# 1. Build frontend
npm --prefix frontend run build

# 2. Build Rust binary (จะได้ไฟล์ executable ใน target/release/)
cargo build --release

# 3. รันเซิร์ฟเวอร์
./target/release/rust-postal-fleet-system
```
*(บน Windows ให้รัน `.\target\release\rust-postal-fleet-system.exe`)*

---

## แก้ปัญหาที่พบบ่อย (Troubleshooting)

- **Error `edition2024` / unsupported edition:**
  - เวอร์ชัน Rust เก่าเกินไป ให้รัน `rustup update` แล้วตรวจสอบว่า `rustc --version` เป็น `1.85.0` ขึ้นไป
- **Error `linker 'cc' not found` (Linux) หรือ `link.exe not found` (Windows):**
  - Linux: ติดตั้ง `sudo apt install build-essential`
  - Windows: ติดตั้ง Visual Studio Build Tools (workload **Desktop development with C++**)
- **Error `DATABASE_URL must be set` หรือเชื่อมต่อ PostgreSQL ไม่ได้:**
  - ตรวจสอบว่ามีไฟล์ `.env` อยู่ในโฟลเดอร์หลักเดียวกับ `Cargo.toml`, PostgreSQL กำลังทำงานอยู่, ชื่อ database `postal_logistics` ถูกสร้างแล้ว และ username/password ใน `DATABASE_URL` ถูกต้อง
- **เปิดหน้าเว็บแล้วขึ้น `Frontend build not found. Run npm --prefix frontend run build.`:**
  - ยังไม่ได้ build โฟลเดอร์ `frontend` ให้รัน `npm --prefix frontend install && npm --prefix frontend run build` แล้วรีเฟรชหน้าเว็บ

