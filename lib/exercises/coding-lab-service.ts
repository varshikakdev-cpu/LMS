/**
 * Coding Lab Service & Runtime Configuration
 *
 * Provides starter project templates, visible test definitions,
 * student payload sanitization, and code serialization for
 * interactive coding laboratories.
 */

export type CodingLabRuntime = 'react' | 'react-ts' | 'vanilla' | 'vanilla-ts' | 'node'

export const SUPPORTED_RUNTIMES: readonly CodingLabRuntime[] = [
  'react',
  'react-ts',
  'vanilla',
  'vanilla-ts',
  'node',
] as const

export interface VisibleTestCase {
  id: string
  name: string
  description?: string
  expected?: string
  code?: string
}

export interface CodingLabFiles {
  [filePath: string]: string
}

export interface CodingLabDefinition {
  id: number
  title: string
  description?: string | null
  instructions: string
  difficulty_level?: string | null
  time_limit?: number | null
  runtime_template: CodingLabRuntime
  passing_score: number
  max_attempts: number | null
  starter_files: CodingLabFiles
  visible_tests: VisibleTestCase[]
  active_file?: string | null
  visible_files?: string[] | null
  module_id?: string | null
  lesson_id?: number | null
}

export interface SanitizedCodingLab {
  id: number
  title: string
  description: string | null
  instructions: string
  difficulty_level: string | null
  time_limit: number | null
  runtime_template: CodingLabRuntime
  passing_score: number
  max_attempts: number | null
  starter_files: CodingLabFiles
  visible_tests: VisibleTestCase[]
  active_file: string | null
  visible_files: string[] | null
  module_id: string | null
  lesson_id: number | null
}

/**
 * Validates and normalizes runtime template.
 */
export function normalizeRuntime(runtime?: string | null): CodingLabRuntime {
  if (runtime && (SUPPORTED_RUNTIMES as readonly string[]).includes(runtime)) {
    return runtime as CodingLabRuntime
  }
  return 'react'
}

/**
 * Generates initial starter files based on runtime template.
 */
export function getDefaultStarterFiles(runtime: CodingLabRuntime): CodingLabFiles {
  switch (runtime) {
    case 'react-ts':
      return {
        '/App.tsx': `import React, { useState } from "react";
import "./styles.css";

export default function App(): React.JSX.Element {
  const [count, setCount] = useState<number>(0);

  return (
    <main className="container">
      <h1>Interactive Coding Lab</h1>
      <p>Build your TypeScript React solution here.</p>
      <button 
        type="button" 
        onClick={() => setCount((c) => c + 1)}
        data-testid="counter-btn"
      >
        Count: {count}
      </button>
    </main>
  );
}
`,
        '/index.tsx': `import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
`,
        '/styles.css': `body {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  margin: 0;
  padding: 1.5rem;
  background-color: #0f172a;
  color: #f8fafc;
}

.container {
  max-width: 600px;
  margin: 0 auto;
}

button {
  background: #3b82f6;
  color: white;
  border: none;
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
  cursor: pointer;
  font-size: 1rem;
}

button:hover {
  background: #2563eb;
}
`,
        '/tsconfig.json': JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              lib: ['dom', 'dom.iterable', 'esnext'],
              allowJs: true,
              skipLibCheck: true,
              esModuleInterop: true,
              allowSyntheticDefaultImports: true,
              strict: true,
              forceConsistentCasingInFileNames: true,
              noFallthroughCasesInSwitch: true,
              module: 'esnext',
              moduleResolution: 'node',
              resolveJsonModule: true,
              isolatedModules: true,
              noEmit: true,
              jsx: 'react-jsx',
            },
            include: ['**/*.ts', '**/*.tsx'],
          },
          null,
          2
        ),
      }

    case 'vanilla':
      return {
        '/index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Coding Lab</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <main class="container">
    <h1 id="headline">Vanilla JS Lab</h1>
    <p>Complete the exercise logic in index.js.</p>
    <button id="action-btn">Click Me</button>
    <output id="result"></output>
  </main>
  <script src="/index.js"></script>
</body>
</html>
`,
        '/index.js': `// Implement the solution logic
const button = document.getElementById('action-btn');
const result = document.getElementById('result');

if (button && result) {
  button.addEventListener('click', () => {
    result.textContent = 'Active';
  });
}
`,
        '/styles.css': `body {
  font-family: system-ui, sans-serif;
  padding: 1.5rem;
  background-color: #0f172a;
  color: #f8fafc;
}
button {
  background-color: #3b82f6;
  color: #ffffff;
  padding: 0.5rem 1rem;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}
`,
      }

    case 'vanilla-ts':
      return {
        '/index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TypeScript Lab</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <main class="container">
    <h1 id="title">TypeScript Lab</h1>
    <div id="app"></div>
  </main>
  <script src="/index.ts"></script>
</body>
</html>
`,
        '/index.ts': `// TypeScript Solution
const app = document.getElementById('app');
if (app) {
  app.innerHTML = '<p>Ready to code.</p>';
}
`,
        '/styles.css': `body {
  font-family: system-ui, sans-serif;
  padding: 1.5rem;
  background-color: #0f172a;
  color: #f8fafc;
}
`,
        '/tsconfig.json': JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              module: 'esnext',
              strict: true,
              noImplicitAny: true,
            },
          },
          null,
          2
        ),
      }

    case 'node':
      return {
        '/index.js': `// Node.js Execution Script
function solution(input) {
  return input;
}

console.log("Lab initialized.");
console.log("Result:", solution("test"));

module.exports = { solution };
`,
        '/package.json': JSON.stringify(
          {
            name: 'node-lab',
            main: 'index.js',
            scripts: {
              start: 'node index.js',
            },
          },
          null,
          2
        ),
      }

    case 'react':
    default:
      return {
        '/App.js': `import React, { useState } from "react";
import "./styles.css";

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <main className="container">
      <h1>Interactive Coding Lab</h1>
      <p>Implement the required functionality below.</p>
      <button 
        type="button" 
        onClick={() => setCount((c) => c + 1)}
        data-testid="counter-btn"
      >
        Count: {count}
      </button>
    </main>
  );
}
`,
        '/index.js': `import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
`,
        '/styles.css': `body {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  margin: 0;
  padding: 1.5rem;
  background-color: #0f172a;
  color: #f8fafc;
}

.container {
  max-width: 600px;
  margin: 0 auto;
}

button {
  background: #3b82f6;
  color: white;
  border: none;
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
  cursor: pointer;
  font-size: 1rem;
}

button:hover {
  background: #2563eb;
}
`,
      }
  }
}

/**
 * Strips all evaluation secrets, rubrics, and server-side grader instructions
 * before sending exercise payload to a student client.
 */
export function sanitizeCodingLabForStudent(exercise: Record<string, unknown>): SanitizedCodingLab {
  const runtime = normalizeRuntime(exercise.runtime_template as string)
  const starterRaw = exercise.starter_files
  let starterFiles: CodingLabFiles = {}

  if (starterRaw && typeof starterRaw === 'object' && !Array.isArray(starterRaw)) {
    starterFiles = Object.fromEntries(
      Object.entries(starterRaw).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    )
  }

  // If no starter files stored, provide defaults for the runtime
  if (Object.keys(starterFiles).length === 0) {
    starterFiles = getDefaultStarterFiles(runtime)
  }

  const visibleTestsRaw = exercise.visible_tests
  let visibleTests: VisibleTestCase[] = []
  if (Array.isArray(visibleTestsRaw)) {
    visibleTests = visibleTestsRaw.map((t, idx) => ({
      id: typeof t?.id === 'string' ? t.id : `test-${idx + 1}`,
      name: typeof t?.name === 'string' ? t.name : `Test ${idx + 1}`,
      description: typeof t?.description === 'string' ? t.description : undefined,
      expected: typeof t?.expected === 'string' ? t.expected : undefined,
      code: typeof t?.code === 'string' ? t.code : undefined,
    }))
  }

  const passingScore =
    typeof exercise.passing_score === 'number'
      ? Math.min(100, Math.max(0, exercise.passing_score))
      : 70

  const maxAttempts =
    typeof exercise.max_attempts === 'number' && exercise.max_attempts >= 1
      ? Math.floor(exercise.max_attempts)
      : null

  return {
    id: Number(exercise.id),
    title: String(exercise.title || ''),
    description: exercise.description ? String(exercise.description) : null,
    instructions: String(exercise.instructions || ''),
    difficulty_level: exercise.difficulty_level ? String(exercise.difficulty_level) : null,
    time_limit: typeof exercise.time_limit === 'number' ? exercise.time_limit : null,
    runtime_template: runtime,
    passing_score: passingScore,
    max_attempts: maxAttempts,
    starter_files: starterFiles,
    visible_tests: visibleTests,
    active_file: exercise.active_file ? String(exercise.active_file) : null,
    visible_files: Array.isArray(exercise.visible_files)
      ? (exercise.visible_files as string[])
      : null,
    module_id: exercise.module_id ? String(exercise.module_id) : null,
    lesson_id: typeof exercise.lesson_id === 'number' ? exercise.lesson_id : null,
  }
}

/**
 * Serializes multi-file code into a standardized path-labeled representation
 * for server evaluation.
 */
export function serializeStudentCode(
  files: Record<string, string | { code: string }>
): string {
  return Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, file]) => {
      const code = typeof file === 'string' ? file : file?.code ?? ''
      return `// ── ${path} ──\n${code}`
    })
    .join('\n\n')
}

/**
 * Verifies if an attempt is permitted under attempt limit rules.
 */
export function isAttemptAllowed(
  attemptsUsed: number,
  maxAttempts: number | null
): { allowed: boolean; remaining: number | null } {
  if (maxAttempts === null || maxAttempts <= 0) {
    return { allowed: true, remaining: null }
  }
  const remaining = Math.max(0, maxAttempts - attemptsUsed)
  return {
    allowed: attemptsUsed < maxAttempts,
    remaining,
  }
}
