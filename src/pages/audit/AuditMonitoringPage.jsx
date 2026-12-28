/**
 * Organisation-wide audit monitoring — every open engagement at once.
 * Route: /audit/monitoring
 *
 * Automated checks passing / failing, drift since conclusion, conclusions
 * waiting for a reviewer, and evidence-library documents that are expired,
 * due soon or still missing. Each row opens the engagement, control or
 * document it is about.
 */
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Radar, AlertTriangle, BadgeCheck, FileCheck2, Activity } from 'lucide-react'
import api from '../../config/axios.config'
import { cn } from '../../lib/cn'
import { formatCalendarDate } from '../../lib/timeZone'

const DOC = {
  NEEDS_DOCUMENT: ['Needs document', 'bg-status-fail-bg text-status-fail-fg'],
  EXPIRED:        ['Expired',        'bg-status-fail-bg text-status-fail-fg'],
  DUE_SOON:       ['Due soon',       'bg-status-warn-bg text-status-warn-fg'],
}

function Tile({ label, value, tone, icon: Icon }) {
  return (
    <div className="rounded-card border border-border bg-surface px-4 py-3 flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-text-muted flex items-center gap-1.5"><Icon size={11} />{label}</span>
      <span className={cn('text-2xl font-semibold', tone || 'text-text-primary')}>{value}</span>
    </div>
  )
}

function Card({ title, icon: Icon, count, children }) {
  return (
    <section className="rounded-card border border-border bg-surface overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border/60">
        <Icon size={13} className="text-brand-500" />
        <h2 className="text-xs font-semibold text-text-primary flex-1">{title}</h2>
        {count != null && <span className="text-[10px] text-text-muted">{count}</span>}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }) => <p className="px-4 py-4 text-xs text-text-muted">{children}</p>

export default function AuditMonitoringPage() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['audit-monitoring-org'],
    queryFn: () => api.get('/v1/audit/monitoring'),
    refetchInterval: 5 * 60_000,
  })

  if (isLoading) return <div className="p-6 text-xs text-text-muted">Loading monitoring…</div>
  if (isError || !data) return <div className="p-6 text-xs text-status-fail-fg">Could not load monitoring.</div>

  const engagements = data.engagements || []
  const failing = data.failingChecks || []
  const drift = data.drift || []
  const docs = data.documents || []

  return (
    <div className="p-6 flex flex-col gap-5 max-w-6xl" data-testid="audit-monitoring">
      <div>
        <h1 className="text-lg font-semibold text-text-primary flex items-center gap-2"><Radar size={18} className="text-brand-500" /> Audit monitoring</h1>
        <p className="text-xs text-text-muted mt-0.5">
          Every open engagement: automated checks, drift since conclusion, reviews waiting and library documents falling behind.
          Refreshes every 5 minutes.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="Open engagements" value={data.openEngagements} icon={Activity} />
        <Tile label="Checks passing" value={data.passing} tone="text-status-pass-fg" icon={Radar} />
        <Tile label="Checks failing" value={data.failing} tone={data.failing ? 'text-status-fail-fg' : undefined} icon={AlertTriangle} />
        <Tile label="Open drift" value={data.openDriftCount} tone={data.openDriftCount ? 'text-status-warn-fg' : undefined} icon={AlertTriangle} />
        <Tile label="Awaiting review" value={data.pendingReview} icon={BadgeCheck} />
      </div>

      <Card title="Engagements" icon={Activity} count={engagements.length}>
        {engagements.length === 0 ? <Empty>No open engagements.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-text-muted text-left">
                  <th className="px-4 py-2 font-medium">Engagement</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium text-right">Checks</th>
                  <th className="px-2 py-2 font-medium text-right">Failing</th>
                  <th className="px-2 py-2 font-medium text-right">Drift</th>
                  <th className="px-4 py-2 font-medium text-right">Awaiting review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {engagements.map(e => (
                  <tr key={e.engagementId}>
                    <td className="px-4 py-2">
                      <Link to={`/module/audit_engagement/${e.engagementId}`} className="text-text-primary hover:text-brand-500">
                        {e.engagementRef && <span className="font-mono text-[10px] text-text-muted mr-1.5">{e.engagementRef}</span>}{e.name}
                      </Link>
                      {e.auditKind === 'ROLLING' && <span className="ml-1.5 text-[9px] text-text-muted">continuous</span>}
                    </td>
                    <td className="px-2 py-2 text-text-secondary">{String(e.status).replace(/_/g, ' ').toLowerCase()}</td>
                    <td className="px-2 py-2 text-right text-text-secondary">{e.automatedCount}</td>
                    <td className={cn('px-2 py-2 text-right', e.failing ? 'text-status-fail-fg font-medium' : 'text-text-muted')}>{e.failing}</td>
                    <td className={cn('px-2 py-2 text-right', e.openDrift ? 'text-status-warn-fg font-medium' : 'text-text-muted')}>{e.openDrift}</td>
                    <td className="px-4 py-2 text-right text-text-secondary">
                      {e.unreviewedControls}{e.reviewSignoffRequired && e.unreviewedControls > 0 ? ' · blocks report' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid md:grid-cols-2 gap-5">
        <Card title="Drift since conclusion" icon={AlertTriangle} count={drift.length}>
          {drift.length === 0 ? <Empty>No control concluded effective has a failing check.</Empty> : (
            <div className="divide-y divide-border/30">
              {drift.map(d => (
                <Link key={d.controlInstanceId} to={`/module/audit_control_instance/${d.controlInstanceId}`}
                  className="block px-4 py-2 text-xs hover:bg-surface-overlay/40">
                  <p className="text-text-primary truncate"><span className="font-mono text-[10px] text-text-muted mr-1.5">{d.controlCode}</span>{d.controlName}</p>
                  <p className="text-[10px] text-text-muted truncate">{d.engagementName} · {formatCalendarDate(d.driftDetectedAt)} · {d.driftNote}</p>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card title="Failing automated checks" icon={Radar} count={failing.length}>
          {failing.length === 0 ? <Empty>Every automated check is passing or has not run.</Empty> : (
            <div className="divide-y divide-border/30">
              {failing.map(c => (
                <Link key={`${c.engagementId}-${c.testInstanceId}`} to={`/module/audit_test_instance/${c.testInstanceId}`}
                  className="block px-4 py-2 text-xs hover:bg-surface-overlay/40">
                  <p className="text-text-primary truncate"><span className="font-mono text-[10px] text-text-muted mr-1.5">{c.testRef}</span>{c.testName}</p>
                  <p className="text-[10px] text-text-muted truncate">{c.engagementName} · last run {c.lastRunAt ? formatCalendarDate(c.lastRunAt) : '—'}</p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="Library documents falling behind" icon={FileCheck2} count={docs.length}>
        {docs.length === 0 ? <Empty>Every document is current.</Empty> : (
          <div className="divide-y divide-border/30">
            {docs.map(d => (
              <Link key={d.requestId} to={`/module/evidence_request/${d.requestId}`}
                className="flex items-center gap-2 px-4 py-2 text-xs hover:bg-surface-overlay/40">
                <span className="font-mono text-[10px] text-text-muted">{d.requestRef}</span>
                <span className="flex-1 min-w-0 truncate text-text-primary">{d.title}</span>
                {d.nextDueAt && <span className="text-[10px] text-text-muted">due {formatCalendarDate(d.nextDueAt)}</span>}
                <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium', DOC[d.status]?.[1])}>{DOC[d.status]?.[0] || d.status}</span>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
