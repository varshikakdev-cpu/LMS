'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Building2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { InstitutionDepartment } from '@/lib/institution/types'

export function DepartmentsManager({
  initialDepartments,
}: {
  initialDepartments: InstitutionDepartment[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [departments, setDepartments] = useState<InstitutionDepartment[]>(initialDepartments)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [leadEmail, setLeadEmail] = useState('')
  const [description, setDescription] = useState('')

  const persistDepartments = (next: InstitutionDepartment[], successMsg: string) => {
    startTransition(async () => {
      try {
        const res = await fetch('/api/institution/departments', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ departments: next }),
        })
        const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string }
        if (!res.ok || !data.success) {
          toast.error(data.error || 'Could not update departments')
          return
        }
        setDepartments(next)
        toast.success(successMsg)
        router.refresh()
      } catch {
        toast.error('Network error while saving departments')
      }
    })
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    const cleanCode = code.trim().toUpperCase()
    if (cleanName.length < 2 || cleanCode.length < 2) {
      toast.error('Please enter a department name and short code (e.g., CS, ENG).')
      return
    }
    if (departments.some((d) => d.code.toUpperCase() === cleanCode)) {
      toast.error(`Department code "${cleanCode}" already exists.`)
      return
    }

    const newDept: InstitutionDepartment = {
      id: `dept_${Date.now()}`,
      name: cleanName,
      code: cleanCode,
      ...(leadEmail.trim() ? { leadEmail: leadEmail.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      createdAt: new Date().toISOString(),
    }

    const next = [...departments, newDept]
    setName('')
    setCode('')
    setLeadEmail('')
    setDescription('')
    persistDepartments(next, `Added department ${cleanName}`)
  }

  const handleRemove = (id: string) => {
    const next = departments.filter((d) => d.id !== id)
    persistDepartments(next, 'Department removed')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="h-4 w-4 text-primary" />
          Departments &amp; Academic Units ({departments.length})
        </CardTitle>
        <CardDescription>
          Organize cohorts, instructors, and learners into institutional departments.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="dept-name" className="text-xs">Department Name</Label>
            <Input
              id="dept-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Computer Science"
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dept-code" className="text-xs">Code</Label>
            <Input
              id="dept-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="CSE"
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dept-lead" className="text-xs">Head Email (optional)</Label>
            <Input
              id="dept-lead"
              type="email"
              value={leadEmail}
              onChange={(e) => setLeadEmail(e.target.value)}
              placeholder="hod@institution.edu"
            />
          </div>
          <div className="space-y-1 flex flex-col justify-end">
            <Button type="submit" disabled={isPending} className="w-full">
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {isPending ? 'Saving...' : 'Add Department'}
            </Button>
          </div>
        </form>

        {departments.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No departments configured yet. Add your first department above.
          </p>
        ) : (
          <div className="divide-y rounded-lg border">
            {departments.map((dept) => (
              <div
                key={dept.id}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{dept.name}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {dept.code}
                    </Badge>
                  </div>
                  {(dept.leadEmail || dept.description) && (
                    <p className="text-xs text-muted-foreground">
                      {[dept.leadEmail, dept.description].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() => handleRemove(dept.id)}
                  aria-label={`Remove ${dept.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
