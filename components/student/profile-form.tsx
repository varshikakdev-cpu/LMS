"use client";

import { useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { updateProfile, uploadProfileMedia } from "@/app/[locale]/dashboard/student/profile/actions";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { IconCamera, IconDeviceFloppy, IconLoader2, IconPhoto, IconTrash } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { cn } from '@/lib/utils';
import type { Database } from '@/lib/database.types';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

type ProfileRow = Database['public']['Tables']['profiles']['Row']

interface ProfileFormProps {
    profile: Pick<ProfileRow, 'full_name' | 'username' | 'website' | 'bio'> &
        Partial<Pick<ProfileRow, 'avatar_url' | 'banner_url'>> | null;
}

export function ProfileForm({ profile }: ProfileFormProps) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [uploadingKind, setUploadingKind] = useState<'avatar' | 'banner' | null>(null);
    const [avatarUrl, setAvatarUrl] = useState<string>(profile?.avatar_url ?? '');
    const [bannerUrl, setBannerUrl] = useState<string>(profile?.banner_url ?? '');
    const avatarInputRef = useRef<HTMLInputElement>(null);
    const bannerInputRef = useRef<HTMLInputElement>(null);
    // Constraint failures on `username` (too short, already taken) are expected
    // input errors, so they render next to the field instead of being thrown out
    // of the action as an unhandled Server Action error (LMS-FRONT-9E).
    const [usernameError, setUsernameError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);
    const t = useTranslations('components.profileForm');

    const initials = (profile?.full_name?.trim() || profile?.username?.trim() || 'U')
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase();

    async function handleFileUpload(kind: 'avatar' | 'banner', event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setUploadingKind(kind);
        try {
            const fd = new FormData();
            fd.set('kind', kind);
            fd.set('file', file);
            const res = await uploadProfileMedia(fd);
            if (!res.success) {
                toast.error(res.error);
                return;
            }
            if (kind === 'avatar') setAvatarUrl(res.url);
            else setBannerUrl(res.url);

            await createClient().auth.refreshSession();
            router.refresh();
            toast.success(kind === 'avatar' ? 'Profile photo updated.' : 'Background banner updated.');
        } catch {
            toast.error('Upload failed. Please try again.');
        } finally {
            setUploadingKind(null);
        }
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (isPending) return;
        const formData = new FormData(event.currentTarget);
        // A function-valued form action resets uncontrolled inputs when it
        // resolves, including caught failures. Keep drafts until the save settles.
        setFeedback(null);
        startTransition(async () => {
            setUsernameError(null);
            try {
                const result = await updateProfile(formData);
                if (result.success) {
                    await createClient().auth.refreshSession();
                    router.refresh();
                    setFeedback({ success: true, message: t('success') });
                    toast.success(t('success'));
                    return;
                }
                const message = t(`errors.${result.code}`);
                setFeedback({ success: false, message });
                if (result.field === 'username') setUsernameError(message);
                toast.error(message);
            } catch {
                // Network/deployment-skew failures only — constraint errors come
                // back as a result above.
                setFeedback({ success: false, message: t('error') });
                toast.error(t('error'));
            }
        });
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-6" aria-busy={isPending || uploadingKind !== null}>
            <input type="hidden" name="avatar_url" value={avatarUrl} />
            <input type="hidden" name="banner_url" value={bannerUrl} />

            {/* Profile Background Banner & Avatar */}
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
                <div className="relative h-32 sm:h-40 w-full bg-gradient-to-r from-primary/20 via-primary/10 to-muted/50 overflow-hidden">
                    {bannerUrl ? (
                        <img
                            src={bannerUrl}
                            alt="Profile background banner"
                            className="h-full w-full object-cover"
                        />
                    ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
                            No background banner set
                        </div>
                    )}

                    <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <input
                            ref={bannerInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="hidden"
                            onChange={(e) => handleFileUpload('banner', e)}
                        />
                        <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={uploadingKind !== null}
                            onClick={() => bannerInputRef.current?.click()}
                            className="gap-1.5 bg-background/90 backdrop-blur-sm shadow-sm hover:bg-background"
                            data-testid="upload-profile-banner-btn"
                        >
                            {uploadingKind === 'banner' ? (
                                <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <IconPhoto className="h-3.5 w-3.5" />
                            )}
                            {bannerUrl ? 'Change Banner' : 'Upload Banner'}
                        </Button>
                        {bannerUrl && (
                            <Button
                                type="button"
                                size="xs"
                                variant="secondary"
                                disabled={uploadingKind !== null}
                                onClick={() => setBannerUrl('')}
                                aria-label="Remove background banner"
                                className="bg-background/90 text-destructive backdrop-blur-sm shadow-sm hover:bg-background"
                                data-testid="remove-profile-banner-btn"
                            >
                                <IconTrash className="h-3.5 w-3.5" />
                            </Button>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-5 -mt-10 relative z-10">
                    <div className="flex items-end gap-4">
                        <div className="relative h-20 w-20 rounded-full ring-4 ring-card bg-muted overflow-hidden flex items-center justify-center shrink-0 shadow-sm">
                            {avatarUrl ? (
                                <img
                                    src={avatarUrl}
                                    alt={profile?.full_name ?? 'Profile photo'}
                                    className="h-full w-full object-cover"
                                />
                            ) : (
                                <span className="text-xl font-bold text-muted-foreground">{initials}</span>
                            )}
                        </div>
                        <div className="pt-10 pb-0.5 space-y-1">
                            <p className="text-sm font-semibold text-foreground">
                                {profile?.full_name || profile?.username || 'Your Profile'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    ref={avatarInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp,image/gif"
                                    className="hidden"
                                    onChange={(e) => handleFileUpload('avatar', e)}
                                />
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    disabled={uploadingKind !== null}
                                    onClick={() => avatarInputRef.current?.click()}
                                    className="gap-1.5"
                                    data-testid="upload-profile-avatar-btn"
                                >
                                    {uploadingKind === 'avatar' ? (
                                        <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <IconCamera className="h-3.5 w-3.5" />
                                    )}
                                    {avatarUrl ? 'Change Photo' : 'Upload Photo'}
                                </Button>
                                {avatarUrl && (
                                    <Button
                                        type="button"
                                        size="xs"
                                        variant="ghost"
                                        disabled={uploadingKind !== null}
                                        onClick={() => setAvatarUrl('')}
                                        className="text-destructive hover:text-destructive"
                                        data-testid="remove-profile-avatar-btn"
                                    >
                                        Remove
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <FieldGroup className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Field className="gap-2">
                    <FieldLabel htmlFor="full_name" className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                        {t('fullName')}
                    </FieldLabel>
                    <Input
                        id="full_name"
                        name="full_name"
                        defaultValue={profile?.full_name ?? ''}
                        placeholder={t('placeholders.fullName')}
                        className="rounded-xl border-muted/30 focus:border-primary/50"
                    />
                </Field>
                <Field className="gap-2">
                    <FieldLabel htmlFor="username" className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                        {t('username')}
                    </FieldLabel>
                    <Input
                        id="username"
                        name="username"
                        defaultValue={profile?.username ?? ''}
                        placeholder={t('placeholders.username')}
                        minLength={3}
                        aria-invalid={usernameError ? true : undefined}
                        aria-describedby={usernameError ? 'username-error' : undefined}
                        className="rounded-xl border-muted/30 focus:border-primary/50"
                    />
                    {usernameError && (
                        <p id="username-error" role="alert" className="text-xs text-destructive">
                            {usernameError}
                        </p>
                    )}
                </Field>
            </FieldGroup>

            <Field className="gap-2">
                <FieldLabel htmlFor="website" className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                    {t('website')}
                </FieldLabel>
                <Input
                    id="website"
                    name="website"
                    defaultValue={profile?.website ?? ''}
                    placeholder={t('placeholders.website')}
                    className="rounded-xl border-muted/30 focus:border-primary/50"
                />
            </Field>

            <Field className="gap-2">
                <FieldLabel htmlFor="bio" className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                    {t('bio')}
                </FieldLabel>
                <Textarea
                    id="bio"
                    name="bio"
                    defaultValue={profile?.bio ?? ''}
                    placeholder={t('placeholders.bio')}
                    className="rounded-xl border-muted/30 focus:border-primary/50 min-h-[120px] resize-none"
                />
            </Field>

            <div className="pt-4">
                {feedback && (
                    <p role={feedback.success ? 'status' : 'alert'} className={cn('mb-3 text-sm', feedback.success ? 'text-success' : 'text-destructive')}>
                        {feedback.message}
                    </p>
                )}
                <Button
                    type="submit"
                    disabled={isPending}
                    className="w-full md:w-auto px-8 h-10 font-semibold gap-2"
                >
                    {isPending ? (
                        <IconLoader2 size={18} className="animate-spin" />
                    ) : (
                        <IconDeviceFloppy size={18} />
                    )}
                    {isPending ? t('saving') : t('save')}
                </Button>
            </div>
        </form>
    );
}
