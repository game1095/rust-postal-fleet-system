CREATE DATABASE postal_logistics
    WITH
    ENCODING = 'UTF8'
    LC_COLLATE = 'en_US.UTF-8'
    LC_CTYPE = 'en_US.UTF-8'
    TEMPLATE = template0;



DO $$
BEGIN

    -- ==========================================
    -- 1. ENUM Types
    -- ==========================================
    BEGIN
        CREATE TYPE user_role AS ENUM ('ADMIN', 'OPERATOR', 'VIEWER');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
        CREATE TYPE contract_type AS ENUM ('WITH_CONTRACT', 'WITHOUT_CONTRACT');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
        CREATE TYPE contract_status AS ENUM ('ACTIVE', 'EXPIRED', 'REPLACED', 'DRAFT');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
        CREATE TYPE stop_direction AS ENUM ('OUTBOUND', 'INBOUND');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    -- ==========================================
    -- 2. Tables
    -- ==========================================
    CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        username VARCHAR(100) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role user_role NOT NULL DEFAULT 'OPERATOR',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS post_offices (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        office_code VARCHAR(20) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
        longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS routes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        route_code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        active_contract_id UUID NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS contracts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        route_id UUID NOT NULL REFERENCES routes(id) ON DELETE RESTRICT,
        contract_number VARCHAR(100) NOT NULL,
        monthly_fee NUMERIC(12, 2) NOT NULL CHECK (monthly_fee >= 0),
        vendor_name VARCHAR(255) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        vehicle_count INT NOT NULL DEFAULT 1 CHECK (vehicle_count >= 1),
        daily_distance_km NUMERIC(10, 2) NOT NULL CHECK (daily_distance_km >= 0),
        employer_name VARCHAR(255) NOT NULL,
        contract_type contract_type NOT NULL DEFAULT 'WITH_CONTRACT',
        pdf_file_path TEXT NULL,
        status contract_status NOT NULL DEFAULT 'ACTIVE',
        replaced_by_contract_id UUID NULL REFERENCES contracts(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_contract_dates CHECK (end_date >= start_date)
    );

    BEGIN
        ALTER TABLE routes
            ADD CONSTRAINT fk_routes_active_contract
            FOREIGN KEY (active_contract_id) REFERENCES contracts(id) ON DELETE SET NULL;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    CREATE TABLE IF NOT EXISTS contract_vehicles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
        license_plate VARCHAR(50) NOT NULL,
        vehicle_type VARCHAR(100) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS contract_stops (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
        post_office_id UUID NOT NULL REFERENCES post_offices(id) ON DELETE RESTRICT,
        schedule_no INT NOT NULL DEFAULT 1 CHECK (schedule_no >= 1),
        schedule_name VARCHAR(100) NOT NULL DEFAULT 'ตารางที่ 1',
        stop_order INT NOT NULL CHECK (stop_order >= 1),
        direction stop_direction NOT NULL DEFAULT 'OUTBOUND',
        arrival_time TIME NULL,
        departure_time TIME NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_contract_schedule_stop_order UNIQUE (contract_id, schedule_no, direction, stop_order)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
        username VARCHAR(100) NOT NULL,
        user_role VARCHAR(30) NOT NULL,
        action VARCHAR(64) NOT NULL,
        entity_type VARCHAR(50) NOT NULL,
        entity_id TEXT NULL,
        summary TEXT NOT NULL,
        details JSONB NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- ==========================================
    -- 3. Views
    -- ==========================================
    CREATE OR REPLACE VIEW v_contracts_summary AS
    SELECT
        c.*,
        r.route_code,
        r.name AS route_name,
        EXTRACT(YEAR FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT AS duration_years,
        EXTRACT(MONTH FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT AS duration_months,
        (
            EXTRACT(YEAR FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT * 12 +
            EXTRACT(MONTH FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT
        ) AS total_months,
        (
            c.monthly_fee * (
                EXTRACT(YEAR FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT * 12 +
                EXTRACT(MONTH FROM AGE(c.end_date + INTERVAL '1 day', c.start_date))::INT
            )
        )::NUMERIC(14, 2) AS total_contract_fee,
        (c.daily_distance_km * 30)::NUMERIC(12, 2) AS monthly_distance_km
    FROM contracts c
    JOIN routes r ON r.id = c.route_id;

    -- ==========================================
    -- 4. Indexes
    -- ==========================================
    CREATE INDEX IF NOT EXISTS idx_post_offices_lat_lng ON post_offices (latitude, longitude);
    CREATE INDEX IF NOT EXISTS idx_contracts_route_id ON contracts (route_id);
    CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts (status);
    CREATE INDEX IF NOT EXISTS idx_contracts_dates ON contracts (start_date, end_date);
    CREATE INDEX IF NOT EXISTS idx_contract_vehicles_contract_id ON contract_vehicles (contract_id);
    CREATE INDEX IF NOT EXISTS idx_contract_stops_contract_id ON contract_stops (contract_id, schedule_no, direction, stop_order);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);

    -- ==========================================
    -- 5. Triggers
    -- ==========================================
    CREATE OR REPLACE FUNCTION trigger_set_updated_at()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS '
    BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
    END;
    ';

    DROP TRIGGER IF EXISTS set_updated_at_users ON users;
    CREATE TRIGGER set_updated_at_users
        BEFORE UPDATE ON users
        FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

    DROP TRIGGER IF EXISTS set_updated_at_post_offices ON post_offices;
    CREATE TRIGGER set_updated_at_post_offices
        BEFORE UPDATE ON post_offices
        FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

    DROP TRIGGER IF EXISTS set_updated_at_routes ON routes;
    CREATE TRIGGER set_updated_at_routes
        BEFORE UPDATE ON routes
        FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

    DROP TRIGGER IF EXISTS set_updated_at_contracts ON contracts;
    CREATE TRIGGER set_updated_at_contracts
        BEFORE UPDATE ON contracts
        FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
END $$;
