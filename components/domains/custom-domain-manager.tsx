'use client'

import React, { useState } from 'react'
import {
  Globe,
  Plus,
  ShieldCheck,
  Clock,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Star,
  ExternalLink,
  Loader2,
  Lock,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import type { TenantDomainRecord, DnsRecordInstruction } from '@/lib/domains/types'

interface CustomDomainManagerProps {
  tenantSlug: string
  initialDomains: (TenantDomainRecord & { dnsInstructions?: DnsRecordInstruction[] })[]
  className?: string
}

export function CustomDomainManager({
  tenantSlug,
  initialDomains,
  className,
}: CustomDomainManagerProps) {
  const [domains, setDomains] = useState(initialDomains)
  const [newHostname, setNewHostname] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const platformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || 'lmsplatform.com'
  const defaultSubdomainUrl = `https://${tenantSlug}.${platformDomain.split(':')[0]}`

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = newHostname.trim().toLowerCase()
    if (!trimmed) return

    setIsAdding(true)
    try {
      const res = await fetch('/api/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: trimmed }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add custom domain')
      }

      toast.success('Custom domain registered. Configure DNS records below.')
      setNewHostname('')
      // Refresh domain list
      await refreshDomainList()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error adding domain')
    } finally {
      setIsAdding(false)
    }
  }

  async function refreshDomainList() {
    try {
      const res = await fetch('/api/domains')
      const data = await res.json()
      if (res.ok && data.domains) {
        setDomains(data.domains)
      }
    } catch {
      // silent refresh error
    }
  }

  async function handleVerify(domainId: string) {
    setVerifyingId(domainId)
    try {
      const res = await fetch(`/api/domains/${domainId}/verify`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Verification check failed')
      }

      if (data.readyToActivate || data.domain?.status === 'active') {
        toast.success('Domain and SSL certificate successfully verified and active!')
      } else {
        toast.info('Verification in progress. DNS records are propagating.')
      }

      await refreshDomainList()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification error')
    } finally {
      setVerifyingId(null)
    }
  }

  async function handleSetPrimary(domainId: string) {
    try {
      const res = await fetch(`/api/domains/${domainId}/primary`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to set primary domain')
      }
      toast.success('Primary domain updated successfully.')
      await refreshDomainList()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error setting primary domain')
    }
  }

  async function handleRemove(domainId: string, hostname: string) {
    if (!confirm(`Are you sure you want to remove "${hostname}"? Routing through this domain will be disabled.`)) {
      return
    }

    try {
      const res = await fetch(`/api/domains/${domainId}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remove domain')
      }
      toast.success(`Domain ${hostname} removed.`)
      await refreshDomainList()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error removing domain')
    }
  }

  function copyToClipboard(text: string, key: string) {
    navigator.clipboard.writeText(text)
    setCopiedKey(key)
    toast.success('Copied to clipboard')
    setTimeout(() => setCopiedKey(null), 2000)
  }

  function getStatusBadge(domain: TenantDomainRecord) {
    if (domain.status === 'active' && domain.sslStatus === 'active') {
      return (
        <Badge variant="default" className="bg-emerald-600 hover:bg-emerald-700 text-xs flex items-center gap-1">
          <Lock className="h-3 w-3" />
          Active & SSL Ready
        </Badge>
      )
    }
    if (domain.status === 'pending_ownership') {
      return (
        <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 text-xs flex items-center gap-1">
          <Clock className="h-3 w-3" />
          Pending DNS Ownership
        </Badge>
      )
    }
    if (domain.status === 'pending_certificate' || domain.sslStatus === 'pending_validation') {
      return (
        <Badge variant="secondary" className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200 text-xs flex items-center gap-1">
          <ShieldCheck className="h-3 w-3" />
          Provisioning SSL
        </Badge>
      )
    }
    if (domain.status === 'failed') {
      return (
        <Badge variant="destructive" className="text-xs flex items-center gap-1">
          <AlertCircle className="h-3 w-3" />
          Verification Failed
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="text-xs">
        {domain.status}
      </Badge>
    )
  }

  return (
    <div className={`space-y-6 ${className || ''}`} data-testid="custom-domain-manager">
      {/* Platform Default Subdomain Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" />
            Standard Platform Subdomain
          </CardTitle>
          <CardDescription className="text-xs">
            Your academy is always securely accessible via your platform subdomain.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-muted px-3 py-1.5 font-mono text-xs font-medium">
              {defaultSubdomainUrl}
            </div>
            <Badge variant="outline" className="text-[11px]">
              Default Route
            </Badge>
          </div>
          <a
            href={defaultSubdomainUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-primary hover:underline"
          >
            Visit <ExternalLink className="h-3 w-3" />
          </a>
        </CardContent>
      </Card>

      {/* Add Custom Domain Form */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            Connect an Institution-Owned Domain
          </CardTitle>
          <CardDescription className="text-xs">
            Connect a custom domain or subdomain (e.g. <code>academy.yourschool.edu</code>).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddDomain} className="flex gap-2">
            <div className="flex-1">
              <Label htmlFor="custom-hostname" className="sr-only">
                Custom Domain Hostname
              </Label>
              <Input
                id="custom-hostname"
                value={newHostname}
                onChange={(e) => setNewHostname(e.target.value)}
                placeholder="academy.yourschool.edu"
                className="text-xs"
                disabled={isAdding}
              />
            </div>
            <Button type="submit" disabled={isAdding || !newHostname.trim()} size="sm" className="text-xs">
              {isAdding ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
              Connect Domain
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Domains List */}
      {domains.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold">Configured Custom Domains</h3>
          {domains.map((domain) => (
            <Card key={domain.id} className="overflow-hidden" data-testid={`domain-card-${domain.hostname}`}>
              <CardHeader className="flex flex-row items-center justify-between pb-3 bg-muted/20">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{domain.hostname}</span>
                    {domain.isPrimary && (
                      <Badge variant="default" className="text-[10px] py-0 px-1.5 flex items-center gap-1">
                        <Star className="h-2.5 w-2.5 fill-current" />
                        Primary Domain
                      </Badge>
                    )}
                    {getStatusBadge(domain)}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Last verified: {domain.lastVerifiedAt ? new Date(domain.lastVerifiedAt).toLocaleString() : 'Never'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleVerify(domain.id)}
                    disabled={verifyingId === domain.id}
                    className="text-xs"
                  >
                    {verifyingId === domain.id ? (
                      <Loader2 className="h-3 w-3 animate-spin mr-1" />
                    ) : (
                      <RefreshCw className="h-3 w-3 mr-1" />
                    )}
                    Check DNS & SSL
                  </Button>
                  {!domain.isPrimary && domain.status === 'active' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSetPrimary(domain.id)}
                      className="text-xs"
                    >
                      Make Primary
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemove(domain.id, domain.hostname)}
                    className="text-destructive hover:bg-destructive/10 text-xs px-2"
                    aria-label={`Remove domain ${domain.hostname}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>

              {/* DNS Instructions Table */}
              {domain.status !== 'active' && domain.dnsInstructions && domain.dnsInstructions.length > 0 && (
                <CardContent className="pt-4 space-y-3">
                  <div className="rounded-md bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                    <p className="font-medium">DNS Configuration Required:</p>
                    <p className="text-[11px] mt-0.5 opacity-90">
                      Add the following DNS records in your DNS provider (Cloudflare, Route53, GoDaddy, etc.).
                    </p>
                  </div>

                  <div className="overflow-x-auto rounded border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted text-[11px] font-semibold text-muted-foreground border-b">
                        <tr>
                          <th className="p-2 text-left">Record Type</th>
                          <th className="p-2 text-left">Name / Host</th>
                          <th className="p-2 text-left">Target Value</th>
                          <th className="p-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y font-mono">
                        {domain.dnsInstructions.map((inst, idx) => (
                          <tr key={idx} className="hover:bg-muted/30">
                            <td className="p-2 font-bold text-foreground">{inst.type}</td>
                            <td className="p-2 truncate max-w-[200px]" title={inst.name}>
                              {inst.name}
                            </td>
                            <td className="p-2 truncate max-w-[280px]" title={inst.value}>
                              {inst.value}
                            </td>
                            <td className="p-2 text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => copyToClipboard(inst.value, `${domain.id}-${idx}`)}
                                className="h-7 px-2 text-xs"
                              >
                                {copiedKey === `${domain.id}-${idx}` ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
