/**
 * Types for Institutional Portals & Multi-Tenant Management (Milestone 5 Slice 5.1).
 */

export interface InstitutionDepartment {
  id: string
  name: string
  code: string
  leadEmail?: string
  description?: string
  createdAt: string
}

export interface InstitutionBranding {
  name: string
  logoUrl: string | null
  brandPrimary: string | null
  brandSecondary: string | null
  brandFont: string
  description: string | null
}

export interface InstitutionProfile {
  name: string
  slug: string
  status: 'active' | 'pending_approval' | 'suspended' | 'disabled'
  country: string | null
  contactEmail: string | null
  contactPhone: string | null
  description: string | null
  seatQuota: number
  onboardingStep: 'profile' | 'branding' | 'departments' | 'invitations' | 'completed'
  createdAt: string | null
}

export interface InstitutionSeatUtilization {
  activeSeats: number
  invitedSeats: number
  seatQuota: number
  availableSeats: number
  utilizationPercent: number
  isNearLimit: boolean
  isAtLimit: boolean
}

export interface InstitutionAuditLog {
  id: string
  tenantId: string
  actorId: string | null
  actorEmail: string | null
  action: string
  resourceType: string
  resourceId: string | null
  details: Record<string, unknown>
  ipAddress: string | null
  createdAt: string
}

export interface InstitutionOverviewData {
  tenantId: string
  profile: InstitutionProfile
  branding: InstitutionBranding
  seats: InstitutionSeatUtilization
  counts: {
    courses: number
    students: number
    instructors: number
    pendingInvitations: number
    departments: number
  }
}
