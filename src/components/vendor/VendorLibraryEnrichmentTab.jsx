/**
 * Platform-only tab on a Vendor Library entry: AI enrichment and the
 * KashiGuard network link.
 *
 * Enrichment reads the vendor's public pages and PROPOSES values. Nothing
 * changes until someone ticks the fields to keep and applies them — the
 * server has already dropped links it did not see on a page and
 * certifications the cited page does not mention.
 *
 * The network link points the entry at the KashiGuard organisation that is
 * this vendor; once linked, every organisation that onboards it gets the
 * vendor's KashiGuard trust centre as its trust-centre address.
 */
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Sparkles, Loader2, Link2, Unlink, ExternalLink, AlertTriangle, CheckCircle2 } from 'lucide-react'
import api from '../../config/axios.config'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'

const LABELS = {
  legalName: 'Legal name', description: 'Description', headquartersCountry: 'Headquarters',
  category: 'Category', typicalDataAccess: 'Typical data access', certifications: 'Certifications',
  trustCenterUrl: 'Trust centre', securityPageUrl: 'Security page', privacyPolicyUrl: 'Privacy notice',
  dpaUrl: 'DPA', subprocessorsUrl: 'Sub-processors',
}
const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const show = (v) => Array.isArray(v) ? v.join(', ') : (v ?? '')
const fieldCls = 'h-8 w-full px-2.5 rounded-ctl border border-border glass-field text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500'

export function VendorLibraryEnrichmentTab({ entity }) {
  const qc = useQueryClient()
  const id = entity?.id
  // Prefix, not the exact key: the detail query is keyed by the route's id (a string).
  const detailKey = ['module-detail', '/v1/vendor-library']
  const [busy, setBusy] = useState(null)
  const [picked, setPicked] = useState(() => new Set())

  // Poll while the enrichment runs; the module detail query holds the entry.
  const running = entity?.enrichmentStatus === 'RUNNING'
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => qc.invalidateQueries({ queryKey: detailKey }), 4000)
    return () => clearInterval(t)
  }, [running, id]) // eslint-disable-line react-hooks/exhaustive-deps

  const fields = useMemo(() => entity?.proposal?.fields || {}, [entity?.proposal])
  const keys = Object.keys(fields)
  useEffect(() => { setPicked(new Set(Object.keys(fields))) }, [fields])

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: detailKey }),
    qc.invalidateQueries({ queryKey: ['module-list', '/v1/vendor-library'] }),
  ])
  const act = async (name, fn, ok) => {
    setBusy(name)
    try { await fn(); if (ok) toast.success(ok); await refresh() }
    catch (e) { toast.error(errText(e, 'That did not work')) }
    finally { setBusy(null) }
  }

  const toggle = (k) => setPicked(p => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })

  return (
    <div className="p-4 space-y-4">
      {/* ── AI enrichment ── */}
      <section className="rounded-card border border-border glass-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="text-brand-ink" />
          <h3 className="text-sm font-medium text-text-primary flex-1">Fill from the vendor's website</h3>
          <Button size="sm" variant="secondary" icon={running ? Loader2 : Sparkles}
            loading={busy === 'run'} disabled={running}
            onClick={() => act('run', () => api.post(`/v1/vendor-library/${id}/enrich`), 'Reading the vendor\'s pages…')}>
            {running ? 'Reading pages…' : keys.length ? 'Run again' : 'Run enrichment'}
          </Button>
        </div>
        <p className="text-xs text-text-muted">
          Reads {entity?.domain || 'the website'}, its trust, security, privacy, DPA and sub-processor pages, and proposes values.
          Links must appear on a page that was read, and a certification only stays if the page it cites mentions it. You choose what to keep.
        </p>

        {entity?.enrichmentStatus === 'FAILED' && (
          <p className="flex items-start gap-1.5 text-xs text-status-fail-fg">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />{entity.enrichmentError || 'The last run failed.'}
          </p>
        )}

        {keys.length > 0 && (
          <div className="space-y-2">
            <div className="rounded-card border border-border divide-y divide-border">
              {keys.map(k => {
                const p = fields[k]
                const current = show(k === 'certifications' ? entity?.certificationList : entity?.[k])
                const proposed = show(p.value)
                const same = current === proposed
                return (
                  <label key={k} className={cn('flex items-start gap-3 px-3 py-2 text-xs cursor-pointer', same && 'opacity-60')}>
                    <input type="checkbox" className="mt-0.5" checked={picked.has(k)} onChange={() => toggle(k)} />
                    <span className="w-32 shrink-0 font-medium text-text-secondary">{LABELS[k] || k}</span>
                    <span className="flex-1 min-w-0 space-y-0.5">
                      <span className="block text-text-primary break-words">{proposed}</span>
                      {current && !same && <span className="block text-text-muted break-words">Now: {current}</span>}
                      {(p.source || p.sources) && (
                        <span className="block text-text-muted truncate">
                          From {[].concat(p.sources || p.source).filter((v, i, a) => a.indexOf(v) === i).map(s => (
                            <a key={s} href={s} target="_blank" rel="noreferrer noopener" className="text-brand-ink hover:underline mr-2"
                              onClick={(e) => e.stopPropagation()}>{s}</a>
                          ))}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}
            </div>
            {entity?.proposal?.notes && <p className="text-xs text-status-warn-fg">Check: {entity.proposal.notes}</p>}
            {entity?.proposal?.pagesRead?.length > 0 && (
              <p className="text-[11px] text-text-muted">Pages read: {entity.proposal.pagesRead.join(' · ')}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" loading={busy === 'discard'}
                onClick={() => act('discard', () => api.delete(`/v1/vendor-library/${id}/proposal`), 'Proposal discarded')}>
                Discard
              </Button>
              <Button size="sm" icon={CheckCircle2} loading={busy === 'apply'} disabled={picked.size === 0}
                onClick={() => act('apply', () => api.post(`/v1/vendor-library/${id}/proposal/apply`, { fields: [...picked] }),
                  `${picked.size} field${picked.size === 1 ? '' : 's'} applied`)}>
                Apply {picked.size} selected
              </Button>
            </div>
          </div>
        )}
        {!running && keys.length === 0 && entity?.enrichmentStatus !== 'FAILED' && (
          <p className="text-xs text-text-muted">No proposal waiting.</p>
        )}
      </section>

      {/* ── KashiGuard network ── */}
      <NetworkLink entity={entity} busy={busy} act={act} />
    </div>
  )
}

function NetworkLink({ entity, busy, act }) {
  const id = entity?.id
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const { data: candidates = [], isFetching } = useQuery({
    queryKey: ['vendor-library-network-candidates', search],
    queryFn: () => api.get('/v1/vendor-library/network-candidates', { params: { search: search || undefined } }),
    enabled: open,
    staleTime: 30_000,
  })
  const list = Array.isArray(candidates) ? candidates : (candidates?.data || [])

  return (
    <section className="rounded-card border border-border glass-card p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Link2 size={15} className="text-brand-ink" />
        <h3 className="text-sm font-medium text-text-primary flex-1">KashiGuard network</h3>
        {entity?.networkTenantId && (
          <Button size="sm" variant="ghost" icon={Unlink} loading={busy === 'unlink'}
            onClick={() => act('unlink', () => api.put(`/v1/vendor-library/${id}/network`, { tenantId: null }), 'Unlinked')}>
            Unlink
          </Button>
        )}
      </div>
      {entity?.networkTenantId ? (
        <p className="text-xs text-text-secondary">
          Linked to <strong>{entity.networkTenantName || `organisation ${entity.networkTenantId}`}</strong>.{' '}
          {entity.kashiGuardTrustUrl
            ? <a href={entity.kashiGuardTrustUrl} target="_blank" rel="noreferrer noopener" className="text-brand-ink hover:underline inline-flex items-center gap-1">
                Trust centre <ExternalLink size={11} /></a>
            : <span className="text-status-warn-fg">Their trust centre is not published, so organisations do not see the link yet.</span>}
        </p>
      ) : (
        <p className="text-xs text-text-muted">
          If this vendor is itself a KashiGuard organisation with a published trust centre, link it. Organisations that onboard the vendor then get that trust centre as its address.
        </p>
      )}
      {!entity?.networkTenantId && (
        open ? (
          <div className="space-y-2">
            <input className={fieldCls} placeholder="Search organisations with a published trust centre…"
              value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
            {isFetching && <p className="text-xs text-text-muted">Searching…</p>}
            {!isFetching && list.length === 0 && <p className="text-xs text-text-muted">No published trust centres match.</p>}
            <div className="space-y-1">
              {list.map(c => (
                <div key={c.tenantId} className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-ctl border border-border">
                  <span className="flex-1 min-w-0 truncate">
                    <span className="text-text-primary">{c.tenantName}</span>
                    <span className="text-text-muted"> · {c.trustCenterTitle}</span>
                  </span>
                  <Button size="sm" variant="secondary" loading={busy === `link-${c.tenantId}`}
                    onClick={() => act(`link-${c.tenantId}`, () => api.put(`/v1/vendor-library/${id}/network`, { tenantId: c.tenantId }), 'Linked')}>
                    Link
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <Button size="sm" variant="secondary" icon={Link2} onClick={() => setOpen(true)}>Find the organisation</Button>
        )
      )}
    </section>
  )
}

export default VendorLibraryEnrichmentTab
