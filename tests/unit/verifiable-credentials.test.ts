import { describe, it, expect } from 'vitest'
import {
  generateAchievementCredential,
  validateCredentialStructure,
  type AchievementCredentialInput,
} from '@/lib/certificates/open-badges'
import {
  generateIssuerKeyPair,
  addProofToCredential,
  verifyCredential,
  encryptPrivateKey,
  decryptPrivateKey,
} from '@/lib/certificates/crypto'

describe('Verifiable Credentials & Open Badges 3.0 Engine', () => {
  const appUrl = 'https://academy.makt.io'
  const issuerName = 'MAKT Learning Institute'

  const sampleInput: AchievementCredentialInput = {
    certificateId: 'cert-uuid-001',
    userId: 'user-uuid-123',
    userEmail: 'student@example.com',
    userName: 'Jane Doe',
    courseId: 201,
    courseTitle: 'Full-Stack Distributed Systems',
    courseDescription: 'Advanced cloud architecture, concurrency, and distributed algorithms.',
    verificationCode: 'VERIFY-ABC-12345',
    issuedAt: new Date('2026-11-20T10:00:00Z'),
    template: {
      name: 'Full-Stack Distributed Systems Master',
      achievement_type: 'Certificate',
      achievement_criteria_narrative: 'Complete all 12 modules and achieve 80% on the final project.',
      min_lesson_completion_pct: 100,
      min_exam_pass_score: 80,
      requires_all_exams: true,
      tags: ['cloud', 'distributed-systems', 'architecture'],
    },
    completionData: {
      totalLessons: 12,
      completedLessons: 12,
      completionPercentage: 100,
      totalExams: 2,
      submittedExams: 2,
      averageExamScore: 92,
      allExamsPassed: true,
      completedAt: '2026-11-20T09:30:00Z',
    },
  }

  it('generates a compliant Open Badges 3.0 AchievementCredential structure', () => {
    const credential = generateAchievementCredential(sampleInput, appUrl, issuerName)

    expect(credential['@context']).toContain('https://www.w3.org/2018/credentials/v1')
    expect(credential['@context']).toContain('https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json')
    expect(credential['@context']).toContain('https://w3id.org/security/data-integrity/v1')
    expect(credential.type).toEqual(['VerifiableCredential', 'OpenBadgeCredential'])
    expect(credential.id).toBe(`${appUrl}/credentials/${sampleInput.certificateId}`)
    expect(credential.issuer.id).toBe(`${appUrl}/issuers/main`)
    expect(credential.issuer.name).toBe(issuerName)
    expect(credential.credentialSubject.id).toBe('did:web:academy.makt.io:users:user-uuid-123')
    expect(credential.credentialSubject.achievement.name).toBe('Full-Stack Distributed Systems Master')
    expect(credential.credentialStatus?.id).toBe(`${appUrl}/api/certificates/status/${sampleInput.certificateId}#0`)
    expect(credential.credentialStatus?.type).toBe('BitstringStatusListEntry')
    expect(credential.evidence?.[0].description).toContain('Completed 12 of 12 lessons (100%) and achieved 92% average on 2 exams')

    const validation = validateCredentialStructure(credential)
    expect(validation.valid).toBe(true)
    expect(validation.errors).toHaveLength(0)
  })

  it('signs credential and produces a verifiable W3C DataIntegrityProof (eddsa-rdfc-2022)', () => {
    const keyPair = generateIssuerKeyPair()
    const credential = generateAchievementCredential(sampleInput, appUrl, issuerName)

    const verificationMethod = `${appUrl}/api/certificates/keys/key-1`
    const signedCredential = addProofToCredential(credential, keyPair.privateKey, verificationMethod)

    expect(signedCredential.proof).toBeDefined()
    expect(signedCredential.proof.type).toBe('DataIntegrityProof')
    expect(signedCredential.proof.cryptosuite).toBe('eddsa-rdfc-2022')
    expect(signedCredential.proof.verificationMethod).toBe(verificationMethod)
    expect(signedCredential.proof.proofPurpose).toBe('assertionMethod')
    expect(signedCredential.proof.proofValue.startsWith('z')).toBe(true)

    // Independent verification using public key
    const isValid = verifyCredential(signedCredential, keyPair.publicKey)
    expect(isValid).toBe(true)

    const validation = validateCredentialStructure(signedCredential)
    expect(validation.valid).toBe(true)
  })

  it('preserves verification support for legitimately issued historical Ed25519Signature2020 credentials', () => {
    const keyPair = generateIssuerKeyPair()
    const credential = generateAchievementCredential(sampleInput, appUrl, issuerName)

    const verificationMethod = `${appUrl}/api/certificates/keys/key-historical`
    const legacyCredential = addProofToCredential(credential, keyPair.privateKey, verificationMethod, {
      suite: 'Ed25519Signature2020',
    })

    expect(legacyCredential.proof.type).toBe('Ed25519Signature2020')
    expect(legacyCredential.proof.cryptosuite).toBeUndefined()
    expect(legacyCredential.proof.verificationMethod).toBe(verificationMethod)
    expect(legacyCredential.proof.proofValue.startsWith('z')).toBe(true)

    // Historical verification succeeds
    const isValid = verifyCredential(legacyCredential, keyPair.publicKey)
    expect(isValid).toBe(true)

    const validation = validateCredentialStructure(legacyCredential)
    expect(validation.valid).toBe(true)
  })

  it('detects tampering and rejects signature if credential content was modified', () => {
    const keyPair = generateIssuerKeyPair()
    const credential = generateAchievementCredential(sampleInput, appUrl, issuerName)
    const signedCredential = addProofToCredential(credential, keyPair.privateKey, `${appUrl}/api/certificates/keys/key-1`)

    // Verify untouched credential passes
    expect(verifyCredential(signedCredential, keyPair.publicKey)).toBe(true)

    // Tamper Vector 1: Alter student display name
    const tamperedStudent = JSON.parse(JSON.stringify(signedCredential))
    tamperedStudent.credentialSubject.id = 'did:web:academy.makt.io:users:fraudulent-user'
    expect(verifyCredential(tamperedStudent, keyPair.publicKey)).toBe(false)

    // Tamper Vector 2: Alter achievement grade/score in evidence
    const tamperedEvidence = JSON.parse(JSON.stringify(signedCredential))
    tamperedEvidence.evidence[0].description = 'Completed 12 of 12 lessons (100%) and achieved 100% average on 2 exams'
    expect(verifyCredential(tamperedEvidence, keyPair.publicKey)).toBe(false)

    // Tamper Vector 3: Alter achievement title
    const tamperedTitle = JSON.parse(JSON.stringify(signedCredential))
    tamperedTitle.credentialSubject.achievement.name = 'Fake Ph.D. In Computer Science'
    expect(verifyCredential(tamperedTitle, keyPair.publicKey)).toBe(false)
  })

  it('rejects credential verification when tested against an incorrect issuer public key', () => {
    const genuineKeyPair = generateIssuerKeyPair()
    const foreignKeyPair = generateIssuerKeyPair()

    const credential = generateAchievementCredential(sampleInput, appUrl, issuerName)
    const signedCredential = addProofToCredential(credential, genuineKeyPair.privateKey, `${appUrl}/api/certificates/keys/key-1`)

    // Verification against true key passes
    expect(verifyCredential(signedCredential, genuineKeyPair.publicKey)).toBe(true)

    // Verification against another key fails
    expect(verifyCredential(signedCredential, foreignKeyPair.publicKey)).toBe(false)
  })

  it('guarantees key rotation preserves historical verification of older credentials', () => {
    // 1. Issue credential using Key Version 1
    const keyV1 = generateIssuerKeyPair()
    const credV1 = generateAchievementCredential(sampleInput, appUrl, issuerName)
    const signedV1 = addProofToCredential(credV1, keyV1.privateKey, `${appUrl}/api/certificates/keys/v1`)

    // 2. Rotate to Key Version 2
    const keyV2 = generateIssuerKeyPair()
    const sampleInputV2 = { ...sampleInput, certificateId: 'cert-uuid-002' }
    const credV2 = generateAchievementCredential(sampleInputV2, appUrl, issuerName)
    const signedV2 = addProofToCredential(credV2, keyV2.privateKey, `${appUrl}/api/certificates/keys/v2`)

    // 3. Verify V2 verifies against new key
    expect(verifyCredential(signedV2, keyV2.publicKey)).toBe(true)
    expect(verifyCredential(signedV2, keyV1.publicKey)).toBe(false)

    // 4. Verify historical V1 credential STILL verifies against historical keyV1
    expect(verifyCredential(signedV1, keyV1.publicKey)).toBe(true)
    expect(verifyCredential(signedV1, keyV2.publicKey)).toBe(false)
  })

  it('encrypts and decrypts issuer private keys using AES-256-GCM without data loss', () => {
    const keyPair = generateIssuerKeyPair()
    const secret = 'super-secret-vault-master-key-32-bytes!'

    const encrypted = encryptPrivateKey(keyPair.privateKey, secret)
    expect(encrypted).toContain(':') // iv:tag:ciphertext

    const decrypted = decryptPrivateKey(encrypted, secret)
    expect(decrypted).toBe(keyPair.privateKey)
  })
})
