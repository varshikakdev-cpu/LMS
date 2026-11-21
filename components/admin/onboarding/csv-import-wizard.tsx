'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  IconUpload,
  IconDownload,
  IconFileSpreadsheet,
  IconCheck,
  IconX,
  IconAlertTriangle,
  IconLoader2,
  IconUsers,
  IconUserShield,
} from '@tabler/icons-react'
import type { ImportType, AllowedImportRole, ValidationSummary, ImportExecutionResult, TenantCohort } from '@/lib/onboarding/types'
import {
  createImportJobAction,
  approveAndQueueImportJobAction,
  processImportJobAction,
  downloadCsvTemplateAction,
  exportJobResultsCsvAction,
} from '@/app/actions/admin/onboarding'

interface CsvImportWizardProps {
  cohorts: TenantCohort[]
  seatsAvailable: number
  onImportCompleted?: () => void
}

export function CsvImportWizard({
  cohorts,
  seatsAvailable,
  onImportCompleted,
}: CsvImportWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)
  const [importType, setImportType] = useState<ImportType>('learner')
  const [defaultRole, setDefaultRole] = useState<AllowedImportRole>('student')
  const [selectedCohortId, setSelectedCohortId] = useState<string>('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [fileContent, setFileContent] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Step 3 state: Validation summary from server
  const [summary, setSummary] = useState<ValidationSummary | null>(null)
  const [rowFilter, setRowFilter] = useState<'all' | 'valid' | 'invalid' | 'duplicates'>('all')

  // Step 4 state: Execution result
  const [executionResult, setExecutionResult] = useState<ImportExecutionResult | null>(null)

  // Download template
  const handleDownloadTemplate = async () => {
    try {
      const res = await downloadCsvTemplateAction({ importType })
      if (!res.ok || !res.template) return
      const blob = new Blob([res.template], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `makt_${importType}_import_template.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setErrorMsg('Failed to download CSV template')
    }
  }

  // File select handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null)
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setErrorMsg('Please select a valid .csv file')
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('File size exceeds the 10 MB limit')
      return
    }

    setSelectedFile(file)
    const reader = new FileReader()
    reader.onload = (evt) => {
      const content = evt.target?.result as string
      setFileContent(content)
    }
    reader.readAsText(file)
  }

  // Upload and validate with server
  const handleValidate = async () => {
    if (!selectedFile || !fileContent) {
      setErrorMsg('Please select a CSV file first')
      return
    }

    setLoading(true)
    setErrorMsg(null)

    try {
      const res = await createImportJobAction({
        importType,
        filename: selectedFile.name,
        fileSizeBytes: selectedFile.size,
        csvContent: fileContent,
        defaultRole: importType === 'staff' ? defaultRole : 'student',
        targetCohortId: selectedCohortId || undefined,
      })

      if (!res.ok || !res.summary) {
        setErrorMsg(res.error || 'Validation failed on server')
        setLoading(false)
        return
      }

      setSummary(res.summary)
      setStep(3)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Server validation failed')
    } finally {
      setLoading(false)
    }
  }

  // Confirm and process import
  const handleConfirmAndProcess = async () => {
    if (!summary?.jobId) return
    setLoading(true)
    setErrorMsg(null)

    try {
      // 1. Approve & queue
      const queueRes = await approveAndQueueImportJobAction({ jobId: summary.jobId })
      if (!queueRes.ok) {
        setErrorMsg(queueRes.error || 'Failed to approve import job')
        setLoading(false)
        return
      }

      // 2. Process
      const execRes = await processImportJobAction({ jobId: summary.jobId, sendEmails: false })
      if (!execRes.ok || !execRes.result) {
        setErrorMsg(execRes.error || 'Import processing encountered an error')
        setLoading(false)
        return
      }

      setExecutionResult(execRes.result)
      setStep(4)
      onImportCompleted?.()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Processing failed')
    } finally {
      setLoading(false)
    }
  }

  // Export results CSV
  const handleExportResults = async () => {
    if (!summary?.jobId) return
    try {
      const res = await exportJobResultsCsvAction({ jobId: summary.jobId })
      if (!res.ok || !res.csv) return
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `makt_import_results_${summary.jobId.slice(0, 8)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setErrorMsg('Failed to export results CSV')
    }
  }

  const resetWizard = () => {
    setStep(1)
    setSelectedFile(null)
    setFileContent('')
    setSummary(null)
    setExecutionResult(null)
    setErrorMsg(null)
  }

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg font-bold flex items-center gap-2">
              <IconFileSpreadsheet className="h-5 w-5 text-primary" />
              Institutional Bulk Onboarding Wizard
            </CardTitle>
            <CardDescription className="text-xs">
              Upload roster CSV files to provision students, invite staff, and assign academic cohorts at scale.
            </CardDescription>
          </div>
          {/* Step Badges */}
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <span className={`px-2.5 py-1 rounded-full ${step >= 1 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>
              1. Type
            </span>
            <span className="text-muted-foreground">→</span>
            <span className={`px-2.5 py-1 rounded-full ${step >= 2 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>
              2. Upload
            </span>
            <span className="text-muted-foreground">→</span>
            <span className={`px-2.5 py-1 rounded-full ${step >= 3 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>
              3. Review
            </span>
            <span className="text-muted-foreground">→</span>
            <span className={`px-2.5 py-1 rounded-full ${step >= 4 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>
              4. Complete
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {errorMsg && (
          <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md text-destructive text-xs flex items-center gap-2">
            <IconAlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* STEP 1: SELECT IMPORT TYPE & CONFIGURATION */}
        {step === 1 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div
                onClick={() => setImportType('learner')}
                className={`cursor-pointer rounded-lg p-4 border transition-all flex flex-col items-center text-center gap-2 ${
                  importType === 'learner'
                    ? 'border-primary bg-primary/5 text-primary font-semibold ring-1 ring-primary'
                    : 'border-border hover:bg-secondary/40'
                }`}
              >
                <IconUsers className="h-7 w-7 text-primary" />
                <div className="text-sm">Student Roster Import</div>
                <div className="text-xs text-muted-foreground font-normal">
                  Onboard learners with optional student ID and assign them to an academic cohort.
                </div>
              </div>

              <div
                onClick={() => setImportType('staff')}
                className={`cursor-pointer rounded-lg p-4 border transition-all flex flex-col items-center text-center gap-2 ${
                  importType === 'staff'
                    ? 'border-primary bg-primary/5 text-primary font-semibold ring-1 ring-primary'
                    : 'border-border hover:bg-secondary/40'
                }`}
              >
                <IconUserShield className="h-7 w-7 text-primary" />
                <div className="text-sm">Staff & Faculty Invitation</div>
                <div className="text-xs text-muted-foreground font-normal">
                  Invite teachers, instructors, or delegated administrators with role assignment.
                </div>
              </div>
            </div>

            {importType === 'learner' && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-foreground">Target Cohort (Optional Default):</label>
                <select
                  value={selectedCohortId}
                  onChange={(e) => setSelectedCohortId(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">None (Specify in CSV or assign later)</option>
                  {cohorts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {importType === 'staff' && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-foreground">Default Staff Role:</label>
                <select
                  value={defaultRole}
                  onChange={(e) => setDefaultRole(e.target.value as AllowedImportRole)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="teacher">Teacher / Instructor</option>
                  <option value="admin">Institutional Administrator</option>
                </select>
              </div>
            )}

            <div className="flex justify-between items-center pt-2">
              <Button variant="outline" size="sm" onClick={handleDownloadTemplate} className="gap-1.5 text-xs">
                <IconDownload className="h-4 w-4" />
                Download {importType === 'learner' ? 'Learner' : 'Staff'} Template (.csv)
              </Button>

              <Button size="sm" onClick={() => setStep(2)}>
                Continue to Upload
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: FILE UPLOAD */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="border-2 border-dashed border-border/80 rounded-xl p-8 text-center flex flex-col items-center justify-center gap-3 bg-secondary/10">
              <IconUpload className="h-10 w-10 text-muted-foreground" />
              <div>
                <div className="text-sm font-semibold">Choose CSV Roster File</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  UTF-8 encoded CSV, maximum 10 MB and up to 1,000 rows per batch.
                </div>
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 cursor-pointer"
              />
              {selectedFile && (
                <div className="text-xs text-success font-medium flex items-center gap-1 mt-1">
                  <IconCheck className="h-3.5 w-3.5" />
                  Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                </div>
              )}
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="outline" size="sm" onClick={() => setStep(1)} disabled={loading}>
                Back
              </Button>
              <Button size="sm" onClick={handleValidate} disabled={!selectedFile || loading} className="gap-2">
                {loading && <IconLoader2 className="h-4 w-4 animate-spin" />}
                Validate CSV & Preview
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: PREVIEW & SEAT VALIDATION */}
        {step === 3 && summary && (
          <div className="space-y-5">
            {/* Stat Badges */}
            <div className="grid grid-cols-4 gap-3">
              <div className="bg-secondary/40 border border-border/50 rounded-lg p-2.5 text-center">
                <div className="text-xs text-muted-foreground">Total Rows</div>
                <div className="text-lg font-bold">{summary.totalRows}</div>
              </div>

              <div className="bg-success/10 border border-success/20 text-success rounded-lg p-2.5 text-center">
                <div className="text-xs">Valid & New</div>
                <div className="text-lg font-bold">{summary.validRows}</div>
              </div>

              <div className="bg-warning/10 border border-warning/20 text-warning rounded-lg p-2.5 text-center">
                <div className="text-xs">Existing / Duplicate</div>
                <div className="text-lg font-bold">{summary.existingMembers + summary.duplicatesInFile}</div>
              </div>

              <div className="bg-destructive/10 border border-destructive/20 text-destructive rounded-lg p-2.5 text-center">
                <div className="text-xs">Invalid / Suspended</div>
                <div className="text-lg font-bold">{summary.invalidRows + summary.suspendedUsers}</div>
              </div>
            </div>

            {/* Quota Check Alert */}
            {summary.quotaExceeded ? (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md text-destructive text-xs flex items-start gap-2">
                <IconAlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Seat Quota Exceeded</div>
                  <div>
                    This import requires <strong>{summary.seatsRequired}</strong> new seats, but your institution currently
                    has only <strong>{summary.seatsAvailable}</strong> available seats. You must expand your seat quota or
                    reduce the roster size before confirming.
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-success/10 border border-success/20 rounded-md text-success text-xs flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconCheck className="h-4 w-4 shrink-0" />
                  <span>
                    Quota verified: Requires <strong>{summary.seatsRequired}</strong> seat(s). Available capacity:{' '}
                    <strong>{summary.seatsAvailable}</strong> seat(s).
                  </span>
                </div>
                <span className="font-semibold">Capacity Safe</span>
              </div>
            )}

            {/* Filter Buttons */}
            <div className="flex gap-2 text-xs">
              <Button
                variant={rowFilter === 'all' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRowFilter('all')}
              >
                All Rows ({summary.rows.length})
              </Button>
              <Button
                variant={rowFilter === 'valid' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRowFilter('valid')}
              >
                Valid ({summary.validRows})
              </Button>
              <Button
                variant={rowFilter === 'invalid' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRowFilter('invalid')}
              >
                Errors ({summary.invalidRows + summary.suspendedUsers})
              </Button>
            </div>

            {/* Table Preview */}
            <div className="border border-border/80 rounded-lg overflow-hidden max-h-60 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/60 text-muted-foreground uppercase font-semibold text-[10px] sticky top-0">
                  <tr>
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Full Name</th>
                    <th className="py-2 px-3">Role</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {summary.rows
                    .filter((r) => {
                      if (rowFilter === 'valid') return r.validationStatus === 'valid'
                      if (rowFilter === 'invalid') return r.validationStatus === 'invalid' || r.validationStatus === 'suspended_user'
                      return true
                    })
                    .slice(0, 50)
                    .map((row) => (
                      <tr key={row.rowNumber} className="hover:bg-secondary/20">
                        <td className="py-2 px-3 text-muted-foreground font-mono">{row.rowNumber}</td>
                        <td className="py-2 px-3 font-medium">{row.normalizedEmail}</td>
                        <td className="py-2 px-3 text-muted-foreground">{row.fullName || '—'}</td>
                        <td className="py-2 px-3 uppercase text-[10px] font-semibold">{row.resolvedRole}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              row.validationStatus === 'valid'
                                ? 'bg-success/10 text-success'
                                : row.validationStatus === 'suspended_user'
                                ? 'bg-destructive/10 text-destructive'
                                : 'bg-warning/10 text-warning'
                            }`}
                          >
                            {row.validationStatus}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-muted-foreground text-[11px] truncate max-w-xs">
                          {row.errorMessage || 'Ready for onboarding'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="outline" size="sm" onClick={() => setStep(2)} disabled={loading}>
                Back to File
              </Button>
              <Button
                size="sm"
                onClick={handleConfirmAndProcess}
                disabled={!summary.canApprove || loading}
                className="gap-2"
              >
                {loading && <IconLoader2 className="h-4 w-4 animate-spin" />}
                Confirm & Dispatch Import ({summary.validRows} rows)
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: RESULTS */}
        {step === 4 && executionResult && (
          <div className="space-y-5 text-center py-4">
            <div className="flex justify-center">
              <div className="h-12 w-12 rounded-full bg-success/10 text-success flex items-center justify-center">
                <IconCheck className="h-6 w-6" />
              </div>
            </div>

            <div>
              <div className="text-base font-bold">Import Processing Complete</div>
              <div className="text-xs text-muted-foreground mt-1">
                Job ID: {executionResult.jobId} · Final Status:{' '}
                <span className="font-semibold uppercase text-primary">{executionResult.status}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-md mx-auto">
              <div className="bg-success/10 text-success p-2.5 rounded-lg border border-success/20">
                <div className="text-xs">Successful</div>
                <div className="text-lg font-bold">{executionResult.successfulRows}</div>
              </div>
              <div className="bg-secondary/40 p-2.5 rounded-lg border border-border/50">
                <div className="text-xs text-muted-foreground">Skipped</div>
                <div className="text-lg font-bold">{executionResult.skippedRows}</div>
              </div>
              <div className="bg-destructive/10 text-destructive p-2.5 rounded-lg border border-destructive/20">
                <div className="text-xs">Failed</div>
                <div className="text-lg font-bold">{executionResult.failedRows}</div>
              </div>
            </div>

            <div className="flex justify-center gap-3 pt-3">
              <Button variant="outline" size="sm" onClick={handleExportResults} className="gap-1.5 text-xs">
                <IconDownload className="h-4 w-4" />
                Export Result Log (.csv)
              </Button>
              <Button size="sm" onClick={resetWizard}>
                Done / Start Another
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
