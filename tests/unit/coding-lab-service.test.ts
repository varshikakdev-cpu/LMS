import { describe, it, expect } from 'vitest'
import {
  normalizeRuntime,
  getDefaultStarterFiles,
  sanitizeCodingLabForStudent,
  serializeStudentCode,
  isAttemptAllowed,
  SUPPORTED_RUNTIMES,
} from '@/lib/exercises/coding-lab-service'

describe('Coding Lab Service & Runtimes', () => {
  describe('normalizeRuntime', () => {
    it('returns valid supported runtimes', () => {
      for (const rt of SUPPORTED_RUNTIMES) {
        expect(normalizeRuntime(rt)).toBe(rt)
      }
    })

    it('falls back to react for unknown or null runtimes', () => {
      expect(normalizeRuntime(null)).toBe('react')
      expect(normalizeRuntime(undefined)).toBe('react')
      expect(normalizeRuntime('python')).toBe('react')
      expect(normalizeRuntime('docker')).toBe('react')
    })
  })

  describe('getDefaultStarterFiles', () => {
    it('generates React starter files with App.js and index.js', () => {
      const files = getDefaultStarterFiles('react')
      expect(files['/App.js']).toBeDefined()
      expect(files['/index.js']).toBeDefined()
      expect(files['/styles.css']).toBeDefined()
      expect(files['/App.js']).toContain('Interactive Coding Lab')
    })

    it('generates React TypeScript starter files with App.tsx and tsconfig.json', () => {
      const files = getDefaultStarterFiles('react-ts')
      expect(files['/App.tsx']).toBeDefined()
      expect(files['/index.tsx']).toBeDefined()
      expect(files['/tsconfig.json']).toBeDefined()
      expect(files['/App.tsx']).toContain('React.JSX.Element')
    })

    it('generates Vanilla JS starter files with index.html and index.js', () => {
      const files = getDefaultStarterFiles('vanilla')
      expect(files['/index.html']).toBeDefined()
      expect(files['/index.js']).toBeDefined()
      expect(files['/styles.css']).toBeDefined()
      expect(files['/index.html']).toContain('<title>Coding Lab</title>')
    })

    it('generates Vanilla TypeScript starter files with index.ts', () => {
      const files = getDefaultStarterFiles('vanilla-ts')
      expect(files['/index.html']).toBeDefined()
      expect(files['/index.ts']).toBeDefined()
      expect(files['/tsconfig.json']).toBeDefined()
    })

    it('generates Node.js starter files with package.json and index.js', () => {
      const files = getDefaultStarterFiles('node')
      expect(files['/index.js']).toBeDefined()
      expect(files['/package.json']).toBeDefined()
      expect(files['/index.js']).toContain('module.exports')
    })
  })

  describe('sanitizeCodingLabForStudent', () => {
    it('strips grading secrets, hidden tests, and prompt rubrics', () => {
      const rawExercise = {
        id: 42,
        title: 'Building a Counter',
        description: 'Practice stateful components',
        instructions: 'Build a count incrementor',
        difficulty_level: 'intermediate',
        time_limit: 30,
        runtime_template: 'react',
        passing_score: 85,
        max_attempts: 3,
        starter_files: {
          '/App.js': 'export default function App() { return <div>Counter</div> }',
        },
        visible_tests: [
          { id: 't1', name: 'Renders component', description: 'Checks header' },
        ],
        active_file: '/App.js',
        visible_files: ['/App.js'],
        module_id: 'mod-1234',
        lesson_id: 101,
        // Secret grading material that MUST BE STRIPPED
        system_prompt: 'Strict grader instructions: fail if no hook used',
        grading_rubric: 'Secret rubric text',
        evaluation_criteria: 'Must pass hidden test cases',
        hidden_tests: [{ id: 'h1', expected: 'secret' }],
        exercise_grading_secrets: { secret: 'top_secret' },
      }

      const sanitized = sanitizeCodingLabForStudent(rawExercise)

      expect(sanitized.id).toBe(42)
      expect(sanitized.title).toBe('Building a Counter')
      expect(sanitized.runtime_template).toBe('react')
      expect(sanitized.passing_score).toBe(85)
      expect(sanitized.max_attempts).toBe(3)
      expect(sanitized.starter_files['/App.js']).toBeDefined()
      expect(sanitized.visible_tests).toHaveLength(1)
      expect(sanitized.module_id).toBe('mod-1234')
      expect(sanitized.lesson_id).toBe(101)

      // Ensure secret fields are strictly omitted
      expect((sanitized as unknown as Record<string, unknown>).system_prompt).toBeUndefined()
      expect((sanitized as unknown as Record<string, unknown>).grading_rubric).toBeUndefined()
      expect((sanitized as unknown as Record<string, unknown>).evaluation_criteria).toBeUndefined()
      expect((sanitized as unknown as Record<string, unknown>).hidden_tests).toBeUndefined()
      expect((sanitized as unknown as Record<string, unknown>).exercise_grading_secrets).toBeUndefined()
    })

    it('populates default starter files if exercise has empty files', () => {
      const emptyExercise = {
        id: 99,
        title: 'Empty Exercise',
        instructions: 'Start coding',
        runtime_template: 'vanilla',
      }

      const sanitized = sanitizeCodingLabForStudent(emptyExercise)
      expect(sanitized.starter_files['/index.html']).toBeDefined()
      expect(sanitized.starter_files['/index.js']).toBeDefined()
    })
  })

  describe('serializeStudentCode', () => {
    it('serializes string records into path-delimited format in sorted order', () => {
      const files = {
        '/styles.css': 'body { margin: 0; }',
        '/App.js': 'export default function App() {}',
      }

      const serialized = serializeStudentCode(files)
      expect(serialized).toBe(
        '// ── /App.js ──\nexport default function App() {}\n\n// ── /styles.css ──\nbody { margin: 0; }'
      )
    })

    it('serializes Sandpack { code: string } objects correctly', () => {
      const sandpackFiles = {
        '/index.js': { code: 'console.log("hello");' },
      }

      const serialized = serializeStudentCode(sandpackFiles)
      expect(serialized).toBe('// ── /index.js ──\nconsole.log("hello");')
    })
  })

  describe('isAttemptAllowed', () => {
    it('permits attempts when max_attempts is null (unlimited)', () => {
      expect(isAttemptAllowed(0, null)).toEqual({ allowed: true, remaining: null })
      expect(isAttemptAllowed(100, null)).toEqual({ allowed: true, remaining: null })
    })

    it('enforces attempt limit bounds', () => {
      expect(isAttemptAllowed(0, 3)).toEqual({ allowed: true, remaining: 3 })
      expect(isAttemptAllowed(2, 3)).toEqual({ allowed: true, remaining: 1 })
      expect(isAttemptAllowed(3, 3)).toEqual({ allowed: false, remaining: 0 })
      expect(isAttemptAllowed(4, 3)).toEqual({ allowed: false, remaining: 0 })
    })
  })
})
