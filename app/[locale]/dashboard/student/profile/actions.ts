"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { getCurrentUserId } from '@/lib/supabase/tenant'

const PROFILE_MEDIA_BUCKET = 'profile-media'
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
const MAX_MEDIA_BYTES = 5 * 1024 * 1024

/** `profiles.username` carries CHECK `username_length` (>= 3 chars) and a UNIQUE
 *  constraint. Both used to reach the user as a raw Postgres message thrown out
 *  of the action — which Next reports as an unhandled Server Action error
 *  (LMS-FRONT-9E) instead of a form validation message. Validate here and return
 *  the failure so the form can show it. */
const USERNAME_MIN_LENGTH = 3

export type UpdateProfileResult =
    | { success: true }
    | { success: false; field?: 'username'; code: 'unauthorized' | 'username_too_short' | 'username_taken' | 'unknown' }

/** Trim, and treat a cleared field as NULL rather than `''` — an empty string
 *  fails `username_length`, while NULL is allowed by both constraints. */
function optional(value: FormDataEntryValue | null): string | null {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    return trimmed.length > 0 ? trimmed : null
}

export async function updateProfile(formData: FormData): Promise<UpdateProfileResult> {
    const supabase = await createClient();
    const userId = await getCurrentUserId()
    if (!userId) return { success: false, code: 'unauthorized' }

    const full_name = optional(formData.get("full_name"));
    const username = optional(formData.get("username"));
    const website = optional(formData.get("website"));
    const bio = optional(formData.get("bio"));
    const hasAvatarField = formData.has("avatar_url");
    const hasBannerField = formData.has("banner_url");
    const avatar_url = optional(formData.get("avatar_url"));
    const banner_url = optional(formData.get("banner_url"));

    if (username !== null && username.length < USERNAME_MIN_LENGTH) {
        return { success: false, field: 'username', code: 'username_too_short' }
    }

    const updatePayload: Record<string, string | null> = {
        full_name,
        username,
        website,
        bio,
        ...(hasAvatarField ? { avatar_url } : {}),
        ...(hasBannerField ? { banner_url } : {}),
    }

    let { data, error } = await supabase
        .from("profiles")
        .update(updatePayload)
        .eq("id", userId)
        .select('id')
        .maybeSingle();

    // Graceful fallback if banner_url migration has not yet been pushed on a remote DB
    if (error && hasBannerField && error.message?.includes('banner_url')) {
        delete updatePayload.banner_url;
        const retry = await supabase
            .from("profiles")
            .update(updatePayload)
            .eq("id", userId)
            .select('id')
            .maybeSingle();
        data = retry.data;
        error = retry.error;
    }

    if (error) {
        // 23505 = unique_violation on profiles_username_key; 23514 = the
        // username_length CHECK, still possible if the constraint tightens.
        if (error.code === '23505') return { success: false, field: 'username', code: 'username_taken' }
        if (error.code === '23514') return { success: false, field: 'username', code: 'username_too_short' }
        return { success: false, code: 'unknown' }
    }

    // An UPDATE can match no rows without an error (missing profile or RLS).
    // Only acknowledge a save after PostgREST confirms the caller's row changed.
    if (!data) return { success: false, code: 'unknown' }

    // Keep auth user_metadata in sync so UserNav, CurrentUserAvatar, and
    // fallback banner rendering reflect changes immediately.
    await supabase.auth.updateUser({
        data: {
            full_name: full_name ?? '',
            ...(hasAvatarField ? { avatar_url } : {}),
            ...(hasBannerField ? { banner_url } : {}),
        },
    })

    revalidatePath('/[locale]/dashboard/student/profile', 'page');
    revalidatePath('/[locale]/dashboard/settings', 'page');
    revalidatePath('/[locale]/dashboard/profile', 'page');
    revalidatePath('/[locale]/dashboard', 'layout');
    revalidatePath('/[locale]/platform/profile', 'page');
    revalidatePath('/[locale]/platform/settings', 'page');
    revalidatePath('/[locale]/platform', 'layout');
    return { success: true };
}

export type UploadProfileMediaResult =
    | { success: true; url: string }
    | { success: false; error: string }

/**
 * Upload a profile avatar or background banner image for the current authenticated
 * user to `profile-media` storage and persist its public URL right away.
 */
export async function uploadProfileMedia(formData: FormData): Promise<UploadProfileMediaResult> {
    const userId = await getCurrentUserId()
    if (!userId) return { success: false, error: 'Unauthorized' }

    const kind = formData.get('kind')
    const file = formData.get('file')
    if (kind !== 'avatar' && kind !== 'banner') {
        return { success: false, error: 'Invalid media type' }
    }
    if (!(file instanceof File) || file.size === 0) {
        return { success: false, error: 'Please select an image file' }
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        return { success: false, error: 'Use a PNG, JPEG, GIF, or WebP image' }
    }
    if (file.size > MAX_MEDIA_BYTES) {
        return { success: false, error: 'Image must be 5 MB or smaller' }
    }

    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : file.type === 'image/gif' ? 'gif' : 'jpg'
    const path = `${userId}/${kind}-${Date.now()}.${ext}`
    const buffer = Buffer.from(await file.arrayBuffer())
    const admin = createAdminClient()

    let { error: uploadError } = await admin.storage
        .from(PROFILE_MEDIA_BUCKET)
        .upload(path, buffer, { contentType: file.type, upsert: true })

    if (uploadError && /bucket|not found/i.test(uploadError.message)) {
        await admin.storage.createBucket(PROFILE_MEDIA_BUCKET, {
            public: true,
            fileSizeLimit: MAX_MEDIA_BYTES,
            allowedMimeTypes: Array.from(ALLOWED_IMAGE_TYPES),
        })
        const retry = await admin.storage
            .from(PROFILE_MEDIA_BUCKET)
            .upload(path, buffer, { contentType: file.type, upsert: true })
        uploadError = retry.error
    }

    if (uploadError) {
        return { success: false, error: uploadError.message || 'Upload failed' }
    }

    const { data: urlData } = admin.storage.from(PROFILE_MEDIA_BUCKET).getPublicUrl(path)
    const publicUrl = urlData.publicUrl

    const supabase = await createClient()
    const col = kind === 'avatar' ? 'avatar_url' : 'banner_url'
    const { error: dbError } = await supabase
        .from('profiles')
        .update({ [col]: publicUrl })
        .eq('id', userId)

    // Still keep user_metadata updated (also acts as fallback if banner_url column isn't migrated yet)
    if (dbError && !(kind === 'banner' && dbError.message?.includes('banner_url'))) {
        return { success: false, error: 'Could not update profile with uploaded image' }
    }

    await supabase.auth.updateUser({
        data: kind === 'avatar' ? { avatar_url: publicUrl } : { banner_url: publicUrl },
    })

    revalidatePath('/[locale]/dashboard/student/profile', 'page')
    revalidatePath('/[locale]/dashboard/profile', 'page')
    revalidatePath('/[locale]/dashboard', 'layout')
    revalidatePath('/[locale]/platform/profile', 'page')
    revalidatePath('/[locale]/platform', 'layout')

    return { success: true, url: publicUrl }
}

export type UpdateShareMilestonesResult = { success: true } | { success: false; code: 'unauthorized' | 'invalid' | 'unknown' }

/** "Share my milestones in the community" (#871). Global, like the profile it
 *  lives on: the milestone triggers read `profiles.share_milestones` in every
 *  school. Written through the caller's own-row UPDATE policy — no service
 *  role. Turning it off stops NEW posts; earlier ones stay until deleted. */
export async function updateShareMilestones(enabled: boolean): Promise<UpdateShareMilestonesResult> {
    if (typeof enabled !== 'boolean') return { success: false, code: 'invalid' }

    const userId = await getCurrentUserId()
    if (!userId) return { success: false, code: 'unauthorized' }

    const supabase = await createClient()
    const { data, error } = await supabase
        .from('profiles')
        .update({ share_milestones: enabled })
        .eq('id', userId)
        .select('id')
        .maybeSingle()

    // No row back = RLS matched nothing, which is a failure, not a no-op.
    if (error || !data) return { success: false, code: 'unknown' }

    revalidatePath('/[locale]/dashboard/student/profile', 'page')
    return { success: true }
}
