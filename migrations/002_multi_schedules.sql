-- Support multiple arrival/departure schedules per contract
ALTER TABLE contract_stops
    ADD COLUMN IF NOT EXISTS schedule_no INT NOT NULL DEFAULT 1 CHECK (schedule_no >= 1),
    ADD COLUMN IF NOT EXISTS schedule_name VARCHAR(100) NOT NULL DEFAULT 'ตารางที่ 1';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_contract_stop_order'
    ) THEN
        ALTER TABLE contract_stops DROP CONSTRAINT uq_contract_stop_order;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_contract_schedule_stop_order'
    ) THEN
        ALTER TABLE contract_stops
            ADD CONSTRAINT uq_contract_schedule_stop_order
            UNIQUE (contract_id, schedule_no, direction, stop_order);
    END IF;
END $$;

DROP INDEX IF EXISTS idx_contract_stops_contract_id;
CREATE INDEX IF NOT EXISTS idx_contract_stops_contract_id
    ON contract_stops (contract_id, schedule_no, direction, stop_order);

