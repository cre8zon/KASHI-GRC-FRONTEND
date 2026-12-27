/**
 * AI review of a vendor's answers — for the organisation's reviewers.
 *
 *   AiReviewPanel        run it, follow progress, read the summary, strengths,
 *                        gaps and suggested findings
 *   AiVerdictSuggestion  one line under an answer: the suggested verdict and
 *                        why, the evidence note, and "Use" — which saves the
 *                        verdict through the host's normal verdict path
 *
 * Suggestions only. Nothing becomes a verdict, a finding or a rating unless a
 * reviewer chooses it. Both read one shared query, so a hundred questions on
 * a page cost one request.
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Sparkles, Loader2, RefreshCw, ChevronDown, ChevronRight, FileWarning } from 'lucide-react'
import { Button } from '../ui/Button'
import { cn } from '../../lib/cn'
import { aiReviewApi } from '../../api/aiReview.api'

const errText = (e, fallback) => e?.response?.data?.error?.message || e?.message || fallback

export const aiReviewKey = (assessmentId) => ['ai-review', String(assessmentId)]

export function useAiReview(assessmentId, { enabled = true } = {}) {
  return useQuery({
    queryKey: aiReviewKey(assessmentId),
    queryFn: () => aiReviewApi.get(assessmentId),
    enabled: !!assessmentId && enabled,
    staleTime: 15_000,
    retry: false,
    // Poll only while a run is in progress.
    refetchInterval: (q) => (q.state.data?.review?.status === 'RUNNING' ? 4000 : false),
  })
}

const VERDICT = {
  PASS:    { label: 'Pass',    cls: 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg' },
  PARTIAL: { label: 'Partial', cls: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg' },
  FAIL:    { label: 'Fail',    cls: 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg' },
}
const EVIDENCE = {
  MISSING:   'Evidence missing',
  WEAK:      'Evidence weak',
  UNRELATED: 'Evidence unrelated',
  NOT_READ:  'Evidence not read',
  OK:        'Evidence supports it',
}
const SEVERITY = {
  CRITICAL: 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg',
  HIGH:     'bg-status-fail-bg border-status-fail-bd text-status-fail-fg',
  MEDIUM:   'bg-status-warn-bg border-status-warn-bd text-status-warn-fg',
  LOW:      'border-border text-text-secondary',
}

export function AiReviewPanel({ assessmentId, className }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useAiReview(assessmentId)
  const [starting, setStarting] = useState(false)
  const [open, setOpen] = useState(true)

  if (isLoading || error) return null       // a reader without access simply doesn't see the panel
  const review = data?.review
  const canRun = !!data?.canRun
  if (!review && !canRun) return null

  const run = async () => {
    setStarting(true)
    try {
      await aiReviewApi.start(assessmentId)
      qc.invalidateQueries({ queryKey: aiReviewKey(assessmentId) })
      toast.success('AI review started — suggestions appear as each section is done')
    } catch (e) {
      toast.error(errText(e, 'Could not start the AI review'))
    } finally { setStarting(false) }
  }

  const counts = Object.values(data?.suggestions || {}).reduce((m, s) => ({ ...m, [s.verdict]: (m[s.verdict] || 0) + 1 }), {})
  const running = review?.status === 'RUNNING'
  const findings = Array.isArray(review?.suggestedFindings) ? review.suggestedFindings : []
  const strengths = Array.isArray(review?.strengths) ? review.strengths : []
  const gaps = Array.isArray(review?.gaps) ? review.gaps : []

  return (
    <div className={cn('rounded-card border border-brand-500/25 bg-brand-500/5', className)}>
      <div className="flex items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setOpen(o => !o)} className="flex items-center gap-2 flex-1 min-w-0 text-left">
          <Sparkles size={15} className="text-brand-ink shrink-0" />
          <span className="text-sm font-medium text-text-primary">AI review</span>
          <span className="text-xs text-text-muted truncate">
            {running ? `Reviewing… ${review.questionsReviewed || 0} of ${review.questionsTotal || '?'} answers`
              : review?.status === 'DONE' ? `${counts.PASS || 0} pass · ${counts.PARTIAL || 0} partial · ${counts.FAIL || 0} fail suggested`
              : review?.status === 'FAILED' ? 'Could not finish'
              : 'A suggested verdict for every answer, with evidence checks'}
          </span>
          {review && (open ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" />)}
        </button>
        {running ? <Loader2 size={14} className="animate-spin text-brand-ink" />
          : canRun && (
            <Button size="sm" variant={review ? 'ghost' : 'primary'} icon={review ? RefreshCw : Sparkles} loading={starting} onClick={run}>
              {review ? 'Run again' : 'Run AI review'}
            </Button>
          )}
      </div>

      {!review && (
        <p className="px-4 pb-3 -mt-1 text-[11px] text-text-muted">
          Suggestions only — nothing is saved until you choose it. Images and scans attached as evidence are not read.
        </p>
      )}

      {review && open && (
        <div className="px-4 pb-4 space-y-3 text-xs">
          {review.status === 'FAILED' && <p className="text-status-fail-fg">{review.note || 'The AI review could not finish.'}</p>}
          {review.summary && <p className="text-text-primary leading-relaxed">{review.summary}</p>}
          {(strengths.length > 0 || gaps.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {strengths.length > 0 && <List title="Strengths" items={strengths} tone="text-status-pass-fg" />}
              {gaps.length > 0 && <List title="Gaps" items={gaps} tone="text-status-fail-fg" />}
            </div>
          )}
          {findings.length > 0 && (
            <div>
              <p className="font-medium text-text-secondary mb-1.5">Suggested findings</p>
              <div className="space-y-1.5">
                {findings.map((f, i) => (
                  <div key={i} className="p-2.5 rounded-ctl border border-border glass-card">
                    <div className="flex items-center gap-2">
                      <span className={cn('px-1.5 py-0.5 rounded-badge border text-[10px] font-medium', SEVERITY[f.severity] || SEVERITY.LOW)}>{f.severity}</span>
                      <span className="font-medium text-text-primary">{f.title}</span>
                    </div>
                    {f.detail && <p className="text-text-secondary mt-1">{f.detail}</p>}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-text-muted mt-1.5">Raise the ones you agree with from the questions they concern.</p>
            </div>
          )}
          {review.note && review.status === 'DONE' && <p className="text-[11px] text-status-warn-fg">{review.note}</p>}
          <p className="text-[11px] text-text-muted">AI suggestions can be wrong. Check the answer and evidence before using one.</p>
        </div>
      )}
    </div>
  )
}

function List({ title, items, tone }) {
  return (
    <div>
      <p className={cn('font-medium mb-1', tone)}>{title}</p>
      <ul className="space-y-0.5 text-text-secondary list-disc pl-4">
        {items.map((s, i) => <li key={i}>{s}</li>)}
      </ul>
    </div>
  )
}

/**
 * The suggestion for one answer. `onUse(verdict)` is the host's own verdict
 * save, so the normal access checks apply. Hidden when there is no suggestion.
 */
export function AiVerdictSuggestion({ assessmentId, questionInstanceId, current, canUse, onUse, className }) {
  const { data } = useAiReview(assessmentId)
  const s = data?.suggestions?.[String(questionInstanceId)]
  if (!s) return null
  const v = VERDICT[s.verdict] || VERDICT.PARTIAL
  const agrees = current && current === s.verdict
  const ev = s.evidenceFlag && s.evidenceFlag !== 'NOT_NEEDED' ? EVIDENCE[s.evidenceFlag] : null

  return (
    <div className={cn('flex items-start gap-2 px-2.5 py-1.5 rounded-ctl border border-brand-500/20 bg-brand-500/5 text-[11px]', className)}>
      <Sparkles size={11} className="text-brand-ink mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-text-muted">AI suggests </span>
        <span className={cn('px-1.5 py-px rounded-badge border text-[10px] font-medium', v.cls)}>{v.label}</span>
        {s.reason && <span className="text-text-secondary"> — {s.reason}</span>}
        {ev && (
          <span className={cn('ml-1 inline-flex items-center gap-0.5',
            s.evidenceFlag === 'OK' ? 'text-text-muted' : 'text-status-warn-fg')}>
            <FileWarning size={10} />{ev}{s.evidenceNote ? `: ${s.evidenceNote}` : ''}
          </span>
        )}
        {s.stale && <span className="ml-1 text-status-warn-fg">(the answer changed since — run the review again)</span>}
      </div>
      {canUse && !agrees && !s.stale && (
        <button type="button" onClick={() => onUse?.(s.verdict)}
          className="shrink-0 px-2 py-0.5 rounded-badge border border-brand-500/30 text-brand-ink hover:bg-brand-500/10 font-medium">
          Use
        </button>
      )}
      {agrees && <span className="shrink-0 text-text-muted">matches your verdict</span>}
    </div>
  )
}

export default AiReviewPanel
