import { useQuery } from '@tanstack/react-query'
import { Ban, PauseCircle } from 'lucide-react'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'
import { formatCalendarDate } from '../../lib/timeZone'

/**
 * On an offboarded or suspended vendor's page: what happened, when, by whom
 * and why, and what it means for the vendor's people (they cannot sign in).
 *
 * The reason was always recorded (account_status_changes) but shown nowhere,
 * so an offboarded vendor looked like any other and the only sign of it was
 * its people being refused at sign-in.
 */
export function VendorStatusBanner({ vendorId, status }) {
  const s = String(status || '').toUpperCase()
  const blocked = s === 'TERMINATED' || s === 'SUSPENDED'
  const { data } = useQuery({
    queryKey: ['vendor-status-history', String(vendorId)],
    queryFn: () => vendorsApi.statusHistory(vendorId),
    enabled: blocked && !!vendorId,
    staleTime: 60_000,
  })
  if (!blocked) return null

  const offboarded = s === 'TERMINATED'
  const last = (Array.isArray(data) ? data : []).find(c => String(c.toStatus || '').toUpperCase() === s)
  const Icon = offboarded ? Ban : PauseCircle

  return (
    <div className={cn('rounded-card border px-3 py-2.5 flex items-start gap-2.5 text-xs',
      offboarded ? 'bg-status-fail-bg border-status-fail-fg/30' : 'bg-status-warn-bg border-status-warn-fg/30')}>
      <Icon size={16} className={cn('shrink-0 mt-px', offboarded ? 'text-status-fail-fg' : 'text-status-warn-fg')} />
      <div className="min-w-0">
        <p className={cn('font-medium', offboarded ? 'text-status-fail-fg' : 'text-status-warn-fg')}>
          {offboarded ? 'Offboarded' : 'Suspended'}
          {last?.at && <> on {formatCalendarDate(last.at)}</>}
          {last?.byName && <> by {last.byName}</>}
        </p>
        {last?.reason && <p className="text-text-primary mt-0.5">Reason: {last.reason}</p>}
        <p className="text-text-muted mt-0.5">
          {offboarded
            ? "This vendor's people can no longer sign in, and its open workflows were cancelled. Reactivate it to restore access."
            : "This vendor's people can't sign in until it is reactivated."}
        </p>
      </div>
    </div>
  )
}

export default VendorStatusBanner
