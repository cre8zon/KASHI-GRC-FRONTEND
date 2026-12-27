/**
 * A vendor's inherent risk under the organisation's rubric: the score, the
 * tier it falls in, what each part of the profile contributes, and the
 * organisation's own yes/no factors — answered here.
 *
 * The profile answers themselves (data access, classification, criticality,
 * industry) are edited on the Overview tab; this tab explains the number.
 */
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Gauge, Save } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const pretty = (s) => (s ? String(s).toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()) : 'Not set')
const pts = (n) => `${n > 0 ? '+' : ''}${Math.round((Number(n) || 0) * 10) / 10}`

export function VendorRiskTab({ vendorId, canEdit }) {
  const qc = useQueryClient()
  const { data: p, isLoading } = useQuery({
    queryKey: ['vendor-risk-profile', String(vendorId)],
    queryFn: () => vendorsApi.riskProfile(vendorId),
    enabled: !!vendorId,
  })
  const [answers, setAnswers] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    const f = p?.breakdown?.factors || []
    setAnswers(Object.fromEntries(f.map(x => [x.key, !!x.checked])))
  }, [p])

  if (isLoading || !p) return <div className="p-6 text-sm text-text-muted">Loading…</div>
  const b = p.breakdown || {}
  const factors = b.factors || []
  const dirty = factors.some(f => !!f.checked !== !!answers[f.key])
  const stale = p.riskScore != null && p.calculatedScore != null && Number(p.riskScore) !== Number(p.calculatedScore)

  const save = async () => {
    setSaving(true)
    try {
      await vendorsApi.saveRiskFactors(vendorId, answers)
      toast.success('Risk factors saved — score updated')
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['vendor-risk-profile', String(vendorId)] }),
        qc.invalidateQueries({ queryKey: ['module-detail'] }),
        qc.invalidateQueries({ queryKey: ['module-list'] }),
        qc.invalidateQueries({ queryKey: ['vendor-overview'] }),
      ])
    } catch (e) {
      toast.error(errText(e, 'Could not save the risk factors'))
    } finally { setSaving(false) }
  }

  const rows = [
    { label: 'Data access', value: p.dataAccessLevel, points: b.dataAccessLevelScore },
    { label: 'Risk classification', value: p.riskClassification, points: b.riskClassificationScore },
    { label: 'Criticality', value: p.criticality, points: b.criticalityScore },
    { label: 'Industry', value: p.industry, points: b.industryModifier },
  ]

  return (
    <div className="p-4 space-y-4">
      <div className="rounded-card border border-border glass-card p-4 flex items-center gap-4">
        <Gauge size={22} className="text-brand-ink shrink-0" />
        <div className="flex-1">
          <p className="text-2xl font-bold tabular-nums text-text-primary leading-none">
            {p.riskScore != null ? Math.round(Number(p.riskScore) * 10) / 10 : '—'}<span className="text-sm font-normal text-text-muted"> / 100</span>
          </p>
          <p className="text-xs text-text-muted mt-1">
            Inherent risk{p.tierName ? <> · tier <strong className="text-text-secondary">{p.tierName}</strong></> : ''}
            {b.customRubric ? ' · your organisation\'s rubric' : ' · default rubric'}
          </p>
        </div>
        {stale && (
          <p className="text-xs text-status-warn-fg max-w-[16rem]">
            Under the current rubric this vendor scores {Math.round(Number(p.calculatedScore) * 10) / 10}. Re-score from the rubric on the vendor list to update it.
          </p>
        )}
      </div>

      <div className="rounded-card border border-border">
        {rows.map(r => (
          <div key={r.label} className="flex items-center gap-3 px-4 py-2 text-xs border-b border-border last:border-b-0">
            <span className="w-40 text-text-muted">{r.label}</span>
            <span className="flex-1 text-text-primary">{pretty(r.value)}</span>
            <span className={cn('tabular-nums font-medium', Number(r.points) < 0 ? 'text-status-pass-fg' : 'text-text-secondary')}>{pts(r.points)}</span>
          </div>
        ))}
      </div>

      <div className="rounded-card border border-border glass-card p-4 space-y-2">
        <p className="text-sm font-medium text-text-primary">Your organisation's factors</p>
        {factors.length === 0 ? (
          <p className="text-xs text-text-muted">None set up. Add yes/no factors from "Risk rubric" on the vendor list.</p>
        ) : (
          <>
            {factors.map(f => (
              <label key={f.key} className={cn('flex items-center gap-3 text-xs', canEdit ? 'cursor-pointer' : 'cursor-default')}>
                <input type="checkbox" disabled={!canEdit} checked={!!answers[f.key]}
                  onChange={(e) => setAnswers(a => ({ ...a, [f.key]: e.target.checked }))} />
                <span className="flex-1 text-text-primary">{f.label}</span>
                <span className="tabular-nums text-text-muted">{pts(f.points)}</span>
              </label>
            ))}
            {canEdit && (
              <div className="flex justify-end pt-1">
                <Button size="sm" icon={Save} loading={saving} disabled={!dirty} onClick={save}>Save and re-score</Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default VendorRiskTab
