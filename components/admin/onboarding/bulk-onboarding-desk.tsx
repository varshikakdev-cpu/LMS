'use client'

import { useState } from 'react'
import { SeatUtilizationCard } from './seat-utilization-card'
import { CsvImportWizard } from './csv-import-wizard'
import { CohortManager } from './cohort-manager'
import type { TenantCohort, ImportJobRecord } from '@/lib/onboarding/types'
import { IconFileSpreadsheet, IconUsersGroup, IconTicket, IconHistory } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

interface BulkOnboardingDeskProps {
  tenantName: string
  seatQuota: number
  activeSeats: number
  invitedSeats: number
  availableSeats: number
  utilizationPercent: number
  cohorts: TenantCohort[]
  recentJobs: ImportJobRecord[]
  availableCourses: Array<{ courseId: number; title: string }>
}

export function BulkOnboardingDesk({
  tenantName,
  seatQuota,
  activeSeats,
  invitedSeats,
  availableSeats,
  utilizationPercent,
  cohorts,
  recentJobs,
  availableCourses,
}: BulkOnboardingDeskProps) {
  const [activeTab, setActiveTab] = useState<'import' | 'cohorts' | 'seats'>('import')

  return (
    <div className="space-y-6">
      {/* Top Banner / Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-border/60">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <IconFileSpreadsheet className="h-6 w-6 text-primary" />
            Institutional Onboarding & Cohorts
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Manage bulk learner rosters, academic cohorts, staff invitations, and seat allocations for {tenantName}.
          </p>
        </div>

        {/* Tab Pills */}
        <div className="flex bg-secondary/60 p-1 rounded-lg border border-border/80 self-start sm:self-auto text-xs">
          <button
            onClick={() => setActiveTab('import')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-all ${
              activeTab === 'import'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <IconFileSpreadsheet className="h-4 w-4" />
            <span>CSV Imports</span>
          </button>

          <button
            onClick={() => setActiveTab('cohorts')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-all ${
              activeTab === 'cohorts'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <IconUsersGroup className="h-4 w-4" />
            <span>Cohorts ({cohorts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('seats')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-all ${
              activeTab === 'seats'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <IconTicket className="h-4 w-4" />
            <span>Seat Capacity</span>
          </button>
        </div>
      </div>

      {/* Overview Stat Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/80 rounded-lg p-3.5 shadow-sm">
          <div className="text-xs text-muted-foreground font-medium">Available Seats</div>
          <div className="text-xl font-bold text-foreground mt-1">
            {availableSeats} <span className="text-xs font-normal text-muted-foreground">/ {seatQuota}</span>
          </div>
        </div>

        <div className="bg-card border border-border/80 rounded-lg p-3.5 shadow-sm">
          <div className="text-xs text-muted-foreground font-medium">Active Learners & Staff</div>
          <div className="text-xl font-bold text-success mt-1">{activeSeats}</div>
        </div>

        <div className="bg-card border border-border/80 rounded-lg p-3.5 shadow-sm">
          <div className="text-xs text-muted-foreground font-medium">Pending Invitations</div>
          <div className="text-xl font-bold text-warning mt-1">{invitedSeats}</div>
        </div>

        <div className="bg-card border border-border/80 rounded-lg p-3.5 shadow-sm">
          <div className="text-xs text-muted-foreground font-medium">Academic Cohorts</div>
          <div className="text-xl font-bold text-primary mt-1">{cohorts.length}</div>
        </div>
      </div>

      {/* Tab 1: CSV Imports */}
      {activeTab === 'import' && (
        <div className="space-y-6">
          <CsvImportWizard cohorts={cohorts} seatsAvailable={availableSeats} />

          {/* Recent Import History */}
          <div className="bg-card border border-border/80 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <IconHistory className="h-4 w-4 text-primary" />
                Recent Batch Import Jobs
              </h3>
            </div>

            {recentJobs.length === 0 ? (
              <div className="text-center py-6 text-xs text-muted-foreground">
                No previous import jobs recorded. Use the wizard above to upload your first roster.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-secondary/40 text-muted-foreground uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">Filename</th>
                      <th className="py-2 px-3">Rows</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Success / Failed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {recentJobs.map((job) => (
                      <tr key={job.id} className="hover:bg-secondary/10">
                        <td className="py-2 px-3 text-muted-foreground">
                          {new Date(job.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-2 px-3 uppercase text-[10px] font-semibold">{job.importType}</td>
                        <td className="py-2 px-3 font-medium text-foreground">{job.filename}</td>
                        <td className="py-2 px-3">{job.rowCount}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                              job.status === 'completed'
                                ? 'bg-success/10 text-success'
                                : job.status === 'failed'
                                ? 'bg-destructive/10 text-destructive'
                                : job.status === 'processing'
                                ? 'bg-primary/10 text-primary'
                                : 'bg-warning/10 text-warning'
                            }`}
                          >
                            {job.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono">
                          <span className="text-success">{job.successfulRowCount}</span> /{' '}
                          <span className="text-destructive">{job.failedRowCount}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Academic Cohorts */}
      {activeTab === 'cohorts' && (
        <CohortManager cohorts={cohorts} availableCourses={availableCourses} />
      )}

      {/* Tab 3: Seat Capacity */}
      {activeTab === 'seats' && (
        <div className="space-y-6">
          <SeatUtilizationCard
            seatQuota={seatQuota}
            activeSeats={activeSeats}
            invitedSeats={invitedSeats}
            availableSeats={availableSeats}
            utilizationPercent={utilizationPercent}
          />
        </div>
      )}
    </div>
  )
}
