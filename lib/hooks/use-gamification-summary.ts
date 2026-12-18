"use client";

import { useCallback, useEffect, useState } from "react";

export interface GamificationFeatures {
    xp: boolean;
    levels: boolean;
    streaks: boolean;
    leaderboard: boolean;
    achievements: boolean;
    store: boolean;
    custom_achievements: boolean;
    custom_store: boolean;
}

export interface GamificationSummary {
    total_xp: number;
    level: number;
    level_title: string;
    level_icon: string | null;
    xp_progress: {
        current: number;
        required: number;
        percentage: number;
    };
    streak: {
        current: number;
        longest: number;
        freezes_available: number;
        last_activity: string | null;
    };
    coins: number;
    achievements: {
        earned: number;
        total: number;
        recent: unknown[];
        newly_earned: string[];
    };
    recent_xp: { action_type?: string; xp_amount?: number; reference_type?: string; created_at?: string }[];
    features: GamificationFeatures;
}

// Shared module-level cache + subscriber set so multiple widgets mounting on the
// same page (/dashboard/student, /profile) share a single network request.
let cachedSummary: GamificationSummary | null = null;
let cachedAt = 0;
let inFlightPromise: Promise<GamificationSummary | null> | null = null;
const CACHE_TTL_MS = 15_000;
const subscribers = new Set<(value: GamificationSummary | null) => void>();

async function loadGamificationSummary(force = false): Promise<GamificationSummary | null> {
    const now = Date.now();
    if (!force && cachedSummary && now - cachedAt < CACHE_TTL_MS) {
        return cachedSummary;
    }
    if (!force && inFlightPromise) {
        return inFlightPromise;
    }

    inFlightPromise = (async () => {
        try {
            const response = await fetch("/api/gamification/summary", {
                credentials: "same-origin",
            });
            if (!response.ok) {
                return null;
            }
            const data = (await response.json()) as GamificationSummary;
            cachedSummary = data;
            cachedAt = Date.now();
            subscribers.forEach((cb) => cb(data));
            return data;
        } catch {
            return null;
        } finally {
            inFlightPromise = null;
        }
    })();

    return inFlightPromise;
}

export function useGamificationSummary() {
    const [summary, setSummary] = useState<GamificationSummary | null>(() => cachedSummary);
    const [loading, setLoading] = useState(() => !cachedSummary);
    const [error] = useState<Error | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        const data = await loadGamificationSummary(true);
        setSummary(data);
        setLoading(false);
    }, []);

    useEffect(() => {
        let active = true;
        const listener = (val: GamificationSummary | null) => {
            if (active) setSummary(val);
        };
        subscribers.add(listener);

        loadGamificationSummary(false).then((data) => {
            if (!active) return;
            if (data) setSummary(data);
            setLoading(false);
        });

        return () => {
            active = false;
            subscribers.delete(listener);
        };
    }, []);

    return { summary, loading, error, refresh };
}
