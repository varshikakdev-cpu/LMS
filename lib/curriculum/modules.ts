/**
 * Hierarchical Curriculum - Module Types & Helper Functions
 * Milestone 2, Slice 2.1
 */

export type ModuleUnlockType = 'immediate' | 'sequential' | 'date' | 'score_threshold'
export type ModuleStatus = 'draft' | 'published' | 'archived'

export interface CourseModule {
  id: string
  course_id: number
  tenant_id: string
  title: string
  description: string | null
  sequence: number
  status: ModuleStatus
  unlock_type: ModuleUnlockType
  unlock_after_days: number | null
  unlock_at: string | null
  score_threshold_percent?: number | null
  created_at: string
  updated_at: string
}

export interface CreateModuleInput {
  title: string
  description?: string | null
  sequence?: number
  status?: ModuleStatus
  unlock_type?: ModuleUnlockType
  unlock_after_days?: number | null
  unlock_at?: string | null
}

export interface UpdateModuleInput {
  title?: string
  description?: string | null
  sequence?: number
  status?: ModuleStatus
  unlock_type?: ModuleUnlockType
  unlock_after_days?: number | null
  unlock_at?: string | null
}

export interface ModuleLessonSummary {
  id: number
  course_id: number
  module_id: string | null
  title: string
  sequence: number
  status: string
  is_preview: boolean
  video_url?: string | null
  content?: string | null
  duration?: number | null
}

export interface ModuleWithLessons extends CourseModule {
  lessons: ModuleLessonSummary[]
}

export interface CourseCurriculumHierarchy {
  courseId: number
  modules: ModuleWithLessons[]
  unassignedLessons: ModuleLessonSummary[]
}

export interface ReorderCurriculumInput {
  modules?: Array<{ id: string; sequence: number }>
  lessons?: Array<{ id: number; moduleId: string | null; sequence: number }>
}
