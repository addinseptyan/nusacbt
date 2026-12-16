-- Palet default berganti ke Netral. Zamrud dan palet lain tetap tersedia sebagai pilihan.
ALTER TABLE app_settings ALTER COLUMN color_palette SET DEFAULT 'netral';

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'app_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%color_palette%'
  LOOP
    EXECUTE format('ALTER TABLE app_settings DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE app_settings
  ADD CONSTRAINT app_settings_color_palette_check
  CHECK (color_palette IN ('netral', 'emerald', 'indigo', 'blue', 'violet', 'rose', 'amber'));

UPDATE app_settings SET color_palette = 'netral' WHERE id = 1;
