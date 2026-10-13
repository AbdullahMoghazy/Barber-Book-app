-- ============================================================
-- Shortcut App — Seed Data (MOVED)
--
-- This file has been moved to supabase/seed.sql, which is the
-- correct location for seed data per Supabase conventions.
-- Seed data does not belong in numbered migrations because it
-- is not a schema change and should not be replayed on upgrades.
--
-- If this migration has already been applied to your database,
-- the data is already present. For fresh environments, Supabase
-- CLI will run supabase/seed.sql automatically after migrations.
-- ============================================================

-- ─── Shops ───────────────────────────────────────────────────────────────────

insert into shops (id, name, location, lat, lng, rating, review_count, price_range, zahma, hours, image_url, gender, is_active)
values
  ('a1b2c3d4-0001-0001-0001-000000000001', 'Zizo',               'Maadi',     30.0322, 31.2529, 4.8, 128, '300', 'Low',    '10:00 – 22:00', 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=400&h=200&fit=crop', 'male',   true),
  ('a1b2c3d4-0002-0002-0002-000000000002', 'El Sagheer',         'Dokki',     30.0380, 31.2100, 4.6,  94, '200', 'Medium', '11:00 – 23:00', 'https://images.unsplash.com/photo-1562004760-aceed7bb0fe3?w=400&h=200&fit=crop', 'male',   true),
  ('a1b2c3d4-0003-0003-0003-000000000003', 'Nady Regaly el Sery','Zamalek',   30.0659, 31.2222, 4.9, 210, '500', 'High',   '10:00 – 22:00', 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=400&h=200&fit=crop', 'male',   false),
  ('a1b2c3d4-0004-0004-0004-000000000004', 'Cuts',               'Nasr City', 30.0522, 31.3400, 4.4,  56, '250', 'Low',    '09:00 – 21:00', 'https://images.unsplash.com/photo-1622296089863-9a4bf0b6c8b3?w=400&h=200&fit=crop', 'male',   true),
  ('a1b2c3d4-0005-0005-0005-000000000005', 'Gloss Studio',       'Zamalek',   30.0665, 31.2230, 4.9, 182, '800', 'Low',    '10:00 – 21:00', 'https://images.unsplash.com/photo-1560066984-138dadb4c035?w=400&h=200&fit=crop', 'female', true),
  ('a1b2c3d4-0006-0006-0006-000000000006', 'Velvet Beauty',      'Maadi',     30.0330, 31.2540, 4.7, 143, '600', 'Medium', '09:00 – 22:00', 'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=400&h=200&fit=crop', 'female', true),
  ('a1b2c3d4-0007-0007-0007-000000000007', 'Studio One',         'New Cairo', 30.0200, 31.4700, 4.6,  98, '450', 'Low',    '10:00 – 22:00', 'https://images.unsplash.com/photo-1521590832167-7bcbfaa6381f?w=400&h=200&fit=crop', 'unisex', true)
on conflict (id) do nothing;

-- ─── Barbers ─────────────────────────────────────────────────────────────────

insert into barbers (id, shop_id, name, photo_url, rating, review_count, specialties, gender_filter, avail_label, avail_days, avail_slots, is_active)
values
  -- Zizo (male)
  ('b0000001-0001-0001-0001-000000000001', 'a1b2c3d4-0001-0001-0001-000000000001', 'Hassan Abouelezz', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop', 4.9, 42, ARRAY['Fade','Beard Fade','Hair coloring'],          'male', 'Today',     'Mon–Sun', ARRAY['11:00','12:30','15:00','17:30'], true),
  ('b0000001-0001-0001-0001-000000000002', 'a1b2c3d4-0001-0001-0001-000000000001', 'Farouk Farouk',    'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop', 4.7, 28, ARRAY['Clean cut','Beard Fade','Hair treatment'],       'male', 'Today',     'Tue–Sun', ARRAY['13:00','16:00','18:00'],         true),

  -- El Sagheer (male)
  ('b0000002-0002-0002-0002-000000000001', 'a1b2c3d4-0002-0002-0002-000000000002', 'Seif',             'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop', 4.8, 36, ARRAY['Taper','Hair coloring'],                        'male', 'Today',     'Mon–Sat', ARRAY['10:30','12:00','14:30','19:00'], true),
  ('b0000002-0002-0002-0002-000000000002', 'a1b2c3d4-0002-0002-0002-000000000002', 'Youssef Adel',     'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop', 4.5, 19, ARRAY['Beard trim','Tapers','Hair treatment'],          'male', 'Today',     'Mon–Sun', ARRAY['11:30','15:00'],                 true),

  -- Nady Regaly el Sery (male)
  ('b0000003-0003-0003-0003-000000000001', 'a1b2c3d4-0003-0003-0003-000000000003', 'Karim Hany',       'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop', 5.0, 67, ARRAY['Premium cut','Hot towel shave','Line up'],       'male', 'Next open', 'Tue–Sun', ARRAY['10:00','12:00','14:00'],         true),

  -- Cuts (male)
  ('b0000004-0004-0004-0004-000000000001', 'a1b2c3d4-0004-0004-0004-000000000004', 'Youssef Khalil',   'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop', 4.4, 23, ARRAY['Fade','Afro','Line up'],                        'male', 'Today',     'Mon–Fri', ARRAY['09:30','11:00','13:00','15:30'], true),

  -- Gloss Studio (female)
  ('b0000005-0005-0005-0005-000000000001', 'a1b2c3d4-0005-0005-0005-000000000005', 'Nour',             'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop', 4.9, 88, ARRAY['Keratin','Blowout','Highlights'],                'female', 'Today',   'Mon–Sun', ARRAY['10:00','12:00','14:00','16:00'], true),
  ('b0000005-0005-0005-0005-000000000002', 'a1b2c3d4-0005-0005-0005-000000000005', 'Mona',             'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop', 4.8, 61, ARRAY['Balayage','Haircut','Hair treatment'],           'female', 'Today',   'Tue–Sun', ARRAY['11:00','13:30','15:00','17:30'], true),

  -- Velvet Beauty (female)
  ('b0000006-0006-0006-0006-000000000001', 'a1b2c3d4-0006-0006-0006-000000000006', 'Dina',             'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop', 4.7, 55, ARRAY['Manicure','Pedicure','Gel nails'],               'female', 'Today',   'Mon–Sat', ARRAY['10:00','12:00','14:00','16:00','18:00'], true),

  -- Studio One (unisex)
  ('b0000007-0007-0007-0007-000000000001', 'a1b2c3d4-0007-0007-0007-000000000007', 'Khaled',           'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop', 4.6, 41, ARRAY['Haircut','Hair coloring','Hair treatment'],      'male',   'Today',   'Mon–Sun', ARRAY['10:00','12:00','14:00','16:00'], true)
on conflict (id) do nothing;
