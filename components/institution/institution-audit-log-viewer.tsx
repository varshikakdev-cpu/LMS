'use client'

import React, { useState, useSyncExternalStore } from 'react'
import { Shield, Clock, User, FileText, ChevronRight, Filter } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import type { InstitutionAuditLog } from '@/lib/institution/types'

interface InstitutionAuditLogViewerProps {
  initialLogs: InstitutionAuditLog[]
  className?: string
}

const emptySubscribe = () => () => {}

export function InstitutionAuditLogViewer({
  initialLogs,
  className,
}: InstitutionAuditLogViewerProps) {
  const [selectedLog, setSelectedLog] = useState<InstitutionAuditLog | null>(null)
  const [filterAction, setFilterAction] = useState<string>('all')
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const filteredLogs = filterAction === 'all'
    ? initialLogs
    : initialLogs.filter((log) => log.action.includes(filterAction))

  function getActionBadgeVariant(action: string): 'default' | 'secondary' | 'outline' | 'destructive' {
    if (action.includes('removed') || action.includes('deleted')) return 'destructive'
    if (action.includes('branding') || action.includes('profile')) return 'secondary'
    if (action.includes('invited')) return 'default'
    return 'outline'
  }

  function formatTimestamp(iso: string) {
    try {
      const d = new Date(iso)
      if (!mounted) {
        return d.toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
          timeZone: 'UTC',
        }) + ' UTC'
      }
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return iso
    }
  }

  return (
    <Card className={className} data-testid="institution-audit-log-viewer">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            Institutional Governance Audit Trail
          </CardTitle>
          <CardDescription className="text-xs">
            Immutable log of administrative configuration, invitation, and role assignments.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" />
          <select
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="text-xs rounded border bg-background px-2 py-1 text-muted-foreground"
            aria-label="Filter audit logs by action"
          >
            <option value="all">All Actions</option>
            <option value="branding">Branding</option>
            <option value="profile">Profile</option>
            <option value="staff">Staff/Roles</option>
            <option value="department">Departments</option>
            <option value="onboarding">Onboarding</option>
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
            <FileText className="h-8 w-8 mb-2 opacity-40" />
            <p>No audit log events recorded yet.</p>
          </div>
        ) : (
          <div className="divide-y rounded-md border text-xs">
            {filteredLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between p-3 hover:bg-muted/50 cursor-pointer transition-colors"
                onClick={() => setSelectedLog(selectedLog?.id === log.id ? null : log)}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant={getActionBadgeVariant(log.action)} className="text-[10px] py-0 px-1.5 font-mono">
                      {log.action}
                    </Badge>
                    <span className="font-medium text-foreground">{log.resourceType}</span>
                    {log.resourceId && (
                      <span className="text-muted-foreground text-[11px] font-mono">
                        ({log.resourceId.slice(0, 8)}...)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-muted-foreground text-[11px]">
                    <span className="flex items-center gap-1">
                      <User className="h-3 w-3" />
                      {log.actorEmail || 'System Admin'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatTimestamp(log.createdAt)}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-muted-foreground transition-transform ${
                    selectedLog?.id === log.id ? 'rotate-90' : ''
                  }`}
                />
              </div>
            ))}
          </div>
        )}

        {/* Selected Log Details Drawer */}
        {selectedLog && (
          <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-2">
            <div className="flex justify-between items-center font-medium border-b pb-1.5">
              <span>Event Details: {selectedLog.id}</span>
              <span className="text-muted-foreground text-[11px] font-mono">
                {selectedLog.ipAddress || 'Internal Call'}
              </span>
            </div>
            <pre className="overflow-x-auto rounded bg-background p-2 text-[11px] font-mono text-muted-foreground">
              {JSON.stringify(selectedLog.details, null, 2)}
            </pre>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
