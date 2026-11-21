import type { DnsRecordInstruction, VerificationMetadata } from './types'

/**
 * Builds actionable, structured DNS record instructions for the institutional administrator.
 */
export function buildDnsInstructions(
  hostname: string,
  metadata: VerificationMetadata
): DnsRecordInstruction[] {
  const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || 'lmsplatform.com')
    .split(':')[0]
    .toLowerCase()
  const fallbackOrigin = metadata.cnameTarget || `custom-domains.${platformDomain}`

  const instructions: DnsRecordInstruction[] = [
    {
      type: 'CNAME',
      name: hostname,
      value: fallbackOrigin,
      purpose: 'routing',
      description: 'Points traffic on your domain to the MAKT enterprise portal edge.',
    },
  ]

  if (metadata.ownershipTxtName && metadata.ownershipTxtValue) {
    instructions.push({
      type: 'TXT',
      name: metadata.ownershipTxtName,
      value: metadata.ownershipTxtValue,
      purpose: 'ownership_verification',
      description: 'Proves authoritative ownership of this domain to Cloudflare for SaaS.',
    })
  }

  if (metadata.sslTxtName && metadata.sslTxtValue) {
    instructions.push({
      type: 'TXT',
      name: metadata.sslTxtName,
      value: metadata.sslTxtValue,
      purpose: 'ssl_validation',
      description: 'Authorizes automated issuance of managed TLS/SSL certificates for your domain.',
    })
  }

  return instructions
}
