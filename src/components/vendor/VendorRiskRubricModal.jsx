/**
 * The organisation's inherent-risk rubric: how many points each answer on a
 * vendor's risk profile is worth, industry adjustments, and the
 * organisation's own yes/no factors ("Processes payment card data: +10").
 *
 * The score is capped at 100. Tiers still come from the score bands the
 * platform maps to tiers, so changing the rubric moves vendors between tiers
 * once they are re-scored — which is a separate, explicit step here.
 *
 * Opened from the vendor list toolbar (__toolbarComponent).
 */
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Trash2, RotateCcw, Calculator } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const numCls = 'h-7 w-20 px-2 rounded-ctl border border-border glass-field text-xs text-right tabular-nums text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500'
const textCls = 'h-7 w-full px-2 rounded-ctl border border-border glass-field text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500'

const SECTIONS = [
  { key: 'dataAccessLevel',    title: 'Data the vendor can access', hint: 'The biggest driver for most programmes.' },
  { key: 'riskClassification', title: 'Risk classification' },
  { key: 'criticality',        title: 'Business criticality' },
]
const INDUSTRIES = ['Technology', 'Finance', 'Healthcare', 'Manufacturing', 'Retail', 'Logistics', 'Legal',
  'Consulting', 'Telecommunications', 'Energy', 'Other']
const pretty = (s) => String(s).toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
const keyFrom = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)

export function VendorRiskRubricModal({ open, onClose }) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['vendor-risk-rubric'],
    queryFn: () => vendorsApi.riskRubric.get(),
    enabled: open,
  })
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(null)
  useEffect(() => { if (data?.rubric) setDraft(structuredClone(data.rubric)) }, [data])

  const maxScore = useMemo(() => {
    if (!draft) return 0
    const top = (m) => Math.max(0, ...Object.values(m || {}).map(Number))
    const factors = (draft.factors || []).reduce((s, f) => s + Math.max(0, Number(f.points) || 0), 0)
    return top(draft.dataAccessLevel) + top(draft.riskClassification) + top(draft.criticality) + top(draft.industry) + factors
  }, [draft])

  const setPoint = (section, k, v) => setDraft(d => ({ ...d, [section]: { ...d[section], [k]: v === '' ? '' : Number(v) } }))
  const setFactor = (i, patch) => setDraft(d => ({ ...d, factors: d.factors.map((f, j) => j === i ? { ...f, ...patch } : f) }))
  const addFactor = () => setDraft(d => ({ ...d, factors: [...(d.factors || []), { key: '', label: '', points: 5 }] }))
  const removeFactor = (i) => setDraft(d => ({ ...d, factors: d.factors.filter((_, j) => j !== i) }))

  const clean = () => {
    const out = { ...draft }
    for (const s of ['dataAccessLevel', 'riskClassification', 'criticality', 'industry']) {
      out[s] = Object.fromEntries(Object.entries(draft[s] || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, Number(v)]))
    }
    out.factors = (draft.factors || []).filter(f => f.label?.trim())
      .map(f => ({ key: f.key || keyFrom(f.label), label: f.label.trim(), points: Number(f.points) || 0 }))
    return out
  }
  const refreshAll = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['vendor-risk-rubric'] }),
    qc.invalidateQueries({ queryKey: ['module-list'] }),
    qc.invalidateQueries({ queryKey: ['vendor-overview'] }),
    qc.invalidateQueries({ queryKey: ['vendor-risk-profile'] }),
  ])
  const run = async (name, fn, ok) => {
    setBusy(name)
    try { const r = await fn(); if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok); await refreshAll(); return r }
    catch (e) { toast.error(errText(e, 'That did not work')); return null }
    finally { setBusy(null) }
  }
  const save = (recalc) => run(recalc ? 'saveRecalc' : 'save', async () => {
    await vendorsApi.riskRubric.save(clean())
    return recalc ? vendorsApi.riskRubric.recalculate() : null
  }, (r) => recalc ? `Rubric saved — ${r?.changed ?? 0} of ${r?.vendors ?? 0} vendors re-scored` : 'Rubric saved. Re-score vendors to apply it.')

  const footer = (
    <div className="flex items-center gap-2 w-full">
      {data?.custom && (
        <Button size="sm" variant="ghost" icon={RotateCcw} loading={busy === 'reset'}
          onClick={() => run('reset', () => vendorsApi.riskRubric.reset(), 'Back to the default rubric. Re-score vendors to apply it.')}>
          Use default
        </Button>
      )}
      <span className="flex-1" />
      <Button size="sm" variant="secondary" loading={busy === 'save'} disabled={!draft || !!busy} onClick={() => save(false)}>Save</Button>
      <Button size="sm" icon={Calculator} loading={busy === 'saveRecalc'} disabled={!draft || !!busy} onClick={() => save(true)}>
        Save and re-score vendors
      </Button>
    </div>
  )

  return createPortal(
    <Modal open={open} onClose={onClose} size="xl" title="Inherent risk rubric"
      subtitle="Points each answer adds to a vendor's risk score (capped at 100). The score decides the tier and the assessment it gets."
      footer={footer}>
      {isLoading || !draft ? <p className="text-sm text-text-muted py-8 text-center">Loading…</p> : (
        <div className="space-y-5">
          <p className={cn('text-xs', maxScore < 100 ? 'text-status-warn-fg' : 'text-text-muted')}>
            Highest possible total: {Math.round(maxScore * 10) / 10}
            {maxScore < 100 && ' — no vendor can reach 100, so the top tier may never be used.'}
            {!data?.custom && ' · You are on the platform default.'}
          </p>

          <div className="grid gap-4 md:grid-cols-3">
            {SECTIONS.map(sec => (
              <div key={sec.key} className="rounded-card border border-border p-3">
                <p className="text-xs font-medium text-text-primary">{sec.title}</p>
                {sec.hint && <p className="text-[11px] text-text-muted mb-1">{sec.hint}</p>}
                <div className="space-y-1.5 mt-2">
                  {Object.entries(draft[sec.key] || {}).map(([k, v]) => (
                    <label key={k} className="flex items-center gap-2 text-xs text-text-secondary">
                      <span className="flex-1">{pretty(k)}</span>
                      <input type="number" step="0.5" min="0" max="100" className={numCls}
                        value={v} onChange={(e) => setPoint(sec.key, k, e.target.value)} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-card border border-border p-3">
            <p className="text-xs font-medium text-text-primary">Industry adjustment</p>
            <p className="text-[11px] text-text-muted mb-2">Added to or taken from the score. Leave blank for none.</p>
            <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 md:grid-cols-3">
              {INDUSTRIES.map(ind => (
                <label key={ind} className="flex items-center gap-2 text-xs text-text-secondary">
                  <span className="flex-1">{ind}</span>
                  <input type="number" step="0.5" min="-50" max="50" className={numCls}
                    value={draft.industry?.[ind] ?? ''} onChange={(e) => setPoint('industry', ind, e.target.value)} />
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-card border border-border p-3">
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <p className="text-xs font-medium text-text-primary">Your own factors</p>
                <p className="text-[11px] text-text-muted">Yes/no questions answered on each vendor's Risk tab — e.g. "Processes payment card data", "Has production access".</p>
              </div>
              <Button size="sm" variant="secondary" icon={Plus} onClick={addFactor} disabled={(draft.factors || []).length >= 20}>Add factor</Button>
            </div>
            <div className="space-y-1.5 mt-2">
              {(draft.factors || []).length === 0 && <p className="text-xs text-text-muted">None yet.</p>}
              {(draft.factors || []).map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input className={textCls} placeholder="Question, e.g. Processes payment card data" value={f.label}
                    onChange={(e) => setFactor(i, { label: e.target.value })} />
                  <input type="number" step="0.5" min="-50" max="50" className={numCls} value={f.points}
                    onChange={(e) => setFactor(i, { points: e.target.value })} />
                  <button type="button" onClick={() => removeFactor(i)} className="text-text-muted hover:text-status-fail-fg p-1"
                    aria-label="Remove factor"><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>,
    document.body,
  )
}

export default VendorRiskRubricModal
