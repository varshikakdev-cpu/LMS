-- Profile background banner URL column + public profile-media bucket
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS banner_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-media',
  'profile-media',
  true,
  5242880, -- 5MB
  ARRAY['image/jpeg', 'image/png', 'image/gif', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for profile media" ON storage.objects;
CREATE POLICY "Public read access for profile media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'profile-media');

DROP POLICY IF EXISTS "Users upload own profile media" ON storage.objects;
CREATE POLICY "Users upload own profile media"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'profile-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS "Users update own profile media" ON storage.objects;
CREATE POLICY "Users update own profile media"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'profile-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS "Users delete own profile media" ON storage.objects;
CREATE POLICY "Users delete own profile media"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'profile-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );
