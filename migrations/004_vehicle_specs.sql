-- Add cargo volume (cubic meters, regulatory minimum) and normal-route fuel consumption (km/L)
-- to contract_vehicles for fleet cost analytics.

ALTER TABLE contract_vehicles
    ADD COLUMN IF NOT EXISTS cargo_volume_m3 NUMERIC(8, 2) NULL,
    ADD COLUMN IF NOT EXISTS fuel_consumption_km_per_l NUMERIC(6, 2) NULL;

UPDATE contract_vehicles
SET
    cargo_volume_m3 = COALESCE(
        cargo_volume_m3,
        CASE regexp_replace(COALESCE(vehicle_type, ''), '\s+', '', 'g')
            WHEN '6ล้อ6ตัน' THEN 39.74
            WHEN '6ล้อ4ตัน' THEN 22.57
            WHEN '6ล้อ2ตัน' THEN 11.52
            WHEN '4ล้อ2ตัน' THEN 7.86
            WHEN '4ล้อ1ตัน' THEN 6.12
            ELSE NULL
        END
    ),
    fuel_consumption_km_per_l = COALESCE(
        fuel_consumption_km_per_l,
        CASE regexp_replace(COALESCE(vehicle_type, ''), '\s+', '', 'g')
            WHEN '6ล้อ6ตัน' THEN 5.00
            WHEN '6ล้อ4ตัน' THEN 7.00
            WHEN '6ล้อ2ตัน' THEN 8.00
            WHEN '4ล้อ2ตัน' THEN 8.00
            WHEN '4ล้อ1ตัน' THEN 12.00
            ELSE NULL
        END
    )
WHERE cargo_volume_m3 IS NULL OR fuel_consumption_km_per_l IS NULL;

