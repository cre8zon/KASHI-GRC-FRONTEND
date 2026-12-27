/**
 * SOC 2 reports and ISO 27001 certificates on a vendor, with what the
 * vendor's tier requires.
 *
 * Used on the vendor's page (organisation side) and in the vendor's own
 * portal — the vendor usually holds the file. When the tier requires a
 * standard and no current certificate is on file, the organisation's CISO
 * cannot approve the assessment's final rating; this panel is where that gets
 * fixed.
 *
 * The add form is inline rather than a modal: these pages sit under animated
 * ancestors where a fixed-position modal lands in the wrong place.
 */
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ShieldCheck, Plus, Trash2, FileText, AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'
import { useDocumentUpload, useDocumentDownload } from '../../hooks/useDocuments'
import { formatCalendarDate } from '../../lib/timeZone'

const TYPES = [
  { value: 'SOC2_TYPE2', label: 'SOC 2 Type 2' },
  { value: 'SOC2_TYPE1', label: 'SOC 2 Type 1' },
  { value: 'ISO27001',   label: 'ISO 27001' },
]
const TYPE_LABEL = Object.fromEntries(TYPES.map(t => [t.value, t.label]))
const STATE = {
  VALID:    { label: 'Valid',         cls: 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg' },
  EXPIRING: { label: 'Expiring soon', cls: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg' },
  EXPIRED:  { label: 'Expired',       cls: 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg' },
}
const errText = (e, fallback) => e?.response?.data?.error?.message || e?.message || fallback
const fieldCls = 'h-8 w-full px-2.5 rounded-ctl border border-border glass-field text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500'

export const certificateKeys = {
  list:   (vendorId) => ['vendor-certificates', String(vendorId)],
  status: (vendorId) => ['vendor-certificate-status', String(vendorId)],
}

export function useCertificateStatus(vendorId) {
  return useQuery({
    queryKey: certificateKeys.status(vendorId),
    queryFn: () => vendorsApi.certificates.status(vendorId),
    enabled: !!vendorId,
    staleTime: 30_000,
  })
}

export function VendorCertificatesPanel({ vendorId, canManage }) {
  const qc = useQueryClient()
  const { data: certs = [], isLoading } = useQuery({
    queryKey: certificateKeys.list(vendorId),
    queryFn: () => vendorsApi.certificates.list(vendorId),
    enabled: !!vendorId,
  })
  const { data: status } = useCertificateStatus(vendorId)
  const { openDocument } = useDocumentDownload()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(null)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: certificateKeys.list(vendorId) })
    qc.invalidateQueries({ queryKey: certificateKeys.status(vendorId) })
  }

  const remove = async (c) => {
    if (!window.confirm(`Remove the ${TYPE_LABEL[c.certificateType] || 'certificate'} expiring ${formatCalendarDate(c.expiresOn)}?`)) return
    setRemoving(c.certificateId)
    try { await vendorsApi.certificates.remove(vendorId, c.certificateId); refresh(); toast.success('Certificate removed') }
    catch (e) { toast.error(errText(e, 'Could not remove it')) }
    finally { setRemoving(null) }
  }

  const reqs = status?.requirements || []

  return (
    <div className="space-y-4">
      {/* What the tier requires */}
      <div className="p-4 rounded-card border border-border glass-card">
        <div className="flex items-center gap-2 mb-2">
          <ShieldCheck size={15} className="text-brand-ink" />
          <p className="text-sm font-medium text-text-primary">What this vendor's tier requires</p>
          {status?.tierName && <span className="text-xs text-text-muted">· {status.tierName}</span>}
        </div>
        {reqs.length === 0 ? (
          <p className="text-xs text-text-muted">
            {status?.tierName ? 'This tier requires no SOC 2 report or ISO 27001 certificate.' : 'No tier yet — the tier follows the risk score.'}
            {' '}Certificates added here are still kept on the vendor's record.
          </p>
        ) : (
          <div className="space-y-1.5">
            {reqs.map(r => <RequirementLine key={r.standard} r={r} />)}
            {!status?.allMet && (
              <p className="text-[11px] text-text-muted pt-1">
                The assessment's final risk rating can't be approved until every requirement above is met.
              </p>
            )}
          </div>
        )}
      </div>

      {/* On file */}
      <div className="p-4 rounded-card border border-border glass-card">
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="text-sm font-medium text-text-primary">Certificates and reports on file</p>
          {canManage && !adding && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Add</Button>}
        </div>
        {adding && <AddCertificateForm vendorId={vendorId} onDone={() => { setAdding(false); refresh() }} onCancel={() => setAdding(false)} />}
        {isLoading ? <p className="text-xs text-text-muted">Loading…</p>
          : certs.length === 0 ? <p className="text-xs text-text-muted">None yet.</p>
          : (
            <div className="divide-y divide-border">
              {certs.map(c => {
                const st = STATE[c.state] || STATE.VALID
                return (
                  <div key={c.certificateId} className="flex items-center gap-3 py-2 text-xs">
                    <span className="font-medium text-text-primary w-28 shrink-0">{TYPE_LABEL[c.certificateType] || c.certificateType}</span>
                    <span className="text-text-muted flex-1 min-w-0 truncate">
                      {[c.issuedBy, c.issuedOn && `issued ${formatCalendarDate(c.issuedOn)}`, `valid to ${formatCalendarDate(c.expiresOn)}`].filter(Boolean).join(' · ')}
                    </span>
                    <span className={cn('px-1.5 py-0.5 rounded-badge border text-[10px] font-medium shrink-0', st.cls)}>{st.label}</span>
                    {c.documentId && (
                      <button type="button" onClick={() => openDocument(c.documentId, c.fileName)}
                        className="inline-flex items-center gap-1 text-brand-ink hover:underline shrink-0 max-w-[160px] truncate" title={c.fileName}>
                        <FileText size={11} />{c.fileName || 'File'}
                      </button>
                    )}
                    {canManage && (
                      <button type="button" onClick={() => remove(c)} disabled={removing === c.certificateId}
                        className="text-text-muted hover:text-status-fail-fg shrink-0" title="Remove">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
      </div>
    </div>
  )
}

function RequirementLine({ r }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {r.met ? <CheckCircle2 size={13} className="text-status-pass-fg shrink-0" /> : <AlertTriangle size={13} className="text-status-fail-fg shrink-0" />}
      <span className="text-text-primary">{r.label}</span>
      <span className={r.met ? 'text-text-muted' : 'text-status-fail-fg'}>
        {r.met ? `on file, valid to ${formatCalendarDate(r.expiresOn)}`
          : r.problem === 'EXPIRED' ? `expired ${formatCalendarDate(r.expiresOn)}` : 'missing'}
      </span>
    </div>
  )
}

function AddCertificateForm({ vendorId, onDone, onCancel }) {
  const fileRef = useRef(null)
  const { upload, progress, isUploading } = useDocumentUpload()
  const [f, setF] = useState({ certificateType: 'SOC2_TYPE2', issuedBy: '', issuedOn: '', expiresOn: '', notes: '' })
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))

  const save = async () => {
    if (!file) { toast.error('Attach the certificate or report'); return }
    if (!f.expiresOn) { toast.error('Add the date it stops being valid'); return }
    setSaving(true)
    try {
      const { documentId } = await upload(file, {
        documentType: 'EVIDENCE', entityType: 'VENDOR', entityId: vendorId, linkType: 'ATTACHMENT',
        title: `${TYPE_LABEL[f.certificateType]} — ${file.name}`, asDocument: true, silent: true,
      })
      await vendorsApi.certificates.add(vendorId, {
        certificateType: f.certificateType,
        issuedBy: f.issuedBy || null,
        issuedOn: f.issuedOn || null,
        expiresOn: f.expiresOn,
        documentId,
        notes: f.notes || null,
      })
      toast.success('Certificate added')
      onDone?.()
    } catch (e) {
      toast.error(errText(e, 'Could not add the certificate'))
    } finally { setSaving(false) }
  }

  return (
    <div className="mb-3 p-3 rounded-card border border-brand-500/30 bg-brand-500/5 space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="text-[11px] text-text-muted space-y-1">
          <span>Type</span>
          <select className={fieldCls} value={f.certificateType} onChange={set('certificateType')}>
            {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-text-muted space-y-1">
          <span>Issued by (audit firm or certification body)</span>
          <input className={fieldCls} value={f.issuedBy} onChange={set('issuedBy')} placeholder="Optional" />
        </label>
        <label className="text-[11px] text-text-muted space-y-1">
          <span>Issued on / period end</span>
          <input type="date" className={fieldCls} value={f.issuedOn} onChange={set('issuedOn')} />
        </label>
        <label className="text-[11px] text-text-muted space-y-1">
          <span>Valid until *</span>
          <input type="date" className={fieldCls} value={f.expiresOn} onChange={set('expiresOn')} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" icon={FileText} onClick={() => fileRef.current?.click()}>
          {file ? file.name : 'Attach file *'}
        </Button>
        {file && <button type="button" onClick={() => setFile(null)} className="text-text-muted hover:text-text-primary"><X size={12} /></button>}
        <input ref={fileRef} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.docx"
          onChange={e => setFile(e.target.files?.[0] || null)} />
        {isUploading && <span className="text-[11px] text-text-muted">Uploading {progress}%</span>}
      </div>
      <p className="text-[11px] text-text-muted">
        For a SOC 2 report, use the end of the period it covers plus twelve months unless your policy says otherwise.
      </p>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button size="sm" loading={saving} onClick={save}>Save certificate</Button>
      </div>
    </div>
  )
}

/**
 * Compact checklist for the CISO's final approval. The host reads the same
 * status (useCertificateStatus) to hold its approve button; the server
 * refuses the approval anyway.
 */
export function CertificateRequirementCheck({ vendorId, onVendorPage }) {
  const { data: status, isLoading } = useCertificateStatus(vendorId)
  if (isLoading || !status || !(status.requirements || []).length) return null
  return (
    <div className={cn('p-3 rounded-card border text-xs space-y-1.5',
      status.allMet ? 'border-status-pass-bd bg-status-pass-bg' : 'border-status-fail-bd bg-status-fail-bg')}>
      <p className={cn('font-medium', status.allMet ? 'text-status-pass-fg' : 'text-status-fail-fg')}>
        {status.allMet ? 'Certificates required by the vendor\'s tier are on file'
          : 'Approval is blocked: the vendor\'s tier requires a current certificate'}
      </p>
      {status.requirements.map(r => <RequirementLine key={r.standard} r={r} />)}
      {!status.allMet && onVendorPage && (
        <button type="button" onClick={onVendorPage} className="text-brand-ink hover:underline">
          Add it on the vendor's Certificates tab →
        </button>
      )}
    </div>
  )
}

/**
 * The vendor portal's view: the vendor's own certificates, collapsed to one
 * line until opened. Vendor users may add and remove their own.
 */
export function VendorOwnCertificates({ vendorId, className }) {
  const [open, setOpen] = useState(false)
  const { data: status } = useCertificateStatus(vendorId)
  if (!vendorId) return null
  const missing = (status?.requirements || []).filter(r => !r.met)
  return (
    <div className={cn('rounded-card border border-border glass-card', className ?? 'mx-6 mt-4')}>
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <ShieldCheck size={15} className="text-brand-ink shrink-0" />
        <span className="text-sm font-medium text-text-primary">Your SOC 2 and ISO 27001 certificates</span>
        <span className={cn('text-xs flex-1', missing.length ? 'text-status-fail-fg' : 'text-text-muted')}>
          {missing.length ? `${missing.map(m => m.label).join(' and ')} needed` : 'Keep them current here'}
        </span>
        <span className="text-xs text-brand-ink">{open ? 'Hide' : 'Open'}</span>
      </button>
      {open && <div className="px-4 pb-4"><VendorCertificatesPanel vendorId={vendorId} canManage /></div>}
    </div>
  )
}

export default VendorCertificatesPanel
