export interface StudentCareerProfile {
  headline: string
  targetRole: string
  skills: string[]
  portfolioUrl: string
  linkedinUrl: string
  githubUrl: string
  placementOptIn: boolean
  updatedAt?: string
}

export const DEFAULT_CAREER_PROFILE: StudentCareerProfile = {
  headline: '',
  targetRole: '',
  skills: [],
  portfolioUrl: '',
  linkedinUrl: '',
  githubUrl: '',
  placementOptIn: false,
}

export type RoleType = 'internship' | 'full_time' | 'apprenticeship' | 'freelance'
export type OpportunityStatus = 'open' | 'closed'
export type ApplicationStage = 'interested' | 'applied' | 'interviewing' | 'placed'

export interface PlacementOpportunity {
  id: string
  title: string
  company: string
  location: string
  roleType: RoleType
  targetSkills: string[]
  applyUrl: string
  status: OpportunityStatus
  createdAt: string
}

export interface StudentApplicationRecord {
  opportunityId: string
  stage: ApplicationStage
  updatedAt: string
}
