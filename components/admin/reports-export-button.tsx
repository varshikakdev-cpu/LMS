'use client'

import { Button } from '@/components/ui/button'
import { IconDownload } from '@tabler/icons-react'

export interface CourseReportRow {
  courseId: number
  title: string
  status: string
  enrollments: number
  lessons: number
  completions: number
  examSubmissions: number
  avgScore: number | null
}

export function ReportsExportButton({
  rows,
  schoolName,
}: {
  rows: CourseReportRow[]
  schoolName: string
}) {
  const handleExport = () => {
    const header = [
      'Course ID',
      'Course Title',
      'Status',
      'Enrollments',
      'Published Lessons',
      'Lesson Completions',
      'Exam Submissions',
      'Average Exam Score (%)',
    ]
    const csvRows = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.courseId,
          `"${r.title.replace(/"/g, '""')}"`,
          r.status,
          r.enrollments,
          r.lessons,
          r.completions,
          r.examSubmissions,
          r.avgScore !== null ? r.avgScore.toFixed(1) : '',
        ].join(',')
      ),
    ]
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const slug = schoolName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'school'
    a.href = url
    a.download = `${slug}-course-report.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={handleExport} data-testid="export-reports-csv">
      <IconDownload className="mr-2 h-4 w-4" />
      Export CSV
    </Button>
  )
}
