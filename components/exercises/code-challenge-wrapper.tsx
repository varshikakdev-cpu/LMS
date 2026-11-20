"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    SandpackProvider,
    SandpackLayout,
    SandpackCodeEditor,
    SandpackPreview,
    SandpackFileExplorer,
    SandpackConsole,
    useSandpack
} from "@codesandbox/sandpack-react";
import { Button } from "@/components/ui/button";
import {
    IconPlayerPlay,
    IconCheck,
    IconLoader2,
    IconRotateDot,
    IconEye,
    IconTerminal2,
    IconTestPipe
} from "@tabler/icons-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import ExerciseResultSummary from "@/components/exercises/exercise-result-summary";
import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/database.types";
import {
    normalizeRuntime,
    type VisibleTestCase,
    type CodingLabRuntime
} from "@/lib/exercises/coding-lab-service";

interface CodeChallengeWrapperProps {
    exercise: {
        active_file?: string | null;
        visible_files?: string[] | null;
        runtime_template?: string | null;
        visible_tests?: unknown;
        passing_score?: number | null;
        max_attempts?: number | null;
    };
    files: Record<string, string>;
    exerciseId: number;
    isExerciseCompleted: boolean;
    userId: string;
    /** The student's newest row in exercise_code_student_submissions. */
    savedSubmission?: SavedSubmission | null;
}

interface SavedSubmission {
    id: number;
    submission_code: string;
    files: Json | null;
}

type SaveStatus = "idle" | "saving" | "saved" | "error";
type OutputTab = "preview" | "console" | "tests";

/** How long the editor waits after the last keystroke before saving. */
const AUTOSAVE_DELAY_MS = 1500;

interface CodeEvaluation {
    score: number;
    passed: boolean;
    feedback: string;
    strengths: string[];
    improvements: string[];
    passingScore: number;
    attemptNumber: number | null;
}

/** Every file of the project, path-labelled, as the grader reads it. */
function serializeFiles(files: Record<string, { code: string }>): string {
    return Object.entries(files)
        .map(([path, file]) => `// ── ${path} ──\n${file.code}`)
        .join("\n\n");
}

/** The file both clients treat as "the" code: the native app edits only this one. */
function primaryPath(exercise: CodeChallengeWrapperProps["exercise"], files: Record<string, string>): string | null {
    return exercise.active_file || Object.keys(files)[0] || null;
}

function savedFiles(saved: SavedSubmission | null | undefined): Record<string, string> | null {
    const files = saved?.files;
    if (!files || typeof files !== "object" || Array.isArray(files)) return null;
    return Object.fromEntries(
        Object.entries(files).filter((entry): entry is [string, string] => typeof entry[1] === "string")
    );
}

/**
 * Starter files with the student's saved code laid over them. Files the
 * teacher added after the student last saved still show up. A row from the
 * native app carries only `submission_code`, which is the primary file.
 */
function restoreFiles(
    starter: Record<string, string>,
    saved: SavedSubmission | null | undefined,
    primary: string | null
): Record<string, string> {
    if (!saved) return starter;
    const files = savedFiles(saved);
    if (files) return { ...starter, ...files };
    return primary ? { ...starter, [primary]: saved.submission_code } : starter;
}

/**
 * Saves the student's code as they type (#858), into one row per visit. Only
 * files the student changed or added are stored, so a later edit to an
 * untouched starter file still reaches them.
 */
function useCodeAutosave({
    exerciseId,
    userId,
    starter,
    primary,
    saved,
}: {
    exerciseId: number;
    userId: string;
    starter: Record<string, string>;
    primary: string | null;
    saved: SavedSubmission | null | undefined;
}) {
    const { sandpack } = useSandpack();
    const supabase = useMemo(() => createClient(), []);
    const [status, setStatus] = useState<SaveStatus>("idle");
    // Files Sandpack's template adds on its own (package.json, index.js…) are not the student's.
    const [templatePaths] = useState(() => {
        const known = new Set([...Object.keys(starter), ...Object.keys(savedFiles(saved) ?? {})]);
        return new Set(Object.keys(sandpack.files).filter((path) => !known.has(path)));
    });
    const snapshot = useCallback(
        (files: Record<string, { code: string }>) => {
            const changed: Record<string, string> = {};
            for (const [path, file] of Object.entries(files)) {
                if (templatePaths.has(path)) continue;
                if (file.code !== starter[path]) changed[path] = file.code;
            }
            const code = primary ? (files[primary]?.code ?? starter[primary] ?? "") : "";
            return { changed, code, key: JSON.stringify(changed) };
        },
        [templatePaths, starter, primary]
    );
    const [initialKey] = useState(() => snapshot(sandpack.files).key);

    const rowId = useRef<number | null>(saved?.id ?? null);
    const lastSavedKey = useRef(initialKey);
    const latestFiles = useRef(sandpack.files);
    // One save at a time, so a slow insert never races the next update.
    const queue = useRef<Promise<void>>(Promise.resolve());

    const save = useCallback(() => {
        queue.current = queue.current.then(async () => {
            const { changed, code, key } = snapshot(latestFiles.current);
            if (key === lastSavedKey.current) return;
            setStatus("saving");
            const row = { submission_code: code, files: changed };
            const { data, error } = rowId.current
                ? await supabase.from("exercise_code_student_submissions").update(row).eq("id", rowId.current).select("id").maybeSingle()
                : await supabase
                    .from("exercise_code_student_submissions")
                    .insert({ ...row, exercise_id: exerciseId, user_id: userId })
                    .select("id")
                    .single();
            if (error || !data) {
                setStatus("error");
                return;
            }
            rowId.current = data.id;
            lastSavedKey.current = key;
            setStatus("saved");
        });
        return queue.current;
    }, [snapshot, supabase, exerciseId, userId]);

    useEffect(() => {
        latestFiles.current = sandpack.files;
        const timer = setTimeout(save, AUTOSAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [sandpack.files, save]);

    // The unload flush can't await supabase-js reading the session, so it keeps the token at hand.
    const accessToken = useRef<string | null>(null);
    useEffect(() => {
        supabase.auth.getSession().then(({ data }) => {
            accessToken.current = data.session?.access_token ?? null;
        });
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
            accessToken.current = session?.access_token ?? null;
        });
        return () => data.subscription.unsubscribe();
    }, [supabase]);

    /**
     * Closing or reloading the tab aborts an ordinary request, and supabase-js
     * awaits the session before it even sends one. So the last keystrokes go
     * out synchronously, as a keepalive request the browser finishes on its own.
     */
    const flushOnUnload = useCallback(() => {
        const { changed, code, key } = snapshot(latestFiles.current);
        if (key === lastSavedKey.current) return;
        const body = JSON.stringify(
            rowId.current
                ? { submission_code: code, files: changed }
                : { submission_code: code, files: changed, exercise_id: exerciseId, user_id: userId }
        );
        // Browsers cap keepalive bodies at 64 KB; past that, try the ordinary save.
        if (!accessToken.current || body.length > 60_000) {
            void save();
            return;
        }
        const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/exercise_code_student_submissions`;
        void fetch(rowId.current ? `${base}?id=eq.${rowId.current}` : base, {
            method: rowId.current ? "PATCH" : "POST",
            keepalive: true,
            headers: {
                apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
                Authorization: `Bearer ${accessToken.current}`,
                "Content-Type": "application/json",
                Prefer: "return=minimal",
            },
            body,
        }).catch(() => {});
        lastSavedKey.current = key;
    }, [snapshot, save, exerciseId, userId]);

    // Leaving before the debounce fires would drop the last keystrokes.
    useEffect(() => {
        window.addEventListener("pagehide", flushOnUnload);
        return () => {
            window.removeEventListener("pagehide", flushOnUnload);
            // In-app navigation: the page lives on, so the ordinary save completes.
            void save();
        };
    }, [save, flushOnUnload]);

    return { save, status };
}

const SaveStatusLabel = ({ status }: { status: SaveStatus }) => {
    const t = useTranslations("exercises.code");
    if (status === "idle") return null;
    return (
        <span
            className={status === "error" ? "text-xs text-destructive font-medium" : "text-xs text-muted-foreground"}
            role="status"
            aria-live="polite"
        >
            {status === "saving" ? t("saving") : status === "saved" ? t("saved") : t("saveFailed")}
        </span>
    );
};

const ResetButton = ({
    starter,
    onReset,
}: {
    starter: Record<string, string>;
    onReset: () => void;
}) => {
    const { sandpack } = useSandpack();
    const [confirming, setConfirming] = useState(false);

    const handleReset = () => {
        if (!confirming) {
            setConfirming(true);
            setTimeout(() => setConfirming(false), 3000);
            return;
        }
        for (const [path, content] of Object.entries(starter)) {
            sandpack.updateFile(path, content);
        }
        setConfirming(false);
        onReset();
        toast.info("Reset code to starter files");
    };

    return (
        <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className={confirming ? "text-destructive hover:text-destructive h-7 px-2 text-xs" : "h-7 px-2 text-xs text-muted-foreground hover:text-foreground"}
            title={confirming ? "Click again to confirm reset" : "Reset to starter code"}
            data-testid="reset-code-btn"
        >
            <IconRotateDot size={14} className="mr-1" aria-hidden="true" />
            {confirming ? "Confirm?" : "Reset"}
        </Button>
    );
};

const RunCodeButton = () => {
    const { sandpack } = useSandpack();

    return (
        <Button
            variant="ghost"
            size="sm"
            onClick={() => sandpack.runSandpack()}
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
            title="Run Sandbox Preview"
            data-testid="run-code-btn"
        >
            <IconPlayerPlay size={14} aria-hidden="true" />
            Run
        </Button>
    );
};

const SubmitButton = ({
    exerciseId,
    onEvaluated,
    beforeSubmit,
}: {
    exerciseId: number;
    onEvaluated: (evaluation: CodeEvaluation) => void;
    beforeSubmit: () => Promise<void>;
}) => {
    const { sandpack } = useSandpack();
    const [loading, setLoading] = useState(false);
    const t = useTranslations("exercises.code");

    // The platform grades the code. The browser never writes a score.
    const handleSubmit = async () => {
        setLoading(true);
        try {
            // What gets graded is what comes back next visit.
            await beforeSubmit();
            const res = await fetch("/api/exercises/evaluate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ exerciseId, content: serializeFiles(sandpack.files) }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (res.status === 400 && body.maxAttemptsReached) {
                    toast.error(body.error || "Maximum attempt limit reached");
                    return;
                }
                toast.error(res.status === 429 ? t("rateLimited") : t("evaluationFailed"));
                return;
            }
            onEvaluated(body as CodeEvaluation);
        } catch {
            toast.error(t("evaluationFailed"));
        } finally {
            setLoading(false);
        }
    };

    return (
        <Button
            onClick={handleSubmit}
            disabled={loading}
            size="sm"
            className="bg-success hover:bg-success/90 text-success-foreground gap-1.5 h-7 px-3 text-xs"
            data-testid="submit-solution-btn"
        >
            {loading ? <IconLoader2 size={14} className="animate-spin" aria-hidden="true" /> : <IconPlayerPlay size={14} aria-hidden="true" />}
            {loading ? t("checking") : t("submit")}
        </Button>
    );
};

function VisibleTestsPanel({ tests }: { tests: VisibleTestCase[] }) {
    if (!tests || tests.length === 0) {
        return (
            <div className="p-4 text-xs text-muted-foreground" data-testid="visible-tests-panel">
                No visible practice tests configured for this laboratory. Use Run and Submit to check your solution.
            </div>
        );
    }

    return (
        <div className="p-3 space-y-2 overflow-y-auto h-full" data-testid="visible-tests-panel">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Visible Practice Suite ({tests.length})
            </div>
            <div className="space-y-1.5">
                {tests.map((test, idx) => (
                    <div
                        key={test.id || idx}
                        className="p-2 rounded border bg-card/60 text-card-foreground text-xs space-y-1"
                        data-testid={`test-case-${test.id || idx}`}
                    >
                        <div className="flex items-center justify-between font-medium">
                            <span>{test.name || `Test Case ${idx + 1}`}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Practice</span>
                        </div>
                        {test.description && (
                            <p className="text-[11px] text-muted-foreground">{test.description}</p>
                        )}
                        {test.expected && (
                            <div className="font-mono text-[11px] bg-muted/70 p-1 rounded">
                                Expected: {test.expected}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}

function ChallengeWorkspace({
    exerciseId,
    userId,
    starter,
    primary,
    saved,
    visibleTests,
    onEvaluated,
}: {
    exerciseId: number;
    userId: string;
    starter: Record<string, string>;
    primary: string | null;
    saved: SavedSubmission | null | undefined;
    visibleTests: VisibleTestCase[];
    onEvaluated: (evaluation: CodeEvaluation) => void;
}) {
    const t = useTranslations("exercises.code");
    const { save, status } = useCodeAutosave({ exerciseId, userId, starter, primary, saved });
    const [activeTab, setActiveTab] = useState<OutputTab>("preview");

    return (
        <SandpackLayout className="overflow-hidden rounded-card ring-1 ring-foreground/10 lg:ring-0">
            <SandpackFileExplorer className="border-r bg-muted/50" />
            <SandpackCodeEditor
                showLineNumbers
                showTabs
                closableTabs
            />
            <div className="sp-output-panel flex flex-col border-l bg-background">
                {/* Output Panel Header with Tabs & Controls */}
                <div className="p-2 border-b flex items-center justify-between bg-muted/30 shrink-0 gap-2">
                    <div className="flex items-center gap-1">
                        <Button
                            variant={activeTab === "preview" ? "secondary" : "ghost"}
                            size="sm"
                            onClick={() => setActiveTab("preview")}
                            className="h-7 px-2 text-xs gap-1"
                            data-testid="tab-preview"
                        >
                            <IconEye size={14} aria-hidden="true" />
                            {t("output")}
                        </Button>
                        <Button
                            variant={activeTab === "console" ? "secondary" : "ghost"}
                            size="sm"
                            onClick={() => setActiveTab("console")}
                            className="h-7 px-2 text-xs gap-1"
                            data-testid="tab-console"
                        >
                            <IconTerminal2 size={14} aria-hidden="true" />
                            Console
                        </Button>
                        <Button
                            variant={activeTab === "tests" ? "secondary" : "ghost"}
                            size="sm"
                            onClick={() => setActiveTab("tests")}
                            className="h-7 px-2 text-xs gap-1"
                            data-testid="tab-tests"
                        >
                            <IconTestPipe size={14} aria-hidden="true" />
                            Tests {visibleTests.length > 0 ? `(${visibleTests.length})` : ""}
                        </Button>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <ResetButton starter={starter} onReset={() => void save()} />
                        <RunCodeButton />
                        <SaveStatusLabel status={status} />
                        <SubmitButton exerciseId={exerciseId} onEvaluated={onEvaluated} beforeSubmit={save} />
                    </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 min-h-0 overflow-hidden relative">
                    {activeTab === "preview" && (
                        <SandpackPreview
                            className="h-full w-full"
                            showNavigator={false}
                            showRefreshButton={true}
                        />
                    )}
                    {activeTab === "console" && (
                        <div className="h-full w-full overflow-auto bg-black text-xs font-mono p-2">
                            <SandpackConsole className="h-full" />
                        </div>
                    )}
                    {activeTab === "tests" && (
                        <VisibleTestsPanel tests={visibleTests} />
                    )}
                </div>
            </div>
        </SandpackLayout>
    );
}

export default function CodeChallengeWrapper({
    exercise,
    files,
    exerciseId,
    isExerciseCompleted: initialCompleted,
    userId,
    savedSubmission,
}: CodeChallengeWrapperProps) {
    const [isCompleted, setIsCompleted] = useState(initialCompleted);
    const [evaluation, setEvaluation] = useState<CodeEvaluation | null>(null);
    const tGamification = useTranslations("components.gamification");
    const t = useTranslations("exercises.code");
    const primary = primaryPath(exercise, files);
    // Restored once: the editor owns the files from here on.
    const [initialFiles] = useState(() => restoreFiles(files, savedSubmission, primary));

    const runtime: CodingLabRuntime = normalizeRuntime(exercise.runtime_template);
    const visibleTests: VisibleTestCase[] = Array.isArray(exercise.visible_tests)
        ? (exercise.visible_tests as VisibleTestCase[])
        : [];

    const handleEvaluated = (result: CodeEvaluation) => {
        setEvaluation(result);
        if (result.passed && !isCompleted) {
            setIsCompleted(true);
            toast.success(tGamification("xpAwarded.exercise_completion"));
        }
    };

    return (
        <>
            <style>{`
                .sp-challenge-wrapper .sp-layout {
                    --sp-layout-height: clamp(400px, calc(100svh - 280px), 720px);
                    width: 100%;
                }
                .sp-challenge-wrapper .sp-output-panel {
                    height: clamp(400px, calc(100svh - 280px), 720px);
                    min-height: 400px;
                }
                @media (max-width: 639px) {
                    .sp-challenge-wrapper .sp-layout {
                        --sp-layout-height: 350px;
                        flex-direction: column !important;
                        height: 610px !important;
                    }
                    .sp-challenge-wrapper .sp-file-explorer {
                        display: none !important;
                    }
                    .sp-challenge-wrapper .sp-editor {
                        flex: 0 0 350px !important;
                        height: 350px !important;
                        width: 100% !important;
                    }
                    .sp-challenge-wrapper .sp-output-panel {
                        flex: 0 0 250px !important;
                        height: 250px !important;
                        min-height: 0 !important;
                        width: 100% !important;
                        border-top: 1px solid var(--border);
                        border-left: none !important;
                    }
                }
                /* Desktop work pane: code over its output, filling the pane. The
                   file tree gives way to the editor's own tabs. */
                @media (min-width: 1024px) {
                    .sp-challenge-wrapper .sp-wrapper {
                        flex: 1 1 0;
                        min-height: 0;
                    }
                    .sp-challenge-wrapper .sp-layout {
                        --sp-layout-height: 100%;
                        flex-direction: column !important;
                        flex-wrap: nowrap !important;
                        height: 100% !important;
                        border: 0 !important;
                        border-radius: 0 !important;
                    }
                    .sp-challenge-wrapper .sp-file-explorer {
                        display: none !important;
                    }
                    .sp-challenge-wrapper .sp-editor {
                        flex: 3 1 0 !important;
                        width: 100% !important;
                        height: auto !important;
                        min-height: 0 !important;
                    }
                    .sp-challenge-wrapper .sp-output-panel {
                        flex: 2 1 0 !important;
                        width: 100% !important;
                        height: auto !important;
                        min-height: 0 !important;
                        border-left: none !important;
                        border-top: 1px solid var(--border);
                    }
                }
            `}</style>

            <div className="sp-challenge-wrapper space-y-4 lg:flex lg:h-full lg:flex-col lg:space-y-0">
                <SandpackProvider
                    files={initialFiles}
                    theme="dark"
                    template={runtime}
                    options={{
                        activeFile: exercise.active_file || undefined,
                        visibleFiles: exercise.visible_files || undefined,
                    }}
                >
                    <ChallengeWorkspace
                        exerciseId={exerciseId}
                        userId={userId}
                        starter={files}
                        primary={primary}
                        saved={savedSubmission}
                        visibleTests={visibleTests}
                        onEvaluated={handleEvaluated}
                    />
                </SandpackProvider>

                {evaluation && (
                    <ExerciseResultSummary
                        className="lg:shrink-0 lg:max-h-[40%] lg:overflow-y-auto lg:border-t lg:p-4"
                        score={evaluation.score}
                        passed={evaluation.passed}
                        feedback={evaluation.feedback}
                        strengths={evaluation.strengths}
                        improvements={evaluation.improvements}
                        attemptNumber={evaluation.attemptNumber}
                        passingScore={evaluation.passingScore}
                    />
                )}

                {isCompleted && !evaluation && (
                    <p className="flex items-center gap-2 text-sm font-medium text-success lg:shrink-0 lg:border-t lg:px-4 lg:py-3" role="status">
                        <IconCheck size={16} aria-hidden="true" />
                        {t("solved")}
                    </p>
                )}
            </div>
        </>
    );
}
