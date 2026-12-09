'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { updateUserRoles } from '@/app/actions/admin/users'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

type TenantRole = 'admin' | 'teacher' | 'student'

interface RoleAssignmentDialogProps {
  userId: string
  userName: string
  currentRoles: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
}

function resolveInitialRole(currentRoles: string[]): TenantRole {
  const first = currentRoles[0]
  if (first === 'admin' || first === 'teacher' || first === 'student') {
    return first
  }
  return 'student'
}

export function RoleAssignmentDialog({
  userId,
  userName,
  currentRoles,
  open,
  onOpenChange
}: RoleAssignmentDialogProps) {
  const router = useRouter()
  const t = useTranslations('dashboard.admin.users.actions.dialogs.roles')
  const tDialogs = useTranslations('dashboard.admin.users.actions.dialogs')
  const tt = useTranslations('dashboard.admin.users.actions.toasts')

  const initialRole = resolveInitialRole(currentRoles)
  const [prevKey, setPrevKey] = useState(`${open}:${userId}:${initialRole}`)
  const [selectedRole, setSelectedRole] = useState<TenantRole>(initialRole)
  const [loading, setLoading] = useState(false)

  const currentKey = `${open}:${userId}:${initialRole}`
  if (prevKey !== currentKey) {
    setPrevKey(currentKey)
    setSelectedRole(initialRole)
  }

  const roles = [
    { value: 'admin', label: t('admin.label'), description: t('admin.description') },
    { value: 'teacher', label: t('teacher.label'), description: t('teacher.description') },
    { value: 'student', label: t('student.label'), description: t('student.description') }
  ] as const

  const handleSubmit = async () => {
    setLoading(true)

    const result = await updateUserRoles(userId, [selectedRole])

    if (result.success) {
      toast.success(tt('rolesSuccess', { name: userName }))
      onOpenChange(false)
    } else {
      toast.error(result.error || tt('rolesError'))
    }

    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="role-assignment-dialog">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', { name: userName })}
          </DialogDescription>
        </DialogHeader>

        <RadioGroup
          value={selectedRole}
          onValueChange={(value) => {
            if (value === 'admin' || value === 'teacher' || value === 'student') {
              setSelectedRole(value)
            }
          }}
          disabled={loading}
          className="gap-3 py-4"
        >
          {roles.map((role) => {
            const checked = selectedRole === role.value
            return (
              <Label
                key={role.value}
                htmlFor={`role-${role.value}`}
                data-testid={`role-option-${role.value}`}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors',
                  checked ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40'
                )}
              >
                <RadioGroupItem
                  id={`role-${role.value}`}
                  value={role.value}
                  className="mt-0.5"
                />
                <div className="grid gap-1 leading-none">
                  <span className="text-sm font-medium leading-none">{role.label}</span>
                  <p className="text-xs text-muted-foreground font-normal">
                    {role.description}
                  </p>
                </div>
              </Label>
            )
          })}
        </RadioGroup>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {tDialogs('cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={loading} data-testid="role-save-btn">
            {loading ? t('saving') : t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
