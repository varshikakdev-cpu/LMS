import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE_POLICY,
  evaluateAiGovernancePolicy,
  getTenantAiGovernanceAnalytics,
  redactGovernanceState,
  sanitizeCsvCell,
} from '@/lib/ai/governance/policy-engine'

function mockSupabaseWithPolicy(policyRow: Record<string, unknown> | null) {
  return {
    from: (table: string) => {
      if (table === 'tenant_ai_governance_policies') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: policyRow }),
            }),
          }),
        }
      }
      return {
        select: () => ({
          eq: () => ({
            gte: () => ({
              limit: async () => ({ data: [] }),
            }),
            eq: () => ({
              gte: async () => ({ count: 0 }),
            }),
          }),
        }),
      }
    },
  } as never
}

describe('M6.5 Enterprise AI Governance Engine', () => {
  it('enforces institution emergency_stop over course overrides', async () => {
    const supabase = mockSupabaseWithPolicy({
      tenant_id: 't1',
      ai_tutor_enabled: true,
      emergency_stop: true,
      allowed_modes: ['tutor_assistance', 'coding_guidance'],
      allowed_providers: [],
      allowed_models: [],
      allowed_source_types: ['lesson'],
      academic_integrity_mode: 'strict',
      minor_safe_mode: true,
      retention_policy: 'ephemeral_until_approved',
      per_user_monthly_cap_micro_usd: 5_000_000,
      course_overrides: { '2001': { enabled: true } },
    })

    const res = await evaluateAiGovernancePolicy({
      supabase,
      tenantId: 't1',
      courseId: 2001,
      mode: 'tutor_assistance',
    })
    expect(res.allowed).toBe(false)
    expect(res.reason).toBe('ai_disabled_for_institution')
  })

  it('blocks disabled learning modes and course-level bans', async () => {
    const supabase = mockSupabaseWithPolicy({
      tenant_id: 't1',
      ai_tutor_enabled: true,
      emergency_stop: false,
      allowed_modes: ['tutor_assistance'],
      allowed_providers: ['openai'],
      allowed_models: [],
      allowed_source_types: ['lesson'],
      academic_integrity_mode: 'strict',
      minor_safe_mode: true,
      retention_policy: 'ephemeral_until_approved',
      per_user_monthly_cap_micro_usd: 5_000_000,
      course_overrides: { '2002': { enabled: false } },
    })

    const modeDenied = await evaluateAiGovernancePolicy({
      supabase,
      tenantId: 't1',
      courseId: 2001,
      mode: 'coding_guidance',
    })
    expect(modeDenied.allowed).toBe(false)
    expect(modeDenied.reason).toBe('mode_disabled_by_institution')

    const courseDenied = await evaluateAiGovernancePolicy({
      supabase,
      tenantId: 't1',
      courseId: 2002,
      mode: 'tutor_assistance',
    })
    expect(courseDenied.allowed).toBe(false)
    expect(courseDenied.reason).toBe('ai_disabled_for_course')

    const providerDenied = await evaluateAiGovernancePolicy({
      supabase,
      tenantId: 't1',
      courseId: 2001,
      mode: 'tutor_assistance',
      providerId: 'anthropic',
    })
    expect(providerDenied.allowed).toBe(false)
    expect(providerDenied.reason).toBe('provider_not_allowed')
  })

  it('uses conservative defaults when no policy row exists', async () => {
    const supabase = mockSupabaseWithPolicy(null)
    const res = await evaluateAiGovernancePolicy({
      supabase,
      tenantId: 't1',
      courseId: 2001,
      mode: 'tutor_assistance',
    })
    expect(res.allowed).toBe(true)
    expect(res.policy.minorSafeMode).toBe(DEFAULT_GOVERNANCE_POLICY.minorSafeMode)
    expect(res.policy.retentionPolicy).toBe('ephemeral_until_approved')
  })

  it('redacts sensitive credential and conversation keys before audit logging', () => {
    const redacted = redactGovernanceState({
      apiKey: 'sk-secret-123',
      nested: { rawPrompt: 'private student text', token: 'abc' },
      emergencyStop: true,
    })
    expect(redacted.apiKey).toBe('[REDACTED]')
    expect((redacted.nested as Record<string, unknown>).rawPrompt).toBe('[REDACTED]')
    expect((redacted.nested as Record<string, unknown>).token).toBe('[REDACTED]')
    expect(redacted.emergencyStop).toBe(true)
  })

  it('neutralizes CSV formula injection payloads', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe("'=CMD|\"/C calc\"!A0".replace(/"/g, '""').replace(/^/, '"').replace(/$/, '"'))
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)")
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1")
    expect(sanitizeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"')
    expect(sanitizeCsvCell('openai')).toBe('openai')
  })

  it('separates real billed spend from simulated offline spend in analytics', async () => {
    const fakeSupabase = {
      from: (table: string) => {
        if (table === 'ai_budget_reservations') {
          return {
            select: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({
                    data: [
                      {
                        user_id: 'u1',
                        provider_id: 'openai',
                        model_id: 'gpt-4o-mini',
                        status: 'settled',
                        reserved_micro_usd: 1000,
                        actual_micro_usd: 750,
                        estimated_micro_usd: 1000,
                        is_simulated: false,
                        mode: 'tutor_assistance',
                      },
                      {
                        user_id: 'u2',
                        provider_id: 'test-fixture',
                        model_id: 'gpt-4o-mini',
                        status: 'settled',
                        reserved_micro_usd: 500,
                        actual_micro_usd: 250,
                        estimated_micro_usd: 500,
                        is_simulated: true,
                        mode: 'coding_guidance',
                      },
                    ],
                  }),
                }),
              }),
            }),
          }
        }
        if (table === 'aristotle_sessions') {
          return {
            select: () => ({
              eq: () => ({
                gte: () => ({
                  limit: async () => ({ data: [{ session_id: 's1', user_id: 'u1' }] }),
                }),
              }),
            }),
          }
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: async () => ({ count: 2 }),
              }),
            }),
          }),
        }
      },
    } as never

    const summary = await getTenantAiGovernanceAnalytics(fakeSupabase, 't1', 30)
    expect(summary.realSettledMicroUsd).toBe(750)
    expect(summary.simulatedEstimatedMicroUsd).toBe(250)
    expect(summary.realTurnCount).toBe(1)
    expect(summary.simulatedTurnCount).toBe(1)
    expect(summary.deniedCount).toBe(2)
    expect(summary.activeLearners).toBe(2)
  })
})
