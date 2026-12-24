"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useLocale } from "next-intl"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconDotsVertical } from "@tabler/icons-react"
import { deleteSuspendedTenant, suspendTenant } from "@/app/actions/platform/plans"
import { BillingModeDialog } from "@/components/platform/billing-mode-dialog"
import { ConfirmDialog } from "@/components/admin/confirm-dialog"
import { ImpersonateDialog } from "./impersonate-dialog"

const DEFAULT_PLATFORM_TENANT_ID = "00000000-0000-0000-0000-000000000001"

interface TenantActionsMenuProps {
  tenantId: string
  tenantName: string
  siteUrl?: string
  currentPlan: string
  isActive: boolean
  billingMode?: string | null
  compedUntil?: string | null
  feePercentOverride?: number | null
}

export function TenantActionsMenu({
  tenantId,
  tenantName,
  siteUrl,
  currentPlan,
  isActive,
  billingMode,
  compedUntil,
  feePercentOverride,
}: TenantActionsMenuProps) {
  const router = useRouter()
  const locale = useLocale()
  const [showBillingModal, setShowBillingModal] = useState(false)
  const [showImpersonate, setShowImpersonate] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSuspend() {
    setLoading(true)
    try {
      await suspendTenant(tenantId, isActive)
      toast.success(isActive ? 'Organization suspended' : 'Organization reactivated')
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  async function handleDelete() {
    setLoading(true)
    try {
      await deleteSuspendedTenant(tenantId)
      toast.success(`Organization "${tenantName}" deleted`)
      setShowDeleteConfirm(false)
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete organization')
    } finally {
      setLoading(false)
    }
  }

  const canDelete = !isActive && tenantId !== DEFAULT_PLATFORM_TENANT_ID

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={
          <Button variant="ghost" size="icon" className="h-8 w-8">
            <IconDotsVertical className="h-4 w-4" />
          </Button>
        } />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => router.push(`/${locale}/platform/tenants/${tenantId}`)}>
            Manage Organization
          </DropdownMenuItem>
          {siteUrl && (
            <DropdownMenuItem onClick={() => window.open(siteUrl, '_blank', 'noopener,noreferrer')}>
              View Public Website
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setShowImpersonate(true)}>
            Open Organization Dashboard (Impersonate)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowBillingModal(true)} data-testid="tenant-billing-mode-action">
            Billing mode
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleSuspend}
            disabled={loading}
            className={isActive ? 'text-destructive' : 'text-green-600'}
          >
            {isActive ? 'Suspend Organization' : 'Reactivate Organization'}
          </DropdownMenuItem>
          {canDelete && (
            <DropdownMenuItem
              onClick={() => setShowDeleteConfirm(true)}
              disabled={loading}
              className="text-destructive focus:text-destructive"
            >
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {showBillingModal && (
        <BillingModeDialog
          open={showBillingModal}
          onOpenChange={setShowBillingModal}
          tenantId={tenantId}
          tenantName={tenantName}
          currentMode={billingMode}
          currentPlan={currentPlan}
          currentUntil={compedUntil}
          currentFee={feePercentOverride}
        />
      )}

      {/* Impersonate Dialog */}
      <ImpersonateDialog
        open={showImpersonate}
        onClose={() => setShowImpersonate(false)}
        tenantId={tenantId}
        tenantName={tenantName}
      />

      {/* Delete Suspended Organization Confirmation */}
      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={`Delete "${tenantName}"?`}
        description="This permanently deletes this suspended organization, its courses, settings, and memberships. This action cannot be undone."
        confirmText={loading ? "Deleting..." : "Delete"}
        cancelText="Cancel"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </>
  )
}
