/**
 * What has happened at this vendor since its review, from free public
 * sources: published breaches (Have I Been Pwned), exploited vulnerabilities
 * in its products (CISA KEV), its website certificate and security.txt.
 * Checked daily; each signal is acknowledged or dismissed by a person.
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Activity, ExternalLink, Check, X, RotateCcw, RefreshCw, Gauge, Settings2 } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'
import { formatCalendarDate } from '../../lib/timeZone'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const SEV = {
  CRITICAL: 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg',
  HIGH:     'bg-status-fail-bg border-status-fail-bd text-status-fail-fg',
  MEDIUM:   'bg-status-warn-bg border-status-warn-bd text-status-warn-fg',
  LOW:      'border-border text-text-secondary',
}
const TYPE = {
  BREACH: 'Breach', EXPLOITED_VULNERABILITY: 'Exploited vulnerability', TLS_CERTIFICATE: 'Certificate',
  SECURITY_TXT: 'security.txt', RATING_DROP: 'Rating fell', RATING_LOW: 'Low rating',
}
const GRADE = {
  A: 'text-status-pass-fg', B: 'text-status-pass-fg', C: 'text-status-warn-fg', D: 'text-status-fail-fg', F: 'text-status-fail-fg',
}

export function VendorMonitoringTab({ vendorId, canManage }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(null)
  const [showClosed, setShowClosed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { data, isLoading } = useQuery({
    queryKey: ['vendor-signals', String(vendorId)],
    queryFn: () => vendorsApi.monitoring.forVendor(vendorId),
    enabled: !!vendorId,
    refetchInterval: (q) => (q.state.data?.running ? 5000 : false),
  })
  if (isLoading || !data) return <div className="p-6 text-sm text-text-muted">Loading…</div>

  const items = (data.items || []).filter(s => showClosed || s.status === 'NEW')
  const closed = (data.items || []).filter(s => s.status !== 'NEW').length
  const act = async (key, fn, ok) => {
    setBusy(key)
    try {
      await fn()
      if (ok) toast.success(ok)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['vendor-signals', String(vendorId)] }),
        qc.invalidateQueries({ queryKey: ['vendor-overview'] }),
      ])
    } catch (e) { toast.error(errText(e, 'That did not work')) }
    finally { setBusy(null) }
  }

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Activity size={15} className="text-brand-ink" />
        <p className="text-sm font-medium text-text-primary flex-1">Monitoring</p>
        {closed > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-text-secondary">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
            Show handled ({closed})
          </label>
        )}
        {canManage && (
          <Button size="sm" variant="ghost" icon={Settings2} onClick={() => setSettingsOpen(o => !o)}>
            Ratings provider
          </Button>
        )}
        {canManage && (
          <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'run' || data.running}
            onClick={() => act('run', () => vendorsApi.monitoring.run(), 'Checking every vendor now')}>
            Check now
          </Button>
        )}
      </div>
      <p className="text-xs text-text-muted">
        Checked daily against {(data.sources || []).join(', ')}.
        {data.lastRun?.at && <> Last run {formatCalendarDate(data.lastRun.at)}.</>}
        {' '}Matching is by the vendor's website domain and name, so add its website if it has none.
      </p>

      {settingsOpen && canManage && <RatingsSettings onDone={() => setSettingsOpen(false)} />}

      {data.rating && (
        <div className="rounded-card border border-border p-3 flex items-center gap-3">
          <Gauge size={16} className="text-brand-ink shrink-0" />
          <span className={cn('text-lg font-semibold', GRADE[data.rating.grade] || 'text-text-primary')}>{data.rating.grade}</span>
          <span className="flex-1 min-w-0 text-xs text-text-secondary">
            {data.rating.providerLabel} score {Number(data.rating.score)}/{data.rating.scaleMax}
            {data.rating.checkedAt && <> · checked {formatCalendarDate(data.rating.checkedAt)}</>}
          </span>
          {data.rating.profileUrl && (
            <a href={data.rating.profileUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] hover:underline">
              Open in {data.rating.providerLabel} <ExternalLink size={10} />
            </a>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-card border border-border p-6 text-center text-sm text-text-muted">
          Nothing open for this vendor.
        </div>
      ) : items.map(s => (
        <div key={s.id} className={cn('rounded-card border p-3 space-y-1.5', s.status === 'NEW' ? SEV[s.severity] : 'border-border opacity-70')}>
          <div className="flex items-start gap-2">
            <span className="flex-1 min-w-0">
              <span className="block text-xs font-semibold">{s.title}</span>
              <span className="block text-[11px] opacity-80">
                {TYPE[s.type] || s.type} · {s.severity.toLowerCase()} · {s.source}
                {s.occurredOn && <> · {formatCalendarDate(s.occurredOn)}</>}
                {s.status !== 'NEW' && <> · {s.status.toLowerCase()}</>}
              </span>
            </span>
            {s.sourceUrl && (
              <a href={s.sourceUrl} target="_blank" rel="noreferrer noopener" className="shrink-0 inline-flex items-center gap-1 text-[11px] hover:underline">
                Source <ExternalLink size={10} />
              </a>
            )}
          </div>
          {s.detail && <p className="text-xs text-text-secondary">{s.detail}</p>}
          {s.note && <p className="text-xs text-text-muted">Note: {s.note}</p>}
          {canManage && (
            <div className="flex justify-end gap-2">
              {s.status === 'NEW' ? (
                <>
                  <Button size="sm" variant="ghost" icon={X} loading={busy === `d-${s.id}`} disabled={!!busy}
                    onClick={() => act(`d-${s.id}`, () => vendorsApi.monitoring.decide(s.id, 'DISMISSED'), 'Dismissed')}>
                    Not relevant
                  </Button>
                  <Button size="sm" variant="secondary" icon={Check} loading={busy === `a-${s.id}`} disabled={!!busy}
                    onClick={() => act(`a-${s.id}`, () => vendorsApi.monitoring.decide(s.id, 'ACKNOWLEDGED'), 'Acknowledged')}>
                    Acknowledge
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" icon={RotateCcw} loading={busy === `r-${s.id}`} disabled={!!busy}
                  onClick={() => act(`r-${s.id}`, () => vendorsApi.monitoring.decide(s.id, 'NEW'), 'Reopened')}>
                  Reopen
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * The organisation's own SecurityScorecard / UpGuard subscription. With a key
 * saved, the daily check also reads each vendor's rating and raises a signal
 * when it falls a grade or sits under the threshold. The key is never shown
 * again after saving — only its last four characters.
 */
function RatingsSettings({ onDone }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['vendor-ratings-settings'], queryFn: () => vendorsApi.monitoring.ratingsSettings() })
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(null)
  const [testResult, setTestResult] = useState(null)
  if (!data) return <div className="rounded-card border border-border p-3 text-xs text-text-muted">Loading…</div>

  const f = form || {
    provider: data.provider || 'SECURITYSCORECARD', apiKey: '',
    enabled: data.configured ? data.enabled : true, alertBelowScore: data.alertBelowScore ?? '',
  }
  const set = (k, v) => setForm({ ...f, [k]: v })
  const scaleMax = (data.providers || []).find(p => p.key === f.provider)?.scaleMax || 100
  const keyNeeded = !data.configured || f.provider !== data.provider

  const run = async (key, fn, ok) => {
    setBusy(key)
    try {
      const r = await fn()
      if (ok) toast.success(ok)
      await qc.invalidateQueries({ queryKey: ['vendor-ratings-settings'] })
      return r
    } catch (e) { toast.error(errText(e, 'That did not work')) }
    finally { setBusy(null) }
  }
  const save = async () => {
    const r = await run('save', () => vendorsApi.monitoring.saveRatingsSettings({
      provider: f.provider, apiKey: f.apiKey || undefined, enabled: f.enabled,
      alertBelowScore: f.alertBelowScore === '' ? null : f.alertBelowScore,
    }), 'Ratings provider saved')
    if (r) { setForm(null); setTestResult(null) }
  }

  return (
    <div className="rounded-card border border-border p-3 space-y-2.5">
      <p className="text-xs text-text-secondary">
        Use your organisation's own SecurityScorecard or UpGuard subscription. The daily check then reads each vendor's
        rating by its website domain. Your provider's own usage terms and limits apply.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-text-secondary space-y-1">
          <span className="block">Provider</span>
          <select value={f.provider} onChange={(e) => set('provider', e.target.value)}
            className="w-full h-8 px-2 rounded-ctl border border-border bg-transparent text-xs text-text-primary">
            {(data.providers || []).map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-text-secondary space-y-1">
          <span className="block">API key {data.configured && !keyNeeded && <span className="text-text-muted">(saved {data.keyHint} — leave empty to keep)</span>}</span>
          <input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => set('apiKey', e.target.value)}
            placeholder={keyNeeded ? 'Paste the key' : 'Unchanged'}
            className="w-full h-8 px-2 rounded-ctl border border-border bg-transparent text-xs text-text-primary" />
        </label>
        <label className="text-xs text-text-secondary space-y-1">
          <span className="block">Alert when a vendor is below (0–{scaleMax}, optional)</span>
          <input type="number" min={0} max={scaleMax} value={f.alertBelowScore} onChange={(e) => set('alertBelowScore', e.target.value)}
            className="w-full h-8 px-2 rounded-ctl border border-border bg-transparent text-xs text-text-primary" />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-text-secondary self-end h-8">
          <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          Read ratings in the daily check
        </label>
      </div>
      {f.provider === 'SECURITYSCORECARD' && (
        <p className="text-[11px] text-text-muted">SecurityScorecard returns ratings only for companies in one of your portfolios.</p>
      )}
      {testResult && (
        <p className={cn('text-xs', testResult.ok ? 'text-status-pass-fg' : 'text-status-fail-fg')}>
          {testResult.rated
            ? `Works — ${testResult.domain}: ${testResult.grade} (${Number(testResult.score)}/${testResult.scaleMax})`
            : testResult.message}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {data.configured && (
          <Button size="sm" variant="ghost" loading={busy === 'remove'} disabled={!!busy}
            onClick={async () => { await run('remove', () => vendorsApi.monitoring.removeRatingsSettings(), 'Ratings provider removed'); setForm(null); setTestResult(null) }}>
            Remove
          </Button>
        )}
        {data.configured && (
          <Button size="sm" variant="ghost" loading={busy === 'test'} disabled={!!busy}
            onClick={async () => { const r = await run('test', () => vendorsApi.monitoring.testRatings()); if (r) setTestResult(r) }}>
            Test saved key
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={!!busy} onClick={onDone}>Close</Button>
        <Button size="sm" variant="primary" loading={busy === 'save'} disabled={!!busy || (keyNeeded && !f.apiKey.trim())} onClick={save}>
          Save
        </Button>
      </div>
    </div>
  )
}

export default VendorMonitoringTab
