/**
 * The organisation's vendor tiers: how often each is re-assessed, which
 * certificates it requires before the final risk rating, and — new — which
 * workflow its vendors go through by default (onboarding, "Start
 * assessments", and the pre-selection in Start workflow).
 *
 * Which tier a vendor is in still follows its risk score through the risk
 * mappings; this only says what each tier means.
 *
 * Opened from the vendor list toolbar (__toolbarComponent). vendor.lifecycle.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Save } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import api from '../../config/axios.config'
import { vendorsApi } from '../../api/vendors.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || fallback
const fieldCls = 'h-8 w-full px-2 rounded-ctl border border-border glass-field text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500'
const rowsOf = (r) => Array.isArray(r?.items) ? r.items : Array.isArray(r?.data?.items) ? r.data.items
  : Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : []

export function VendorTiersModal({ open, onClose }) {
  const qc = useQueryClient()
  const { data: tiersRaw, isLoading } = useQuery({
    queryKey: ['vendor-tiers'],
    queryFn: () => vendorsApi.tiers.list({ skip: 0, take: 100 }),
    enabled: open,
  })
  const { data: wfRaw } = useQuery({
    queryKey: ['vendor-workflows-for-restart'],
    queryFn: () => api.get('/v1/workflows', { params: { entityType: 'VENDOR', skip: 0, take: 100 } }),
    enabled: open,
    staleTime: 5 * 60_000,
  })
  const workflows = rowsOf(wfRaw).filter(w => (w.isActive ?? w.active) !== false)
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(null)
  useEffect(() => { setRows(rowsOf(tiersRaw).map(t => ({ ...t }))) }, [tiersRaw])

  const set = (i, patch) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch, dirty: true } : r))
  const add = () => setRows(rs => [...rs, { tierName: '', assessmentFrequencyMonths: 12, requiresSoc2: false,
    requiresIso27001: false, workflowId: null, dirty: true, isNew: true }])

  const save = async (i) => {
    const r = rows[i]
    if (!r.tierName?.trim()) { toast.error('Give the tier a name'); return }
    const body = {
      tierName: r.tierName.trim(),
      assessmentFrequencyMonths: r.assessmentFrequencyMonths === '' ? null : Number(r.assessmentFrequencyMonths),
      requiresSoc2: !!r.requiresSoc2, requiresIso27001: !!r.requiresIso27001,
      description: r.description || null,
      workflowId: r.workflowId ? Number(r.workflowId) : 0,
    }
    setBusy(i)
    try {
      if (r.isNew) await vendorsApi.tiers.create(body)
      else await vendorsApi.tiers.update(r.tierId, body)
      toast.success(`${body.tierName} saved`)
      await qc.invalidateQueries({ queryKey: ['vendor-tiers'] })
      qc.invalidateQueries({ queryKey: ['vendor-suggested-workflow'] })
    } catch (e) {
      toast.error(errText(e, 'Could not save the tier'))
    } finally { setBusy(null) }
  }

  return createPortal(
    <Modal open={open} onClose={onClose} size="xl" title="Tiers & workflows"
      subtitle="What each tier means. A vendor's tier comes from its risk score; its tier sets how often it is re-assessed, the certificates it must hold and the workflow it goes through.">
      {isLoading ? <p className="text-sm text-text-muted py-8 text-center">Loading…</p> : (
        <div className="space-y-3">
          <div className="grid grid-cols-[minmax(0,1.3fr)_90px_70px_70px_minmax(0,1.6fr)_80px] gap-2 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-text-muted">
            <span>Tier</span><span>Every (months)</span><span>SOC 2</span><span>ISO 27001</span><span>Workflow</span><span />
          </div>
          {rows.length === 0 && <p className="text-xs text-text-muted px-1">No tiers yet.</p>}
          {rows.map((r, i) => (
            <div key={r.tierId ?? `new-${i}`} className="grid grid-cols-[minmax(0,1.3fr)_90px_70px_70px_minmax(0,1.6fr)_80px] gap-2 items-center">
              <input className={fieldCls} value={r.tierName || ''} placeholder="e.g. Low"
                onChange={(e) => set(i, { tierName: e.target.value })} />
              <input className={fieldCls} type="number" min="0" max="60" value={r.assessmentFrequencyMonths ?? ''}
                onChange={(e) => set(i, { assessmentFrequencyMonths: e.target.value })} />
              <input type="checkbox" className="justify-self-center" checked={!!r.requiresSoc2}
                onChange={(e) => set(i, { requiresSoc2: e.target.checked })} aria-label="Requires SOC 2" />
              <input type="checkbox" className="justify-self-center" checked={!!r.requiresIso27001}
                onChange={(e) => set(i, { requiresIso27001: e.target.checked })} aria-label="Requires ISO 27001" />
              <select className={fieldCls} value={r.workflowId ?? ''}
                onChange={(e) => set(i, { workflowId: e.target.value || null })}>
                <option value="">Organisation default</option>
                {workflows.map(w => <option key={w.id} value={w.id}>{w.name}{w.version ? ` (v${w.version})` : ''}</option>)}
              </select>
              <Button size="sm" variant={r.dirty ? 'primary' : 'secondary'} icon={Save} loading={busy === i}
                disabled={!r.dirty || busy != null} onClick={() => save(i)}>Save</Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" icon={Plus} onClick={add}>Add tier</Button>
          <p className="text-[11px] text-text-muted">
            "Organisation default" keeps today's behaviour. A tier's workflow is used when nobody picks one; Start workflow on a vendor pre-selects it.
          </p>
        </div>
      )}
    </Modal>,
    document.body,
  )
}

export default VendorTiersModal
