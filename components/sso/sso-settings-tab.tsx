'use client'

import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Shield, Key, Copy, Check, Clock, AlertTriangle, Trash2 } from 'lucide-react'
import type { TenantSsoProviderRecord, SpMetadataDetails } from '@/lib/sso/types'

interface SsoSettingsTabProps {
  initialProviders: TenantSsoProviderRecord[]
  spMetadata: SpMetadataDetails
}

export function SsoSettingsTab({ initialProviders, spMetadata }: SsoSettingsTabProps) {
  const [providers, setProviders] = useState<TenantSsoProviderRecord[]>(initialProviders)
  const [providerName, setProviderName] = useState('')
  const [issuer, setIssuer] = useState('')
  const [metadataUrl, setMetadataUrl] = useState('')
  const [emailDomains, setEmailDomains] = useState('')
  const [provisioningPolicy, setProvisioningPolicy] = useState<'invitation_only' | 'jit_student'>('invitation_only')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2500)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    setIsSubmitting(true)

    const domainsArray = emailDomains
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean)

    if (domainsArray.length === 0) {
      setError('Please provide at least one institutional email domain')
      setIsSubmitting(false)
      return
    }

    try {
      const res = await fetch('/api/sso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerName,
          protocolType: 'saml',
          issuer,
          metadataUrl: metadataUrl || undefined,
          emailDomains: domainsArray,
          provisioningPolicy,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit SSO request')
      }

      setProviders([data.provider, ...providers])
      setSuccess('SSO integration request submitted successfully. A platform administrator will verify and activate your provider.')
      setProviderName('')
      setIssuer('')
      setMetadataUrl('')
      setEmailDomains('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRemove = async (providerId: string) => {
    if (!confirm('Are you sure you want to remove this SSO provider configuration? Live SSO authentication for this provider will be revoked.')) {
      return
    }

    try {
      const res = await fetch(`/api/sso/${providerId}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to remove provider')
      }
      setProviders(providers.filter((p) => p.id !== providerId))
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to remove provider')
    }
  }

  const renderStatusBadge = (status: TenantSsoProviderRecord['status']) => {
    switch (status) {
      case 'active':
        return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white">Active</Badge>
      case 'requested':
      case 'pending_approval':
        return (
          <Badge variant="outline" className="text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-700 gap-1">
            <Clock className="w-3 h-3" /> Pending Review
          </Badge>
        )
      case 'disabled':
        return <Badge variant="secondary">Disabled</Badge>
      case 'failed':
        return (
          <Badge variant="destructive" className="gap-1">
            <AlertTriangle className="w-3 h-3" /> Verification Failed
          </Badge>
        )
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  return (
    <div className="space-y-6">
      {/* Service Provider Details Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary" />
            <CardTitle>Service Provider (SP) Metadata</CardTitle>
          </div>
          <CardDescription>
            Provide these configuration parameters to your IT identity team (Okta, Microsoft Entra ID / Azure AD, Google Workspace, Ping Identity).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="p-3 bg-muted rounded-md space-y-1">
              <span className="text-xs font-semibold text-muted-foreground uppercase">Entity ID / Audience</span>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs break-all">{spMetadata.entityId}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 shrink-0"
                  onClick={() => handleCopy(spMetadata.entityId, 'sp_entity_id')}
                >
                  {copiedKey === 'sp_entity_id' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
              </div>
            </div>

            <div className="p-3 bg-muted rounded-md space-y-1">
              <span className="text-xs font-semibold text-muted-foreground uppercase">ACS URL (Single Sign-On URL)</span>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs break-all">{spMetadata.acsUrl}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 shrink-0"
                  onClick={() => handleCopy(spMetadata.acsUrl, 'sp_acs_url')}
                >
                  {copiedKey === 'sp_acs_url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
              </div>
            </div>
          </div>

          <div className="p-3 bg-muted rounded-md space-y-1 text-sm">
            <span className="text-xs font-semibold text-muted-foreground uppercase">NameID Format & Attributes</span>
            <div className="text-xs text-muted-foreground">
              Format: <code className="text-foreground">{spMetadata.nameIdFormat}</code>. Expected SAML assertion attributes: <code>email</code> (Required), <code>first_name</code>, <code>last_name</code>.
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Existing SSO Providers List */}
      <Card>
        <CardHeader>
          <CardTitle>Configured Identity Providers</CardTitle>
          <CardDescription>
            Active and requested Single Sign-On connections for your institution.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {providers.length === 0 ? (
            <div className="text-center py-6 text-sm text-muted-foreground">
              No SSO providers configured. Submit an integration request below to enable enterprise SSO.
            </div>
          ) : (
            <div className="space-y-4">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col md:flex-row md:items-center justify-between p-4 border rounded-lg gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Key className="w-4 h-4 text-primary" />
                      <span className="font-semibold">{p.providerName}</span>
                      {renderStatusBadge(p.status)}
                      <Badge variant="outline" className="text-xs">SAML 2.0</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground space-y-0.5">
                      <div>Issuer (EntityID): <code className="text-foreground">{p.issuer}</code></div>
                      <div>Email Domains: <span className="font-medium text-foreground">{p.emailDomains.join(', ')}</span></div>
                      <div>Provisioning: <span className="font-medium text-foreground">{p.provisioningPolicy === 'jit_student' ? 'Just-in-Time (JIT) Student' : 'Invitation-Only'}</span></div>
                    </div>
                    {p.failureReason && (
                      <p className="text-xs text-destructive mt-1">{p.failureReason}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={() => handleRemove(p.id)}
                    >
                      <Trash2 className="w-4 h-4 mr-1" /> Remove
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Request New SSO Provider Form */}
      <Card>
        <CardHeader>
          <CardTitle>Request SSO Integration</CardTitle>
          <CardDescription>
            Register your institution&apos;s SAML 2.0 Identity Provider. Our platform security team verifies all metadata before activating live routing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">
                {error}
              </div>
            )}
            {success && (
              <div className="p-3 text-sm text-emerald-600 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-md">
                {success}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="providerName">Identity Provider Name</Label>
                <Input
                  id="providerName"
                  placeholder="e.g. Microsoft Entra ID / Okta"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="issuer">IdP Issuer (Entity ID URI)</Label>
                <Input
                  id="issuer"
                  placeholder="e.g. https://sts.windows.net/tenant-guid/ or https://school.okta.com"
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="metadataUrl">Metadata URL (HTTPS)</Label>
                <Input
                  id="metadataUrl"
                  type="url"
                  placeholder="https://login.microsoftonline.com/.../federationmetadata.xml"
                  value={metadataUrl}
                  onChange={(e) => setMetadataUrl(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="emailDomains">Institutional Email Domains</Label>
                <Input
                  id="emailDomains"
                  placeholder="e.g. academy.edu, students.academy.edu (comma separated)"
                  value={emailDomains}
                  onChange={(e) => setEmailDomains(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="provisioningPolicy">User Provisioning Policy</Label>
              <select
                id="provisioningPolicy"
                className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={provisioningPolicy}
                onChange={(e) => setProvisioningPolicy(e.target.value as 'invitation_only' | 'jit_student')}
              >
                <option value="invitation_only">Invitation-Only (Recommended: User must hold an invitation or pre-existing account)</option>
                <option value="jit_student">Just-In-Time (JIT) Student (Auto-provisions students subject to seat quota limits)</option>
              </select>
              <p className="text-xs text-muted-foreground">
                Administrative and teacher accounts are never auto-provisioned via JIT.
              </p>
            </div>

            <div className="pt-2">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Submitting Request...' : 'Submit SSO Request'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
