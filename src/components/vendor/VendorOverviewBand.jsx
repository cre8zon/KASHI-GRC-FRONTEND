/**
 * The vendor programme at a glance, above the vendor list: how far security
 * reviews have got for each risk level, and the things that need someone —
 * overdue re-assessments, DPAs not signed, vendors without an owner,
 * certificates lapsing.
 *
 * Tiles that map to a list filter apply it (click again to clear), so the
 * band is a way into the list rather than a second report beside it.
 * Collapsed to the counts line by default; the risk bars open on demand.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'

const RISK_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', UNRATED: 'Not rated' }
const SEGMENTS = [
  { key: 'reviewed',    label: 'Reviewed',     cls: 'bg-status-pass-fg' },
  { key: 'inProgress',  label: 'In progress',  cls: 'bg-brand-500' },
  { key: 'overdue',     label: 'Overdue',      cls: 'bg-status-fail-fg' },
  { key: 'notReviewed', label: 'Not reviewed', cls: 'bg-text-muted/40' },
]
const pretty = (s) => String(s || '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

export function VendorOverviewBand({ activeFilters = {}, onFilter }) {
  const [open, setOpen] = useState(false)
  const { data: o } = useQuery({
    queryKey: ['vendor-overview'],
    queryFn: () => vendorsApi.overview(),
    staleTime: 60_000,
    retry: false,
  })
  if (!o || !o.total) return null

  const tiles = [
    { label: 'Reviews in progress', value: o.reviewsInProgress, tone: 'brand' },
    { label: 'Re-assessment overdue', value: o.reassessmentOverdue, tone: o.reassessmentOverdue ? 'fail' : 'muted' },
    { label: 'Never assessed', value: o.neverAssessed, tone: o.neverAssessed ? 'warn' : 'muted' },
    { label: 'DPA needed', value: o.dpaNeeded, tone: o.dpaNeeded ? 'warn' : 'muted', filter: { 'f.dpaOutstanding': 'true' } },
    { label: 'Without an owner', value: o.withoutOwner, tone: o.withoutOwner ? 'warn' : 'muted', filter: { 'f.ownerMissing': 'true' } },
    { label: 'Monitoring alerts', value: o.monitoringOpen ?? 0,
      sub: o.monitoringHigh ? `${o.monitoringHigh} high or critical` : null,
      tone: o.monitoringHigh ? 'fail' : o.monitoringOpen ? 'warn' : 'muted' },
    { label: 'Discovered apps', value: o.discoveredNew ?? 0,
      sub: o.discoveredNewAi ? `${o.discoveredNewAi} AI tools` : null,
      tone: o.discoveredNew ? 'warn' : 'muted' },
    { label: `Certificates lapsing (${o.certificateWindowDays}d)`, value: o.certificatesExpiringSoon,
      sub: o.certificatesExpired ? `${o.certificatesExpired} expired` : null,
      tone: o.certificatesExpired ? 'fail' : o.certificatesExpiringSoon ? 'warn' : 'muted' },
  ]
  const isActive = (f) => f && Object.entries(f).every(([k, v]) => String(activeFilters[k] ?? '') === v)
  const click = (f) => f && onFilter?.(isActive(f) ? Object.fromEntries(Object.keys(f).map(k => [k, null])) : f)

  return (
    <div className="rounded-card border border-border glass-card">
      <button type="button" onClick={() => setOpen(v => !v)} className="w-full flex items-center gap-2 px-4 py-2.5 text-left">
        <BarChart3 size={15} className="text-brand-ink shrink-0" />
        <span className="text-sm font-medium text-text-primary">Programme overview</span>
        <span className="text-xs text-text-muted flex-1 truncate">
          {o.total} vendors{o.archived ? ` · ${o.archived} offboarded` : ''}
          {(o.byCategory || []).slice(0, 3).map(c => ` · ${c.count} ${pretty(c.category).toLowerCase()}`).join('')}
        </span>
        {open ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" />}
      </button>

      <div className="px-4 pb-3 grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        {tiles.map(t => (
          <button key={t.label} type="button" disabled={!t.filter} onClick={() => click(t.filter)}
            aria-pressed={!!isActive(t.filter)}
            className={cn('flex items-center gap-2.5 px-3 py-1.5 rounded-card border text-left min-w-0 transition-all',
              t.tone === 'fail' && 'bg-status-fail-bg border-status-fail-bd',
              t.tone === 'warn' && 'bg-status-warn-bg border-status-warn-bd',
              t.tone === 'brand' && 'bg-brand-500/8 border-brand-500/20',
              t.tone === 'muted' && 'border-border',
              t.filter && 'cursor-pointer hover:brightness-[0.98]',
              isActive(t.filter) && 'ring-2 ring-offset-1 ring-brand-500/50')}>
            <span className={cn('text-[19px] font-bold leading-none tabular-nums',
              t.tone === 'fail' ? 'text-status-fail-fg' : t.tone === 'warn' ? 'text-status-warn-fg'
                : t.tone === 'brand' ? 'text-brand-ink' : 'text-text-secondary')}>{t.value ?? 0}</span>
            <span className="min-w-0">
              <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-text-secondary truncate">{t.label}</span>
              {t.sub && <span className={cn('block text-[11px] truncate', t.tone === 'fail' ? 'text-status-fail-fg' : 'text-text-muted')}>{t.sub}</span>}
            </span>
          </button>
        ))}
      </div>

      {open && (
        <div className="px-4 pb-4 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-2">Security reviews by risk</p>
            <div className="space-y-2">
              {(o.reviewByRisk || []).map(r => (
                <button key={r.risk} type="button"
                  onClick={() => r.risk !== 'UNRATED' && click({ 'f.riskClassification': r.risk })}
                  className="w-full flex items-center gap-3 text-left group">
                  <span className="w-20 shrink-0 text-xs text-text-secondary group-hover:text-text-primary">{RISK_LABEL[r.risk] || pretty(r.risk)}</span>
                  <span className="flex-1 flex h-2.5 rounded-full overflow-hidden bg-surface-overlay">
                    {SEGMENTS.map(s => r[s.key] > 0 && (
                      <span key={s.key} className={s.cls} style={{ width: `${(r[s.key] / r.total) * 100}%` }}
                        title={`${s.label}: ${r[s.key]}`} />
                    ))}
                  </span>
                  <span className="w-20 shrink-0 text-right text-xs tabular-nums text-text-muted">
                    {r.reviewed}/{r.total} reviewed
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 mt-2.5">
              {SEGMENTS.map(s => (
                <span key={s.key} className="inline-flex items-center gap-1.5 text-[11px] text-text-muted">
                  <span className={cn('w-2 h-2 rounded-full', s.cls)} />{s.label}
                </span>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-2">By category</p>
            <div className="flex flex-wrap gap-1.5">
              {(o.byCategory || []).map(c => {
                const f = c.category === 'UNCATEGORISED' ? null : { 'f.category': c.category }
                return (
                  <button key={c.category} type="button" disabled={!f} onClick={() => click(f)}
                    className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge text-xs border',
                      isActive(f) ? 'bg-brand-500/15 border-brand-500/30 text-brand-ink' : 'border-border text-text-secondary',
                      f && 'hover:border-brand-500/30')}>
                    {pretty(c.category)} <span className="tabular-nums text-text-muted">{c.count}</span>
                  </button>
                )
              })}
            </div>
            {o.reassessmentDueIn30Days > 0 && (
              <p className="text-xs text-text-muted mt-3">{o.reassessmentDueIn30Days} re-assessments fall due in the next 30 days.</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default VendorOverviewBand
