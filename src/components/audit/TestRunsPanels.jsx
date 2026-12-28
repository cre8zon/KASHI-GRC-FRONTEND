import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useSelector } from 'react-redux'
import { Shuffle, ListChecks, Check, X, RotateCcw, Plus, Trash2, BadgeCheck, Users, Paperclip } from 'lucide-react'
import EvidenceUploader from '../ui/EvidenceUploader'
import toast from 'react-hot-toast'
import api from '../../config/axios.config'
import { cn } from '../../lib/cn'
import { formatCalendarDate } from '../../lib/timeZone'

/**
 * Round 4 fieldwork pieces:
 *
 *   TestRunsPanel          population → random sample → one run per item, with
 *                          the test's attributes ticked per run; the last run
 *                          recorded derives the test's result
 *   ReviewSignoffBar       reviewer sign-off on a concluded control or test
 *   TestAttributesTab      library test: the attributes checked on every sample
 *   EngagementReviewToggle engagement: require sign-off before the draft report
 */

const errMsg = e => e?.response?.data?.message || e?.message || 'Something went wrong'

const RESULT_CLS = {
  PASS:      'bg-status-pass-bg text-status-pass-fg',
  FAIL:      'bg-status-fail-bg text-status-fail-fg',
  EXCEPTION: 'bg-status-warn-bg text-status-warn-fg',
}

function RunRow({ run, attributes, canRecord, onRecord, onClear, onRemove, busy, onEvidenceChange }) {
  const [open, setOpen] = useState(false)
  const [showEvidence, setShowEvidence] = useState(false)
  const [attrs, setAttrs] = useState(() => {
    const m = {}
    attributes.forEach(a => { m[a.key] = run.attributeResults?.[a.key] ?? true })
    return m
  })
  const [notes, setNotes] = useState(run.notes || '')
  const anyFail = Object.values(attrs).some(v => !v)

  return (
    <div className="px-3 py-2 text-xs" data-testid={`run-${run.id}`}>
      <div className="flex items-center gap-2">
        {run.populationIndex != null && <span className="font-mono text-[10px] text-text-muted w-10 shrink-0">#{run.populationIndex}</span>}
        <p className="flex-1 min-w-0 truncate text-text-primary">{run.label}</p>
        {run.dueAt && !run.result && <span className="text-[10px] text-text-muted">due {formatCalendarDate(run.dueAt)}</span>}
        <button type="button" onClick={() => setShowEvidence(s => !s)} data-testid={`run-evidence-${run.id}`}
          title="Evidence for this sample" className={cn('inline-flex items-center gap-0.5 text-[10px]',
            run.evidenceCount ? 'text-brand-500' : 'text-text-muted hover:text-text-primary')}>
          <Paperclip size={10} />{run.evidenceCount || ''}
        </button>
        {run.result
          ? <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium', RESULT_CLS[run.result])}>{run.result}</span>
          : <span className="text-[9px] text-text-muted">Not recorded</span>}
        {canRecord && !run.result && (
          <button type="button" onClick={() => setOpen(o => !o)} className="text-[11px] text-brand-500 hover:underline">
            {open ? 'Close' : 'Record'}
          </button>
        )}
        {canRecord && run.result && (
          <button type="button" disabled={busy} onClick={onClear} title="Clear this result"
            className="text-text-muted hover:text-text-primary"><RotateCcw size={11} /></button>
        )}
        {canRecord && run.kind !== 'SAMPLE' && !run.result && (
          <button type="button" disabled={busy} onClick={onRemove} title="Remove"
            className="text-text-muted hover:text-status-fail-fg"><Trash2 size={11} /></button>
        )}
      </div>
      {run.result && run.notes && <p className="text-[10px] text-text-secondary mt-0.5 ml-12">{run.notes}</p>}
      {showEvidence && (
        <div className="mt-2 ml-12">
          <EvidenceUploader entityType="AUDIT_TEST_RUN" entityId={run.id} compact
            canUpload={canRecord} canRemove={canRecord}
            emptyLabel="No evidence for this sample yet"
            onUploadSuccess={onEvidenceChange} />
        </div>
      )}
      {open && (
        <div className="mt-2 ml-12 flex flex-col gap-2 rounded-ctl border border-border/60 p-2.5">
          {attributes.length > 0 && (
            <div className="flex flex-col gap-1">
              {attributes.map(a => (
                <label key={a.key} className="inline-flex items-center gap-2 text-[11px] text-text-secondary">
                  <input type="checkbox" checked={!!attrs[a.key]} onChange={e => setAttrs(s => ({ ...s, [a.key]: e.target.checked }))} />
                  {a.label}
                </label>
              ))}
            </div>
          )}
          <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)}
            placeholder="What you looked at; required when it fails or is an exception"
            className="rounded-ctl border border-border bg-surface px-2 py-1.5 text-xs text-text-primary" />
          <div className="flex gap-1.5">
            {(attributes.length > 0
              ? [[anyFail ? 'FAIL' : 'PASS', anyFail ? 'Save — fails (attribute not met)' : 'Save — passes']]
              : [['PASS', 'Pass'], ['FAIL', 'Fail']]
            ).concat([['EXCEPTION', 'Exception']]).map(([r, l]) => (
              <button key={r + l} type="button" disabled={busy}
                onClick={() => onRecord({ result: r, attributeResults: attrs, notes }, () => setOpen(false))}
                className={cn('h-7 px-2.5 rounded-ctl text-[11px] font-medium border',
                  r === 'PASS' ? 'border-status-pass-fg/40 text-status-pass-fg'
                    : r === 'FAIL' ? 'border-status-fail-fg/40 text-status-fail-fg' : 'border-border text-text-secondary')}>
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function TestRunsPanel({ testInstanceId, canRecord }) {
  const qc = useQueryClient()
  const key = ['test-fieldwork-runs', String(testInstanceId)]
  const [popText, setPopText] = useState('')
  const [source, setSource] = useState('')
  const [size, setSize] = useState('')
  const [label, setLabel] = useState('')
  const [editingPop, setEditingPop] = useState(false)
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api.get(`/v1/audit/test-instances/${testInstanceId}/fieldwork-runs`),
    enabled: !!testInstanceId,
  })
  const done = r => {
    qc.setQueryData(key, r)
    if (r?.derivedResult) {
      if (r.derivationBlocked) toast.error(`All runs recorded (${r.derivedResult}), but: ${r.derivationBlocked}`)
      else toast.success(`All runs recorded — test result set to ${r.derivedResult}`)
      qc.invalidateQueries({ queryKey: ['module-detail'] })
    }
  }
  const m = useMutation({
    mutationFn: ({ method, path, body }) => api({ method, url: `/v1/audit/test-instances/${testInstanceId}${path}`, data: body }),
    onSuccess: done,
    onError: e => toast.error(errMsg(e)),
  })
  if (!data) return null

  const runs = Array.isArray(data.runs) ? data.runs : []
  const attributes = Array.isArray(data.attributes) ? data.attributes : []
  const pop = data.population
  const samples = runs.filter(r => r.kind === 'SAMPLE')
  const others = runs.filter(r => r.kind !== 'SAMPLE')
  const field = 'rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary'

  return (
    <div data-testid="test-runs" className="border border-border rounded-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-surface-overlay/30">
        <ListChecks size={12} className="text-brand-500" />
        <p className="text-xs font-medium text-text-primary flex-1">
          Samples and runs {data.summary && <span className="font-normal text-text-muted">· {data.summary}</span>}
        </p>
      </div>
      <div className="px-3 py-2.5 flex flex-col gap-2 text-xs">
        {/* Population */}
        {pop && !editingPop ? (
          <p className="text-text-secondary flex items-center gap-2 flex-wrap">
            <Users size={11} className="text-text-muted" />
            Population: {pop.itemCount} item{pop.itemCount === 1 ? '' : 's'}{pop.sourceNote ? ` (${pop.sourceNote})` : ''}
            {pop.selectedAt
              ? <span className="text-text-muted">· sample of {pop.sampleSize} drawn {formatCalendarDate(pop.selectedAt)} · seed <span className="font-mono">{String(pop.seed)}</span></span>
              : <span className="text-text-muted">· suggested sample {pop.suggestedSampleSize} for a {String(data.frequency || 'annual').toLowerCase().replace('_', '-')} control</span>}
            {canRecord && !samples.some(s => s.result) && (
              <button type="button" onClick={() => setEditingPop(true)} className="text-[11px] text-brand-500 hover:underline">Replace</button>
            )}
          </p>
        ) : canRecord ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-[10px] text-text-muted">
              Paste the population, one item per line (e.g. every leaver in the period). The sample is then drawn at random with a
              recorded seed, so it can be repeated.
            </p>
            <textarea rows={4} value={popText} onChange={e => setPopText(e.target.value)} data-testid="population-text"
              placeholder={'JIRA-1042 · access for J. Rao\nJIRA-1077 · access for P. Iyer'} className={cn(field, 'py-1.5')} />
            <div className="flex gap-1.5">
              <input value={source} onChange={e => setSource(e.target.value)} placeholder="Where the list came from (optional)"
                className={cn(field, 'h-8 flex-1')} />
              <button type="button" disabled={!popText.trim() || m.isPending} data-testid="population-save"
                onClick={() => m.mutate({ method: 'post', path: '/population', body: { text: popText, sourceNote: source } },
                  { onSuccess: () => { setEditingPop(false); setPopText('') } })}
                className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40">Save population</button>
              {pop && <button type="button" onClick={() => setEditingPop(false)} className="h-8 px-2 text-text-muted"><X size={12} /></button>}
            </div>
          </div>
        ) : null}

        {/* Select sample */}
        {canRecord && pop && !pop.selectedAt && !editingPop && (
          <div className="flex items-center gap-1.5">
            <input type="number" min={1} max={pop.itemCount} value={size} onChange={e => setSize(e.target.value)}
              placeholder={String(pop.suggestedSampleSize)} className={cn(field, 'h-8 w-24')} data-testid="sample-size" />
            <button type="button" disabled={m.isPending} data-testid="sample-select"
              onClick={() => m.mutate({ method: 'post', path: '/sample', body: { size: size || null } })}
              className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40">
              <Shuffle size={12} /> Select sample
            </button>
          </div>
        )}

        {attributes.length > 0 && (
          <p className="text-[10px] text-text-muted">
            Checked on each run: {attributes.map(a => a.label).join(' · ')}. A ✗ on any of them fails that run.
          </p>
        )}

        {/* Runs */}
        {runs.length > 0 && (
          <div className="rounded-ctl border border-border/60 divide-y divide-border/20 -mx-1">
            {[...samples, ...others].map(r => (
              <RunRow key={r.id} run={r} attributes={attributes} canRecord={canRecord} busy={m.isPending}
                onRecord={(body, close) => m.mutate({ method: 'put', path: `/fieldwork-runs/${r.id}`, body }, { onSuccess: close })}
                onClear={() => m.mutate({ method: 'post', path: `/fieldwork-runs/${r.id}/clear` })}
                onRemove={() => m.mutate({ method: 'delete', path: `/fieldwork-runs/${r.id}` })}
                onEvidenceChange={() => qc.invalidateQueries({ queryKey: key })} />
            ))}
          </div>
        )}

        {/* A single walkthrough or a periodic run */}
        {canRecord && (
          <div className="flex items-center gap-1.5">
            <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Add a run, e.g. Walkthrough or March 2027"
              className={cn(field, 'h-8 flex-1')} />
            <button type="button" disabled={!label.trim() || m.isPending}
              onClick={() => m.mutate({ method: 'post', path: '/fieldwork-runs', body: { kind: 'SINGLE', label } }, { onSuccess: () => setLabel('') })}
              className="h-8 px-3 rounded-ctl border border-border text-text-secondary text-xs inline-flex items-center gap-1 disabled:opacity-40">
              <Plus size={12} /> Add run
            </button>
          </div>
        )}
        {runs.length === 0 && !pop && !canRecord && <p className="text-text-muted">No samples or runs on this test.</p>}
      </div>
    </div>
  )
}

/** Reviewer sign-off on a concluded control or test. */
export function ReviewSignoffBar({ kind, entity, vc = {} }) {
  const qc = useQueryClient()
  const userId = useSelector(s => s.auth?.userId)
  const [notes, setNotes] = useState('')
  const [open, setOpen] = useState(false)
  const perms = vc.permissions || []
  const canReview = perms.includes('audit:fieldwork:review')
  const isTest = kind === 'test'
  const concluded = isTest
    ? entity?.testResult && entity.testResult !== 'NOT_RUN'
    : entity?.testResult && entity.testResult !== 'NOT_TESTED'
  const preparer = isTest ? entity?.runByUserId : entity?.testedBy
  const sign = useMutation({
    mutationFn: () => api.post(`/v1/audit/${isTest ? 'test' : 'control'}-instances/${entity.id}/review-signoff`, { notes }),
    onSuccess: () => { toast.success('Signed off'); setOpen(false); qc.invalidateQueries({ queryKey: ['module-detail'] }) },
    onError: e => toast.error(errMsg(e)),
  })
  if (!entity?.id || !concluded) return null

  if (entity.reviewedAt) {
    return (
      <div data-testid="review-signoff" className="rounded-card border border-status-pass-fg/30 bg-status-pass-bg/40 px-3 py-2 text-xs flex items-center gap-2">
        <BadgeCheck size={13} className="text-status-pass-fg" />
        <p className="flex-1 text-text-secondary">
          Reviewed {formatCalendarDate(entity.reviewedAt)}{entity.reviewNotes ? ` — ${entity.reviewNotes}` : ''}
        </p>
      </div>
    )
  }
  return (
    <div data-testid="review-signoff" className="rounded-card border border-border px-3 py-2 text-xs flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <BadgeCheck size={13} className="text-text-muted" />
        <p className="flex-1 text-text-secondary">Concluded — not yet reviewed.</p>
        {canReview && preparer !== userId && !open && (
          <button type="button" onClick={() => setOpen(true)} data-testid="review-signoff-open"
            className="text-[11px] text-brand-500 hover:underline">Sign off as reviewer</button>
        )}
        {canReview && preparer === userId && <span className="text-[10px] text-text-muted">You concluded it — another reviewer signs off.</span>}
      </div>
      {open && (
        <div className="flex items-center gap-1.5">
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Review note (optional)"
            className="h-8 flex-1 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary" />
          <button type="button" disabled={sign.isPending} onClick={() => sign.mutate()} data-testid="review-signoff-save"
            className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40">Sign off</button>
          <button type="button" onClick={() => setOpen(false)} className="h-8 px-2 text-text-muted"><X size={12} /></button>
        </div>
      )}
    </div>
  )
}

/** Library test: the attributes checked on every sample. */
export function TestAttributesTab({ entity }) {
  const qc = useQueryClient()
  const id = entity?.id
  const [rows, setRows] = useState(null)
  const { data } = useQuery({
    queryKey: ['test-attributes', String(id)],
    queryFn: () => api.get(`/v1/audit/library/tests/${id}/attributes`),
    enabled: !!id,
  })
  const save = useMutation({
    mutationFn: steps => api.put(`/v1/audit/library/tests/${id}/attributes`, { steps }),
    onSuccess: r => { toast.success('Attributes saved'); setRows(null); qc.setQueryData(['test-attributes', String(id)], r) },
    onError: e => toast.error(errMsg(e)),
  })
  const current = rows ?? (Array.isArray(data) ? data.map(a => ({ ...a })) : [])
  const set = next => setRows(next)

  return (
    <div className="flex flex-col gap-3 pb-6 max-w-2xl text-xs">
      <p className="text-[10px] text-text-muted leading-relaxed">
        What the auditor checks on every sample of this test, e.g. "Approval obtained before access was granted". A ✗ on
        any attribute fails the sample. Engagements already started keep the attributes they began with.
      </p>
      {current.map((a, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <Check size={12} className="text-text-muted shrink-0" />
          <input value={a.label} onChange={e => set(current.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
            className="h-8 flex-1 rounded-ctl border border-border bg-surface px-2 text-xs text-text-primary" />
          <button type="button" onClick={() => set(current.filter((_, j) => j !== i))} className="text-text-muted hover:text-status-fail-fg">
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      <div className="flex gap-1.5">
        <button type="button" onClick={() => set([...current, { label: '' }])}
          className="h-8 px-3 rounded-ctl border border-border text-text-secondary text-xs inline-flex items-center gap-1">
          <Plus size={12} /> Add attribute
        </button>
        {rows && (
          <button type="button" disabled={save.isPending} onClick={() => save.mutate(current.filter(r => r.label?.trim()))}
            className="h-8 px-3 rounded-ctl bg-brand-500 text-brand-on text-xs font-medium disabled:opacity-40">Save</button>
        )}
      </div>
    </div>
  )
}

/** Engagement: require reviewer sign-off before the draft report, and how many are waiting. */
export function EngagementReviewToggle({ engagement, canEdit }) {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['engagement-pending-review', String(engagement?.id)],
    queryFn: () => api.get(`/v1/audit/engagements/${engagement.id}/pending-review`),
    enabled: !!engagement?.id,
    staleTime: 30_000,
  })
  const toggle = useMutation({
    mutationFn: v => api.patch(`/v1/audit/engagements/${engagement.id}`, { reviewSignoffRequired: v }),
    onSuccess: () => { qc.invalidateQueries() },
    onError: e => toast.error(errMsg(e)),
  })
  if (!engagement?.id) return null
  const required = !!engagement.reviewSignoffRequired
  const waiting = (data?.controls || 0) + (data?.tests || 0)
  return (
    <div className="flex items-center gap-2 text-xs">
      <BadgeCheck size={13} className="text-text-muted" />
      <p className="flex-1 text-text-secondary">
        Reviewer sign-off {required ? 'required before the draft report' : 'optional'}
        {waiting > 0 && <span className="text-text-muted"> · {data.controls} control(s), {data.tests} test(s) waiting for review</span>}
      </p>
      {canEdit && (
        <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(!required)} data-testid="review-required-toggle"
          className="text-[11px] text-brand-500 hover:underline">{required ? 'Make optional' : 'Require'}</button>
      )}
    </div>
  )
}
