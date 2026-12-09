-- Storage bucket for course trailer and lesson videos uploaded directly by teachers/admins.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'lesson-videos',
  'lesson-videos',
  true,
  52428800, -- 50MB (matches Supabase local/default file_size_limit)
  ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']
)
ON CONFLICT (id) DO NOTHING;

-- Public read so course trailers & lesson <video> players stream cleanly.
DROP POLICY IF EXISTS "Public read access for lesson videos" ON storage.objects;
CREATE POLICY "Public read access for lesson videos"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'lesson-videos');

-- Staff (teacher/admin) can upload only inside their own tenant folder (`<tenant_id>/<file>`).
DROP POLICY IF EXISTS "Staff upload lesson videos into their school folder" ON storage.objects;
CREATE POLICY "Staff upload lesson videos into their school folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lesson-videos'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_staff_of(((storage.foldername(name))[1])::uuid)
  );

-- Staff (teacher/admin) can delete videos inside their own tenant folder.
DROP POLICY IF EXISTS "Staff delete lesson videos in their school folder" ON storage.objects;
CREATE POLICY "Staff delete lesson videos in their school folder"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'lesson-videos'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_staff_of(((storage.foldername(name))[1])::uuid)
  );
