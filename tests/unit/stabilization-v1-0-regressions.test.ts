import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fulfillRazorpayOrchestrationOrder } from '@/lib/payments/m9/razorpay-fulfillment'
import { assertSalesOpen } from '@/lib/billing/sales-gate'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetActiveMemberRole = vi.fn()
const mockVerifyAdminAccess = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: () => mockGetCurrentUserId(),
  getCurrentTenantId: () => mockGetCurrentTenantId(),
}))

vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: () => mockGetActiveMemberRole(),
}))

vi.mock('@/lib/supabase/admin', () => ({
  verifyAdminAccess: () => mockVerifyAdminAccess(),
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
  }),
}))

vi.mock('@/lib/billing/sales-gate', () => ({
  assertSalesOpen: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

describe('V1.0.1–V1.0.3 Stabilization Regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('DEF-001: prevents SANDBOX Razorpay orders from granting production entitlements by default', async () => {
    const prevEnv = process.env.NODE_ENV
    vi.stubEnv('NODE_ENV', 'production')
    delete process.env.RAZORPAY_SANDBOX_FULFILLMENT

    const mockAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'ord-1',
                    tenant_id: 't-1',
                    buyer_id: 'u-1',
                    course_id: 10,
                    provider_id: 'razorpay',
                    environment_mode: 'SANDBOX',
                    status: 'CAPTURED',
                    currency: 'inr',
                    amount_minor_units: 299900,
                    line_items: [{ type: 'product', product_id: 5 }],
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }

    const res = await fulfillRazorpayOrchestrationOrder({
      admin: mockAdmin as never,
      tenantId: 't-1',
      orderId: 'ord-1',
    })

    expect(res.fulfilled).toBe(false)
    expect(res.sandboxGuarded).toBe(true)
    vi.stubEnv('NODE_ENV', prevEnv || 'test')
  })

  it('DEF-001: fulfills Razorpay order idempotently into transactions when allowed', async () => {
    const insertMock = vi.fn().mockReturnValue({
      select: () => ({
        single: async () => ({ data: { transaction_id: 777 }, error: null }),
      }),
    })

    const mockAdmin = {
      from: (table: string) => {
        if (table === 'payment_orchestration_orders') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'ord-2',
                        tenant_id: 't-1',
                        buyer_id: 'u-1',
                        course_id: 10,
                        provider_id: 'razorpay',
                        environment_mode: 'LIVE',
                        status: 'CAPTURED',
                        currency: 'inr',
                        amount_minor_units: 299900,
                        line_items: [{ type: 'product', product_id: 5 }],
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          }
        }
        if (table === 'transactions') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null }),
                    }),
                  }),
                }),
              }),
            }),
            insert: insertMock,
          }
        }
        return {}
      },
    }

    const res = await fulfillRazorpayOrchestrationOrder({
      admin: mockAdmin as never,
      tenantId: 't-1',
      orderId: 'ord-2',
      providerPaymentId: 'pay_123',
    })

    expect(res.fulfilled).toBe(true)
    expect(res.transactionId).toBe(777)
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 2999,
        currency: 'inr',
        payment_provider: 'razorpay',
        payment_method: 'razorpay:ord-2',
        status: 'successful',
      }),
    )
  })

  it('DEF-002: enforces authorizeAristotleMode in legacy /api/chat/aristotle route', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'app/api/chat/aristotle/route.ts'),
      'utf8',
    )
    expect(src).toContain('authorizeAristotleMode')
  })

  it('DEF-005: uses education_leads and converts major INR to minor units in reports/page.tsx', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/admin/reports/page.tsx'),
      'utf8',
    )
    expect(src).toContain(".from('education_leads')")
    expect(src).not.toContain(".from('crm_leads')")
    expect(src).toContain('Math.round(netRevenueMajor * 100)')
  })

  it('DEF-007: blocks a teacher from saving presentations to another teacher course in same tenant', async () => {
    mockGetCurrentUserId.mockResolvedValueOnce('teacher-B')
    mockGetCurrentTenantId.mockResolvedValueOnce('tenant-1')
    mockGetActiveMemberRole.mockResolvedValueOnce('teacher')

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'courses') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { course_id: 42, author_id: 'teacher-A' },
                }),
              }),
            }),
          }),
        }
      }
      return {}
    })

    const { listCourseDraftLessonsAction } = await import('@/app/actions/teacher/ai-presentation')
    const res = await listCourseDraftLessonsAction(42)
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/unauthorized/i)
  })

  it('DEF-006: rejects assigning a non-member or student as course author', async () => {
    mockVerifyAdminAccess.mockResolvedValueOnce({ userId: 'admin-1', tenantId: 'tenant-1', role: 'admin' })
    mockGetCurrentTenantId.mockResolvedValueOnce('tenant-1')

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'courses') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { course_id: 10, title: 'Python', tenant_id: 'tenant-1' },
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'tenant_users') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  in: () => ({
                    maybeSingle: async () => ({ data: null }),
                  }),
                }),
              }),
            }),
          }),
        }
      }
      return {}
    })

    const { assignCourseAuthor } = await import('@/app/actions/admin/courses')
    const res = await assignCourseAuthor(10, 'outsider-user')
    expect(res.success).toBe(false)
    expect(res.error).toMatch(/not an active teacher or admin/i)
  })

  it('DEF-001: fulfills captured Razorpay orders even if sales close post-order while create-order remains gated', async () => {
    vi.mocked(assertSalesOpen).mockRejectedValueOnce(new Error('Sales blocked'))

    const createOrderSrc = readFileSync(
      path.resolve(process.cwd(), 'app/api/payments/razorpay/create-order/route.ts'),
      'utf8',
    )
    expect(createOrderSrc).toContain('assertSalesOpen')

    const insertMock = vi.fn().mockReturnValue({
      select: () => ({
        single: async () => ({ data: { transaction_id: 888 }, error: null }),
      }),
    })
    const mockAdmin = {
      from: (table: string) => {
        if (table === 'payment_orchestration_orders') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'ord-3',
                        tenant_id: 't-1',
                        buyer_id: 'u-1',
                        course_id: 10,
                        provider_id: 'razorpay',
                        environment_mode: 'LIVE',
                        status: 'CAPTURED',
                        currency: 'inr',
                        amount_minor_units: 299900,
                        line_items: [{ type: 'product', product_id: 5 }],
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          }
        }
        if (table === 'transactions') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null }),
                    }),
                  }),
                }),
              }),
            }),
            insert: insertMock,
          }
        }
        return {}
      },
    }

    const res = await fulfillRazorpayOrchestrationOrder({
      admin: mockAdmin as never,
      tenantId: 't-1',
      orderId: 'ord-3',
      providerPaymentId: 'pay_999',
    })

    expect(res.fulfilled).toBe(true)
    expect(res.transactionId).toBe(888)
    expect(assertSalesOpen).not.toHaveBeenCalled()
  })

  it('Aristotle offline simulation cannot activate on production HTTPS or hottn.com', async () => {
    const { isAristotleOfflineSimulationEnabled } = await import('@/lib/ai/aristotle-modes')
    vi.stubEnv('MAKT_ARISTOTLE_OFFLINE_SIMULATION', 'true')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://hottn.com')
    expect(isAristotleOfflineSimulationEnabled()).toBe(false)

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://staging.example.com')
    expect(isAristotleOfflineSimulationEnabled()).toBe(false)

    // Even with empty/localhost URL, NODE_ENV=production must fail closed without PLAYWRIGHT_TEST=1
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '')
    expect(isAristotleOfflineSimulationEnabled()).toBe(false)

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000')
    expect(isAristotleOfflineSimulationEnabled()).toBe(false)

    vi.stubEnv('PLAYWRIGHT_TEST', '1')
    expect(isAristotleOfflineSimulationEnabled()).toBe(true)

    vi.unstubAllEnvs()
  })

  it('DEF-002: server-side exam_attempts lock blocks tutor_assistance even when contextPage is spoofed', async () => {
    const { authorizeAristotleMode } = await import('@/lib/ai/aristotle-modes')
    const futureExpiry = new Date(Date.now() + 30 * 60 * 1000).toISOString()
    const mockSupabase = {
      rpc: async () => ({ data: true, error: null }),
      from: (table: string) => {
        if (table === 'enrollments' || table === 'subscriptions' || table === 'course_access') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 1, status: 'active' } }),
                }),
              }),
            }),
          }
        }
        if (table === 'exams') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: async () => ({ data: [{ exam_id: 501 }] }),
                  }),
                }),
              }),
            }),
          }
        }
        if (table === 'exam_attempts') {
          return {
            select: () => ({
              in: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      limit: () => ({
                        maybeSingle: async () => ({
                          data: { id: 'att-1', exam_id: 501, expires_at: futureExpiry },
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }
        }
        return {}
      },
    }

    // Spoofed lesson contextPage must still be blocked when an active in_progress exam attempt exists
    const blocked = await authorizeAristotleMode({
      supabase: mockSupabase as never,
      tenantId: 'tenant-1',
      userId: 'student-1',
      courseId: 10,
      mode: 'tutor_assistance',
      query: 'Help me solve this problem',
      contextPage: '/en/dashboard/student/courses/10/lessons/1',
    })
    expect(blocked.allowed).toBe(false)
    expect(blocked.reason).toContain('active unsubmitted examinations')
  })

  it('Agent 06: forwards locale and providerId/modelId in /api/chat/aristotle and language in proposeAcademyBlueprint', () => {
    const chatRouteSrc = readFileSync(
      path.resolve(process.cwd(), 'app/api/chat/aristotle/route.ts'),
      'utf8',
    )
    expect(chatRouteSrc).toContain('providerId: resolved.providerId')
    expect(chatRouteSrc).toContain('modelId: resolved.modelId')
    expect(chatRouteSrc).toContain('locale: resolvedLocale')

    const academySrc = readFileSync(
      path.resolve(process.cwd(), 'app/actions/admin/academy-manager.ts'),
      'utf8',
    )
    expect(academySrc).toContain("language?: 'en' | 'es' | 'ta'")
    const academyClientSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/admin/academy/academy-workspace-client.tsx'),
      'utf8',
    )
    expect(academyClientSrc).toContain('proposeAcademyBlueprint({')
    expect(academyClientSrc).toContain('language,')
  })

  it('isRazorpayConfigured rejects corrupted or placeholder key IDs and accepts rzp_test_ / rzp_live_', async () => {
    const { isRazorpayConfigured } = await import('@/lib/payments/m9/razorpay-adapter')

    vi.stubEnv('RAZORPAY_KEY_SECRET', 'secret_123')

    vi.stubEnv('RAZORPAY_KEY_ID', 'read -s RAZORPAY_KEY_ID')
    expect(isRazorpayConfigured()).toBe(false)

    vi.stubEnv('RAZORPAY_KEY_ID', 'placeholder_key')
    expect(isRazorpayConfigured()).toBe(false)

    vi.stubEnv('RAZORPAY_KEY_ID', '')
    expect(isRazorpayConfigured()).toBe(false)

    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_123456')
    expect(isRazorpayConfigured()).toBe(true)

    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_123456')
    expect(isRazorpayConfigured()).toBe(true)

    vi.stubEnv('RAZORPAY_KEY_SECRET', '   ')
    expect(isRazorpayConfigured()).toBe(false)

    vi.unstubAllEnvs()
  })

  it('guards creator UX, slugification, callout defaults, upload progress, and image preview validation', async () => {
    const { isPreviewableImageUrl } = await import('@/lib/media/preview-url')
    expect(isPreviewableImageUrl('')).toBe(false)
    expect(isPreviewableImageUrl('h')).toBe(false)
    expect(isPreviewableImageUrl('http://u')).toBe(false)
    expect(isPreviewableImageUrl('http://ux-creator-academy.localhost:3010/brand/logo-mark.svg')).toBe(true)
    expect(isPreviewableImageUrl('/api/storage/files/course-images/t1/thumb.png')).toBe(true)
    expect(isPreviewableImageUrl('/brand/logo-mark.svg')).toBe(true)

    const proxySrc = readFileSync(path.resolve(process.cwd(), 'proxy.ts'), 'utf8')
    expect(proxySrc).toContain('absoluteRedirect(')
    expect(proxySrc).toContain('if (!error) {')
    expect(proxySrc).toContain('if (!directError) {')

    const courseFormSrc = readFileSync(path.resolve(process.cwd(), 'components/teacher/course-form.tsx'), 'utf8')
    expect(courseFormSrc).not.toContain('type="url"')
    expect(courseFormSrc).toContain('useDebouncedImagePreview')

    const videoUploadSrc = readFileSync(path.resolve(process.cwd(), 'lib/storage/lesson-video-upload.ts'), 'utf8')
    expect(videoUploadSrc).toContain('new XMLHttpRequest()')
    expect(videoUploadSrc).toContain('xhr.upload.onprogress')
    expect(videoUploadSrc).toContain('xhr.status === 413')

    const calloutSrc = readFileSync(path.resolve(process.cwd(), 'components/lesson/callout.tsx'), 'utf8')
    expect(calloutSrc).not.toContain('Información')
    expect(calloutSrc).toContain("defaultTitle: 'Information'")

    const bannerSrc = readFileSync(path.resolve(process.cwd(), 'components/public/powered-by-banner.tsx'), 'utf8')
    expect(bannerSrc).toContain('getLocale()')
    expect(bannerSrc).toContain('/${locale}/create-school')

    const coursesActionSrc = readFileSync(path.resolve(process.cwd(), 'app/actions/teacher/courses.ts'), 'utf8')
    expect(coursesActionSrc).toContain('export async function setCourseStatus(')
    expect(coursesActionSrc).toContain('published_at:')

    const lessonCtxSrc = readFileSync(
      path.resolve(process.cwd(), 'components/teacher/lesson-editor/lesson-editor-context.tsx'),
      'utf8',
    )
    expect(lessonCtxSrc).toContain('stripStarterPlaceholders(formData.content).trim().length > 0')

    const trailerSrc = readFileSync(path.resolve(process.cwd(), 'components/public/course-trailer.tsx'), 'utf8')
    expect(trailerSrc).toContain('isDirectVideoUrl(trailerUrl)')

    const uploadRouteSrc = readFileSync(path.resolve(process.cwd(), 'app/api/storage/upload/route.ts'), 'utf8')
    expect(uploadRouteSrc).not.toContain("source: 'upload'")

    const puckContactSrc = readFileSync(
      path.resolve(process.cwd(), 'lib/puck/components/lms/contact-form.tsx'),
      'utf8',
    )
    expect(puckContactSrc).toContain("fetch('/api/leads'")

    const platformContactSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/(public)/contact/contact-form-client.tsx'),
      'utf8',
    )
    expect(platformContactSrc).toContain("fetch('/api/contact'")

    const browseSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/student/browse/page.tsx'),
      'utf8',
    )
    expect(browseSrc).not.toContain('RecommendedToolsShelf')
  })

  it('wires VPS asset uploads, bulk import, preview toggle, video resume, resource preview, referral promo & pixel conversion tracking', () => {
    const assetUploaderSrc = readFileSync(
      path.resolve(process.cwd(), 'components/assets/asset-uploader.tsx'),
      'utf8',
    )
    expect(assetUploaderSrc).toContain('/api/storage/upload')
    expect(assetUploaderSrc).not.toContain('storage.from(')

    const curriculumBuilderSrc = readFileSync(
      path.resolve(process.cwd(), 'components/teacher/curriculum-builder/curriculum-builder.tsx'),
      'utf8',
    )
    expect(curriculumBuilderSrc).toContain('LessonPreviewToggle')
    expect(curriculumBuilderSrc).toContain('BulkImportModal')

    const newLessonPageSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/teacher/courses/[courseId]/lessons/new/page.tsx'),
      'utf8',
    )
    expect(newLessonPageSrc).toContain('initialModuleId')

    const playerSrc = readFileSync(
      path.resolve(process.cwd(), 'components/lesson/secure-video-player.tsx'),
      'utf8',
    )
    expect(playerSrc).toContain('onTimeUpdate')
    expect(playerSrc).toContain('video_time_')

    const resourcesSrc = readFileSync(
      path.resolve(process.cwd(), 'components/student/lesson-resources.tsx'),
      'utf8',
    )
    expect(resourcesSrc).toContain('preview-resource-')

    const checkoutFormSrc = readFileSync(
      path.resolve(process.cwd(), 'components/public/checkout-form.tsx'),
      'utf8',
    )
    expect(checkoutFormSrc).toContain('redeemReferralCode')
    expect(checkoutFormSrc).toContain('InitiateCheckout')

    const checkoutSuccessSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/(public)/checkout/success/page.tsx'),
      'utf8',
    )
    expect(checkoutSuccessSrc).toContain('CheckoutConversionTracker')

    const leadFormSrc = readFileSync(
      path.resolve(process.cwd(), 'components/public/lead-enquiry-form.tsx'),
      'utf8',
    )
    expect(leadFormSrc).toContain('trackMarketingEvent')

    const filterBarSrc = readFileSync(
      path.resolve(process.cwd(), 'components/marketplace/marketplace-filter-bar.tsx'),
      'utf8',
    )
    expect(filterBarSrc).toContain('id="marketplace-sort-select"')
    expect(filterBarSrc).toContain('name="sort"')

    const courseDetailsSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/(public)/courses/[id]/page.tsx'),
      'utf8',
    )
    expect(courseDetailsSrc).toContain("from('course_modules')")

    const crmClientSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/admin/crm/crm-client.tsx'),
      'utf8',
    )
    expect(crmClientSrc).toContain('/dashboard/admin/settings/webhooks')

    const enterprisePageSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/dashboard/admin/enterprise/page.tsx'),
      'utf8',
    )
    expect(enterprisePageSrc).not.toContain('buttonVariants(')

    const auditViewerSrc = readFileSync(
      path.resolve(process.cwd(), 'components/institution/institution-audit-log-viewer.tsx'),
      'utf8',
    )
    expect(auditViewerSrc).toContain("timeZone: 'UTC'")

    const lessonHeaderSrc = readFileSync(
      path.resolve(process.cwd(), 'components/teacher/lesson-editor/lesson-editor-header.tsx'),
      'utf8',
    )
    expect(lessonHeaderSrc).toContain('hidden xl:flex')

    const lessonDetailsSrc = readFileSync(
      path.resolve(process.cwd(), 'components/teacher/lesson-editor/lesson-details-step.tsx'),
      'utf8',
    )
    expect(lessonDetailsSrc).toContain('(isDirectVideo || previewEmbedUrl) && initialData?.id')

    const headerTitleSrc = readFileSync(
      path.resolve(process.cwd(), 'components/platform/header-title.tsx'),
      'utf8',
    )
    expect(headerTitleSrc).toContain("support: 'support'")
    expect(headerTitleSrc).toContain("referrals: 'referrals'")

    const platformOverviewSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/platform/page.tsx'),
      'utf8',
    )
    expect(platformOverviewSrc).toContain('inr(mrr)')
    expect(platformOverviewSrc).toContain("currency: 'INR'")

    const planEditorSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/platform/plans/plan-editor.tsx'),
      'utf8',
    )
    expect(planEditorSrc).toContain('htmlFor={`plan-monthly-${plan.plan_id}`}')
    expect(planEditorSrc).toContain('Monthly Price (INR')

    const supportClientSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/platform/support/support-client.tsx'),
      'utf8',
    )
    expect(supportClientSrc).toContain("'All Priorities'")
    expect(supportClientSrc).toContain("'All Categories'")

    const moderationSrc = readFileSync(
      path.resolve(process.cwd(), 'components/marketplace/admin-moderation-desk.tsx'),
      'utf8',
    )
    expect(moderationSrc).toContain('flex-wrap items-center gap-1.5')

    const tenantsSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/platform/tenants/page.tsx'),
      'utf8',
    )
    expect(tenantsSrc).toContain('min-w-0 w-full max-w-full flex-1')
    expect(tenantsSrc).toContain('matching')

    const platformLayoutSrc = readFileSync(
      path.resolve(process.cwd(), 'app/[locale]/platform/layout.tsx'),
      'utf8',
    )
    expect(platformLayoutSrc).toContain('<PlatformSidebar {...sidebarCounts} />')
    expect(platformLayoutSrc).not.toContain('<Suspense fallback={<PlatformSidebar')
  })
})
