'use client'

/**
 * Payment Simulator Interactive Drawer Component
 * Milestone 1 Slice 1.3
 *
 * Development-only interactive drawer for simulating payment lifecycle events.
 * Clearly marked with dev badges and connected to secure Server Actions.
 */

import React, { useState } from 'react'
import {
  IconCheck,
  IconX,
  IconClock,
  IconArrowBackUp,
  IconAlertTriangle,
  IconLoader2,
  IconReceipt,
  IconShieldLock,
} from '@tabler/icons-react'
import {
  initiateSimulatedCheckout,
  executeSimulatedPayment,
  getSimulatedTransactionStatus,
} from '@/app/actions/dev-payments'
import type { SimulatorScenario, ItemPricingDetails } from '@/lib/payments/state-machine/types'

interface PaymentSimulatorDrawerProps {
  productId?: number
  planId?: number
  initialPricing?: ItemPricingDetails
  onSuccess?: (transactionId: number) => void
  onClose?: () => void
}

export function PaymentSimulatorDrawer({
  productId,
  planId,
  initialPricing,
  onSuccess,
  onClose,
}: PaymentSimulatorDrawerProps) {
  const [transactionId, setTransactionId] = useState<number | null>(null)
  const [currentStatus, setCurrentStatus] = useState<string>('not_started')
  const [pricing, setPricing] = useState<ItemPricingDetails | null>(initialPricing || null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [refundAmountInput, setRefundAmountInput] = useState<string>('10.00')

  // Initiate simulated checkout session
  const handleInitiate = async () => {
    setIsLoading(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      const res = await initiateSimulatedCheckout({ productId, planId })
      if (!res.success) {
        setErrorMessage(res.error)
        return
      }

      setTransactionId(res.data.transactionId)
      setCurrentStatus(res.data.status)
      setPricing(res.data.pricing)
      setSuccessMessage(`Simulated checkout initiated (Transaction #${res.data.transactionId})`)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to initiate checkout')
    } finally {
      setIsLoading(false)
    }
  }

  // Execute a scenario transition
  const handleExecuteScenario = async (scenario: SimulatorScenario, customRefund?: number) => {
    if (!transactionId) {
      setErrorMessage('Please initiate checkout session first')
      return
    }

    setIsLoading(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      const res = await executeSimulatedPayment({
        transactionId,
        scenario,
        refundAmount: customRefund,
      })

      if (!res.success) {
        setErrorMessage(res.error)
        return
      }

      setCurrentStatus(res.data.currentStatus)

      if (res.data.currentStatus === 'successful') {
        setSuccessMessage(`Payment Succeeded! Course access granted to ${res.data.courseIds.length} course(s).`)
        if (onSuccess) onSuccess(res.data.transactionId)
      } else if (res.data.currentStatus === 'refunded') {
        setSuccessMessage(`Transaction refunded. Entitlements revoked.`)
      } else if (res.data.currentStatus === 'partially_refunded') {
        setSuccessMessage(`Partial refund of $${res.data.refundedAmount} applied. Balance remaining: $${res.data.remainingAmount}`)
      } else if (res.data.currentStatus === 'failed') {
        setErrorMessage('Simulated Card Decline: Payment failed. No access granted.')
      } else if (res.data.currentStatus === 'cancelled') {
        setErrorMessage('Simulated User Cancellation: Checkout cancelled.')
      } else if (res.data.currentStatus === 'expired') {
        setErrorMessage('Simulated Expiry: Checkout session expired.')
      } else if (res.data.currentStatus === 'processing') {
        setSuccessMessage('Payment Processing: Awaiting asynchronous settlement.')
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to execute scenario')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div
      data-testid="payment-simulator-drawer"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-background border-l border-border shadow-2xl p-6 flex flex-col justify-between overflow-y-auto"
    >
      <div>
        {/* Header with Visual Lockout Indicator */}
        <div className="flex items-center justify-between pb-4 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-amber-500/10 text-amber-600 border border-amber-500/30">
              <IconShieldLock className="w-3.5 h-3.5 mr-1" />
              DEV ONLY
            </span>
            <h3 className="font-bold text-base text-foreground">Payment Simulator</h3>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground text-sm p-1 rounded-md"
            >
              ✕
            </button>
          )}
        </div>

        {/* Item & Price Details (Server-Derived) */}
        <div className="mt-4 p-4 rounded-xl bg-card border border-border space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Item Details
          </div>
          <div className="flex justify-between items-center">
            <span className="font-semibold text-sm truncate max-w-[200px]">
              {pricing ? pricing.title : productId ? `Product #${productId}` : `Plan #${planId}`}
            </span>
            <span className="font-mono font-bold text-base text-primary">
              {pricing ? `${pricing.currency} $${pricing.price.toFixed(2)}` : 'Resolving...'}
            </span>
          </div>
          {transactionId && (
            <div className="pt-2 border-t border-border/50 flex justify-between items-center text-xs text-muted-foreground">
              <span>Transaction ID:</span>
              <span className="font-mono font-bold text-foreground">#{transactionId}</span>
            </div>
          )}
          <div className="flex justify-between items-center text-xs">
            <span className="text-muted-foreground">Current State:</span>
            <span
              data-testid="simulated-status-badge"
              className={`px-2 py-0.5 rounded font-mono font-bold uppercase text-[11px] ${
                currentStatus === 'successful'
                  ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                  : currentStatus === 'refunded' || currentStatus === 'partially_refunded'
                  ? 'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                  : currentStatus === 'failed' || currentStatus === 'cancelled' || currentStatus === 'expired'
                  ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                  : currentStatus === 'processing'
                  ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {currentStatus}
            </span>
          </div>
        </div>

        {/* Alert Messages */}
        {errorMessage && (
          <div
            data-testid="simulator-error-banner"
            className="mt-3 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-700 text-xs flex items-start gap-2"
          >
            <IconAlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div
            data-testid="simulator-success-banner"
            className="mt-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs flex items-start gap-2"
          >
            <IconCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Scenario Controls */}
        <div className="mt-6 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Simulate Transitions
          </div>

          {!transactionId ? (
            <button
              data-testid="btn-initiate-session"
              disabled={isLoading}
              onClick={handleInitiate}
              className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
            >
              {isLoading ? <IconLoader2 className="w-4 h-4 animate-spin" /> : <IconReceipt className="w-4 h-4" />}
              Initiate Checkout Session
            </button>
          ) : (
            <div className="space-y-2">
              {/* Primary Scenarios */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  data-testid="btn-simulate-success"
                  disabled={isLoading || currentStatus === 'successful'}
                  onClick={() => handleExecuteScenario('success')}
                  className="py-2 px-3 rounded-lg bg-emerald-600 text-white font-medium text-xs hover:bg-emerald-700 disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  <IconCheck className="w-3.5 h-3.5" />
                  Succeeded
                </button>
                <button
                  data-testid="btn-simulate-decline"
                  disabled={isLoading || currentStatus === 'successful'}
                  onClick={() => handleExecuteScenario('decline')}
                  className="py-2 px-3 rounded-lg bg-rose-600 text-white font-medium text-xs hover:bg-rose-700 disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  <IconX className="w-3.5 h-3.5" />
                  Decline / Fail
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  data-testid="btn-simulate-processing"
                  disabled={isLoading || currentStatus === 'successful'}
                  onClick={() => handleExecuteScenario('processing_delay')}
                  className="py-2 px-2 rounded-lg bg-secondary text-secondary-foreground font-medium text-xs hover:bg-secondary/80 disabled:opacity-40 flex items-center justify-center gap-1"
                >
                  <IconClock className="w-3 h-3" />
                  Processing
                </button>
                <button
                  data-testid="btn-simulate-cancel"
                  disabled={isLoading || currentStatus === 'successful'}
                  onClick={() => handleExecuteScenario('user_cancel')}
                  className="py-2 px-2 rounded-lg bg-secondary text-secondary-foreground font-medium text-xs hover:bg-secondary/80 disabled:opacity-40 flex items-center justify-center gap-1"
                >
                  <IconX className="w-3 h-3" />
                  Cancel
                </button>
                <button
                  data-testid="btn-simulate-timeout"
                  disabled={isLoading || currentStatus === 'successful'}
                  onClick={() => handleExecuteScenario('timeout')}
                  className="py-2 px-2 rounded-lg bg-secondary text-secondary-foreground font-medium text-xs hover:bg-secondary/80 disabled:opacity-40 flex items-center justify-center gap-1"
                >
                  <IconClock className="w-3 h-3" />
                  Expire
                </button>
              </div>

              {/* Refund Controls (Enabled when status is successful or partially refunded) */}
              <div className="pt-3 border-t border-border mt-3 space-y-2">
                <div className="text-xs font-semibold text-muted-foreground">Post-Payment Actions:</div>
                <button
                  data-testid="btn-simulate-refund"
                  disabled={isLoading || (currentStatus !== 'successful' && currentStatus !== 'partially_refunded')}
                  onClick={() => handleExecuteScenario('full_refund')}
                  className="w-full py-2 px-3 rounded-lg bg-blue-600 text-white font-medium text-xs hover:bg-blue-700 disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  <IconArrowBackUp className="w-3.5 h-3.5" />
                  Full Refund (Revokes Access)
                </button>

                <div className="flex gap-2 items-center pt-1">
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1.5 text-xs text-muted-foreground">$</span>
                    <input
                      data-testid="input-partial-refund-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={refundAmountInput}
                      onChange={(e) => setRefundAmountInput(e.target.value)}
                      disabled={isLoading || (currentStatus !== 'successful' && currentStatus !== 'partially_refunded')}
                      className="w-full pl-6 pr-2 py-1 text-xs rounded border border-border bg-background"
                      placeholder="Amount"
                    />
                  </div>
                  <button
                    data-testid="btn-simulate-partial-refund"
                    disabled={isLoading || (currentStatus !== 'successful' && currentStatus !== 'partially_refunded')}
                    onClick={() => handleExecuteScenario('partial_refund', parseFloat(refundAmountInput) || 0)}
                    className="py-1.5 px-3 rounded bg-secondary text-secondary-foreground font-medium text-xs hover:bg-secondary/80 disabled:opacity-40"
                  >
                    Partial Refund
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer Notice */}
      <div className="pt-4 border-t border-border text-[11px] text-muted-foreground text-center">
        This simulator updates real test database records via PostgreSQL state machine RPCs.
        No actual money or cards are charged.
      </div>
    </div>
  )
}
