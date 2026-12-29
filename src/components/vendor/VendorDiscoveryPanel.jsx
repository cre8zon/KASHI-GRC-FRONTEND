/**
 * Discovery, above the vendor list: third-party apps people at the
 * organisation have connected to their Google Workspace or Microsoft
 * accounts (or that an uploaded expense/SSO list names), set against the
 * vendor register. Apps that match a vendor are linked automatically; the
 * rest wait here to be added, linked or ignored. AI services are flagged —
 * the shadow-AI view.
 *
 * Collapsed to one line of counts until opened.
 */
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Radar, ChevronDown, ChevronRight, RefreshCw, Upload, Plus, EyeOff, Undo2, Sparkles, Link2, Search } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const SOURCE = { GOOGLE_WORKSPACE: 'Google Workspace', MICROSOFT: 'Microsoft', UPLOAD: 'Uploaded list' }
const VIEWS = [
  { key: 'NEW', label: 'To review' },
  { key: 'LINKED', label: 'Linked' },
  { key: 'ONBOARDED', label: 'Added' },
  { key: 'IGNORED', label: 'Ignored' },
]

export function VendorDiscoveryPanel({ canManage }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const fileRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState('NEW')
  const [aiOnly, setAiOnly] = useState(false)
  const [busy, setBusy] = useState(null)
  const [linking, setLinking] = useState(null)   // discovery item id whose vendor picker is open

  const { data } = useQuery({
    queryKey: ['vendor-discovery'],
    queryFn: () => vendorsApi.discovery.list(),
    staleTime: 60_000,
    retry: false,
    refetchInterval: (q) => (q.state.data?.scanning ? 5000 : false),
  })
  if (!data) return null
  const counts = data.counts || {}
  const connected = data.connectedSources || []
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  // Nothing to show and no way to get anything: stay out of the way unless the person can act.
  if (!total && !connected.length && !canManage) return null

  const items = (data.items || []).filter(i => i.status === view && (!aiOnly || i.aiTool))
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['vendor-discovery'] }),
    qc.invalidateQueries({ queryKey: ['module-list'] }),
    qc.invalidateQueries({ queryKey: ['vendor-overview'] }),
  ])
  const act = async (key, fn, ok) => {
    setBusy(key)
    try { const r = await fn(); if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok); await refresh() }
    catch (e) { toast.error(errText(e, 'That did not work')) }
    finally { setBusy(null) }
  }
  const upload = (f) => f && act('upload', () => vendorsApi.discovery.upload(f),
    (r) => `${r?.rows ?? 0} apps read — ${r?.new ?? 0} new`)

  return (
    <div className="rounded-card border border-border glass-card">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 px-4 py-2.5 text-left">
        <Radar size={15} className="text-brand-ink shrink-0" />
        <span className="text-sm font-medium text-text-primary">Discovered apps</span>
        <span className="text-xs text-text-muted flex-1 truncate">
          {total
            ? <>{counts.NEW || 0} to review{data.newAiTools ? ` (${data.newAiTools} AI)` : ''} · {counts.LINKED || 0} already vendors</>
            : connected.length ? 'No apps found yet — run a scan' : 'Connect Google Workspace or Microsoft, or upload a list of apps'}
        </span>
        {data.scanning && <span className="text-xs text-brand-ink">Scanning…</span>}
        {open ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" />}
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-ctl border border-border overflow-hidden">
              {VIEWS.map(v => (
                <button key={v.key} type="button" onClick={() => setView(v.key)}
                  className={cn('px-2.5 h-7 text-[11px] font-medium',
                    view === v.key ? 'bg-brand-500/15 text-brand-ink' : 'text-text-secondary hover:bg-surface-overlay')}>
                  {v.label} {counts[v.key] ? `(${counts[v.key]})` : ''}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-xs text-text-secondary">
              <input type="checkbox" checked={aiOnly} onChange={(e) => setAiOnly(e.target.checked)} /> AI tools only
            </label>
            <span className="flex-1" />
            {canManage && (
              <>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
                  onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
                <Button size="sm" variant="ghost" icon={Upload} loading={busy === 'upload'} onClick={() => fileRef.current?.click()}>
                  Upload list
                </Button>
                <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'scan' || data.scanning}
                  disabled={!connected.length} title={connected.length ? `Reads ${connected.map(c => SOURCE[c] || c).join(' and ')}` : 'No connector set up'}
                  onClick={() => act('scan', () => vendorsApi.discovery.scan(), 'Scan started — results appear here')}>
                  Scan now
                </Button>
              </>
            )}
          </div>

          {data.lastScan?.errors?.length > 0 && (
            <p className="text-xs text-status-warn-fg">
              Last scan: {data.lastScan.errors.join(' · ')}. The connector may need the extra read-only permission (see Integrations).
            </p>
          )}

          {items.length === 0 ? (
            <p className="text-xs text-text-muted py-2">Nothing here.</p>
          ) : (
            <div className="rounded-card border border-border divide-y divide-border max-h-96 overflow-y-auto">
              {items.map(i => (
                <div key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="font-medium text-text-primary truncate">{i.name}</span>
                      {i.aiTool && <span className="inline-flex items-center gap-0.5 px-1.5 rounded-badge bg-brand-500/10 text-brand-ink text-[10px]"><Sparkles size={9} />AI</span>}
                    </span>
                    <span className="block text-text-muted truncate">
                      {[i.domain, i.publisher, SOURCE[i.source] || i.source,
                        i.allUsers ? 'all users (admin consent)'
                          : i.userCount ? `${i.userCount} user${i.userCount === 1 ? '' : 's'}` : null,
                        i.scopeCount ? `${i.scopeCount} permission${i.scopeCount === 1 ? '' : 's'}` : null,
                        i.vendorName ? `vendor: ${i.vendorName}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {canManage && i.status === 'NEW' && (
                    <>
                      <Button size="sm" variant="secondary" icon={Plus} loading={busy === `add-${i.id}`} disabled={!!busy}
                        onClick={() => act(`add-${i.id}`, () => vendorsApi.discovery.addVendor(i.id),
                          (r) => `${r?.name || i.name} added as a vendor — complete its risk profile`)}>
                        Add as vendor
                      </Button>
                      <Button size="sm" variant="ghost" icon={Link2} disabled={!!busy}
                        onClick={() => setLinking(l => (l === i.id ? null : i.id))}>
                        Link to vendor
                      </Button>
                      <Button size="sm" variant="ghost" icon={EyeOff} loading={busy === `ign-${i.id}`} disabled={!!busy}
                        onClick={() => act(`ign-${i.id}`, () => vendorsApi.discovery.decide(i.id, 'IGNORED'), 'Ignored')}>
                        Ignore
                      </Button>
                    </>
                  )}
                  {canManage && i.status === 'IGNORED' && (
                    <Button size="sm" variant="ghost" icon={Undo2} loading={busy === `re-${i.id}`} disabled={!!busy}
                      onClick={() => act(`re-${i.id}`, () => vendorsApi.discovery.decide(i.id, 'NEW'), 'Back to review')}>
                      Review again
                    </Button>
                  )}
                  {(i.status === 'LINKED' || i.status === 'ONBOARDED') && i.vendorId && (
                    <button type="button" onClick={() => navigate(`/module/vendor/${i.vendorId}`)}
                      className="inline-flex items-center gap-1 text-brand-ink hover:underline">
                      <Link2 size={11} /> Open vendor
                    </button>
                  )}
                  {linking === i.id && (
                    <VendorPicker
                      onCancel={() => setLinking(null)}
                      onPick={(v) => act(`link-${i.id}`, () => vendorsApi.discovery.decide(i.id, 'LINKED', v.id),
                        `${i.name} linked to ${v.name}`).then(() => setLinking(null))} />
                  )}
                </div>
              ))}
            </div>
          )}
          {canManage && (
            <p className="text-[11px] text-text-muted">
              Upload: a CSV with a <code>name</code> column, and optionally <code>domain</code> and <code>users</code> — an expense report or SSO app list.
              Adding registers the vendor only; no assessment starts and nothing is sent.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** Search the organisation's vendors by name and pick one. */
function VendorPicker({ onPick, onCancel }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const { data, isFetching } = useQuery({
    queryKey: ['vendor-discovery-picker', term],
    queryFn: () => vendorsApi.list({ search: term || undefined, take: 10 }),
    staleTime: 30_000,
  })
  const vendors = data?.items || []
  return (
    <div className="basis-full mt-2 rounded-card border border-border p-2 space-y-1.5 bg-surface-overlay">
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()) }}>
        <Search size={12} className="text-text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Vendor name"
          className="flex-1 h-7 px-2 rounded-ctl border border-border bg-transparent text-xs text-text-primary" />
        <Button size="sm" variant="secondary" type="submit" loading={isFetching}>Search</Button>
        <Button size="sm" variant="ghost" type="button" onClick={onCancel}>Cancel</Button>
      </form>
      {vendors.length === 0
        ? <p className="text-[11px] text-text-muted px-1">{isFetching ? 'Searching…' : 'No vendor found.'}</p>
        : vendors.map(v => (
          <button key={v.id} type="button" onClick={() => onPick(v)}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-ctl text-left text-xs hover:bg-brand-500/10">
            <span className="flex-1 truncate text-text-primary">{v.name}</span>
            <span className="text-text-muted truncate">{v.website || v.status}</span>
          </button>
        ))}
    </div>
  )
}

export default VendorDiscoveryPanel
