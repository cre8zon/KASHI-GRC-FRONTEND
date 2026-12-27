/**
 * Re-assessment help on the vendor's questionnaire: the answers given in the
 * vendor's last completed assessment, offered for reuse.
 *
 * Reuse goes through the ordinary answer endpoint (assessmentsApi.vendor
 * .respond), so the same access checks, section locks, scoring and
 * KashiGuard rules apply as when the answer is typed. Evidence is never
 * carried over — the vendor attaches this year's.
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { History, CornerDownLeft } from 'lucide-react'
import { vendorsApi } from '../../api/vendors.api'
import { assessmentsApi } from '../../api/assessments.api'
import { formatCalendarDate } from '../../lib/timeZone'
import { invalidateAssessment } from './vendorShared'

export function usePreviousAnswers(assessmentId, enabled = true) {
  return useQuery({
    queryKey: ['assessment-previous-answers', String(assessmentId)],
    queryFn: () => vendorsApi.previousAnswers(assessmentId),
    enabled: !!assessmentId && enabled,
    staleTime: 10 * 60_000,
    retry: false,
  })
}

/** "Use all" for the unanswered questions that last time's answers fit. */
export function PreviousAnswersBanner({ assessmentId, data, candidates }) {
  const qc = useQueryClient()
  const [running, setRunning] = useState(false)
  if (!data?.available || !candidates.length) return null

  const useAll = async () => {
    setRunning(true)
    let done = 0, skipped = 0
    for (const payload of candidates) {
      try { await assessmentsApi.vendor.respond(assessmentId, payload); done++ }
      catch { skipped++ }                 // not this person's to answer, or locked since
    }
    await invalidateAssessment(qc, assessmentId)
    setRunning(false)
    if (done) toast.success(`${done} answer${done === 1 ? '' : 's'} reused from last time — check them and attach current evidence`)
    if (skipped) toast(`${skipped} not filled: not yours to answer, or locked`, { icon: 'ℹ️' })
  }

  return (
    <div className="mx-4 my-3 flex items-center gap-3 px-4 py-2.5 rounded-card border border-brand-500/20 bg-brand-500/8 text-xs">
      <History size={15} className="text-brand-ink shrink-0" />
      <span className="flex-1 text-text-secondary">
        {candidates.length} unanswered question{candidates.length === 1 ? '' : 's'} can reuse your answer from the
        last assessment{data.previousCompletedAt ? ` (completed ${formatCalendarDate(data.previousCompletedAt)})` : ''}.
        Review each one — and attach this year's evidence; nothing is carried over without you choosing it.
      </span>
      <button type="button" onClick={useAll} disabled={running}
        className="shrink-0 px-2.5 py-1 rounded-ctl border border-brand-500/30 text-brand-ink font-medium hover:bg-brand-500/10 disabled:opacity-50">
        {running ? 'Filling…' : `Use last answers (${candidates.length})`}
      </button>
    </div>
  )
}

/** Under one question: what was answered last time, and a button to reuse it. */
export function PreviousAnswerHint({ prev, answered, editable, saving, onUse }) {
  if (!prev) return null
  return (
    <div className="flex items-start gap-2 px-4 pb-2 -mt-1 text-[11px] text-text-muted">
      <History size={11} className="mt-0.5 shrink-0" />
      <span className="flex-1 min-w-0">
        <span>Last time: </span>
        <span className="text-text-secondary break-words">{prev.answer}</span>
        {prev.explanation && <span className="break-words"> — {prev.explanation}</span>}
        {prev.reviewerVerdict && prev.reviewerVerdict !== 'PENDING' && (
          <span> · reviewer: {String(prev.reviewerVerdict).toLowerCase()}</span>
        )}
        {!prev.carriable && prev.reason && <span className="block text-status-warn-fg">{prev.reason}</span>}
      </span>
      {editable && !answered && prev.carriable && prev.payload && (
        <button type="button" onClick={() => onUse(prev.payload)} disabled={saving}
          className="shrink-0 inline-flex items-center gap-1 text-brand-ink hover:underline disabled:opacity-50">
          <CornerDownLeft size={11} /> Use this answer
        </button>
      )}
    </div>
  )
}
