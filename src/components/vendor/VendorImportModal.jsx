/**
 * Bulk vendor import — register many vendors from a spreadsheet.
 *
 * Three steps in one window:
 *   1. pick a CSV / Excel file (template downloadable)
 *   2. preview — every row's outcome, before anything is written
 *   3. import — vendors registered and risk-scored; nothing is sent to them.
 *      Optionally start assessments for the vendors just imported.
 *
 * Rendered through a portal: the vendor pages sit under animated ancestors,
 * and a fixed-position modal inside a transformed ancestor is positioned
 * against that ancestor instead of the viewport.
 */
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Download, FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, XCircle, PlayCircle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { vendorsApi } from '../../api/vendors.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.message || fallback

const STATUS = {
  OK:      { label: 'Ready',   cls: 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg', Icon: CheckCircle2 },
  WARNING: { label: 'Check',   cls: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg', Icon: AlertTriangle },
  ERROR:   { label: 'Skipped', cls: 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg', Icon: XCircle },
}

export function VendorImportModal({ open, onClose }) {
  const qc = useQueryClient()
  const inputRef = useRef(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  const [started, setStarted] = useState(null)
  const [busy, setBusy] = useState(null)       // 'preview' | 'import' | 'start' | 'template'
  const [filter, setFilter] = useState('ALL')

  const reset = () => { setFile(null); setPreview(null); setResult(null); setStarted(null); setFilter('ALL') }
  const close = () => { reset(); onClose?.() }

  const downloadTemplate = async () => {
    setBusy('template')
    try {
      const blob = await vendorsApi.importTemplate()
      const url = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob], { type: 'text/csv' }))
      const a = document.createElement('a')
      a.href = url
      a.download = 'kashiguard-vendor-import.csv'
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      toast.error(errText(e, 'Could not download the template'))
    } finally { setBusy(null) }
  }

  const choose = async (f) => {
    if (!f) return
    setFile(f); setPreview(null); setResult(null); setStarted(null)
    setBusy('preview')
    try {
      setPreview(await vendorsApi.importPreview(f))
    } catch (e) {
      toast.error(errText(e, 'Could not read the file'))
      setFile(null)
    } finally {
      setBusy(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const doImport = async () => {
    setBusy('import')
    try {
      const r = await vendorsApi.importVendors(file)
      setResult(r)
      qc.invalidateQueries({ queryKey: ['vendors'] })
      qc.invalidateQueries({ queryKey: ['module-list'] })
      qc.invalidateQueries({ queryKey: ['vendor-overview'] })
      qc.invalidateQueries({ queryKey: ['vendor-reassessments'] })
      toast.success(`${r.created} vendor${r.created === 1 ? '' : 's'} registered`)
    } catch (e) {
      toast.error(errText(e, 'Import failed'))
    } finally { setBusy(null) }
  }

  const startAll = async () => {
    setBusy('start')
    try {
      const r = await vendorsApi.startAssessments(result.vendorIds)
      setStarted(r)
      qc.invalidateQueries({ queryKey: ['vendor-reassessments'] })
      toast.success(`Starting ${r.accepted?.length || 0} assessment(s) — you'll be notified as each starts`)
    } catch (e) {
      toast.error(errText(e, 'Could not start the assessments'))
    } finally { setBusy(null) }
  }

  if (!open) return null

  const rows = preview?.rows || []
  const shown = filter === 'ALL' ? rows : rows.filter(r => r.status === filter)
  const ready = preview?.ready ?? 0

  const footer = result ? (
    <div className="flex items-center justify-end gap-2">
      {!started && (result.vendorIds?.length || 0) > 0 && (
        <Button variant="secondary" size="sm" icon={PlayCircle} loading={busy === 'start'} onClick={startAll}>
          Start assessments for these {result.vendorIds.length}
        </Button>
      )}
      <Button size="sm" onClick={close}>Done</Button>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-2">
      <p className="text-[11px] text-text-muted">Vendors are registered only — no assessment starts and no email is sent.</p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={close}>Cancel</Button>
        <Button size="sm" icon={Upload} disabled={!preview || ready === 0} loading={busy === 'import'} onClick={doImport}>
          Import {ready} vendor{ready === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  )

  return createPortal(
    <Modal open={open} onClose={close} size="xl" title="Import vendors"
      subtitle="Register vendors from a CSV or Excel file. Check the preview, then import." footer={footer}>
      {!result && (
        <div className="space-y-4">
          {/* Step 1 — file */}
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-card border border-border glass-card">
            <FileSpreadsheet size={18} className="text-brand-ink shrink-0" />
            <div className="flex-1 min-w-[200px]">
              <p className="text-sm text-text-primary font-medium">{file ? file.name : 'Choose a spreadsheet'}</p>
              <p className="text-[11px] text-text-muted">
                .csv or .xlsx, first row as headings, up to 1,000 vendors. Vendor name is required;
                data access level, risk classification and criticality give the risk score.
              </p>
            </div>
            <Button variant="ghost" size="sm" icon={Download} loading={busy === 'template'} onClick={downloadTemplate}>Template</Button>
            <Button variant="secondary" size="sm" icon={Upload} loading={busy === 'preview'} onClick={() => inputRef.current?.click()}>
              {file ? 'Choose another' : 'Choose file'}
            </Button>
            <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls,text/csv" className="hidden"
              onChange={e => choose(e.target.files?.[0])} />
          </div>

          {/* Step 2 — preview */}
          {preview && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {[
                  ['ALL', `${preview.totalRows} rows`],
                  ['OK', `${preview.ready - preview.withWarnings} ready`],
                  ['WARNING', `${preview.withWarnings} to check`],
                  ['ERROR', `${preview.withErrors} skipped`],
                ].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setFilter(k)}
                    className={cn('px-2.5 py-1 rounded-badge border transition-colors',
                      filter === k ? 'border-brand-500/40 bg-brand-500/10 text-brand-ink font-medium' : 'border-border text-text-muted hover:text-text-secondary')}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="rounded-card border border-border overflow-hidden">
                <div className="max-h-[46vh] overflow-y-auto divide-y divide-border">
                  {shown.map(r => {
                    const st = STATUS[r.status] || STATUS.OK
                    return (
                      <div key={r.row} className="px-3 py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-text-muted w-8 shrink-0">{r.row}</span>
                          <span className="font-medium text-text-primary flex-1 min-w-0 truncate">{r.name || <em className="text-text-muted">No name</em>}</span>
                          <span className="text-text-muted shrink-0">Score {r.riskScore ?? '—'}</span>
                          {r.tierName && <span className="text-text-muted shrink-0 hidden sm:inline">· {r.tierName}</span>}
                          <span className="text-text-muted shrink-0 hidden md:inline max-w-[180px] truncate">· {r.contactEmail || 'no contact'}</span>
                          <span className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded-badge border text-[10px] font-medium shrink-0', st.cls)}>
                            <st.Icon size={10} />{st.label}
                          </span>
                        </div>
                        {[...(r.errors || []), ...(r.warnings || [])].map((m, i) => (
                          <p key={i} className={cn('ml-10 mt-0.5', i < (r.errors || []).length ? 'text-status-fail-fg' : 'text-text-muted')}>{m}</p>
                        ))}
                      </div>
                    )
                  })}
                  {shown.length === 0 && <p className="px-3 py-6 text-center text-xs text-text-muted">No rows in this view.</p>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 3 — result */}
      {result && (
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-3 gap-2">
            <Stat value={result.created} label="vendors registered" tone="pass" />
            <Stat value={result.contactsCreated} label="contacts added (not yet invited)" />
            <Stat value={(result.rejected || 0) + (result.failed?.length || 0)} label="rows skipped" tone={(result.rejected || result.failed?.length) ? 'warn' : undefined} />
          </div>
          {(result.failed || []).length > 0 && (
            <div className="p-3 rounded-card border border-status-fail-bd bg-status-fail-bg text-xs space-y-1">
              {result.failed.map(f => <p key={f.row} className="text-status-fail-fg">Row {f.row} ({f.name}): {f.error}</p>)}
            </div>
          )}
          {!started && (
            <p className="text-xs text-text-muted">
              Nothing has been sent to these vendors. Start their assessments now, or later from the vendor list
              (Not yet assessed) or each vendor's page. Contacts are invited when their vendor's assessment starts.
            </p>
          )}
          {started && <StartResult result={started} />}
        </div>
      )}
    </Modal>,
    document.body,
  )
}

function Stat({ value, label, tone }) {
  return (
    <div className={cn('p-3 rounded-card border',
      tone === 'pass' ? 'border-status-pass-bd bg-status-pass-bg' : tone === 'warn' ? 'border-status-warn-bd bg-status-warn-bg' : 'border-border glass-card')}>
      <p className="text-xl font-semibold text-text-primary">{value ?? 0}</p>
      <p className="text-[11px] text-text-muted">{label}</p>
    </div>
  )
}

/** What happened when assessments were started: accepted vendors and why others were skipped. */
export function StartResult({ result }) {
  const accepted = result?.accepted || []
  const skipped = result?.skipped || []
  return (
    <div className="space-y-2 text-xs">
      {accepted.length > 0 && (
        <div className="p-3 rounded-card border border-status-pass-bd bg-status-pass-bg">
          <p className="font-medium text-status-pass-fg mb-1">Starting {accepted.length} assessment{accepted.length === 1 ? '' : 's'} in the background</p>
          <p className="text-text-secondary">You'll get a notification as each one starts. {accepted.some(a => a.invites) && 'Contacts who were never invited get their invitation now.'}</p>
        </div>
      )}
      {skipped.length > 0 && (
        <div className="p-3 rounded-card border border-status-warn-bd bg-status-warn-bg space-y-0.5">
          <p className="font-medium text-status-warn-fg mb-1">Not started ({skipped.length})</p>
          {skipped.map(s => <p key={s.vendorId} className="text-text-secondary"><span className="font-medium">{s.name || `Vendor ${s.vendorId}`}</span> — {s.reason}</p>)}
        </div>
      )}
    </div>
  )
}

export default VendorImportModal
