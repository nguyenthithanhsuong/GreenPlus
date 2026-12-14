-- GreenPlus local demo catalog. Run ONLY inside supabase_db_GreenPlus with psql.
-- This script is additive and repeatable: it upserts only rows with the fixed IDs below.
-- A pre-existing active non-admin, non-shipper Manager account is required by the store trigger.
-- It does not create users, orders, payments, deliveries, or supplier certifications.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'postgres'
     OR current_user <> 'postgres'
     OR inet_server_addr() IS NOT NULL
     OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
     OR current_setting('data_directory') NOT LIKE '%/var/lib/postgresql/data%' THEN
    RAISE EXCEPTION 'Refusing to seed: this is not the expected local GreenPlus Supabase PostgreSQL 17 Unix-socket connection.';
  END IF;

  IF (SELECT count(*) FROM public.users u
      JOIN public.roles r ON r.role_id = u.role_id
      WHERE r.is_manager IS TRUE
        AND coalesce(r.is_admin,false) IS FALSE
        AND coalesce(r.is_shipper,false) IS FALSE
        AND u.status = 'active') <> 1 THEN
    RAISE EXCEPTION 'Refusing to seed: exactly one active local Manager account (not admin/shipper) is required by the store trigger.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.stores
             WHERE store_id = 'c0000000-0000-4000-8000-000000000001'
               AND name <> 'GreenPlus Demo Thảo Điền') THEN
    RAISE EXCEPTION 'Refusing to seed: the fixed demo store ID is already used by another row.';
  END IF;
END $$;

INSERT INTO public.stores (
  store_id, name, description, address, ward, district, city,
  manager_id, status, opening_time, closing_time
)
SELECT
  'c0000000-0000-4000-8000-000000000001',
  'GreenPlus Demo Thảo Điền',
  'Cửa hàng mô phỏng trên Supabase local; dữ liệu chỉ phục vụ kiểm thử và trình diễn.',
  'Khu vực Thảo Điền (địa chỉ demo local)',
  'Thảo Điền', 'Thủ Đức', 'TP. Hồ Chí Minh',
  u.user_id, 'active', '07:00', '21:00'
FROM public.users u
JOIN public.roles r ON r.role_id = u.role_id
WHERE r.is_manager IS TRUE
  AND coalesce(r.is_admin,false) IS FALSE
  AND coalesce(r.is_shipper,false) IS FALSE
  AND u.status = 'active'
ON CONFLICT (store_id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  address = EXCLUDED.address,
  ward = EXCLUDED.ward,
  district = EXCLUDED.district,
  city = EXCLUDED.city,
  manager_id = EXCLUDED.manager_id,
  status = EXCLUDED.status,
  opening_time = EXCLUDED.opening_time,
  closing_time = EXCLUDED.closing_time;

INSERT INTO public.store_settings (store_id, currency, feature_flags)
VALUES ('c0000000-0000-4000-8000-000000000001', 'VND', '{"demo":true}'::jsonb)
ON CONFLICT (store_id) DO UPDATE SET
  currency = EXCLUDED.currency,
  feature_flags = EXCLUDED.feature_flags,
  updated_at = now();

INSERT INTO public.categories (category_id, store_id, name, description, image_url) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Rau ăn lá', 'Rau xanh tươi dùng cho bữa ăn hằng ngày.', NULL),
  ('c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Củ và quả', 'Các loại củ, quả tươi phù hợp cho món mặn và món canh.', NULL),
  ('c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Trái cây', 'Trái cây tươi dùng ăn trực tiếp hoặc chế biến.', NULL),
  ('c1000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'Nấm', 'Nấm tươi dùng cho món xào, canh và lẩu.', NULL),
  ('c1000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'Rau gia vị', 'Rau thơm và gia vị tươi cho căn bếp.', NULL)
ON CONFLICT (category_id) DO UPDATE SET
  store_id = EXCLUDED.store_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  image_url = EXCLUDED.image_url;

INSERT INTO public.products (
  product_id, category_id, store_id, name, description, unit, image_url, status
) VALUES
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Cải bó xôi', 'Lá mềm, vị dịu; phù hợp nấu canh, xào nhanh hoặc làm sinh tố rau xanh.', 'bó', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Cải ngọt', 'Thân giòn, lá xanh; ngon khi luộc chấm hoặc xào cùng tỏi.', 'bó', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Cải thìa', 'Thân trắng giòn và lá xanh, thích hợp xào nấm hoặc nấu mì.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Rau muống', 'Rau thân rỗng quen thuộc, phù hợp luộc, xào tỏi hoặc nấu canh chua.', 'bó', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Xà lách lolo xanh', 'Lá xoăn mềm, dùng làm salad, cuốn hoặc ăn kèm món chính.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000006', 'c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Cà rốt', 'Củ chắc, vị ngọt nhẹ; tiện dùng cho món hầm, súp và món xào.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Khoai lang mật', 'Thịt vàng cam, vị ngọt bùi khi nướng hoặc hấp.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000008', 'c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Bí đỏ hồ lô', 'Thịt bí dẻo, vị ngọt tự nhiên; phù hợp nấu canh, súp hoặc hấp.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000009', 'c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Dưa leo', 'Quả giòn mát, dùng ăn tươi, làm salad hoặc ăn kèm món cuốn.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000010', 'c1000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'Cà chua', 'Quả chín đỏ, vị chua ngọt cân bằng; dùng nấu sốt, canh và salad.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000011', 'c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Cam sành', 'Cam mọng nước, vị chua ngọt; thích hợp ăn tươi hoặc ép nước.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000012', 'c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Ổi nữ hoàng', 'Ổi giòn, thơm nhẹ; ngon khi ăn tươi cùng muối ớt.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000013', 'c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Thanh long ruột đỏ', 'Thịt quả màu đỏ tím, vị ngọt thanh; dùng ăn tráng miệng hoặc làm sinh tố.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000014', 'c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Chuối già', 'Chuối chín thơm, tiện dùng trực tiếp hoặc chế biến món ăn nhẹ.', 'nải', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000015', 'c1000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'Bơ sáp', 'Thịt bơ dẻo béo, dùng ăn trực tiếp, làm salad hoặc sinh tố.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000016', 'c1000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'Nấm bào ngư xám', 'Nấm dai mềm, phù hợp xào, nấu canh hoặc ăn lẩu.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000017', 'c1000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 'Nấm đùi gà', 'Thân nấm dày, vị ngọt dịu; có thể áp chảo, nướng hoặc xào.', 'kg', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000018', 'c1000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'Hành lá', 'Rau gia vị có mùi thơm nhẹ, dùng nêm canh, cháo và món xào.', 'bó', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000019', 'c1000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'Ngò rí', 'Rau thơm dùng trang trí và tăng hương vị cho món canh, súp.', 'bó', NULL, 'active'),
  ('c2000000-0000-4000-8000-000000000020', 'c1000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 'Ớt chuông đỏ', 'Vị ngọt nhẹ, ít cay; thích hợp xào, nướng hoặc ăn cùng salad.', 'kg', NULL, 'active')
ON CONFLICT (product_id) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  store_id = EXCLUDED.store_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  unit = EXCLUDED.unit,
  image_url = EXCLUDED.image_url,
  status = EXCLUDED.status;

INSERT INTO public.batches (
  batch_id, product_id, store_id, harvest_date, expire_date,
  quantity, status, import_price
) VALUES
  ('c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 5, 24, 'available', 18000),
  ('c3000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 5, 8, 'available', 14000),
  ('c3000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', current_date - 2, current_date + 6, 32, 'available', 22000),
  ('c3000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 4, 4, 'available', 12000),
  ('c3000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 5, 18, 'available', 24000),
  ('c3000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000001', current_date - 4, current_date + 25, 45, 'available', 15000),
  ('c3000000-0000-4000-8000-000000000007', 'c2000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000001', current_date - 5, current_date + 30, 27, 'available', 21000),
  ('c3000000-0000-4000-8000-000000000008', 'c2000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000001', current_date - 3, current_date + 15, 19, 'available', 17000),
  ('c3000000-0000-4000-8000-000000000009', 'c2000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 8, 38, 'available', 16000),
  ('c3000000-0000-4000-8000-000000000010', 'c2000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000001', current_date - 2, current_date + 8, 21, 'available', 20000),
  ('c3000000-0000-4000-8000-000000000011', 'c2000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000001', current_date - 5, current_date + 18, 33, 'available', 26000),
  ('c3000000-0000-4000-8000-000000000012', 'c2000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000001', current_date - 4, current_date + 14, 26, 'available', 19000),
  ('c3000000-0000-4000-8000-000000000013', 'c2000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000001', current_date - 3, current_date + 12, 23, 'available', 28000),
  ('c3000000-0000-4000-8000-000000000014', 'c2000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000001', current_date - 4, current_date + 10, 15, 'available', 22000),
  ('c3000000-0000-4000-8000-000000000015', 'c2000000-0000-4000-8000-000000000015', 'c0000000-0000-4000-8000-000000000001', current_date - 3, current_date + 9, 17, 'available', 42000),
  ('c3000000-0000-4000-8000-000000000016', 'c2000000-0000-4000-8000-000000000016', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 7, 11, 'available', 38000),
  ('c3000000-0000-4000-8000-000000000017', 'c2000000-0000-4000-8000-000000000017', 'c0000000-0000-4000-8000-000000000001', current_date - 2, current_date + 8, 9, 'available', 52000),
  ('c3000000-0000-4000-8000-000000000018', 'c2000000-0000-4000-8000-000000000018', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 4, 13, 'available', 12000),
  ('c3000000-0000-4000-8000-000000000019', 'c2000000-0000-4000-8000-000000000019', 'c0000000-0000-4000-8000-000000000001', current_date - 1, current_date + 5, 7, 'available', 18000),
  ('c3000000-0000-4000-8000-000000000020', 'c2000000-0000-4000-8000-000000000020', 'c0000000-0000-4000-8000-000000000001', current_date - 3, current_date + 12, 22, 'available', 36000)
ON CONFLICT (batch_id) DO UPDATE SET
  product_id = EXCLUDED.product_id,
  store_id = EXCLUDED.store_id,
  harvest_date = EXCLUDED.harvest_date,
  expire_date = EXCLUDED.expire_date,
  quantity = EXCLUDED.quantity,
  status = EXCLUDED.status,
  import_price = EXCLUDED.import_price;

INSERT INTO public.inventory (inventory_id, batch_id, store_id, quantity_available, quantity_reserved)
VALUES
  ('c5000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 24, 0),
  ('c5000000-0000-4000-8000-000000000002', 'c3000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 8, 0),
  ('c5000000-0000-4000-8000-000000000003', 'c3000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 32, 0),
  ('c5000000-0000-4000-8000-000000000004', 'c3000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 4, 0),
  ('c5000000-0000-4000-8000-000000000005', 'c3000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 18, 0),
  ('c5000000-0000-4000-8000-000000000006', 'c3000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000001', 45, 0),
  ('c5000000-0000-4000-8000-000000000007', 'c3000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000001', 27, 0),
  ('c5000000-0000-4000-8000-000000000008', 'c3000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000001', 19, 0),
  ('c5000000-0000-4000-8000-000000000009', 'c3000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', 38, 0),
  ('c5000000-0000-4000-8000-000000000010', 'c3000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000001', 21, 0),
  ('c5000000-0000-4000-8000-000000000011', 'c3000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000001', 33, 0),
  ('c5000000-0000-4000-8000-000000000012', 'c3000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000001', 26, 0),
  ('c5000000-0000-4000-8000-000000000013', 'c3000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000001', 23, 0),
  ('c5000000-0000-4000-8000-000000000014', 'c3000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000001', 15, 0),
  ('c5000000-0000-4000-8000-000000000015', 'c3000000-0000-4000-8000-000000000015', 'c0000000-0000-4000-8000-000000000001', 17, 0),
  ('c5000000-0000-4000-8000-000000000016', 'c3000000-0000-4000-8000-000000000016', 'c0000000-0000-4000-8000-000000000001', 11, 0),
  ('c5000000-0000-4000-8000-000000000017', 'c3000000-0000-4000-8000-000000000017', 'c0000000-0000-4000-8000-000000000001', 9, 0),
  ('c5000000-0000-4000-8000-000000000018', 'c3000000-0000-4000-8000-000000000018', 'c0000000-0000-4000-8000-000000000001', 13, 0),
  ('c5000000-0000-4000-8000-000000000019', 'c3000000-0000-4000-8000-000000000019', 'c0000000-0000-4000-8000-000000000001', 7, 0),
  ('c5000000-0000-4000-8000-000000000020', 'c3000000-0000-4000-8000-000000000020', 'c0000000-0000-4000-8000-000000000001', 22, 0)
ON CONFLICT (inventory_id) DO UPDATE SET
  batch_id = EXCLUDED.batch_id,
  store_id = EXCLUDED.store_id,
  quantity_available = EXCLUDED.quantity_available,
  quantity_reserved = EXCLUDED.quantity_reserved,
  last_updated = now();

INSERT INTO public.prices (price_id, batch_id, store_id, price, date, status)
VALUES
  ('c4000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 32000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000002', 'c3000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 24000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000003', 'c3000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 42000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000004', 'c3000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 18000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000005', 'c3000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000001', 39000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000006', 'c3000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000001', 28000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000007', 'c3000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000001', 36000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000008', 'c3000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000001', 26000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000009', 'c3000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000001', 22000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000010', 'c3000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000001', 29000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000011', 'c3000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000001', 42000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000012', 'c3000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000001', 38000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000013', 'c3000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000001', 52000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000014', 'c3000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000001', 32000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000015', 'c3000000-0000-4000-8000-000000000015', 'c0000000-0000-4000-8000-000000000001', 68000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000016', 'c3000000-0000-4000-8000-000000000016', 'c0000000-0000-4000-8000-000000000001', 85000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000017', 'c3000000-0000-4000-8000-000000000017', 'c0000000-0000-4000-8000-000000000001', 98000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000018', 'c3000000-0000-4000-8000-000000000018', 'c0000000-0000-4000-8000-000000000001', 20000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000019', 'c3000000-0000-4000-8000-000000000019', 'c0000000-0000-4000-8000-000000000001', 22000, current_date, 'active'),
  ('c4000000-0000-4000-8000-000000000020', 'c3000000-0000-4000-8000-000000000020', 'c0000000-0000-4000-8000-000000000001', 79000, current_date, 'active')
ON CONFLICT (price_id) DO UPDATE SET
  batch_id = EXCLUDED.batch_id,
  store_id = EXCLUDED.store_id,
  price = EXCLUDED.price,
  date = EXCLUDED.date,
  status = EXCLUDED.status;

COMMIT;
