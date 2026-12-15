-- Optional direct trailer URL used by the featured banner and admin editor.
-- Safe to run after the column was added manually.
ALTER TABLE public.titles
  ADD COLUMN IF NOT EXISTS trailer_url text;
NOTIFY pgrst, 'reload schema';
