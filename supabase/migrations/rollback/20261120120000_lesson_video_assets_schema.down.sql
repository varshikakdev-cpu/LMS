-- Rollback: Milestone 2, Slice 2.4 Lesson Video Assets Schema

DROP TRIGGER IF EXISTS trg_video_asset_lesson_consistency ON public.lesson_video_assets;
DROP FUNCTION IF EXISTS public.check_video_asset_lesson_consistency();

DROP POLICY IF EXISTS "Authors and admins can delete video assets" ON public.lesson_video_assets;
DROP POLICY IF EXISTS "Authors and admins can update video assets" ON public.lesson_video_assets;
DROP POLICY IF EXISTS "Authors and admins can insert video assets" ON public.lesson_video_assets;
DROP POLICY IF EXISTS "Users can view lesson video assets" ON public.lesson_video_assets;

ALTER TABLE IF EXISTS public.lessons DROP COLUMN IF EXISTS video_asset_id;

DROP TABLE IF EXISTS public.lesson_video_assets;
