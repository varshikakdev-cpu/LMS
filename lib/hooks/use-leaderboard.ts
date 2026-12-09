"use client";

import { useCallback, useState } from "react";

export interface LeaderboardEntry {
    rank: number;
    user_id: string;
    full_name: string | null;
    avatar_url: string | null;
    username: string | null;
    xp: number;
    level: number;
    current_streak: number;
}

export function useLeaderboard() {
    const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
    const [loading, setLoading] = useState(false);

    const fetchLeaderboard = useCallback(async (timeframe: "weekly" | "monthly" | "all_time" = "weekly", limit = 5) => {
        try {
            setLoading(true);
            const response = await globalThis.fetch(
                `/api/gamification/leaderboard?timeframe=${encodeURIComponent(timeframe)}&limit=${limit}`,
                { credentials: "same-origin" }
            );

            if (!response.ok) {
                setLeaderboard([]);
                return;
            }

            const data = (await response.json()) as LeaderboardEntry[];
            setLeaderboard(data);
        } catch {
            setLeaderboard([]);
        } finally {
            setLoading(false);
        }
    }, []);

    return { leaderboard, loading, fetch: fetchLeaderboard };
}
