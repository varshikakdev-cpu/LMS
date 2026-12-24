'use client'

import { useMemo, useSyncExternalStore } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export interface MonthlyChartPoint {
  month: string
  label: string
  gmv: number
  fees: number
}

export interface ProviderChartPoint {
  name: string
  gmv: number
  fees: number
  count: number
}

export interface TenantChartPoint {
  name: string
  gmv: number
  fees: number
}

interface PlatformRevenueChartsProps {
  monthly: MonthlyChartPoint[]
  providers: ProviderChartPoint[]
  tenants: TenantChartPoint[]
}

const emptySubscribe = () => () => {}

const DONUT_COLORS = [
  'var(--chart-1, #2563eb)',
  'var(--chart-2, #10b981)',
  'var(--chart-3, #f59e0b)',
  'var(--chart-4, #8b5cf6)',
  'var(--chart-5, #ec4899)',
]

const formatUsd = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value ?? 0)

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number; color?: string }>
  label?: string
}) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      {label && <p className="mb-1 font-semibold">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: entry.color || '#2563eb' }}
              />
              {entry.name}
            </span>
            <span className="font-medium tabular-nums">{formatUsd(Number(entry.value ?? 0))}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PlatformRevenueCharts({
  monthly,
  providers,
  tenants,
}: PlatformRevenueChartsProps) {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const topTenants = useMemo(
    () =>
      tenants.slice(0, 6).map((t) => ({
        ...t,
        shortName: t.name.length > 14 ? `${t.name.slice(0, 12)}…` : t.name,
      })),
    [tenants]
  )

  if (!mounted) {
    return (
      <div className="mb-8 grid gap-6 lg:grid-cols-3" data-testid="platform-revenue-charts-skeleton">
        <Skeleton className="h-72 rounded-xl lg:col-span-2" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    )
  }

  return (
    <div className="mb-8 space-y-6" data-testid="platform-revenue-charts">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* 1. Monthly GMV & Platform Fees Trend */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Monthly Revenue Trend</CardTitle>
            <CardDescription>Gross sales volume vs. platform fees earned over time.</CardDescription>
          </CardHeader>
          <CardContent>
            {monthly.length === 0 ? (
              <div className="flex h-60 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                No monthly revenue transactions yet.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthly} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="platformGmvFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="platformFeesFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 12 }}
                      className="fill-muted-foreground"
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `$${v}`}
                      tick={{ fontSize: 12 }}
                      width={52}
                      className="fill-muted-foreground"
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="gmv"
                      name="Gross Sales (GMV)"
                      stroke="#2563eb"
                      strokeWidth={2}
                      fill="url(#platformGmvFill)"
                    />
                    <Area
                      type="monotone"
                      dataKey="fees"
                      name="Platform Fees"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#platformFeesFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 2. Payment Provider Breakdown Donut */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Revenue Share by Provider</CardTitle>
            <CardDescription>Share of gross volume across payment gateways.</CardDescription>
          </CardHeader>
          <CardContent>
            {providers.length === 0 ? (
              <div className="flex h-60 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                No provider data yet.
              </div>
            ) : (
              <div className="flex h-60 flex-col justify-between">
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={providers}
                        dataKey="gmv"
                        nameKey="name"
                        innerRadius={44}
                        outerRadius={70}
                        paddingAngle={3}
                      >
                        {providers.map((_, i) => (
                          <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
                  {providers.map((p, i) => (
                    <span key={p.name} className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="inline-block size-2.5 rounded-full"
                        style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }}
                      />
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 3. Top Organizations Bar Chart */}
      {topTenants.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Top Organizations by Revenue</CardTitle>
            <CardDescription>Gross sales and platform fees for top-performing schools.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topTenants} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                  <XAxis
                    dataKey="shortName"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 12 }}
                    className="fill-muted-foreground"
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${v}`}
                    tick={{ fontSize: 12 }}
                    width={52}
                    className="fill-muted-foreground"
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="gmv" name="Gross Sales (GMV)" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={42} />
                  <Bar dataKey="fees" name="Platform Fees" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
