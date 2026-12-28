import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Library, Fingerprint, CalendarCheck, CheckCheck, ExternalLink, Pencil, Zap, Lightbulb, X, Save, ClipboardList, Trash2, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../../config/axios.config'
import { cn } from '../../lib/cn'
import { formatCalendarDate } from '../../lib/timeZone'
import EvidenceUploader from '../ui/EvidenceUploader'

/**
 * Evidence library (Round 3):
 *
 *   EvidenceRequestVersionsTab   the Versions tab of a library document — upload a
 *                                new version; each file shows when it was true,
 *                                its fingerprint and how many audits use it
 *   LibraryRequestsPanel         on a control's Evidence tab — the library
 *                                documents the control asks for and the version
 *                                that counts for it here
 */

const errMsg = e => e?.response?.data?.message || e?.message || 'Something went wrong'

const STATUS = {
  NEEDS_DOCUMENT: { label: 'Needs document', cls: 'bg-status-fail-bg text-status-fail-fg' },
  DUE_SOON:       { label: 'Due soon',       cls: 'bg-status-warn-bg text-status-warn-fg' },
  OK:             { label: 'Current',        cls: 'bg-status-pass-bg text-status-pass-fg' },
  EXPIRED:        { label: 'Expired',        cls: 'bg-status-fail-bg text-status-fail-fg' },
  NOT_APPLICABLE: { label: 'Not applicable', cls: 'bg-surface-overlay text-text-muted' },
}

const LINK = {
  PENDING_REVIEW:      { label: 'Awaiting review', cls: 'bg-status-warn-bg text-status-warn-fg' },
  ACCEPTED:            { label: 'Accepted',        cls: 'bg-status-pass-bg text-status-pass-fg' },
  AUTOMATION_VERIFIED: { label: 'Verified',        cls: 'bg-status-pass-bg text-status-pass-fg' },
  REJECTED:            { label: 'Rejected',        cls: 'bg-status-fail-bg text-status-fail-fg' },
  EXPIRED:             { label: 'Expired',         cls: 'bg-surface-overlay text-text-muted' },
}

function Pill({ map, value }) {
  const p = map[value]
  if (!p) return null
  return <span className={cn('inline-flex items-center text-[9px] px-1.5 py-0.5 rounded-full font-medium', p.cls)}>{p.label}</span>
}

// ── Versions tab ──────────────────────────────────────────────────────────────

function EffectiveDate({ requestId, version, canEdit }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(version.effectiveDate ? String(version.effectiveDate).slice(0, 10) : '')
  const save = useMutation({
    mutationFn: () => api.patch(`/v1/evidence-requests/${requestId}/versions/${version.id}`, { effectiveDate: value }),
    onSuccess: () => {
      toast.success('Effective date saved')
      setEditing(false)
      qc.invalidateQueries({ queryKey: ['evidence-request-versions', String(requestId)] })
      qc.invalidateQueries({ queryKey: ['module-detail'] })
    },
    onError: e => toast.error(errMsg(e)),
  })
  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <input type="date" value={value} onChange={e => setValue(e.target.value)} data-testid={`version-date-${version.id}`}
          className="h-6 rounded-ctl border border-border bg-surface px-1.5 text-[10px] text-text-primary" />
        <button type="button" disabled={!value || save.isPending} onClick={() => save.mutate()}
          className="text-[10px] text-brand-500 hover:underline disabled:opacity-40">Save</button>
        <button type="button" onClick={() => setEditing(false)} className="text-[10px] text-text-muted hover:underline">Cancel</button>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1">
      <CalendarCheck size={10} className="text-text-muted" />
      <span>Effective {version.effectiveDate ? formatCalendarDate(version.effectiveDate) : '—'}</span>
      {canEdit && (
        <button type="button" onClick={() => setEditing(true)} title="Set the date this version was true"
          className="text-brand-500 hover:underline inline-flex items-center"><Pencil size={9} /></button>
      )}
    </span>
  )
}

export function EvidenceRequestVersionsTab({ entity }) {
  const qc = useQueryClient()
  const id = entity?.id
  const { data } = useQuery({
    queryKey: ['evidence-request-versions', String(id)],
    queryFn: () => api.get(`/v1/evidence-requests/${id}/versions`),
    enabled: !!id && !entity?.isTemplate,
  })
  if (!id) return null

  if (entity.isTemplate) {
    return (
      <div className="max-w-2xl rounded-card border border-border px-4 py-6 text-center text-xs text-text-muted">
        This is a KashiGuard template. Adopt it to get your own copy — versions are uploaded to your copy.
      </div>
    )
  }

  const versions = Array.isArray(data) ? data : []
  const byDoc = Object.fromEntries(versions.map(v => [String(v.documentId), v]))

  return (
    <div className="flex flex-col gap-3 pb-6 max-w-2xl">
      {entity.guidance && (
        <div className="rounded-card border border-border/60 bg-surface-overlay/40 px-3 py-2.5 text-xs">
          <p className="font-medium text-text-primary mb-0.5">What good evidence looks like</p>
          <p className="text-text-secondary whitespace-pre-wrap leading-relaxed">{entity.guidance}</p>
        </div>
      )}
      {entity.notApplicableReason && (
        <div className="rounded-card border border-border px-3 py-2 text-xs text-text-secondary">
          Marked not applicable: {entity.notApplicableReason}
        </div>
      )}
      <p className="text-[10px] text-text-muted leading-relaxed">
        Each upload is a new version. Set its effective date to when it was true (the day the review was signed,
        not the day it was uploaded) — that date decides when the document is next due and whether it falls inside
        an audit's period. New versions reach the controls of open audits that ask for {entity.controlCode || 'this control'},
        where the auditor reviews them.
      </p>
      {entity.integrationCheckKey && <HybridDraftsPanel entity={entity} />}
      <EvidenceUploader
        entityType="EVIDENCE_REQUEST"
        entityId={id}
        canUpload={!!entity.canUpload}
        canRemove={false}
        emptyLabel="No versions yet — upload the first one"
        onUploadSuccess={() => {
          qc.invalidateQueries({ queryKey: ['evidence-request-versions', String(id)] })
          qc.invalidateQueries({ queryKey: ['module-detail'] })
        }}
        renderRowExtra={doc => {
          const v = byDoc[String(doc.documentId)]
          if (!v) return null
          return (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[10px] text-text-secondary" data-testid={`version-${v.id}`}>
              {v.current && <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-pass-bg text-status-pass-fg">Current</span>}
              <EffectiveDate requestId={id} version={v} canEdit={!!entity.canUpload} />
              {v.sha256 && (
                <span className="inline-flex items-center gap-1 font-mono" title={`SHA-256 ${v.sha256}`}>
                  <Fingerprint size={10} className="text-text-muted" />{v.sha256.slice(0, 12)}…
                </span>
              )}
              <span>{v.linkCount ? `Used in ${v.linkCount} audit item${v.linkCount === 1 ? '' : 's'}` : 'Not used in an audit yet'}</span>
              {v.uploadedByName && <span className="text-text-muted">by {v.uploadedByName}</span>}
              <VersionApproval requestId={id} version={v} canApprove={!!entity.canApprove} />
            </div>
          )
        }}
      />
    </div>
  )
}

function VersionApproval({ requestId, version, canApprove }) {
  const qc = useQueryClient()
  const decide = useMutation({
    mutationFn: ({ kind, remarks }) => api.post(`/v1/evidence-requests/${requestId}/versions/${version.id}/${kind}`, { remarks }),
    onSuccess: (_, v) => {
      toast.success(v.kind === 'approve' ? 'Approved — the version now reaches audits' : 'Version rejected')
      qc.invalidateQueries({ queryKey: ['evidence-request-versions', String(requestId)] })
      qc.invalidateQueries({ queryKey: ['module-detail'] })
    },
    onError: e => toast.error(errMsg(e)),
  })
  if (!version.approval) return null
  if (version.approval === 'APPROVED')
    return <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-pass-bg text-status-pass-fg">Approved</span>
  if (version.approval === 'REJECTED')
    return <span title={version.approvalNote || ''} className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-fail-bg text-status-fail-fg">Rejected</span>
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-warn-bg text-status-warn-fg">Awaiting approval</span>
      {canApprove && (
        <>
          <button type="button" disabled={decide.isPending} data-testid={`version-approve-${version.id}`}
            onClick={() => decide.mutate({ kind: 'approve' })} className="text-[10px] text-status-pass-fg hover:underline">Approve</button>
          <button type="button" disabled={decide.isPending}
            onClick={() => { const why = window.prompt('Why is this version rejected?'); if (why && why.trim()) decide.mutate({ kind: 'reject', remarks: why.trim() }) }}
            className="text-[10px] text-status-fail-fg hover:underline">Reject</button>
        </>
      )}
    </span>
  )
}

// ── Control Evidence tab: requested library evidence ─────────────────────────

export function LibraryRequestsPanel({ controlInstanceId, engagementId, isAuditor }) {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['library-requests-for-control', String(controlInstanceId)],
    queryFn: () => api.get(`/v1/evidence-requests/for-control-instance/${controlInstanceId}`),
    enabled: !!controlInstanceId,
    staleTime: 30_000,
    retry: false,
  })
  const acceptAll = useMutation({
    mutationFn: () => api.post(`/v1/evidence-requests/engagements/${engagementId}/accept`),
    onSuccess: r => {
      const n = r?.accepted ?? 0
      toast.success(n ? `Accepted ${n} library version${n === 1 ? '' : 's'} in this engagement` : 'Nothing was awaiting review')
      qc.invalidateQueries()
    },
    onError: e => toast.error(errMsg(e)),
  })

  const rows = Array.isArray(data) ? data : []
  if (rows.length === 0) return null
  const pending = rows.some(r => r.linkStatus === 'PENDING_REVIEW')

  return (
    <div data-testid="library-requests" className="border border-border rounded-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-surface-overlay/30">
        <Library size={12} className="text-brand-500" />
        <p className="text-xs font-medium text-text-primary flex-1">Requested evidence (library)</p>
        {isAuditor && pending && engagementId && (
          <button type="button" data-testid="library-accept-all" disabled={acceptAll.isPending}
            onClick={() => acceptAll.mutate()}
            title="Accept every library version awaiting review in this engagement"
            className="inline-flex items-center gap-1 text-[11px] text-brand-500 hover:underline disabled:opacity-40">
            <CheckCheck size={11} /> Accept library evidence (engagement)
          </button>
        )}
      </div>
      <div className="divide-y divide-border/20">
        {rows.map(r => (
          <div key={r.requestId} className="px-3 py-2 flex flex-wrap items-start gap-2 text-xs">
            <div className="flex-1 min-w-0">
              <p className="text-text-primary truncate">
                <span className="font-mono text-[10px] text-text-muted mr-1.5">{r.requestRef}</span>{r.title}
              </p>
              <p className="text-[10px] text-text-muted mt-0.5">
                {r.controlCode}{r.ownerName ? ` · owner ${r.ownerName}` : ' · no owner'}
                {r.linkedVersionDate ? ` · version of ${formatCalendarDate(r.linkedVersionDate)}` : r.versionCount ? ' · no version reached this audit' : ' · nothing uploaded yet'}
                {r.timeRule === 'IN_AUDIT_PERIOD' ? ' · must fall in the audit period' : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Pill map={STATUS} value={r.status} />
              {r.linkStatus && <Pill map={LINK} value={r.linkStatus} />}
              <Link to={`/module/evidence_request/${r.requestId}`} title="Open the document"
                className="text-text-muted hover:text-brand-500"><ExternalLink size={11} /></Link>
            </div>
            {r.status !== 'NOT_APPLICABLE' && (
              <SaveUploadToLibrary controlInstanceId={controlInstanceId} requestId={r.requestId} />
            )}
          </div>
        ))}
      </div>
      <p className="px-3 py-1.5 text-[10px] text-text-muted border-t border-border/20">
        Library versions arrive awaiting review in each engagement. Accept or reject them in the list below, or all at once.
      </p>
    </div>
  )
}

// ── Save a one-off upload into the library ───────────────────────────────────

function SaveUploadToLibrary({ controlInstanceId, requestId }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [docId, setDocId] = useState('')
  const { data } = useQuery({
    queryKey: ['control-own-uploads', String(controlInstanceId)],
    queryFn: () => api.get('/v1/evidence/links', { params: { entityType: 'AUDIT_CONTROL_INSTANCE', entityId: controlInstanceId } }),
    enabled: open,
  })
  const uploads = (Array.isArray(data) ? data : [])
    .filter(l => !l.fromLibrary && l.collectionType !== 'AUTOMATED' && l.evidenceFileUrl && !l.autoLinked)
  const save = useMutation({
    mutationFn: () => api.post(`/v1/evidence-requests/${requestId}/versions/from-document/${docId}`),
    onSuccess: () => {
      toast.success('Saved to the library as a new version')
      setOpen(false); setDocId('')
      qc.invalidateQueries({ queryKey: ['library-requests-for-control', String(controlInstanceId)] })
    },
    onError: e => toast.error(errMsg(e)),
  })
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid={`library-save-${requestId}`}
        className="basis-full text-left text-[10px] text-brand-500 hover:underline inline-flex items-center gap-1">
        <Save size={10} /> Save an upload from this control as a version
      </button>
    )
  }
  return (
    <div className="basis-full flex items-center gap-1.5">
      {uploads.length === 0 ? (
        <span className="text-[10px] text-text-muted">No one-off uploads on this control.</span>
      ) : (
        <select value={docId} onChange={e => setDocId(e.target.value)}
          className="h-7 flex-1 rounded-ctl border border-border bg-surface px-1.5 text-[11px] text-text-primary">
          <option value="">Pick a file…</option>
          {uploads.map(l => <option key={l.id} value={l.evidenceFileUrl}>{l.evidenceFileName || l.evidenceTitle}</option>)}
        </select>
      )}
      <button type="button" disabled={!docId || save.isPending} onClick={() => save.mutate()}
        className="h-7 px-2.5 rounded-ctl bg-brand-500 text-brand-on text-[11px] font-medium disabled:opacity-40">Save</button>
      <button type="button" onClick={() => setOpen(false)} className="text-text-muted hover:text-text-primary"><X size={12} /></button>
    </div>
  )
}

// ── Hybrid collection: integration runs to sign off ───────────────────────────

function HybridDraftsPanel({ entity }) {
  const qc = useQueryClient()
  const id = entity.id
  const { data } = useQuery({
    queryKey: ['evidence-request-drafts', String(id)],
    queryFn: () => api.get(`/v1/evidence-requests/${id}/drafts`),
  })
  const act = useMutation({
    mutationFn: ({ draftId, kind, remarks }) => api.post(`/v1/evidence-requests/${id}/drafts/${draftId}/${kind}`, { remarks }),
    onSuccess: (_, v) => {
      toast.success(v.kind === 'sign-off' ? 'Signed off — it is now a version' : 'Draft discarded')
      qc.invalidateQueries({ queryKey: ['evidence-request-drafts', String(id)] })
      qc.invalidateQueries({ queryKey: ['evidence-request-versions', String(id)] })
      qc.invalidateQueries({ queryKey: ['module-detail'] })
    },
    onError: e => toast.error(errMsg(e)),
  })
  const drafts = Array.isArray(data) ? data : []
  const open = drafts.filter(d => d.status === 'DRAFT')
  const decided = drafts.filter(d => d.status !== 'DRAFT').slice(0, 5)

  return (
    <div data-testid="hybrid-drafts" className="border border-brand-500/25 rounded-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-surface-overlay/30">
        <Zap size={12} className="text-brand-500" />
        <p className="text-xs font-medium text-text-primary flex-1">
          Collected by <span className="font-mono">{entity.integrationCheckKey}</span>
        </p>
      </div>
      <div className="px-3 py-2.5 flex flex-col gap-2 text-xs">
        {open.length === 0 && <p className="text-text-muted">No run waiting. The next run of the check appears here to sign off.</p>}
        {open.map(d => (
          <div key={d.id} className="rounded-ctl border border-border/60 p-2.5 flex flex-col gap-1.5">
            <p className="text-text-primary">
              Run of {d.collectedAt ? formatCalendarDate(d.collectedAt) : '—'}
              {d.result && <span className="text-text-muted"> · {d.result}</span>}
            </p>
            {d.summary && <p className="text-[11px] text-text-secondary whitespace-pre-wrap">{d.summary}</p>}
            {entity.canUpload && (
              <div className="flex gap-1.5">
                <button type="button" data-testid={`draft-signoff-${d.id}`} disabled={act.isPending}
                  onClick={() => act.mutate({ draftId: d.id, kind: 'sign-off' })}
                  className="h-7 px-2.5 rounded-ctl bg-brand-500 text-brand-on text-[11px] font-medium disabled:opacity-40">
                  Sign off as a version
                </button>
                <button type="button" disabled={act.isPending}
                  onClick={() => {
                    const why = window.prompt('Why is this run not being used?')
                    if (why && why.trim()) act.mutate({ draftId: d.id, kind: 'discard', remarks: why.trim() })
                  }}
                  className="h-7 px-2.5 rounded-ctl border border-border text-text-secondary text-[11px]">Discard</button>
              </div>
            )}
          </div>
        ))}
        {decided.length > 0 && (
          <div className="flex flex-col gap-0.5 pt-1 border-t border-border/20">
            {decided.map(d => (
              <p key={d.id} className="text-[10px] text-text-muted">
                {d.collectedAt ? formatCalendarDate(d.collectedAt) : '—'} · {d.status.replace('_', ' ').toLowerCase()}
                {d.decidedByName ? ` by ${d.decidedByName}` : ''}{d.decisionNote ? ` — ${d.decisionNote}` : ''}
              </p>
            ))}
          </div>
        )}
        <p className="text-[10px] text-text-muted leading-relaxed">
          Signing off confirms the run is the document — for example that the list is the full population. The version is
          dated when the run collected it.
        </p>
      </div>
    </div>
  )
}

// ── Suggested documents (list toolbar) ────────────────────────────────────────

export function EvidenceSuggestionsModal({ open, onClose }) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['evidence-request-suggestions'],
    queryFn: () => api.get('/v1/evidence-requests/suggestions'),
    enabled: !!open,
  })
  const create = useMutation({
    mutationFn: code => api.post(`/v1/evidence-requests/suggestions/${encodeURIComponent(code)}/create`),
    onSuccess: () => {
      toast.success('Document created with the latest file as its first version')
      qc.invalidateQueries({ queryKey: ['evidence-request-suggestions'] })
      qc.invalidateQueries({ queryKey: ['module-list'] })
    },
    onError: e => toast.error(errMsg(e)),
  })
  if (!open) return null
  const rows = Array.isArray(data) ? data : []
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface-overlay/70 p-4" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[80vh] overflow-auto rounded-card border border-border bg-surface shadow-xl"
        onClick={e => e.stopPropagation()} data-testid="evidence-suggestions">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
          <Lightbulb size={14} className="text-brand-500" />
          <p className="text-sm font-medium text-text-primary flex-1">Suggested documents</p>
          <button type="button" onClick={onClose} className="text-text-muted hover:text-text-primary"><X size={14} /></button>
        </div>
        <p className="px-4 pt-3 text-[11px] text-text-muted leading-relaxed">
          Controls you already upload evidence for in audits, with no library document yet. Creating one makes the latest
          upload its first version, so the next audit gets it without asking.
        </p>
        <div className="px-4 py-3 flex flex-col divide-y divide-border/20">
          {isLoading && <p className="text-xs text-text-muted py-2">Looking at your evidence…</p>}
          {!isLoading && rows.length === 0 && <p className="text-xs text-text-muted py-2">Nothing to suggest — every control you upload evidence for already has a document.</p>}
          {rows.map(s => (
            <div key={s.controlCode} className="py-2 flex items-center gap-3 text-xs">
              <div className="flex-1 min-w-0">
                <p className="text-text-primary truncate"><span className="font-mono text-[10px] text-text-muted mr-1.5">{s.controlCode}</span>{s.title}</p>
                <p className="text-[10px] text-text-muted">
                  {s.fileCount} file{s.fileCount === 1 ? '' : 's'} uploaded · latest {s.latestFileName || '—'}{s.latestAt ? ` (${formatCalendarDate(s.latestAt)})` : ''}
                </p>
              </div>
              <button type="button" disabled={create.isPending} onClick={() => create.mutate(s.controlCode)}
                className="h-7 px-2.5 rounded-ctl bg-brand-500 text-brand-on text-[11px] font-medium disabled:opacity-40 shrink-0">
                Create document
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ── A test's evidence needed ──────────────────────────────────────────────────

const NEED = {
  ...STATUS,
  NOT_ADOPTED: { label: 'Template not adopted', cls: 'bg-status-fail-bg text-status-fail-fg' },
}

/** On a test in an engagement: is it ready, and which documents are missing. */
export function EvidenceNeededPanel({ testInstanceId }) {
  const { data } = useQuery({
    queryKey: ['test-evidence-needed', String(testInstanceId)],
    queryFn: () => api.get(`/v1/audit/test-instances/${testInstanceId}/evidence-needed`),
    enabled: !!testInstanceId,
    staleTime: 30_000,
    retry: false,
  })
  const docs = Array.isArray(data?.documents) ? data.documents : []
  if (docs.length === 0) return null
  const ready = data.readiness === 'READY'
  return (
    <div data-testid="evidence-needed" className="border border-border rounded-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-surface-overlay/30">
        <ClipboardList size={12} className="text-brand-500" />
        <p className="text-xs font-medium text-text-primary flex-1">Evidence needed</p>
        <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
          ready ? 'bg-status-pass-bg text-status-pass-fg' : 'bg-status-warn-bg text-status-warn-fg')}>
          {ready ? 'Ready' : 'Needs document'}
        </span>
      </div>
      <div className="divide-y divide-border/20">
        {docs.map((d, i) => (
          <div key={d.requestId || `t${d.templateId || i}`} className="px-3 py-2 flex items-center gap-2 text-xs">
            <p className="flex-1 min-w-0 truncate text-text-primary">
              {d.requestRef && <span className="font-mono text-[10px] text-text-muted mr-1.5">{d.requestRef}</span>}{d.title}
            </p>
            <Pill map={NEED} value={d.status} />
            {d.linkStatus && <Pill map={LINK} value={d.linkStatus} />}
            {d.requestId && (
              <Link to={`/module/evidence_request/${d.requestId}`} className="text-text-muted hover:text-brand-500"><ExternalLink size={11} /></Link>
            )}
          </div>
        ))}
      </div>
      <p className="px-3 py-1.5 text-[10px] text-text-muted border-t border-border/20">
        Ready means every document has a current version. The test's result is still your conclusion.
      </p>
    </div>
  )
}

/** Library test detail: manage the documents the test needs. */
export function TestEvidenceRequestsTab({ entity }) {
  const qc = useQueryClient()
  const id = entity?.id
  const [pick, setPick] = useState('')
  const isPlatformTest = entity?.origin === 'GLOBAL'
  const { data } = useQuery({
    queryKey: ['test-evidence-requests', String(id)],
    queryFn: () => api.get(`/v1/audit/library/tests/${id}/evidence-requests`),
    enabled: !!id,
  })
  const { data: options } = useQuery({
    queryKey: ['evidence-request-options', isPlatformTest ? 'GLOBAL' : 'ORG'],
    queryFn: () => api.get('/v1/evidence-requests', { params: { origin: isPlatformTest ? 'GLOBAL' : 'ORG', take: 500 } }),
    enabled: !!id,
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['test-evidence-requests', String(id)] })
  const add = useMutation({
    mutationFn: () => api.post(`/v1/audit/library/tests/${id}/evidence-requests`, { requestId: pick }),
    onSuccess: () => { setPick(''); refresh() },
    onError: e => toast.error(errMsg(e)),
  })
  const remove = useMutation({
    mutationFn: rid => api.delete(`/v1/audit/library/tests/${id}/evidence-requests/${rid}`),
    onSuccess: refresh,
    onError: e => toast.error(errMsg(e)),
  })
  const rows = Array.isArray(data) ? data : []
  const opts = (options?.items || options?.data?.items || (Array.isArray(options) ? options : []))
    .filter(o => !rows.some(r => r.requestId === o.id))

  return (
    <div className="flex flex-col gap-3 pb-6 max-w-2xl text-xs">
      <p className="text-[10px] text-text-muted leading-relaxed">
        The library documents this test relies on. In an audit the test shows Ready when every one has a current version,
        and Needs document otherwise.{isPlatformTest ? ' This is a platform test, so it takes KashiGuard templates; each organisation uses its adopted copy.' : ''}
      </p>
      <div className="flex items-center gap-1.5">
        <select value={pick} onChange={e => setPick(e.target.value)} data-testid="test-evreq-pick"
          className="h-8 flex-1 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary">
          <option value="">Add a document…</option>
          {opts.map(o => <option key={o.id} value={o.id}>{o.requestRef} · {o.title}{o.controlCode ? ` (${o.controlCode})` : ''}</option>)}
        </select>
        <button type="button" disabled={!pick || add.isPending} onClick={() => add.mutate()}
          className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40 inline-flex items-center gap-1">
          <Plus size={12} /> Add
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-text-muted">No documents yet.</p>
      ) : (
        <div className="rounded-card border border-border divide-y divide-border/20">
          {rows.map(r => (
            <div key={r.requestId} className="px-3 py-2 flex items-center gap-2">
              <p className="flex-1 min-w-0 truncate text-text-primary">
                <span className="font-mono text-[10px] text-text-muted mr-1.5">{r.requestRef}</span>{r.title}
                {r.controlCode && <span className="text-text-muted"> · {r.controlCode}</span>}
              </p>
              <button type="button" onClick={() => remove.mutate(r.requestId)} title="Remove"
                className="text-text-muted hover:text-status-fail-fg"><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
