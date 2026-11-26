import { describe, expect, it, vi } from 'vitest'
import {
  communityNotificationMessage,
  insertIdempotentCommunityNotification,
  parseCommunityNotificationMeta,
} from '@/lib/community/notifications'

describe('M6.2 Q&A endorsement and moderation notifications', () => {
  it('parses and formats community_answer_endorsed and community_moderation_outcome metadata', () => {
    const endorsed = parseCommunityNotificationMeta({
      kind: 'community_answer_endorsed',
      post_id: '11111111-1111-4111-8111-111111111111',
      course_id: 2001,
      comment_id: '22222222-2222-4222-8222-222222222222',
      actor_id: '33333333-3333-4333-8333-333333333333',
      actor_name: 'Dr. Ada',
      actor_role: 'teacher',
      snippet: 'Great explanation',
    })
    expect(endorsed?.kind).toBe('community_answer_endorsed')
    expect(communityNotificationMessage(endorsed!, 'Instructor')).toEqual({
      key: 'answerEndorsed',
      values: { name: 'Dr. Ada' },
    })

    const mod = parseCommunityNotificationMeta({
      kind: 'community_moderation_outcome',
      post_id: '11111111-1111-4111-8111-111111111111',
      outcome: 'hidden',
      target_type: 'post',
    })
    expect(mod?.kind).toBe('community_moderation_outcome')
    expect(communityNotificationMessage(mod!, 'Moderator')).toEqual({
      key: 'moderationOutcome',
      values: { outcome: 'hidden' },
    })
  })

  it('inserts idempotent notifications and skips duplicate user_notifications on conflict', async () => {
    const userNotifInserts: unknown[] = []
    let callCount = 0
    const mockAdmin = {
      from: vi.fn((table: string) => {
        if (table === 'notifications') {
          return {
            insert: () => ({
              select: () => ({
                maybeSingle: async () => {
                  callCount++
                  if (callCount === 1) return { data: { id: 42 }, error: null }
                  return { data: null, error: { code: '23505', message: 'duplicate' } }
                },
              }),
            }),
          }
        }
        return {
          insert: async (row: unknown) => {
            userNotifInserts.push(row)
            return { error: null }
          },
        }
      }),
    }

    await insertIdempotentCommunityNotification(mockAdmin, {
      tenantId: 't1',
      recipientId: 'u1',
      actorId: 'u2',
      postId: 'p1',
      title: 'Endorsed',
      content: 'Your answer was endorsed',
      idempotencyKey: 'endorse:p1:c1:u1',
      metadata: { kind: 'community_answer_endorsed' },
    })

    // Retry with identical idempotency key
    await insertIdempotentCommunityNotification(mockAdmin, {
      tenantId: 't1',
      recipientId: 'u1',
      actorId: 'u2',
      postId: 'p1',
      title: 'Endorsed',
      content: 'Your answer was endorsed',
      idempotencyKey: 'endorse:p1:c1:u1',
      metadata: { kind: 'community_answer_endorsed' },
    })

    expect(userNotifInserts).toHaveLength(1)
  })
})
