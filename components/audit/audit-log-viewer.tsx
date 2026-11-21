'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ShieldCheck,
  ShieldAlert,
  Download,
  Search,
  RefreshCw,
  Plus,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Server,
} from 'lucide-react'
import type {
  EnterpriseAuditEvent,
  AuditCategory,
  AuditOutcome,
  SiemDestinationRecord,
  SiemQueueMetrics,
  CreateSiemDestinationInput,
} from '@/lib/audit/types'

interface AuditLogViewerProps {
  initialEvents: EnterpriseAuditEvent[]
  initialTotal: number
  tenantId: string
}

export function AuditLogViewer({
  initialEvents,
  initialTotal,
  tenantId,
}: AuditLogViewerProps) {
  const [activeTab, setActiveTab] = useState<'events' | 'siem'>('events')
  const [events, setEvents] = useState<EnterpriseAuditEvent[]>(initialEvents)
  const [total, setTotal] = useState(initialTotal)
  const [loading, setLoading] = useState(false)

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')

  // Event detail dialog
  const [selectedEvent, setSelectedEvent] = useState<EnterpriseAuditEvent | null>(null)

  // Verification state per event ID
  const [verificationMap, setVerificationMap] = useState<
    Record<string, { valid: boolean; loading: boolean; calculated?: string }>
  >({})

  // Export state
  const [exporting, setExporting] = useState<'json' | 'csv' | null>(null)

  // SIEM Destinations & Metrics
  const [destinations, setDestinations] = useState<SiemDestinationRecord[]>([])
  const [queueMetrics, setQueueMetrics] = useState<SiemQueueMetrics | null>(null)
  const [siemLoading, setSiemLoading] = useState(false)
  const [showAddDestination, setShowAddDestination] = useState(false)
  const [testResults, setTestResults] = useState<Record<string, { loading: boolean; ok?: boolean; error?: string }>>({})

  // New Destination Form
  const [destName, setDestName] = useState('')
  const [destEndpoint, setDestEndpoint] = useState('')
  const [destType, setDestType] = useState<string>('https_webhook')
  const [destAuthType, setDestAuthType] = useState<string>('bearer_token')
  const [destAuthSecret, setDestAuthSecret] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const fetchEvents = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (categoryFilter !== 'all') params.set('category', categoryFilter)
      if (outcomeFilter !== 'all') params.set('outcome', outcomeFilter)
      if (searchQuery.trim()) params.set('search', searchQuery.trim())
      params.set('limit', '50')

      const res = await fetch(`/api/audit/events?${params.toString()}`)
      if (res.ok) {
        const data = await res.json()
        setEvents(data.events || [])
        setTotal(data.total || 0)
      }
    } catch (err) {
      console.error('Failed to load audit logs:', err)
    } finally {
      setLoading(false)
    }
  }, [categoryFilter, outcomeFilter, searchQuery])

  const fetchSiemData = useCallback(async () => {
    setSiemLoading(true)
    try {
      const [destRes, metricsRes] = await Promise.all([
        fetch('/api/audit/siem'),
        fetch('/api/audit/siem/queue'),
      ])
      if (destRes.ok) {
        const destData = await destRes.json()
        setDestDestinations(destData)
      }
      if (metricsRes.ok) {
        const metricsData = await metricsRes.json()
        setQueueMetrics(metricsData)
      }
    } catch (err) {
      console.error('Failed to load SIEM configuration:', err)
    } finally {
      setSiemLoading(false)
    }
  }, [])

  function setDestDestinations(d: SiemDestinationRecord[]) {
    setDestinations(d)
  }

  useEffect(() => {
    if (activeTab === 'siem') {
      fetchSiemData()
    }
  }, [activeTab, fetchSiemData])

  const handleVerifyEvent = async (event: EnterpriseAuditEvent) => {
    setVerificationMap((prev) => ({
      ...prev,
      [event.id]: { valid: false, loading: true },
    }))

    try {
      const res = await fetch(`/api/audit/events/${event.id}/verify`)
      const data = await res.json()
      setVerificationMap((prev) => ({
        ...prev,
        [event.id]: {
          valid: data.valid,
          loading: false,
          calculated: data.calculatedHash,
        },
      }))
    } catch {
      setVerificationMap((prev) => ({
        ...prev,
        [event.id]: { valid: false, loading: false },
      }))
    }
  }

  const handleExport = async (format: 'json' | 'csv') => {
    setExporting(format)
    try {
      const res = await fetch('/api/audit/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          filters: {
            category: categoryFilter !== 'all' ? (categoryFilter as AuditCategory) : undefined,
            outcome: outcomeFilter !== 'all' ? (outcomeFilter as AuditOutcome) : undefined,
            search: searchQuery.trim() || undefined,
          },
        }),
      })

      if (res.ok) {
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `audit-export-${tenantId}-${Date.now()}.${format}`
        document.body.appendChild(a)
        a.click()
        a.remove()
        window.URL.revokeObjectURL(url)
      }
    } catch (err) {
      console.error('Export failed:', err)
    } finally {
      setExporting(null)
    }
  }

  const handleCreateDestination = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!destName.trim() || !destEndpoint.trim()) {
      setFormError('Name and Endpoint URL are required')
      return
    }

    try {
      const input: CreateSiemDestinationInput = {
        name: destName.trim(),
        destinationType: destType as any,
        endpointUrl: destEndpoint.trim(),
        authType: destAuthType as any,
        authSecret: destAuthSecret.trim() || undefined,
      }

      const res = await fetch('/api/audit/siem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to create destination')
      }

      setShowAddDestination(false)
      setDestName('')
      setDestEndpoint('')
      setDestAuthSecret('')
      fetchSiemData()
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Error creating destination')
    }
  }

  const handleTestDestination = async (id: string) => {
    setTestResults((prev) => ({ ...prev, [id]: { loading: true } }))
    try {
      const res = await fetch(`/api/audit/siem/${id}/test`, { method: 'POST' })
      const data = await res.json()
      setTestResults((prev) => ({
        ...prev,
        [id]: { loading: false, ok: data.ok, error: data.error },
      }))
    } catch (err: unknown) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          ok: false,
          error: err instanceof Error ? err.message : 'Ping request failed',
        },
      }))
    }
  }

  const handleDeleteDestination = async (id: string) => {
    if (!confirm('Are you sure you want to remove this SIEM destination?')) return
    try {
      const res = await fetch(`/api/audit/siem/${id}`, { method: 'DELETE' })
      if (res.ok) {
        fetchSiemData()
      }
    } catch (err) {
      console.error('Delete destination error:', err)
    }
  }

  const handleReplayDlq = async () => {
    try {
      const res = await fetch('/api/audit/siem/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'replay_dlq' }),
      })
      if (res.ok) {
        fetchSiemData()
      }
    } catch (err) {
      console.error('Replay DLQ error:', err)
    }
  }

  return (
    <div className="space-y-6" data-testid="enterprise-audit-viewer">
      {/* Subnavigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div className="flex space-x-2">
          <Button
            variant={activeTab === 'events' ? 'default' : 'outline'}
            onClick={() => setActiveTab('events')}
            size="sm"
            data-testid="tab-audit-events"
          >
            Audit Log Stream ({total})
          </Button>
          <Button
            variant={activeTab === 'siem' ? 'default' : 'outline'}
            onClick={() => setActiveTab('siem')}
            size="sm"
            data-testid="tab-siem-destinations"
          >
            <Server className="w-4 h-4 mr-2" />
            SIEM & Outbox Export
          </Button>
        </div>

        {activeTab === 'events' && (
          <div className="flex items-center space-x-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleExport('csv')}
              disabled={exporting !== null}
              data-testid="export-csv-btn"
            >
              <Download className="w-4 h-4 mr-1" />
              {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleExport('json')}
              disabled={exporting !== null}
              data-testid="export-json-btn"
            >
              <Download className="w-4 h-4 mr-1" />
              {exporting === 'json' ? 'Exporting...' : 'Export JSON'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchEvents}
              disabled={loading}
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        )}
      </div>

      {/* Audit Log Events Tab */}
      {activeTab === 'events' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <Card>
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search action, actor, reason..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchEvents()}
                    className="pl-9"
                    data-testid="audit-search-input"
                  />
                </div>

                <div>
                  <select
                    className="w-full h-10 px-3 py-2 text-sm rounded-md border border-input bg-background"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    data-testid="audit-category-select"
                  >
                    <option value="all">All Categories</option>
                    <option value="auth">Auth & Session</option>
                    <option value="identity">Identity & SSO</option>
                    <option value="domain">Custom Domain</option>
                    <option value="course">Course & Content</option>
                    <option value="assessment">Assessment & Grading</option>
                    <option value="credential">Credentials & Badges</option>
                    <option value="security">Security & Roles</option>
                    <option value="billing">Billing & Quota</option>
                    <option value="admin">Admin Operations</option>
                  </select>
                </div>

                <div>
                  <select
                    className="w-full h-10 px-3 py-2 text-sm rounded-md border border-input bg-background"
                    value={outcomeFilter}
                    onChange={(e) => setOutcomeFilter(e.target.value)}
                    data-testid="audit-outcome-select"
                  >
                    <option value="all">All Outcomes</option>
                    <option value="success">Success</option>
                    <option value="failure">Failure</option>
                    <option value="denied">Denied</option>
                  </select>
                </div>

                <div>
                  <Button
                    className="w-full"
                    onClick={fetchEvents}
                    disabled={loading}
                    data-testid="audit-apply-filters-btn"
                  >
                    Apply Filters
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Audit Events Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Event Ledger</CardTitle>
              <CardDescription>
                Tamper-evident, cryptographically chained enterprise events recorded across all tenant subsystems.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Timestamp</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Outcome</TableHead>
                      <TableHead>Integrity Chain</TableHead>
                      <TableHead className="text-right">Inspect</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          {loading ? 'Loading events...' : 'No audit events found.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      events.map((event) => {
                        const verification = verificationMap[event.id]
                        return (
                          <TableRow key={event.id} data-testid={`audit-row-${event.id}`}>
                            <TableCell className="whitespace-nowrap font-mono text-xs">
                              {new Date(event.createdAt).toLocaleString()}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="capitalize">
                                {event.category}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-medium text-xs font-mono">
                              {event.action}
                            </TableCell>
                            <TableCell className="text-xs">
                              <div>{event.actorEmail || 'System'}</div>
                              <span className="text-[10px] text-muted-foreground uppercase">
                                {event.actorType}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  event.outcome === 'success'
                                    ? 'default'
                                    : event.outcome === 'denied'
                                    ? 'destructive'
                                    : 'secondary'
                                }
                                className="capitalize text-[11px]"
                              >
                                {event.outcome}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {verification ? (
                                verification.loading ? (
                                  <span className="text-xs text-muted-foreground">Verifying...</span>
                                ) : verification.valid ? (
                                  <div className="flex items-center text-xs text-emerald-600 font-medium">
                                    <ShieldCheck className="w-4 h-4 mr-1" />
                                    Verified
                                  </div>
                                ) : (
                                  <div className="flex items-center text-xs text-destructive font-medium">
                                    <ShieldAlert className="w-4 h-4 mr-1" />
                                    Tampered
                                  </div>
                                )
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-xs px-2 text-muted-foreground hover:text-foreground"
                                  onClick={() => handleVerifyEvent(event)}
                                  title="Verify SHA-256 hash"
                                  data-testid={`verify-btn-${event.id}`}
                                >
                                  <ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-500" />
                                  Verify
                                </Button>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setSelectedEvent(event)}
                                data-testid={`inspect-btn-${event.id}`}
                              >
                                Details
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SIEM & Outbox Export Tab */}
      {activeTab === 'siem' && (
        <div className="space-y-6">
          {/* Outbox Health Metrics Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="py-4">
                <CardDescription className="text-xs">Pending Outbox</CardDescription>
                <CardTitle className="text-2xl font-bold">
                  {queueMetrics?.pendingCount ?? 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="py-4">
                <CardDescription className="text-xs">Successfully Delivered</CardDescription>
                <CardTitle className="text-2xl font-bold text-emerald-600">
                  {queueMetrics?.deliveredCount ?? 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="py-4">
                <CardDescription className="text-xs">In Retry Backoff</CardDescription>
                <CardTitle className="text-2xl font-bold text-amber-600">
                  {queueMetrics?.retryCount ?? 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="py-4">
                <CardDescription className="text-xs">Dead-Letter Queue</CardDescription>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-2xl font-bold text-rose-600">
                    {queueMetrics?.deadLetterCount ?? 0}
                  </CardTitle>
                  {(queueMetrics?.deadLetterCount ?? 0) > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={handleReplayDlq}
                      data-testid="replay-dlq-btn"
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1" />
                      Replay
                    </Button>
                  )}
                </div>
              </CardHeader>
            </Card>
          </div>

          {/* Destinations Header */}
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold">Configured SIEM Collectors</h3>
              <p className="text-sm text-muted-foreground">
                Export audit streams to external enterprise SIEM and telemetry destinations over TLS with HMAC signing.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => setShowAddDestination(true)}
              data-testid="add-siem-destination-btn"
            >
              <Plus className="w-4 h-4 mr-1" />
              Add Destination
            </Button>
          </div>

          {/* Destinations List */}
          <div className="space-y-4">
            {destinations.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                  No SIEM export destinations configured. Click &quot;Add Destination&quot; to register a webhook or SIEM collector.
                </CardContent>
              </Card>
            ) : (
              destinations.map((dest) => {
                const test = testResults[dest.id]
                return (
                  <Card key={dest.id} data-testid={`siem-card-${dest.id}`}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center space-x-2">
                            <CardTitle className="text-base">{dest.name}</CardTitle>
                            <Badge
                              variant={
                                dest.status === 'active'
                                  ? 'default'
                                  : dest.status === 'failing'
                                  ? 'destructive'
                                  : 'secondary'
                              }
                              className="text-xs capitalize"
                            >
                              {dest.status}
                            </Badge>
                            <Badge variant="outline" className="text-xs uppercase font-mono">
                              {dest.destinationType}
                            </Badge>
                          </div>
                          <CardDescription className="font-mono text-xs mt-1">
                            {dest.endpointUrl}
                          </CardDescription>
                        </div>
                        <div className="flex items-center space-x-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleTestDestination(dest.id)}
                            disabled={test?.loading}
                            data-testid={`test-siem-btn-${dest.id}`}
                          >
                            <Play className={`w-3.5 h-3.5 mr-1 ${test?.loading ? 'animate-spin' : ''}`} />
                            {test?.loading ? 'Testing...' : 'Test Connection'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => handleDeleteDestination(dest.id)}
                            data-testid={`delete-siem-btn-${dest.id}`}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 text-xs space-y-2">
                      <div className="flex flex-wrap gap-1">
                        <span className="text-muted-foreground mr-1">Categories:</span>
                        {dest.selectedCategories.map((c) => (
                          <Badge key={c} variant="secondary" className="text-[10px]">
                            {c}
                          </Badge>
                        ))}
                      </div>

                      {dest.lastDeliveryAt && (
                        <div className="text-muted-foreground">
                          Last delivery: {new Date(dest.lastDeliveryAt).toLocaleString()}
                        </div>
                      )}

                      {dest.lastError && (
                        <div className="text-rose-600 bg-rose-50 dark:bg-rose-950/30 p-2 rounded">
                          Last Error: {dest.lastError}
                        </div>
                      )}

                      {test && test.loading === false && (
                        <div
                          className={`p-2 rounded flex items-center text-xs ${
                            test.ok
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {test.ok ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 mr-1 text-emerald-600" />
                              Ping succeeded! SIEM collector acknowledged payload.
                            </>
                          ) : (
                            <>
                              <XCircle className="w-4 h-4 mr-1 text-rose-600" />
                              Ping failed: {test.error || 'Connection error'}
                            </>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Inspect Event Modal */}
      <Dialog open={selectedEvent !== null} onOpenChange={(open) => !open && setSelectedEvent(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center space-x-2">
              <span>Audit Event Record</span>
              {selectedEvent && (
                <Badge variant="outline" className="font-mono text-xs">
                  Seq #{selectedEvent.sequenceNumber}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              Canonical envelope and tamper-evident cryptographic metadata.
            </DialogDescription>
          </DialogHeader>

          {selectedEvent && (
            <div className="space-y-4 text-xs font-mono">
              <div className="grid grid-cols-2 gap-2 bg-muted p-3 rounded">
                <div>
                  <span className="text-muted-foreground">Event ID:</span>
                  <div className="font-bold select-all">{selectedEvent.id}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Timestamp:</span>
                  <div>{selectedEvent.createdAt}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Action:</span>
                  <div className="font-bold">{selectedEvent.action}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Category:</span>
                  <div>{selectedEvent.category}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Actor:</span>
                  <div>{selectedEvent.actorEmail || 'System'} ({selectedEvent.actorType})</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Outcome:</span>
                  <div className="capitalize">{selectedEvent.outcome}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Resource:</span>
                  <div>{selectedEvent.resourceType} ({selectedEvent.resourceId || 'N/A'})</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Correlation ID:</span>
                  <div>{selectedEvent.correlationId || 'N/A'}</div>
                </div>
              </div>

              <div>
                <span className="font-semibold text-muted-foreground">Integrity Hash (SHA-256):</span>
                <div className="bg-muted p-2 rounded break-all select-all text-[11px] text-emerald-600 dark:text-emerald-400">
                  {selectedEvent.integrityHash}
                </div>
              </div>

              {selectedEvent.previousHash && (
                <div>
                  <span className="font-semibold text-muted-foreground">Previous Hash Link:</span>
                  <div className="bg-muted p-2 rounded break-all select-all text-[11px]">
                    {selectedEvent.previousHash}
                  </div>
                </div>
              )}

              <div>
                <span className="font-semibold text-muted-foreground">Payload Details:</span>
                <pre className="bg-muted p-3 rounded overflow-x-auto text-[11px]">
                  {JSON.stringify(selectedEvent.details, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add SIEM Destination Modal */}
      <Dialog open={showAddDestination} onOpenChange={setShowAddDestination}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add SIEM Destination</DialogTitle>
            <DialogDescription>
              Register an external SIEM endpoint for real-time audit event streaming.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateDestination} className="space-y-4">
            {formError && (
              <div className="p-3 text-xs bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 rounded">
                {formError}
              </div>
            )}

            <div>
              <label className="text-xs font-medium">Destination Name</label>
              <Input
                placeholder="e.g. Enterprise Splunk HEC"
                value={destName}
                onChange={(e) => setDestName(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium">Collector Type</label>
              <select
                className="w-full h-10 px-3 py-2 text-sm rounded-md border border-input bg-background"
                value={destType}
                onChange={(e) => setDestType(e.target.value)}
              >
                <option value="https_webhook">HTTPS Webhook (CloudEvents v1.0)</option>
                <option value="splunk_hec">Splunk HTTP Event Collector (HEC)</option>
                <option value="opentelemetry">OpenTelemetry Collector</option>
                <option value="elastic">Elasticsearch / Logstash</option>
                <option value="sentinel">Microsoft Sentinel</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium">Endpoint URL (HTTPS)</label>
              <Input
                type="url"
                placeholder="https://siem.enterprise.org/collector"
                value={destEndpoint}
                onChange={(e) => setDestEndpoint(e.target.value)}
                required
              />
              <span className="text-[11px] text-muted-foreground">
                Must use HTTPS. Private RFC 1918 addresses and metadata endpoints are blocked.
              </span>
            </div>

            <div>
              <label className="text-xs font-medium">Authentication Type</label>
              <select
                className="w-full h-10 px-3 py-2 text-sm rounded-md border border-input bg-background"
                value={destAuthType}
                onChange={(e) => setDestAuthType(e.target.value)}
              >
                <option value="bearer_token">Bearer Token</option>
                <option value="api_key">API Key (X-API-Key)</option>
                <option value="none">None (HMAC signature only)</option>
              </select>
            </div>

            {destAuthType !== 'none' && (
              <div>
                <label className="text-xs font-medium">Auth Secret / Token</label>
                <Input
                  type="password"
                  placeholder="Collector token or API key"
                  value={destAuthSecret}
                  onChange={(e) => setDestAuthSecret(e.target.value)}
                />
              </div>
            )}

            <div className="pt-2 flex justify-end space-x-2">
              <Button type="button" variant="outline" onClick={() => setShowAddDestination(false)}>
                Cancel
              </Button>
              <Button type="submit" data-testid="save-siem-destination-btn">
                Save Destination
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
