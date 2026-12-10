-- Clean import script for DBeaver localhost:5432/postal_logistics
BEGIN;

INSERT INTO public.post_offices (id, office_code, name, latitude, longitude, created_at, updated_at) VALUES
  ('6c416908-679a-44f2-bdd8-9272888119db', '60010', 'ศป.นครสวรรค์', 15.668214687564186, 100.12827641585665, '2026-12-09 19:48:59.782104+07', '2026-12-09 19:48:59.782104+07'),
  ('241239a2-d672-4acc-af10-a88f30e28a0e', '61000', 'ปจ.อุทัยธานี', 15.378264172963988, 100.03382909726956, '2026-12-09 19:49:55.618714+07', '2026-12-09 19:49:55.618714+07'),
  ('2ea2ffd2-b7fb-45de-a4f4-a49b0fa0c74f', '60130', 'ปณ.พยุหะคีรี', 15.45582314, 100.1428598, '2026-12-09 19:50:15.534519+07', '2026-12-09 19:50:15.534519+07')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.routes (id, route_code, name, active_contract_id, created_at, updated_at) VALUES
  ('52ba3ea2-1897-46a0-ae0e-59cf5a4bd43d', '1', 'ศป.นครสวรรค์ - ปจ.อุทัยธานี', NULL, '2026-12-09 19:50:34.42965+07', '2026-12-09 19:55:02.871111+07')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.contracts (id, route_id, contract_number, monthly_fee, vendor_name, start_date, end_date, vehicle_count, daily_distance_km, employer_name, contract_type, pdf_file_path, status, replaced_by_contract_id, created_at, updated_at) VALUES
  ('bf17d1f7-50b2-4040-ba18-6e2e1519829a', '52ba3ea2-1897-46a0-ae0e-59cf5a4bd43d', 'ศป.นว.17/2567', 51811.00, 'บจก.เอส แอค เค กรุ๊ป เอ็กซ์เพรส', '2024-12-01', '2026-11-30', 1, 100.00, 'บริษัท ไปรษณีย์ไทย จำกัด (ปณท)', 'WITH_CONTRACT', NULL, 'ACTIVE', NULL, '2026-12-09 19:55:02.871111+07', '2026-12-09 19:55:02.871111+07')
ON CONFLICT (id) DO NOTHING;

UPDATE public.routes
SET active_contract_id = 'bf17d1f7-50b2-4040-ba18-6e2e1519829a'
WHERE id = '52ba3ea2-1897-46a0-ae0e-59cf5a4bd43d';

INSERT INTO public.contract_vehicles (id, contract_id, license_plate, vehicle_type, created_at) VALUES
  ('c5b198aa-b27b-4cf8-aed1-510d0f38ed76', 'bf17d1f7-50b2-4040-ba18-6e2e1519829a', '71-3287 นครราชสีมี', '6 ล้อ 4 ตัน', '2026-12-09 19:55:02.871111+07')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.contract_stops (id, contract_id, post_office_id, stop_order, direction, arrival_time, departure_time, created_at) VALUES
  ('a5b52277-bc0e-4418-9604-44e0cb095c1b', 'bf17d1f7-50b2-4040-ba18-6e2e1519829a', '6c416908-679a-44f2-bdd8-9272888119db', 1, 'OUTBOUND', '16:30:00', '19:54:00', '2026-12-09 19:55:02.871111+07'),
  ('f827376f-5d26-4024-88c8-a88bd4e5cea9', 'bf17d1f7-50b2-4040-ba18-6e2e1519829a', '2ea2ffd2-b7fb-45de-a4f4-a49b0fa0c74f', 2, 'OUTBOUND', '19:54:00', '19:54:00', '2026-12-09 19:55:02.871111+07'),
  ('aebb7a8b-f03d-4965-a522-4d3aabe16add', 'bf17d1f7-50b2-4040-ba18-6e2e1519829a', '241239a2-d672-4acc-af10-a88f30e28a0e', 3, 'OUTBOUND', '17:00:00', '17:00:00', '2026-12-09 19:55:02.871111+07')
ON CONFLICT (id) DO NOTHING;

COMMIT;
