/**
 * AssessmentReviewPage — all org-side steps (7–13)
 *
 * navKey: org_assessment_review → /assessments/:id/review
 *
 * ── PANEL DISPATCH ────────────────────────────────────────────────────────────
 * Unchanged from original. Driven by resolveOrgPanel(actorRoleName, stepAction).
 *
 * ── FIXES (2026-04) ──────────────────────────────────────────────────────────
 *   1. TASK MATCHING: was matching by entityId (vendorId) — fixed to artifactId
 *      (assessmentId). VendorAssessmentEntityResolver maps artifactId = assessment.id.
 *      This caused actorTask=undefined → stepAction='APPROVE' → flat read-only panel.
 *   2. COLLAPSIBLE SECTIONS: APPROVE panel now has accordion open/close state.
 *   3. APPROVE PANEL: shows full answer (text, options, eval badge) not just responseText.
 *   4. EVALUATE FALLBACK moved to backend: /my-reviewer-sections now returns all
 *      sections when no explicit assignment exists but caller has an active EVALUATE task.
 *      Frontend stays clean — empty = genuinely not your assessment.
 *
 * ── WHAT CHANGED ─────────────────────────────────────────────────────────────
 *   1. EvaluateQuestionsPanel now uses useMyReviewerSections (reviewerAssignedUserId)
 *      instead of useMySections (assignedUserId).
 *   2. Per-section reviewer-submit button replaces the single "Submit evaluation" button.
 *   3. ReviewerQuestionCard has two new action buttons:
 *      - "Clarify with assistant" → ClarificationModal
 *      - "Request vendor remediation" → RemediationModal
 *   4. AssignReviewersPanel now calls reviewerAssignSection (new endpoint) so the
 *      section gets reviewerAssignedUserId rather than assignedUserId.
 *   5. AssignReviewersPanel also allows per-question assignment to assistants
 *      via the reviewer-assign-v2 endpoint (creates sub-task in inbox).
 *   6. ReportVersionPanel added — shown on COMPLETED assessments.
 *   7. RemediationActionBanner shown on each question — reviewer sees status of
 *      open remediation / clarification items and can validate or accept-risk.
 */

import { useState, useEffect, useMemo } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, CheckCircle2, XCircle, CornerDownLeft, MessageSquare,
  ChevronDown, ChevronRight, Loader2, FileText,
  Users, ThumbsUp, ThumbsDown, Minus, Send, AlertTriangle,
  Flag, UserPlus, Eye, RefreshCw, Download, Clock, ListChecks,
} from 'lucide-react'
import { assessmentsApi } from '../../api/assessments.api'
import { fromZonedInput } from '../../lib/timeZone'
import { reviewApi }      from '../../api/review.api'
import { workflowsApi }   from '../../api/workflows.api'
import api               from '../../config/axios.config'
import { actionItemsApi } from '../../api/actionItems.api'
import { Button }         from '../../components/ui/Button'
import { Card, CardHeader, CardBody } from '../../components/ui/Card'
import { Modal }          from '../../components/ui/Modal'
import { QuestionDrawer } from '../../components/item-panel'
import { useSelector }    from 'react-redux'
import { selectRoles }    from '../../store/slices/authSlice'
import { cn }             from '../../lib/cn'
import { formatDate }     from '../../utils/format'
import { useMyTasks, useCompoundTaskProgress } from '../../hooks/useWorkflow'
import { CompoundTaskProgress, CompoundTaskBadge } from '../../components/workflow/CompoundTaskProgress'
import { useEntityActionItems, useUpdateActionItemStatus, ActionItemsBulkProvider } from '../../hooks/useActionItems'
import { useQuestionComments } from '../../hooks/useComments'
import toast from 'react-hot-toast'
import EvidenceUploader         from '../../components/ui/EvidenceUploader'
import { useScrollToQuestion } from '../../hooks/useScrollToQuestion'

// ─── Data hooks ───────────────────────────────────────────────────────────────

const useAssessment = (id) => useQuery({
  queryKey: ['assessment-review', id],
  queryFn:  () => assessmentsApi.vendor.review(id),
  enabled:  !!id,
})

// Reviewer's sections — filtered by reviewerAssignedUserId (NEW endpoint)
const useMyReviewerSections = (id, taskId, enabled) => useQuery({
  queryKey: ['reviewer-my-sections-v2', id, taskId],
  queryFn:  () => reviewApi.myReviewerSections(id, taskId),
  enabled:  !!id && !!enabled,
  staleTime: 30_000,
  select: (d) => Array.isArray(d) ? d : (d?.data || []),
})

// Assignable users, from the workflow's own answer.
//
// Was usersApi.list({ side: 'ORGANIZATION' }) — every org user, because the
// side was hardcoded here and no role was passed. assertAssignable now
// enforces the real rule server-side, so an unfiltered picker means a pick
// gets rejected after the user has made it.
//
// Keyed on the TASK because this page's panels hold a taskId and no step id.
// The endpoint resolves task -> step instance and runs the same resolution as
// /v1/workflow-instances/steps/{id}/eligible-users, which is what the other
// two assignment pages call directly. One answer, two ways in.
const fetchAssignableForTask = (taskId) =>
  api.get(`/v1/workflows/tasks/${taskId}/assignable-users`)
    .then(r => (Array.isArray(r) ? r : (r?.data?.data || r?.data || r || [])))

const useOrgUsers = (taskId, search) => useQuery({
  queryKey: ['assignable-for-task', taskId, search],
  queryFn:  () => fetchAssignableForTask(taskId),
  enabled:  !!taskId,
  staleTime: 60_000,
  select:   (users) => {
    const q = (search || '').toLowerCase()
    if (!q) return users
    return users.filter(u =>
      `${u.firstName || ''} ${u.lastName || ''} ${u.fullName || ''} ${u.email || ''}`
        .toLowerCase().includes(q))
  },
})

const useReportVersions = (assessmentId) => useQuery({
  queryKey: ['report-versions', assessmentId],
  queryFn:  async () => {
    const res = await reviewApi.getReports(assessmentId)
    const raw = res?.data ?? res
    if (Array.isArray(raw)) return raw
    if (Array.isArray(raw?.data)) return raw.data
    return []
  },
  enabled:  !!assessmentId,
  staleTime: 60_000,
  select: (d) => Array.isArray(d) ? d : (d?.data || []),
})

// ─── Panel resolver ───────────────────────────────────────────────────────────
// Unchanged from original

function resolveOrgPanel(actorRoleName, stepAction) {
  const action = (stepAction || '').toUpperCase()
  if (action === 'ASSIGN') {
    if (actorRoleName === 'ORG_ADMIN' || actorRoleName === 'ORG_OWNER') return { panel: 'ASSIGN_CISO', title: 'Assign Org CISO to lead review' }
    return { panel: 'ASSIGN_SECTIONS', title: 'Assign questionnaire sections to reviewers' }
  }
  if (action === 'EVALUATE') {
    if (actorRoleName === 'ORG_CISO') return { panel: 'CISO_APPROVE', title: 'Final approval & risk rating' }
    return { panel: 'EVALUATE', title: 'Evaluate assigned questions' }
  }
  if (action === 'REVIEW')      return { panel: 'REVIEW',      title: 'Consolidate findings'   }
  if (action === 'ACKNOWLEDGE') return { panel: 'ACKNOWLEDGE',  title: 'Final sign-off'         }
  return { panel: 'APPROVE', title: 'Assessment review' }
}

function isCISOApprovalStep(actorRoleName, stepAction) {
  return (stepAction || '').toUpperCase() === 'EVALUATE' && actorRoleName === 'ORG_CISO'
}

// ─── Reviewer flag types (unchanged from original) ────────────────────────────

const REVIEWER_FLAG_TYPES = [
  { code: 'CG_FRAMEWORK_GAP',       label: 'Control Gap',         icon: '⚠',  color: 'text-status-warn-fg',  bg: 'bg-status-warn-bg  border-status-warn-bd'  },
  { code: 'RE_HIGH_RESIDUAL',        label: 'Risk Escalation',     icon: '🔺',  color: 'text-status-fail-fg',    bg: 'bg-status-fail-bg    border-status-fail-bd'    },
  { code: 'AF_EVIDENCE_MISSING',     label: 'Evidence Missing',    icon: '📄',  color: 'text-status-warn-fg', bg: 'bg-status-warn-bg border-status-warn-bd' },
  { code: 'AF_CONTROL_PARTIAL',      label: 'Partial Control',     icon: '◑',  color: 'text-status-warn-fg', bg: 'bg-status-warn-bg border-status-warn-bd' },
  { code: 'AQ_INSUFFICIENT_DETAIL',  label: 'Needs More Detail',   icon: '💬', color: 'text-status-info-fg',   bg: 'bg-status-info-bg   border-status-info-bd'   },
  { code: 'AQ_OUTDATED_DOC',         label: 'Outdated Document',   icon: '🕐',  color: 'text-status-tag-fg', bg: 'bg-status-tag-bg border-status-tag-bd' },
]

// ─── CommentBox (unchanged from original) ────────────────────────────────────

const VENDOR_THREAD_TYPES = new Set(['REVISION_REQUEST', 'RESOLVED'])

function CommentBox({ questionInstanceId }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const { comments, addComment, adding } = useQuestionComments(questionInstanceId, { enabled: !!questionInstanceId })
  const allComments   = Array.isArray(comments) ? comments : []
  const vendorThreads = allComments.filter(c => VENDOR_THREAD_TYPES.has(c.commentType))
  const reviewerNotes = allComments.filter(c => !VENDOR_THREAD_TYPES.has(c.commentType))

  const handleAdd = () => {
    if (!text.trim()) return
    addComment({ commentText: text.trim(), commentType: 'COMMENT', visibility: 'ALL', questionInstanceId },
      { onSuccess: () => { setText(''); setOpen(false); toast.success('Comment saved') },
        onError:   () => toast.error('Failed to save comment') })
  }

  return (
    <div className="mt-2 space-y-1.5">
      {vendorThreads.length > 0 && (
        <div className="space-y-1">
          <p className="text-[9px] text-text-muted uppercase tracking-wide">Vendor thread</p>
          {vendorThreads.map((c, i) => (
            <div key={c.id ?? i} className={cn('flex gap-1.5 px-2 py-1 rounded text-[11px]',
              c.commentType === 'RESOLVED' ? 'bg-surface-overlay text-text-muted line-through opacity-50' : 'bg-surface-overlay text-text-muted')}>
              <MessageSquare size={9} className="mt-0.5 shrink-0 opacity-60" />
              <span>{c.commentedByName && <span className="opacity-70 mr-1 font-medium">{c.commentedByName}:</span>}{c.commentText}</span>
            </div>
          ))}
        </div>
      )}
      {reviewerNotes.length > 0 && (
        <div className="space-y-1">
          {reviewerNotes.map((c, i) => (
            <div key={c.id ?? i} className="flex gap-1.5 px-2.5 py-1.5 rounded-ctl bg-status-info-bg border border-status-info-bd text-[11px] text-status-info-fg">
              <MessageSquare size={10} className="mt-0.5 shrink-0" />
              <span>{c.commentedByName && <span className="font-medium text-status-info-fg mr-1">{c.commentedByName}:</span>}{c.commentText}</span>
            </div>
          ))}
        </div>
      )}
      {!open
        ? <button onClick={() => setOpen(true)} className="flex items-center gap-1 text-[11px] text-text-muted hover:text-status-info-fg transition-colors">
            <MessageSquare size={10} /> Add review note
          </button>
        : <div className="space-y-1.5">
            <textarea value={text} onChange={e => setText(e.target.value)} rows={2} autoFocus
              placeholder="Add your review note…"
              className="w-full rounded-ctl border border-status-info-bd bg-status-info-bg px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-status-info-bd resize-none" />
            <div className="flex gap-1">
              <Button size="xs" variant="secondary" onClick={handleAdd} loading={adding} disabled={!text.trim()}>Save note</Button>
              <Button size="xs" variant="ghost" onClick={() => { setOpen(false); setText('') }}>Cancel</Button>
            </div>
          </div>
      }
    </div>
  )
}

// ─── RemediationActionBanner — ALL action items on a question, full context ───

const STATUS_COLOR = {
  OPEN:             'bg-status-fail-bg    border-status-fail-bd    text-status-fail-fg',
  IN_PROGRESS:      'bg-status-warn-bg  border-status-warn-bd  text-status-warn-fg',
  PENDING_REVIEW:   'bg-status-info-bg   border-status-info-bd   text-status-info-fg',
  PENDING_VALIDATION:'bg-status-info-bg  border-status-info-bd   text-status-info-fg',
  RESOLVED:         'bg-status-pass-bg  border-status-pass-bd  text-status-pass-fg',
  DISMISSED:        'bg-surface-overlay border-border      text-text-muted',
  RISK_ACCEPTED:    'bg-status-warn-bg  border-status-warn-bd  text-status-warn-fg',
}
const STATUS_LABEL = {
  OPEN:              'Open — pending action',
  IN_PROGRESS:       'In progress',
  PENDING_REVIEW:    'Submitted — awaiting review',
  PENDING_VALIDATION:'Awaiting validation',
  RESOLVED:          'Resolved',
  DISMISSED:         'Dismissed',
  RISK_ACCEPTED:     'Risk accepted',
}

function RemediationActionBanner({ questionInstanceId, assessmentId }) {
  const qc = useQueryClient()
  const { data: items = [] } = useEntityActionItems('QUESTION_RESPONSE', questionInstanceId)

  const { mutate: validate, isPending: validating } = useMutation({
    mutationFn: ({ actionItemId, note }) => reviewApi.validateRemediation(assessmentId, actionItemId, note),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
      const r = data?.data || data
      if (r?.reportTriggered) toast.success('Validated — new report version generated!')
      else toast.success(`Validated — ${r?.openRemediations ?? 0} open item(s) remaining`)
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed to validate'),
  })
  const { mutate: acceptRisk, isPending: accepting } = useMutation({
    mutationFn: ({ actionItemId, note }) => reviewApi.acceptRisk(assessmentId, actionItemId, note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
      toast.success('Risk accepted')
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })
  const { mutate: updateStatus } = useUpdateActionItemStatus()

  // Split by type — show ALL statuses so history is visible
  const remediations   = items.filter(i => i.remediationType === 'REMEDIATION_REQUEST')
  const clarifications = items.filter(i => i.remediationType === 'CLARIFICATION')
  const systemFindings = items.filter(i => i.sourceType === 'SYSTEM')

  if (!remediations.length && !clarifications.length && !systemFindings.length) return null

  const isOpen = (s) => ['OPEN','IN_PROGRESS','PENDING_REVIEW','PENDING_VALIDATION'].includes(s)

  return (
    <div className="space-y-2 mt-2">

      {/* ── REMEDIATIONS ─────────────────────────────────────────────── */}
      {remediations.map(item => {
        const colorCls = STATUS_COLOR[item.status] || STATUS_COLOR.OPEN
        const isResolved  = item.status === 'RESOLVED'
        const isAccepted  = item.acceptedRisk
        const vendorActed = ['PENDING_REVIEW','PENDING_VALIDATION'].includes(item.status)
        return (
          <div key={item.id} className={cn('rounded-card border text-[11px]', colorCls)}>
            {/* Header row */}
            <div className="flex items-start gap-2 px-3 py-2">
              {isResolved   ? <CheckCircle2 size={12} className="shrink-0 mt-0.5"/>
               : vendorActed ? <CheckCircle2 size={12} className="shrink-0 mt-0.5"/>
               : <Clock size={12} className="shrink-0 mt-0.5"/>}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold">Vendor remediation</span>
                  {item.severity && (
                    <span className={cn('px-1.5 py-0.5 rounded text-[9px] font-bold uppercase',
                      item.severity === 'CRITICAL' && 'bg-status-fail-bg text-status-fail-fg',
                      item.severity === 'HIGH'     && 'bg-status-warn-bg text-status-warn-fg',
                      item.severity === 'MEDIUM'   && 'bg-status-warn-bg text-status-warn-fg',
                      item.severity === 'LOW'      && 'bg-status-info-bg text-status-info-fg',
                    )}>{item.severity}</span>
                  )}
                  <span className="opacity-60">— {STATUS_LABEL[item.status] || item.status}</span>
                </div>
                {item.description && <p className="text-[10px] opacity-80 mt-0.5 leading-relaxed">{item.description}</p>}
                {item.expectedEvidence && (
                  <p className="text-[10px] opacity-60 mt-0.5">Expected evidence: {item.expectedEvidence}</p>
                )}
                {item.dueAt && !isResolved && (
                  <p className={cn('text-[10px] mt-0.5 flex items-center gap-1', item.isOverdue ? 'text-status-fail-fg' : 'opacity-50')}>
                    <Clock size={9}/> Due {formatDate(item.dueAt)}{item.isOverdue && ' — overdue'}
                  </p>
                )}
              </div>
            </div>

            {/* Parties involved */}
            <div className="px-3 py-1.5 border-t border-on-dark/5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] opacity-70">
              {item.createdByName && <span>Raised by: <strong>{item.createdByName}</strong></span>}
              {item.assignedToName && <span>Assigned to: <strong>{item.assignedToName}</strong></span>}
              {item.assignedGroupRole && !item.assignedToName && <span>Group: <strong>{item.assignedGroupRole}</strong></span>}
              {item.resolutionReservedForName && <span>Validator: <strong>{item.resolutionReservedForName}</strong></span>}
              {item.createdAt && <span>Raised {formatDate(item.createdAt)}</span>}
            </div>

            {/* Resolution info */}
            {isResolved && (
              <div className="px-3 py-1.5 border-t border-on-dark/5 text-[10px]">
                {isAccepted
                  ? <span className="text-status-warn-fg">⚠ Risk accepted by {item.acceptedRiskByName || item.resolvedByName} — {item.acceptedRiskNote || item.resolutionNote}</span>
                  : <span className="text-status-pass-fg">✓ Validated by {item.resolvedByName} — {item.resolutionNote}</span>}
                {item.resolvedAt && <span className="ml-1.5 opacity-50">{formatDate(item.resolvedAt)}</span>}
              </div>
            )}

            {/* Actions */}
            {isOpen(item.status) && item.canResolve && (
              <div className="px-3 py-1.5 border-t border-on-dark/5 flex gap-3 flex-wrap">
                {vendorActed && (
                  <button disabled={validating}
                    onClick={() => validate({ actionItemId: item.id, note: 'Remediation validated' })}
                    className="text-[10px] text-status-pass-fg hover:text-status-pass-fg flex items-center gap-1 font-medium">
                    <CheckCircle2 size={10}/> Validate remediation
                  </button>
                )}
                {vendorActed && (
                  <button
                    onClick={() => {
                      updateStatus({ id: item.id, status: 'IN_PROGRESS',
                        resolutionNote: 'Reviewer sent back for rework' })
                      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
                    }}
                    className="text-[10px] text-status-warn-fg hover:text-status-warn-fg flex items-center gap-1">
                    <CornerDownLeft size={10}/> Send back for rework
                  </button>
                )}
                <button disabled={accepting}
                  onClick={() => acceptRisk({ actionItemId: item.id, note: 'Risk accepted' })}
                  className="text-[10px] text-status-warn-fg hover:text-status-warn-fg flex items-center gap-1">
                  <XCircle size={10}/> Accept risk
                </button>
              </div>
            )}
          </div>
        )
      })}

      {/* ── CLARIFICATIONS ───────────────────────────────────────────── */}
      {clarifications.map(item => {
        const colorCls  = STATUS_COLOR[item.status] || 'bg-status-tag-bg border-status-tag-bd text-status-tag-fg'
        const isResolved = item.status === 'RESOLVED'
        return (
          <div key={item.id} className={cn('rounded-card border text-[11px]',
            isResolved ? colorCls : 'bg-status-tag-bg border-status-tag-bd text-status-tag-fg')}>
            <div className="flex items-start gap-2 px-3 py-2">
              {isResolved ? <CheckCircle2 size={12} className="shrink-0 mt-0.5"/>
                : item.status === 'PENDING_REVIEW' ? <CheckCircle2 size={12} className="shrink-0 mt-0.5"/>
                : <Clock size={12} className="shrink-0 mt-0.5"/>}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold">Clarification request</span>
                  <span className="opacity-60">— {STATUS_LABEL[item.status] || item.status}</span>
                </div>
                {item.description && <p className="text-[10px] opacity-80 mt-0.5">{item.description}</p>}
              </div>
              {!isResolved && item.status === 'PENDING_REVIEW' && item.canResolve && (
                <button onClick={() => {
                  updateStatus({ id: item.id, status: 'RESOLVED', resolutionNote: 'Clarification accepted' })
                  qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
                }} className="text-[10px] text-status-pass-fg hover:text-status-pass-fg flex items-center gap-0.5 shrink-0">
                  <CheckCircle2 size={10}/> Resolve
                </button>
              )}
            </div>
            <div className="px-3 py-1.5 border-t border-on-dark/5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] opacity-70">
              {item.createdByName && <span>Raised by: <strong>{item.createdByName}</strong></span>}
              {item.assignedToName && <span>Assigned to: <strong>{item.assignedToName}</strong></span>}
              {item.createdAt && <span>{formatDate(item.createdAt)}</span>}
            </div>
            {isResolved && item.resolutionNote && (
              <div className="px-3 py-1.5 border-t border-on-dark/5 text-[10px] text-status-pass-fg">
                ✓ {item.resolutionNote}
                {item.resolvedByName && <span className="ml-1 opacity-70">by {item.resolvedByName}</span>}
              </div>
            )}
          </div>
        )
      })}

      {/* ── SYSTEM FINDINGS ──────────────────────────────────────────── */}
      {systemFindings.map(item => (
        <div key={item.id} className="rounded-card border border-status-warn-bd bg-status-warn-bg text-[11px] text-status-warn-fg">
          <div className="flex items-start gap-2 px-3 py-2">
            <AlertTriangle size={11} className="shrink-0 mt-0.5"/>
            <div className="flex-1 min-w-0">
              <p className="font-semibold">{item.title}</p>
              {item.description && <p className="text-[10px] opacity-70 mt-0.5">{item.description}</p>}
            </div>
            {item.canResolve && (
              <button onClick={() => updateStatus({ id: item.id, status: 'RESOLVED', resolutionNote: 'KashiGuard finding resolved' })}
                className="text-[10px] text-status-pass-fg hover:text-status-pass-fg shrink-0 flex items-center gap-0.5">
                <CheckCircle2 size={10}/> Resolve
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── ClarificationModal ───────────────────────────────────────────────────────

function ClarificationModal({ questionText, questionInstanceId, assessmentId, onClose }) {
  const [description, setDesc] = useState('')
  const qc = useQueryClient()
  const { mutate: request, isPending } = useMutation({
    mutationFn: () => reviewApi.requestClarification(assessmentId, questionInstanceId, description.trim()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
      toast.success('Clarification requested — assistant notified')
      onClose()
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })

  return (
    <Modal open={true} onClose={onClose} title="Request clarification from review assistant">
      <div className="space-y-4 p-1">
        <div className="px-3 py-2.5 rounded-card bg-status-tag-bg border border-status-tag-bd text-[11px]">
          <p className="font-medium text-status-tag-fg mb-0.5">Question</p>
          <p className="text-text-secondary">{questionText}</p>
        </div>
        <p className="text-xs text-text-muted">Internal only — the vendor is NOT notified. The assistant will re-evaluate and re-submit.</p>
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">What needs clarification? *</label>
          <textarea value={description} onChange={e => setDesc(e.target.value)} rows={3} autoFocus
            placeholder="Explain what the assistant should re-examine…"
            className="w-full rounded-ctl border border-status-tag-bd bg-status-tag-bg px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-status-tag-bd resize-none"/>
        </div>
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" icon={CornerDownLeft} disabled={!description.trim()} loading={isPending} onClick={() => request()}>Send to assistant</Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── RemediationModal ─────────────────────────────────────────────────────────

const SEVERITY_OPTIONS = [
  { value: 'LOW',      cls: 'bg-status-info-bg border-status-info-bd text-status-info-fg'     },
  { value: 'MEDIUM',   cls: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg'  },
  { value: 'HIGH',     cls: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg'},
  { value: 'CRITICAL', cls: 'bg-status-fail-bg   border-status-fail-bd   text-status-fail-fg'    },
]

function RemediationModal({ questionText, questionInstanceId, assessmentId, onClose }) {
  const [severity, setSeverity]   = useState('MEDIUM')
  const [description, setDesc]    = useState('')
  const [expected,   setExpected] = useState('')
  const [dueDate,    setDueDate]  = useState('')
  const qc = useQueryClient()

  const { mutate: request, isPending } = useMutation({
    mutationFn: () => reviewApi.requestRemediation(assessmentId, questionInstanceId, {
      severity, description: description.trim(),
      expectedEvidence: expected.trim() || undefined,
      // The server reads this as a UTC wall-clock time (LocalDateTime.parse),
      // so send the picked moment in UTC — a bare "10:00" was stored as 10:00
      // UTC, 15:30 in India.
      dueDate: dueDate ? fromZonedInput(dueDate).replace(/\.\d{3}Z$/, '').replace(/Z$/, '') : undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
      qc.invalidateQueries({ queryKey: ['assessment-review', assessmentId] })
      toast.success('Remediation requested — vendor and CISO notified')
      onClose()
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })

  return (
    <Modal open={true} onClose={onClose} title="Request vendor remediation">
      <div className="space-y-4 p-1">
        <div className="px-3 py-2.5 rounded-card bg-status-fail-bg border border-status-fail-bd text-[11px]">
          <p className="font-medium text-status-fail-fg mb-0.5">Question</p>
          <p className="text-text-secondary">{questionText}</p>
        </div>
        <p className="text-xs text-text-muted">Creates a tracked remediation obligation. Vendor contributor and CISO are notified. You validate closure.</p>
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1.5">Severity *</label>
          <div className="flex gap-2">
            {SEVERITY_OPTIONS.map(({ value, cls }) => (
              <button key={value} type="button" onClick={() => setSeverity(value)}
                className={cn('flex-1 py-1.5 rounded-ctl border text-xs font-medium transition-colors',
                  severity === value ? cls : 'border-border text-text-muted hover:border-brand-500/30')}>
                {value}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">What must the vendor remediate? *</label>
          <textarea value={description} onChange={e => setDesc(e.target.value)} rows={3} autoFocus
            placeholder="Describe the gap, deficiency, or non-compliance…"
            className="w-full rounded-ctl border border-status-fail-bd bg-status-fail-bg px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-status-fail-bd resize-none"/>
        </div>
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">Expected evidence (optional)</label>
          <textarea value={expected} onChange={e => setExpected(e.target.value)} rows={2}
            placeholder="e.g. Updated MFA policy, SOC 2 addendum, pen test report…"
            className="w-full rounded-ctl border border-border glass-field px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"/>
        </div>
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">Due date (optional)</label>
          <input type="datetime-local" value={dueDate} onChange={e => setDueDate(e.target.value)}
            className="w-full rounded-ctl border border-border glass-field px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-500"/>
        </div>
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="danger" icon={Flag} disabled={!description.trim()} loading={isPending} onClick={() => request()}>Send remediation request</Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── FlagQuestionModal (unchanged from original) ──────────────────────────────

function FlagQuestionModal({ questionInstanceId, assessmentId, onClose }) {
  const [selected, setSelected] = useState(null)
  const [description, setDesc]  = useState('')
  const qc = useQueryClient()
  const { mutate: createItem, isPending } = useMutation({
    mutationFn: () => {
      const ft = REVIEWER_FLAG_TYPES.find(f => f.code === selected)
      return actionItemsApi.create({
        blueprintCode: selected, sourceType: 'COMMENT', sourceId: questionInstanceId,
        entityType: 'QUESTION_RESPONSE', entityId: questionInstanceId,
        title: ft?.label || selected, description: description.trim() || undefined,
        navContext: JSON.stringify({ reviewerRoute: `/assessments/${assessmentId}/review`, questionInstanceId }),
      })
    },
    onSuccess: () => {
      toast.success('Finding flagged — action item created')
      qc.invalidateQueries({ queryKey: ['action-items-entity', 'QUESTION_RESPONSE', questionInstanceId] })
      onClose()
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })
  return (
    <Modal open={true} onClose={onClose} title="Flag question — internal finding">
      <div className="space-y-4 p-1">
        <p className="text-xs text-text-muted">Select the finding type. An internal action item will be created for tracking (not sent to vendor).</p>
        <div className="grid grid-cols-2 gap-2">
          {REVIEWER_FLAG_TYPES.map(ft => (
            <button key={ft.code} type="button" onClick={() => setSelected(ft.code)}
              className={cn('flex items-center gap-2 px-3 py-2.5 rounded-card border text-left text-xs transition-colors',
                selected === ft.code ? ft.bg + ' ' + ft.color + ' font-medium' : 'border-border text-text-secondary hover:border-brand-500/30')}>
              <span className="text-sm">{ft.icon}</span>{ft.label}
            </button>
          ))}
        </div>
        {selected && (
          <div>
            <label className="block text-xs text-text-muted mb-1">Additional context (optional)</label>
            <textarea value={description} onChange={e => setDesc(e.target.value)} rows={2}
              placeholder="Describe the specific concern…"
              className="w-full rounded-ctl border border-border glass-field px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"/>
          </div>
        )}
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" icon={Flag} disabled={!selected} loading={isPending} onClick={() => createItem()}>Flag question</Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── BulkAssignAssistantsBar ─────────────────────────────────────────────────
//
// Section-scoped bulk assignment of questions to ONE review assistant.
// Mirrors the responder-side batch toolbar in VendorAssessmentFillPage: tick
// questions, pick a person, one round trip. Unlike that one, already-assigned
// questions stay selectable so reassignment works in bulk too.

function BulkAssignAssistantsBar({ assessmentId, taskId, selectedIds, onClear }) {
  const [search, setSearch] = useState('')
  const [busy,   setBusy]   = useState(false)
  const { data: usersData } = useOrgUsers(taskId, search)
  const users = Array.isArray(usersData) ? usersData : (usersData?.items || usersData?.data || [])
  const qc = useQueryClient()

  const assign = (u) => {
    const uid = u.id || u.userId
    const ids = [...selectedIds]
    setBusy(true)
    assessmentsApi.vendor.reviewerAssignQuestionsBatch(assessmentId, ids, uid)
      .then(() => {
        qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', assessmentId] })
        toast.success(`${ids.length} question(s) assigned to ${u.fullName || u.email}`)
        setSearch('')
        onClear()
      })
      .catch(e => toast.error(e?.message || e?.response?.data?.error?.message || 'Bulk assignment failed'))
      .finally(() => setBusy(false))
  }

  return (
    <div className="px-5 py-2.5 bg-status-tag-bg border-b border-status-tag-bd space-y-2">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-xs text-status-tag-fg font-medium shrink-0">
          {selectedIds.length} question{selectedIds.length > 1 ? 's' : ''} selected
        </span>
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search assistant by name or email (min 2 chars)…"
          className="flex-1 min-w-[200px] rounded border border-border glass-field px-2.5 py-1 text-xs text-text-primary placeholder:text-text-muted focus:outline-none"/>
        <button onClick={onClear}
          className="text-[10px] text-text-muted hover:text-text-secondary shrink-0">
          Clear
        </button>
      </div>
      {search.length >= 2 && (
        <div className="flex flex-wrap gap-1.5 items-center">
          {users.map(u => {
            const uid = u.id || u.userId
            return (
              <button key={uid} type="button" disabled={busy} onClick={() => assign(u)}
                className="text-[11px] px-2.5 py-1 rounded-ctl border border-border text-text-secondary hover:border-status-tag-bd hover:text-status-tag-fg transition-colors disabled:opacity-50">
                {u.fullName || u.email}
              </button>
            )
          })}
          {busy && <Loader2 size={12} className="animate-spin text-text-muted" />}
          {!busy && users.length === 0 && (
            <span className="text-[11px] text-text-muted italic">No matching users</span>
          )}
        </div>
      )}
    </div>
  )
}

// ─── AssignToAssistantInline (updated: uses reviewer-assign-v2) ──────────────

function AssignToAssistantInline({ question, assessmentId, taskId, onAssigned }) {
  const [search, setSearch] = useState('')
  const [show,   setShow]   = useState(false)
  const { data: usersData } = useOrgUsers(taskId, search)
  const users = Array.isArray(usersData) ? usersData : (usersData?.items || usersData?.data || [])
  const qc = useQueryClient()

  const { mutate: assign, isPending } = useMutation({
    // Use action-item pattern (not sub-task). Mirrors contributor assignment.
    mutationFn: (userId) => assessmentsApi.vendor.reviewerAssignQuestion(assessmentId, question.questionInstanceId, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', assessmentId] })
      toast.success("Assigned — action item created in assistant's inbox")
      setShow(false)
      onAssigned?.()
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })
  const { mutate: unassign } = useMutation({
    mutationFn: () => assessmentsApi.vendor.reviewerUnassignQuestion(assessmentId, question.questionInstanceId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', assessmentId] }); toast.success('Unassigned') },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })

  const isAssigned = !!question.reviewerAssignedUserId
  const assignedName = question.reviewerAssignedUserName || (question.reviewerAssignedUserId ? `User #${question.reviewerAssignedUserId}` : null)

  if (isAssigned && !show) return (
    <div className="flex items-center gap-1.5 mt-1.5">
      <div className="flex items-center gap-1 px-2 py-1 rounded-ctl bg-status-tag-bg border border-status-tag-bd text-[11px] text-status-tag-fg">
        <Users size={10}/><span>{assignedName}</span>
      </div>
      <button onClick={() => unassign()} className="text-[10px] text-text-muted hover:text-status-fail-fg transition-colors">remove</button>
    </div>
  )
  if (!show) return (
    <button onClick={() => setShow(true)} className="flex items-center gap-1 text-[11px] text-text-muted hover:text-status-tag-fg transition-colors mt-1.5">
      <UserPlus size={10}/> Assign to assistant (creates inbox task)
    </button>
  )
  return (
    <div className="mt-2 p-2.5 rounded-card bg-status-tag-bg border border-status-tag-bd space-y-2">
      <p className="text-[10px] text-status-tag-fg font-medium">Assign to review assistant — inbox task created automatically</p>
      <input value={search} onChange={e => setSearch(e.target.value)} autoFocus
        placeholder="Search by name or email (min 2 chars)…"
        className="w-full rounded border border-border glass-field px-2.5 py-1 text-xs text-text-primary placeholder:text-text-muted focus:outline-none"/>
      <div className="flex flex-wrap gap-1.5">
        {users.map(u => {
          const uid = u.id || u.userId; const name = u.fullName || u.email
          return <button key={uid} type="button" disabled={isPending} onClick={() => assign(uid)}
            className="text-[11px] px-2.5 py-1 rounded-ctl border border-border text-text-secondary hover:border-status-tag-bd hover:text-status-tag-fg transition-colors">{name}</button>
        })}
      </div>
      <Button size="xs" variant="ghost" onClick={() => { setShow(false); setSearch('') }}>Cancel</Button>
    </div>
  )
}

// ─── ReviewerQuestionCard (updated: adds clarify + remediate buttons) ─────────

const TYPE_CONFIG = {
  SINGLE_CHOICE: { color: 'blue',   label: 'Single choice'   },
  MULTI_CHOICE:  { color: 'purple', label: 'Multiple choice' },
  TEXT:          { color: 'cyan',   label: 'Text'            },
  FILE_UPLOAD:   { color: 'amber',  label: 'File upload'     },
  NUMERIC:       { color: 'green',  label: 'Numeric'         },
  DATE:          { color: 'indigo', label: 'Date'            },
}

const EVAL_OPTIONS = [
  { value: 'PASS',    label: 'Pass',    Icon: ThumbsUp,   bg: 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg' },
  { value: 'PARTIAL', label: 'Partial', Icon: Minus,      bg: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg' },
  { value: 'FAIL',    label: 'Fail',    Icon: ThumbsDown, bg: 'bg-status-fail-bg   border-status-fail-bd   text-status-fail-fg'   },
]

function ReviewerQuestionCard({ question, assessmentId, taskId, evaluation, onEvaluate, canAct, sectionSubmitted, onOpenDrawer, number }) {
  const resp = question.currentResponse
  const [showClarify,   setShowClarify]   = useState(false)
  const [showRemediate, setShowRemediate] = useState(false)
  const qc = useQueryClient()
  const tc = TYPE_CONFIG[question.responseType] || { label: question.responseType, color: 'gray' }

  const { mutate: persistEval } = useMutation({
    mutationFn: (verdict) => assessmentsApi.vendor.saveReviewerEval(assessmentId, question.questionInstanceId, verdict, taskId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', assessmentId] }),
    onError: () => toast.error('Failed to save evaluation'),
  })

  const handleEval = (value) => { onEvaluate(question.questionInstanceId, value); persistEval(value) }

  return (
    <div data-qi={question.questionInstanceId}
      className={cn('py-3.5 border-b border-border last:border-0 rounded transition-all duration-500',
      evaluation === 'FAIL'    && 'bg-status-fail-bg',
      evaluation === 'PARTIAL' && 'bg-status-warn-bg',
    )}>
      <div className="flex items-start gap-2 mb-2">
        <span className="text-xs font-mono text-text-muted pt-0.5 shrink-0 w-5">{number ?? question.orderNo}.</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2 flex-wrap mb-1.5">
            <p className="text-sm text-text-primary flex-1">{question.questionText}</p>
            {question.mandatory && <span className="text-status-fail-fg text-xs shrink-0">*</span>}
            {evaluation && (
              <span className={cn('text-[10px] px-1.5 py-0.5 rounded border font-medium shrink-0',
                evaluation === 'PASS'    && 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg',
                evaluation === 'PARTIAL' && 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg',
                evaluation === 'FAIL'    && 'bg-status-fail-bg   border-status-fail-bd   text-status-fail-fg',
              )}>{evaluation}</span>
            )}
          </div>

          <div className="flex items-center gap-2 mb-2 flex-wrap text-[10px] text-text-muted">
            <span className="px-1.5 py-0.5 rounded bg-surface-overlay border border-border">{tc.label}</span>
            {question.weight != null && <span>{question.weight} pts</span>}
            {question.reviewerAssignedUserId && (
              <span className="flex items-center gap-1 text-status-tag-fg">
                <Users size={9}/> {question.reviewerAssignedUserName || `User #${question.reviewerAssignedUserId}`}
              </span>
            )}
          </div>

          {/* Answer display — handles all response types */}
          {resp ? (
            <div className="p-2.5 rounded-ctl bg-surface-overlay border border-border mb-2 space-y-1.5">
              {/* SINGLE_CHOICE / MULTI_CHOICE — render options with highlight */}
              {(question.responseType === 'SINGLE_CHOICE' || question.responseType === 'MULTI_CHOICE') && (
                <div className="flex flex-wrap gap-1.5">
                  {(question.options || []).length > 0 ? (question.options || []).map(o => {
                    const multiIds = (resp.selectedOptionInstanceIds || []).map(Number)
                    const sel = multiIds.length > 0
                      ? multiIds.includes(Number(o.optionInstanceId))
                      : Number(o.optionInstanceId) === Number(resp.selectedOptionInstanceId)
                    return (
                      <span key={o.optionInstanceId}
                        className={cn('text-xs px-2.5 py-1 rounded border transition-colors',
                          sel ? 'bg-brand-500/10 border-brand-500/30 text-brand-ink font-medium'
                              : 'border-border text-text-muted opacity-40')}>
                        {o.optionValue}
                      </span>
                    )
                  }) : (
                    /* Fallback: responseText contains raw IDs when options not loaded */
                    resp.responseText && <p className="text-xs text-text-secondary">{resp.responseText}</p>
                  )}
                </div>
              )}
              {/* TEXT / NUMERIC / DATE — plain text */}
              {(question.responseType === 'TEXT' || question.responseType === 'NUMERIC' || question.responseType === 'DATE') && (
                resp.responseText
                  ? <p className="text-xs text-text-secondary leading-relaxed">{resp.responseText}</p>
                  : <p className="text-xs text-text-muted italic">No text entered</p>
              )}
              {/* FILE_UPLOAD — show actual uploaded files via EvidenceUploader */}
              {question.responseType === 'FILE_UPLOAD' && (
                <EvidenceUploader
                  entityType="QUESTION_RESPONSE"
                  entityId={question.questionInstanceId}
                  canUpload={false}
                  canRemove={false}
                  emptyLabel="No file uploaded yet."
                />
              )}
              {/* Submitted by */}
              {resp.submittedAt && (
                <p className="text-[10px] text-text-muted">
                  Submitted {formatDate(resp.submittedAt)}
                  {resp.answeredByName && ` by ${resp.answeredByName}`}
                </p>
              )}
            </div>
          ) : (
            <div className="p-2 rounded-ctl bg-status-fail-bg border border-status-fail-bd mb-2 text-[11px] text-status-fail-fg">No response — auto-FAIL</div>
          )}

          {/* Assistant evaluation note — shown when question is assigned to assistant */}
          {question.reviewerAssignedUserId && resp?.reviewerStatus && resp.reviewerStatus !== 'PENDING' && (
            <div className="flex items-center gap-2 mb-1.5 text-[11px] text-status-tag-fg">
              <Users size={10}/>
              <span>
                {question.reviewerAssignedUserName || 'Assistant'} evaluated:
                <span className={cn('ml-1 font-medium',
                  resp.reviewerStatus === 'PASS'    && 'text-status-pass-fg',
                  resp.reviewerStatus === 'PARTIAL' && 'text-status-warn-fg',
                  resp.reviewerStatus === 'FAIL'    && 'text-status-fail-fg',
                )}>{resp.reviewerStatus}</span>
              </span>
              <span className="text-text-muted opacity-60">— reviewer can override below</span>
            </div>
          )}

          {/* Eval buttons */}
          {canAct && !sectionSubmitted && (
            <div className="flex gap-1.5 mb-2">
              {EVAL_OPTIONS.map(({ value, label, Icon, bg }) => (
                <button key={value} type="button" onClick={() => handleEval(value)}
                  className={cn('flex items-center gap-1 px-2.5 py-1.5 rounded-ctl border text-[11px] font-medium transition-colors',
                    evaluation === value ? bg : 'border-border text-text-muted hover:border-brand-500/30')}>
                  <Icon size={11}/>{label}
                </button>
              ))}
            </div>
          )}

          {/* Remediation / clarification status banners */}
          <RemediationActionBanner questionInstanceId={question.questionInstanceId} assessmentId={assessmentId}/>

          {/* Action buttons row */}
          {canAct && !sectionSubmitted && (
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              {/* Assign to assistant */}
              <AssignToAssistantInline question={question} assessmentId={assessmentId} taskId={taskId}/>
              {/* Clarify with assistant — only if assistant assigned */}
              {question.reviewerAssignedUserId && (
                <button onClick={() => setShowClarify(true)}
                  className="flex items-center gap-1 text-[11px] text-text-muted hover:text-status-tag-fg transition-colors">
                  <CornerDownLeft size={10}/> Clarify with assistant
                </button>
              )}
              {/* Request vendor remediation */}
              <button onClick={() => setShowRemediate(true)}
                className="flex items-center gap-1 text-[11px] text-text-muted hover:text-status-fail-fg transition-colors">
                <Flag size={10}/> Vendor remediation
              </button>
              {/* Full context drawer — notes, evidence, activity */}
              {onOpenDrawer && (
                <button onClick={() => onOpenDrawer(question)}
                  className="flex items-center gap-1 text-[11px] text-text-muted hover:text-brand-ink transition-colors ml-auto">
                  <MessageSquare size={10}/> Notes &amp; context
                </button>
              )}
            </div>
          )}
          {!canAct && onOpenDrawer && (
            <button onClick={() => onOpenDrawer(question)}
              className="flex items-center gap-1 text-[11px] text-text-muted hover:text-brand-ink transition-colors mt-1.5">
              <MessageSquare size={10}/> Notes &amp; context
            </button>
          )}

          <CommentBox questionInstanceId={question.questionInstanceId}/>
        </div>
      </div>

      {showClarify   && <ClarificationModal   questionText={question.questionText} questionInstanceId={question.questionInstanceId} assessmentId={assessmentId} onClose={() => setShowClarify(false)}/>}
      {showRemediate && <RemediationModal     questionText={question.questionText} questionInstanceId={question.questionInstanceId} assessmentId={assessmentId} onClose={() => setShowRemediate(false)}/>}
    </div>
  )
}

// ─── ReviewerSectionAccordion (updated: per-section submit button) ────────────

function ReviewerSectionAccordion({ section, assessmentId, taskId, evaluations, onEvaluate, defaultOpen, onOpenDrawer, questionOffset = 0 }) {
  const [open, setOpen] = useState(defaultOpen)
  const questions       = section.questions || []
  // Bulk assignment selection — scoped to this section, cleared after assign.
  const [selectedIds, setSelectedIds] = useState([])
  const isGenuine       = (resp) => !!(resp && (
    resp.responseText?.startsWith('[FILE_UPLOADED') ||
    resp.selectedOptionInstanceId != null ||
    (resp.selectedOptionInstanceIds?.length ?? 0) > 0 ||
    (resp.responseText && !resp.responseText.startsWith('['))
  ))
  const evaluated       = questions.filter(q => !!evaluations[q.questionInstanceId]).length
  const answered        = questions.filter(q => isGenuine(q.currentResponse)).length
  const unanswered      = questions.length - answered
  const isSubmitted     = !!section.reviewerSubmittedAt
  const qc              = useQueryClient()

  const { mutate: submitSection, isPending: submitting } = useMutation({
    mutationFn: () => reviewApi.reviewerSubmitSection(assessmentId, section.sectionInstanceId, taskId ? parseInt(taskId) : null),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', assessmentId] })
      qc.invalidateQueries({ queryKey: ['my-tasks'] })
      const r = data?.data || data
      if (r?.openRemediations > 0) {
        toast.success(`Section submitted — ${r.openRemediations} open remediation(s) still tracked`)
      } else {
        toast.success('Section submitted')
      }
    },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed to submit section'),
  })

  const allEvaluated = evaluated >= questions.length && questions.length > 0

  return (
    <div className="bg-surface rounded-card border border-border overflow-hidden">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-overlay/40 transition-colors">
        <div className="flex items-center gap-2.5 flex-wrap">
          <FileText size={14} className="text-text-muted shrink-0"/>
          <span className="text-sm font-medium text-text-primary">{section.sectionName}</span>
          <span className="text-xs text-text-muted">{answered}/{questions.length} answered</span>
          {unanswered > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-status-fail-bg text-status-fail-fg border border-status-fail-bd">{unanswered} auto-FAIL</span>
          )}
          {evaluated > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-500/10 text-brand-ink border border-brand-500/20">{evaluated}/{questions.length} evaluated</span>
          )}
          {isSubmitted && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-status-pass-bg text-status-pass-fg border border-status-pass-bd flex items-center gap-1">
              <CheckCircle2 size={9}/> Submitted
            </span>
          )}
        </div>
        {open ? <ChevronDown size={13} className="text-text-muted shrink-0"/> : <ChevronRight size={13} className="text-text-muted shrink-0"/>}
      </button>

      {open && (
        <div className="border-t border-border">
          {/* Bulk assign toolbar — only while the section is still editable */}
          {!isSubmitted && selectedIds.length > 0 && (
            <BulkAssignAssistantsBar
              assessmentId={assessmentId}
              taskId={taskId}
              selectedIds={selectedIds}
              onClear={() => setSelectedIds([])}
            />
          )}
          {!isSubmitted && questions.length > 0 && (
            <div className="px-5 py-2 border-b border-border flex items-center gap-2">
              <input type="checkbox"
                checked={selectedIds.length === questions.length}
                onChange={() => setSelectedIds(
                  selectedIds.length === questions.length
                    ? []
                    : questions.map(q => q.questionInstanceId))}
                aria-label="Select all questions in this section"
                className="h-3.5 w-3.5 accent-brand-500 cursor-pointer"/>
              <span className="text-[11px] text-text-muted">
                Select all in section — assign to one review assistant at once
              </span>
            </div>
          )}
          <div className="px-5">
            {questions.map((q, qi) => (
              <div key={q.questionInstanceId} data-qi={q.questionInstanceId}
                className="flex items-start gap-2.5">
                {!isSubmitted && (
                  <input type="checkbox"
                    checked={selectedIds.includes(q.questionInstanceId)}
                    onChange={() => setSelectedIds(ids =>
                      ids.includes(q.questionInstanceId)
                        ? ids.filter(x => x !== q.questionInstanceId)
                        : [...ids, q.questionInstanceId])}
                    aria-label={`Select question ${questionOffset + qi + 1}`}
                    className="h-3.5 w-3.5 shrink-0 mt-4 accent-brand-500 cursor-pointer"/>
                )}
                <div className="flex-1 min-w-0">
                  <ReviewerQuestionCard
                    key={q.questionInstanceId}
                    question={q}
                    number={questionOffset + qi + 1}
                    assessmentId={assessmentId}
                    taskId={taskId}
                    evaluation={evaluations[q.questionInstanceId]}
                    onEvaluate={onEvaluate}
                    canAct={true}
                    sectionSubmitted={isSubmitted}
                    onOpenDrawer={onOpenDrawer}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Per-section submit — mirrors responder submitSection */}
          {!isSubmitted && (
            <div className="px-5 py-3 border-t border-border bg-surface-overlay/30 space-y-1">
              <Button variant="primary" size="sm" onClick={() => submitSection()}
                loading={submitting} disabled={!allEvaluated} className="w-full">
                {allEvaluated
                  ? `Submit section review`
                  : `Evaluate ${questions.length - evaluated} more question(s) to submit`}
              </Button>
              <p className="text-[10px] text-text-muted text-center">
                Open remediation items are tracked separately — they don't block section submission.
              </p>
            </div>
          )}
          {isSubmitted && section.reviewerSubmittedAt && (
            <div className="px-5 py-2 border-t border-border bg-status-pass-bg">
              <p className="text-[11px] text-status-pass-fg flex items-center gap-1.5">
                <CheckCircle2 size={11}/>Submitted {formatDate(section.reviewerSubmittedAt)}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── PANEL 0: AssignOrgCisoPanel (unchanged) ─────────────────────────────────
// (keep existing implementation from original AssessmentReviewPage)

// ─── PANEL 1: AssignReviewersPanel (updated: uses reviewerAssignSection) ─────

function AssignReviewersPanel({ assessment, taskId, onDone }) {
  const id = assessment?.assessmentId
  const [assignments, setAssignments] = useState({})
  const [search, setSearch] = useState('')
  const { data: usersData } = useOrgUsers(taskId, search)
  const users = Array.isArray(usersData) ? usersData : (usersData?.items || usersData?.data || [])
  const qc = useQueryClient()

  // ── Bulk assignment state ─────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkBusy,    setBulkBusy]    = useState(false)

  const { mutate: assignSection } = useMutation({
    // NEW: uses reviewerAssignSection (writes reviewerAssignedUserId, not assignedUserId)
    mutationFn: ({ sectionInstanceId, userId }) =>
      reviewApi.reviewerAssignSection(id, sectionInstanceId, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessment-review', id] }),
    onError: () => toast.error('Assignment failed'),
  })

  const { mutate: confirm, isPending } = useMutation({
    mutationFn: () => assessmentsApi.vendor.confirmReviewerAssignment(id, parseInt(taskId)),
    onSuccess: () => { toast.success('Reviewer assignments confirmed'); onDone?.() },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })

  const sections = assessment?.sections || []

  // ── Seed from the server ──────────────────────────────────────────────────
  // `assignments` used to live only in React state, so a refresh wiped it and
  // the Confirm button locked out even though reviewerAssignedUserId was already
  // persisted. SectionInstanceResponse now carries reviewerAssignedUserId +
  // reviewerAssignedUserName, so the panel can rehydrate.
  const seedKey = useMemo(
    () => sections.map(s => `${s.sectionInstanceId}:${s.reviewerAssignedUserId ?? ''}`).join('|'),
    [sections],
  )
  useEffect(() => {
    if (!sections.length) return
    const seed = {}
    sections.forEach(s => {
      if (s.reviewerAssignedUserId) {
        seed[s.sectionInstanceId] = {
          id:   s.reviewerAssignedUserId,
          name: s.reviewerAssignedUserName || `User #${s.reviewerAssignedUserId}`,
        }
      }
    })
    if (Object.keys(seed).length) setAssignments(a => ({ ...a, ...seed }))
  }, [seedKey])  // eslint-disable-line react-hooks/exhaustive-deps

  // ── Bulk selection helpers ────────────────────────────────────────────────
  const toggleSelect = (sid) =>
    setSelectedIds(ids => ids.includes(sid) ? ids.filter(x => x !== sid) : [...ids, sid])

  const allSelected = sections.length > 0 && selectedIds.length === sections.length
  const unassignedIds = sections
    .filter(s => !assignments[s.sectionInstanceId])
    .map(s => s.sectionInstanceId)

  const handleBulkAssign = (u) => {
    if (!selectedIds.length) { toast.error('Tick at least one section'); return }
    const uid = u.id || u.userId
    const ids = [...selectedIds]
    setBulkBusy(true)
    reviewApi.reviewerAssignSectionsBatch(id, ids, uid)
      .then(() => {
        setAssignments(a => {
          const next = { ...a }
          ids.forEach(sid => { next[sid] = { id: uid, name: u.fullName || u.email } })
          return next
        })
        setSelectedIds([])
        qc.invalidateQueries({ queryKey: ['assessment-review', id] })
        toast.success(`${ids.length} section(s) assigned to ${u.fullName || u.email}`)
      })
      .catch(e => toast.error(e?.message || 'Bulk assignment failed'))
      .finally(() => setBulkBusy(false))
  }

  const allAssigned = sections.length > 0 && sections.every(s => assignments[s.sectionInstanceId])

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-muted">Assign each section to a reviewer. Reviewers will see only their assigned sections and can further assign questions to review assistants. Tick several sections to assign them to the same reviewer at once.</p>
      <div className="rounded-ctl border border-border bg-surface-raised px-3 py-2">
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search reviewers by name or email (min 2 chars)…"
          className="w-full text-sm bg-transparent text-text-primary placeholder:text-text-muted focus:outline-none"/>
      </div>

      {/* ── Bulk assignment bar ────────────────────────────────────────────── */}
      <div className="rounded-ctl border border-border bg-surface-raised p-3 space-y-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <ListChecks size={13} className="text-text-muted shrink-0" />
          <span className="text-xs font-medium text-text-secondary">
            {selectedIds.length > 0 ? `${selectedIds.length} section(s) selected` : 'Bulk assign'}
          </span>
          <div className="flex-1" />
          <button type="button"
            onClick={() => setSelectedIds(allSelected ? [] : sections.map(s => s.sectionInstanceId))}
            className="text-[11px] text-text-muted hover:text-brand-ink px-2 py-1 rounded border border-border hover:border-brand-500/30 transition-colors">
            {allSelected ? 'Clear all' : 'Select all'}
          </button>
          <button type="button"
            onClick={() => setSelectedIds(unassignedIds)}
            disabled={unassignedIds.length === 0}
            className="text-[11px] text-text-muted hover:text-brand-ink px-2 py-1 rounded border border-border hover:border-brand-500/30 transition-colors disabled:opacity-40 disabled:hover:border-border">
            Select unassigned ({unassignedIds.length})
          </button>
        </div>
        {selectedIds.length > 0 && (
          search.length < 2
            ? <p className="text-xs text-text-muted italic">Search above (min 2 chars), then pick a reviewer to assign all {selectedIds.length} selected section(s).</p>
            : (
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] text-text-muted mr-1">Assign selected to:</span>
                {users.map(u => {
                  const uid = u.id || u.userId
                  return (
                    <button key={uid} type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkAssign(u)}
                      className="text-xs px-2.5 py-1 rounded-ctl border border-brand-500/40 bg-brand-500/10 text-brand-ink hover:bg-brand-500/20 transition-colors disabled:opacity-50">
                      {u.fullName || u.email}
                    </button>
                  )
                })}
                {bulkBusy && <Loader2 size={12} className="animate-spin text-text-muted" />}
              </div>
            )
        )}
      </div>

      {sections.map(sec => {
        const ticked = selectedIds.includes(sec.sectionInstanceId)
        return (
        <div key={sec.sectionInstanceId} className={cn(
          'rounded-ctl border overflow-hidden transition-colors',
          ticked ? 'border-brand-500/40' : 'border-border')}>
          <div className={cn('px-4 py-3 flex items-center justify-between gap-3',
            ticked ? 'bg-brand-500/5' : 'bg-surface-overlay')}>
            <div className="flex items-center gap-2.5 min-w-0">
              <input type="checkbox" checked={ticked}
                onChange={() => toggleSelect(sec.sectionInstanceId)}
                aria-label={`Select ${sec.sectionName}`}
                className="h-3.5 w-3.5 shrink-0 accent-brand-500 cursor-pointer" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-primary truncate">{sec.sectionName}</p>
                <p className="text-xs text-text-muted">{sec.questions?.length || 0} questions</p>
              </div>
            </div>
            {assignments[sec.sectionInstanceId] && (
              <span className="text-xs text-status-pass-fg flex items-center gap-1 shrink-0">
                <CheckCircle2 size={11}/> {assignments[sec.sectionInstanceId].name}
              </span>
            )}
          </div>
          <div className="px-4 py-2">
            {users.length === 0 && search.length < 2 && <p className="text-xs text-text-muted italic">Type at least 2 chars to search</p>}
            <div className="flex flex-wrap gap-1.5">
              {users.map(u => {
                const uid = u.id || u.userId; const selected = assignments[sec.sectionInstanceId]?.id === uid
                return (
                  <button key={uid} type="button"
                    onClick={() => {
                      setAssignments(a => ({ ...a, [sec.sectionInstanceId]: { id: uid, name: u.fullName || u.email } }))
                      assignSection({ sectionInstanceId: sec.sectionInstanceId, userId: uid })
                    }}
                    className={cn('text-xs px-2.5 py-1 rounded-ctl border transition-colors',
                      selected ? 'bg-brand-500/15 border-brand-500/40 text-brand-ink' : 'border-border text-text-secondary hover:border-brand-500/30')}>
                    {u.fullName || u.email}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        )
      })}
      <Button variant="primary" onClick={confirm} loading={isPending} disabled={!allAssigned} className="w-full">
        {allAssigned ? 'Confirm all reviewer assignments' : `Assign ${sections.filter(s => !assignments[s.sectionInstanceId]).length} remaining section(s)`}
      </Button>
    </div>
  )
}

// ─── PANEL 2: EvaluateQuestionsPanel (updated: useMyReviewerSections, per-section submit) ──

const RISK_RATINGS = [
  { value: 'LOW',      color: 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg'   },
  { value: 'MEDIUM',   color: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg'  },
  { value: 'HIGH',     color: 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg'},
  { value: 'CRITICAL', color: 'bg-status-fail-bg   border-status-fail-bd   text-status-fail-fg'    },
]

function EvaluateQuestionsPanel({ assessment, taskId, activeTask, onDone, targetQId }) {
  const id         = assessment?.assessmentId
  const isCISOStep = isCISOApprovalStep(activeTask?.actorRoleName, activeTask?.resolvedStepAction)
  const qc         = useQueryClient()

  // CHANGED: uses useMyReviewerSections (reviewerAssignedUserId) instead of useMySections (assignedUserId)
  const { data: mySections = [], isLoading: sectionsLoading } = useMyReviewerSections(id, taskId, !isCISOStep)
  useScrollToQuestion([mySections.length])
  const [evaluations, setEvaluations] = useState({})
  const [seeded, setSeeded] = useState(false)
  const [drawerQuestion, setDrawerQuestion] = useState(null)
  useEffect(() => {
    if (!seeded && mySections.length > 0) {
      const seed = {}
      mySections.forEach(sec => {
        (sec.questions || []).forEach(q => {
          const rv = q.currentResponse?.reviewerStatus
          if (rv && rv !== 'PENDING') seed[q.questionInstanceId] = rv
          else if (!q.currentResponse) seed[q.questionInstanceId] = 'FAIL'
        })
      })
      setEvaluations(seed)
      setSeeded(true)
      // Persist auto-FAILs — fire sequentially so the last call triggers
      // the SCORE_ANSWERS gate check on the backend (allEvaluated check needs
      // all verdicts already saved before the check runs).
      const autoFails = Object.entries(seed).filter(([,v]) => v === 'FAIL')
      if (autoFails.length > 0 && id) {
        const allQs = mySections.flatMap(s => s.questions || [])
        const unansweredFails = autoFails.filter(([qiId]) => {
          const q = allQs.find(q => String(q.questionInstanceId) === String(qiId))
          return q && !q.currentResponse
        });
        // Fire sequentially — auto-FAILs never pass taskId.
        // SCORE_ANSWERS gate fires naturally when the reviewer manually
        // evaluates the last answered question via handleEval → persistEval.
        // Passing taskId here would fire the gate before answered questions
        // have been evaluated, causing allEvaluated=false on the backend
        // and permanently blocking SCORE_ANSWERS from firing.
        (async () => {
          for (let i = 0; i < unansweredFails.length; i++) {
            const [qiId] = unansweredFails[i]
            await assessmentsApi.vendor.saveReviewerEval(
              id, Number(qiId), 'FAIL',
              null  // never pass taskId on auto-FAILs — manual evals trigger the check
            ).catch(() => {})
          }
        })()
      }
    }
  }, [mySections, seeded, id])

  const handleEvaluate = (qiId, value) => setEvaluations(prev => ({ ...prev, [qiId]: value }))

  // Shell rows created by saveReviewerEval for unanswered questions have reviewerStatus
  // but no responseText/selectedOption/scoreEarned — treat them as unanswered for display.
  const isGenuineResponse = (resp) => {
    if (!resp) return false
    if (resp.responseText?.startsWith('[FILE_UPLOADED')) return true
    if (resp.selectedOptionInstanceId != null) return true
    if (resp.selectedOptionInstanceIds?.length > 0) return true
    if (resp.responseText && resp.responseText !== '' && !resp.responseText.startsWith('[')) return true
    return false
  }

  const allQs      = mySections.flatMap(s => s.questions || [])
  const unanswered = allQs.filter(q => !isGenuineResponse(q.currentResponse)).length

  // ── CISO view (unchanged) ─────────────────────────────────────────────────
  if (isCISOStep) {
    const secs = assessment?.sections || []
    const totalEarned   = assessment?.progress?.totalEarnedScore || 0
    const totalPossible = secs.flatMap(s => s.questions || []).reduce((a, q) => a + (q.weight || 1), 0)
    const pct = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0

    // Auto-suggest risk rating based on compliance score
    // CISO can override — suggestion is just a starting point
    const suggestRating = (score) => {
      if (score >= 80) return 'LOW'
      if (score >= 60) return 'MEDIUM'
      if (score >= 40) return 'HIGH'
      return 'CRITICAL'
    }
    const suggested = suggestRating(pct)

    const [riskRating, setRiskRating] = useState(suggested)
    const [submitting, setSubmitting] = useState(false)

    // Single submit: save rating + approve in sequence
    const handleApprove = async () => {
      if (!riskRating) { toast.error('Please select a risk rating'); return }
      setSubmitting(true)
      try {
        await assessmentsApi.vendor.assignRiskRating(id, parseInt(taskId), riskRating)
        await assessmentsApi.vendor.cisoApprove(id, parseInt(taskId))
        toast.success(`Assessment approved — Risk: ${riskRating}`)
        onDone?.()
      } catch (e) {
        toast.error(e?.response?.data?.error?.message || 'Failed to approve')
      } finally {
        setSubmitting(false)
      }
    }

    return (
      <div className="space-y-4">
        {/* Compliance score hidden until option scoring is configured */}

        {/* Risk rating — auto-suggested, CISO can override */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-medium text-text-primary">Assign overall risk rating</p>
            {suggested && (
              <span className="text-[10px] text-text-muted bg-surface-overlay px-2 py-0.5 rounded">
                Suggested: <strong className={cn(
                  suggested === 'LOW' ? 'text-status-pass-fg' :
                  suggested === 'MEDIUM' ? 'text-status-warn-fg' :
                  suggested === 'HIGH' ? 'text-status-warn-fg' : 'text-status-fail-fg'
                )}>{suggested}</strong> based on score
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {RISK_RATINGS.map(r => (
              <button key={r.value} type="button"
                onClick={() => setRiskRating(r.value)}
                className={cn('py-2 rounded-ctl border text-xs font-medium transition-colors relative',
                  riskRating === r.value ? r.color : 'border-border text-text-muted hover:border-brand-500/30')}>
                {r.value}
                {r.value === suggested && riskRating !== r.value && (
                  <span className="absolute -top-1.5 -right-1.5 text-[8px] bg-brand-500 text-brand-on rounded-full w-3 h-3 flex items-center justify-center">✓</span>
                )}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-text-muted mt-1.5">
            Auto-suggested from score. Override if needed based on findings and context.
          </p>
        </div>

        <Button variant="primary" icon={CheckCircle2}
          onClick={handleApprove}
          loading={submitting}
          disabled={!riskRating}
          className="w-full">
          Approve consolidated review
        </Button>
      </div>
    )
  }

  if (sectionsLoading) return <div className="flex justify-center py-10"><Loader2 size={18} className="animate-spin text-text-muted"/></div>

  // mySections is populated by the backend's smart fallback:
  //   - If sections are explicitly assigned to this reviewer → returns only those.
  //   - If none assigned but reviewer has an active EVALUATE task → returns ALL sections.
  //   - If neither → returns empty (not a reviewer for this assessment).
  // So empty here genuinely means "not your assessment to review."
  if (mySections.length === 0) return (
    <div className="py-8 text-center">
      <Eye size={28} className="text-text-muted mx-auto mb-2"/>
      <p className="text-sm text-text-muted">No sections assigned to you yet.</p>
      <p className="text-xs text-text-muted mt-1">The Org CISO will assign sections to you before you can evaluate.</p>
    </div>
  )

  const reviewBannerQIds = mySections
    .flatMap(s => s.questions || [])
    .map(q => q.questionInstanceId)
    .filter(Boolean)

  // One bulk action-item request feeds every per-question banner on this page.
  // Previously each question fired its own request, so a 90-question review opened
  // with ~90 serialised round trips before any banner rendered.
  return (
    <ActionItemsBulkProvider entityType="QUESTION_RESPONSE" entityIds={reviewBannerQIds}>
    <>
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-text-muted px-0.5">
        <span>{mySections.length} section(s) assigned to you</span>
        <div className="flex items-center gap-2">
          {unanswered > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-status-fail-bg border border-status-fail-bd text-status-fail-fg">{unanswered} auto-FAIL</span>
          )}
          <span className="font-medium text-text-muted">{Object.keys(evaluations).length}/{allQs.length} evaluated</span>
        </div>
      </div>
      {mySections.map((section, idx) => {
        const containsTarget = targetQId
          ? (section.questions || []).some(q => String(q.questionInstanceId) === String(targetQId))
          : false
        const questionOffset = mySections.slice(0, idx).reduce((s, sec) => s + (sec.questions?.length || 0), 0)
        return (
          <ReviewerSectionAccordion
            key={section.sectionInstanceId}
            section={section}
            assessmentId={id}
            taskId={taskId}
            evaluations={evaluations}
            onEvaluate={handleEvaluate}
            defaultOpen={idx === 0 || containsTarget}
            onOpenDrawer={setDrawerQuestion}
            questionOffset={questionOffset}
          />
        )
      })}
    </div>
          <QuestionDrawer
        question={drawerQuestion}
        assessmentId={id}
        userSide="ORGANIZATION"
        userRole={activeTask?.actorRoleName || ''}
        mode="reviewer"
        onClose={() => setDrawerQuestion(null)}
      />
    </>
    </ActionItemsBulkProvider>
  )
}

// ─── PANEL 3: ConsolidateFindingsPanel (unchanged) ───────────────────────────
// (keep existing implementation from original AssessmentReviewPage)
function ConsolidateFindingsPanel({ assessment, taskId, onDone }) {
  const id = assessment?.assessmentId
  const [findings, setFindings] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const qc = useQueryClient()
  // overrideCompliancePct: set immediately from recalculate response while sections re-fetch
  const [overrideCompliancePct, setOverrideCompliancePct] = useState(null)

  const secs = assessment?.sections || []
  const totalQs = secs.flatMap(s => s.questions || []).length

  // Count genuine vendor answers only — exclude shell rows created by saveReviewerEval
  // for unanswered questions (those have reviewerStatus set but no responseText/selectedOption/scoreEarned).
  const isGenuineAnswer = (resp) => {
    if (!resp) return false
    if (resp.responseText?.startsWith('[FILE_UPLOADED')) return true
    if (resp.selectedOptionInstanceId != null) return true
    if (resp.selectedOptionInstanceIds?.length > 0) return true
    if (resp.responseText && resp.responseText !== '' && !resp.responseText.startsWith('[')) return true
    return false
  }
  const answeredQs = secs.flatMap(s => s.questions || []).filter(q => isGenuineAnswer(q.currentResponse)).length

  // Compute compliance % from sections data (reviewer-adjusted: PASS=full, PARTIAL=50%, FAIL=0)
  const allQsFlat = secs.flatMap(s => s.questions || [])
  const totalPoss = allQsFlat.reduce((s, q) => s + (q.weight || 1), 0)
  const totalEarned = allQsFlat.reduce((sum, q) => {
    const rs = q.currentResponse?.reviewerStatus
    const raw = q.currentResponse?.scoreEarned ?? 0
    if (!isGenuineAnswer(q.currentResponse)) return sum  // unanswered → 0
    if (rs === 'FAIL')    return sum
    if (rs === 'PARTIAL') return sum + raw * 0.5
    return sum + raw
  }, 0)
  const compliancePct = totalPoss > 0 ? Math.round(totalEarned / totalPoss * 100) : 0
  const displayPct = overrideCompliancePct ?? compliancePct

  // Submit in sequence: consolidate scores → document findings → task auto-approves
  const handleSubmit = async () => {
    if (!findings.trim()) { toast.error('Please document your findings before submitting'); return }
    setSubmitting(true)
    try {
      await assessmentsApi.vendor.consolidateScores(id, parseInt(taskId))
      await assessmentsApi.vendor.documentFindings(id, parseInt(taskId), findings)
      toast.success('Consolidated findings submitted')
      onDone?.()
    } catch (e) {
      toast.error(e?.response?.data?.error?.message || 'Failed to submit findings')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Questions answered', value: `${answeredQs}/${totalQs}` },
          { label: 'Sections',           value: secs.length },
          { label: 'Compliance score',   value: `${displayPct}%` },
        ].map(s => (
          <div key={s.label} className="rounded-ctl border border-border p-3 text-center">
            <p className="text-lg font-semibold text-text-primary">{s.value}</p>
            <p className="text-xs text-text-muted mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-text-secondary uppercase tracking-wide">
          Consolidated findings *
        </label>
        <textarea
          value={findings}
          onChange={e => setFindings(e.target.value)}
          rows={6}
          placeholder="Document key findings, risk observations, deficiencies, and recommendations…"
          className="w-full rounded-ctl border border-border glass-field px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"
        />
        <p className="text-[11px] text-text-muted">
          Submitting will consolidate all section scores and document your findings.
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          variant="primary"
          icon={Send}
          onClick={handleSubmit}
          loading={submitting}
          disabled={!findings.trim()}
          className="flex-1">
          Submit consolidated findings
        </Button>
        <Button
          variant="secondary"
          icon={RefreshCw}
          onClick={async () => {
            try {
              const result = await assessmentsApi.vendor.recalculateScores(id, parseInt(taskId))
              const r = result?.data ?? result
              toast.success(`Scores recalculated — ${r?.compliancePct ?? 0}% compliance (${r?.responsesUpdated ?? 0} responses updated)`)
              setOverrideCompliancePct(r?.compliancePct ?? 0)
              await qc.invalidateQueries({ queryKey: ['assessment-review', id] })
              await qc.invalidateQueries({ queryKey: ['reviewer-my-sections-v2', id] })
              await qc.invalidateQueries({ queryKey: ['assessment-report', id] })
            } catch (e) {
              toast.error('Failed to recalculate')
            }
          }}
          title="Re-derive normalised scores for all responses, then consolidate">
          Recalculate
        </Button>
      </div>
    </div>
  )
}

// ─── PANEL 4: FinalSignOffPanel ──────────────────────────────────────────────
function FinalSignOffPanel({ assessment, taskId, onApprove, onSendBack, acting, canSendBack }) {
  const [remarks, setRemarks] = useState('')
  const riskRating   = assessment?.riskRating
  const openRemed    = assessment?.openRemediationCount ?? 0
  const secs         = assessment?.sections || []

  const RISK_COLOR = {
    LOW:      'text-status-pass-fg  bg-status-pass-bg  border-status-pass-bd',
    MEDIUM:   'text-status-warn-fg  bg-status-warn-bg  border-status-warn-bd',
    HIGH:     'text-status-warn-fg bg-status-warn-bg border-status-warn-bd',
    CRITICAL: 'text-status-fail-fg    bg-status-fail-bg    border-status-fail-bd',
  }

  return (
    <div className="space-y-4">
      {/* Summary before final sign-off */}
      <div className="rounded-card border border-border glass-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border">
          <p className="text-xs font-medium text-text-muted uppercase tracking-wide">Assessment summary</p>
        </div>
        <div className="grid grid-cols-3 divide-x divide-border">
          <div className="px-4 py-3 text-center">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-1">Risk Rating</p>
            {riskRating
              ? <span className={cn('text-xs font-bold px-2.5 py-1 rounded border uppercase', RISK_COLOR[riskRating] || 'border-border text-text-muted')}>{riskRating}</span>
              : <span className="text-xs text-text-muted italic">Not rated</span>}
          </div>
          <div className="px-4 py-3 text-center">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-1">Open Remediations</p>
            <p className={cn('text-lg font-semibold', openRemed > 0 ? 'text-status-warn-fg' : 'text-status-pass-fg')}>{openRemed}</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-1">Sections reviewed</p>
            <p className="text-lg font-semibold text-text-primary">{secs.length}</p>
          </div>
        </div>
      </div>

      {openRemed > 0 && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-card bg-status-warn-bg border border-status-warn-bd text-[11px] text-status-warn-fg">
          <AlertTriangle size={13} className="shrink-0 mt-0.5"/>
          <span>{openRemed} open remediation item{openRemed !== 1 ? 's' : ''} — sign-off is non-blocking but these should be tracked.</span>
        </div>
      )}

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-text-secondary uppercase tracking-wide">Remarks (optional)</label>
        <textarea value={remarks} onChange={e => setRemarks(e.target.value)} rows={3}
          placeholder="Add any final sign-off remarks…"
          className="w-full rounded-ctl border border-border glass-field px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"/>
      </div>
      <div className="flex gap-2">
        {canSendBack && (
          <Button variant="ghost" icon={CornerDownLeft} onClick={() => onSendBack(remarks)} loading={acting} className="flex-1">Send back</Button>
        )}
        <Button variant="primary" icon={CheckCircle2} onClick={() => onApprove(remarks)} loading={acting} className="flex-1">Final sign-off</Button>
      </div>
    </div>
  )
}

// ─── AssignOrgCisoPanel (unchanged from original) ────────────────────────────
function AssignOrgCisoPanel({ assessment, taskId, onDone }) {
  const id = assessment?.assessmentId
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const { data: usersData } = useOrgUsers(taskId, search)
  const users = Array.isArray(usersData) ? usersData : (usersData?.items || usersData?.data || [])
  const qc = useQueryClient()
  const { mutate: confirm, isPending } = useMutation({
    mutationFn: () => assessmentsApi.vendor.assignOrgCiso(id, parseInt(taskId)),
    onSuccess: () => { toast.success('Org CISO assigned'); qc.invalidateQueries({ queryKey: ['my-tasks'] }); onDone?.() },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })
  return (
    <div className="space-y-4">
      <p className="text-xs text-text-muted">Select the Org CISO who will lead the review.</p>
      <div className="rounded-ctl border border-border bg-surface-raised px-3 py-2">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or email (min 2 chars)…"
          className="w-full text-sm bg-transparent text-text-primary placeholder:text-text-muted focus:outline-none"/>
      </div>
      <div className="flex flex-wrap gap-2">
        {users.map(u => {
          const uid = u.id || u.userId; const name = u.fullName || u.email
          return (
            <button key={uid} type="button" onClick={() => setSelected({ id: uid, name })}
              className={cn('text-xs px-3 py-1.5 rounded-ctl border transition-colors',
                selected?.id === uid ? 'bg-brand-500/15 border-brand-500/40 text-brand-ink font-medium' : 'border-border text-text-secondary hover:border-brand-500/30')}>
              {name}
            </button>
          )
        })}
      </div>
      {selected && <div className="flex items-center gap-2 p-2.5 rounded-ctl bg-status-pass-bg border border-status-pass-bd"><CheckCircle2 size={13} className="text-status-pass-fg"/><span className="text-xs text-status-pass-fg">{selected.name} selected</span></div>}
      <Button variant="primary" onClick={confirm} loading={isPending} disabled={!selected} className="w-full">Confirm Org CISO assignment</Button>
    </div>
  )
}

// ─── ReportVersionPanel ───────────────────────────────────────────────────────

function ReportVersionPanel({ assessmentId, assessment }) {
  const { data: reports = [], isLoading } = useReportVersions(assessmentId)
  const qc = useQueryClient()
  const { mutate: generate, isPending: generating } = useMutation({
    mutationFn: (remarks) => reviewApi.generateReport(assessmentId, remarks),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['report-versions', assessmentId] }); toast.success('New report version generated') },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Failed'),
  })

  // Compute summary from live assessment data (always available, even before PDF is generated)
  const secs        = assessment?.sections || []
  const totalPoss   = secs.flatMap(s => s.questions || []).reduce((a, q) => a + (q.weight || 1), 0)
  const totalEarned = assessment?.progress?.totalEarnedScore || 0
  const pct         = totalPoss > 0 ? Math.round((totalEarned / totalPoss) * 100) : 0
  const riskRating  = assessment?.riskRating || null
  const openRemed   = assessment?.openRemediationCount || 0

  const RISK_COLOR = {
    LOW:      'text-status-pass-fg bg-status-pass-bg border-status-pass-bd',
    MEDIUM:   'text-status-warn-fg bg-status-warn-bg border-status-warn-bd',
    HIGH:     'text-status-warn-fg bg-status-warn-bg border-status-warn-bd',
    CRITICAL: 'text-status-fail-fg   bg-status-fail-bg   border-status-fail-bd',
  }

  if (isLoading) return <div className="py-4 flex justify-center"><Loader2 size={14} className="animate-spin text-text-muted"/></div>

  return (
    <div className="space-y-4">
      {/* Live assessment summary — always shown so CISO can review before sign-off */}
      <div className="rounded-card border border-border glass-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <p className="text-sm font-semibold text-text-primary">Assessment summary</p>
          <span className="text-[10px] text-text-muted">Live data</span>
        </div>
        <div className="grid grid-cols-2 gap-px bg-border">
          {/* Compliance score — hidden until scoring is configured
          <div className="bg-surface-raised px-4 py-3">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-0.5">Compliance score</p>
            <div className="flex items-baseline gap-1.5">
              <span className={cn('text-2xl font-bold',
                pct >= 80 ? 'text-status-pass-fg' : pct >= 60 ? 'text-status-warn-fg' : 'text-status-fail-fg')}>
                {pct}%
              </span>
              <span className="text-xs text-text-muted">{totalEarned.toFixed(1)} / {totalPoss} pts</span>
            </div>
          </div> */}
          {/* Risk rating */}
          <div className="bg-surface-raised px-4 py-3">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-0.5">Risk rating</p>
            {riskRating
              ? <span className={cn('inline-block mt-1 text-sm font-bold px-3 py-1 rounded border uppercase',
                  RISK_COLOR[riskRating] || 'text-text-secondary border-border')}>{riskRating}</span>
              : <span className="text-sm text-text-muted italic">Not yet assigned</span>
            }
          </div>
          {/* Open items */}
          <div className="bg-surface-raised px-4 py-3">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-0.5">Open remediations</p>
            <p className={cn('text-xl font-semibold mt-0.5',
              openRemed > 0 ? 'text-status-warn-fg' : 'text-status-pass-fg')}>
              {openRemed}
              <span className="text-xs font-normal text-text-muted ml-1">{openRemed === 0 ? 'All clear' : 'pending'}</span>
            </p>
          </div>
          {/* Status */}
          <div className="bg-surface-raised px-4 py-3">
            <p className="text-[10px] text-text-muted uppercase tracking-wide mb-0.5">Assessment status</p>
            <p className="text-sm font-medium text-text-primary mt-0.5 capitalize">
              {assessment?.status?.toLowerCase().replace('_', ' ') || '—'}
            </p>
          </div>
        </div>
      </div>

      {/* PDF report versions — shown when real PDFs exist */}
      {reports.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-text-primary">{reports.length} PDF report version{reports.length !== 1 ? 's' : ''}</p>
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => generate('')} loading={generating}>Re-generate</Button>
          </div>
          {reports.map(r => (
            <div key={r.reportId} className="rounded-card border border-border overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono bg-surface px-2 py-0.5 rounded border border-border text-text-secondary">v{r.reportVersion}</span>
                  <div>
                    <p className="text-xs font-medium text-text-primary">
                      {r.triggerEvent === 'INITIAL' ? 'Initial report' : r.triggerEvent === 'REMEDIATION_CLOSED' ? 'Post-remediation' : 'Manual'}
                    </p>
                    <p className="text-[10px] text-text-muted">{formatDate(r.generatedAt)} · {r.generatedByName}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs font-medium text-text-primary">{r.compliancePct?.toFixed(1)}%</p>
                    <p className="text-[10px] text-text-muted">{r.riskRating || '—'}</p>
                  </div>
                  {r.openRemediationCount > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-status-warn-bg border border-status-warn-bd text-status-warn-fg">{r.openRemediationCount} open</span>
                  )}
                  {r.downloadUrl
                    ? <a href={r.downloadUrl} target="_blank" rel="noopener noreferrer"><Button size="xs" variant="ghost" icon={Download}>PDF</Button></a>
                    : <Button size="xs" variant="ghost" icon={Download} disabled>PDF pending</Button>
                  }
                </div>
              </div>
              {r.remarks && <div className="px-4 py-2 border-t border-border text-[10px] text-text-muted bg-surface-overlay/30">{r.remarks}</div>}
            </div>
          ))}
        </div>
      )}

      {/* PDF versions appear here once a PDF generator is wired into GenerateAssessmentReportAction */}
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function AssessmentReviewPage() {
  const { id }         = useParams()
  const navigate       = useNavigate()
  const [urlParams]    = useSearchParams()
  const targetQId      = urlParams.get('questionInstanceId')
  const isReadonly     = urlParams.get('readonly') === '1'
  const qc             = useQueryClient()

  const roles      = useSelector(selectRoles)
  // Send Back is a nuclear step rollback — only ORG_ADMIN / ORG_OWNER
  const canSendBack = roles?.some(r => ['ORG_ADMIN','ORG_OWNER'].includes(r.name || r.roleName || ''))

  const { data: myTasks = [], isLoading: tasksLoading } = useMyTasks({})

  // FIX: match by artifactId (= assessmentId, the value in the URL) NOT entityId (= vendorId).
  // entityId on a VENDOR workflow task is the vendor's ID, not the assessment ID.
  // artifactId is resolved by VendorAssessmentEntityResolver → VendorAssessment.id.
  const isActiveStatus = (s) => s === 'PENDING' || s === 'IN_PROGRESS'
  // readonly=1: skip task resolution so read-only APPROVE panel always shows
  // (used when navigating from Reports page to avoid showing active sign-off panel)
  const actorTask  = isReadonly ? null : (myTasks.find(t =>
    isActiveStatus(t.status) &&
    String(t.artifactId) === String(id) &&
    t.taskRole === 'ACTOR'
  ) || null)
  const assignerTask = isReadonly ? null : (myTasks.find(t =>
    isActiveStatus(t.status) &&
    String(t.artifactId) === String(id) &&
    t.taskRole === 'ASSIGNER'
  ) || null)
  const activeTask = actorTask || assignerTask

  // Prefer live-resolved taskId from inbox; fall back to URL param
  const taskId      = activeTask?.id ? String(activeTask.id) : urlParams.get('taskId')
  const stepAction  = actorTask?.resolvedStepAction || 'APPROVE'
  const panelConfig = resolveOrgPanel(actorTask?.actorRoleName, stepAction)

  const { data: assessment, isLoading } = useAssessment(id)
  const { data: sections = [] }         = useCompoundTaskProgress(taskId ? Number(taskId) : null)

  // Scroll to specific question when questionInstanceId is in URL (from action item "Go to item")
  useEffect(() => {
    if (!targetQId) return
    const tryScroll = (attempts = 0) => {
      const el = document.querySelector(`[data-qi="${targetQId}"]`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('ring-2', 'ring-brand-500/60', 'ring-offset-1')
        setTimeout(() => el.classList.remove('ring-2', 'ring-brand-500/60', 'ring-offset-1'), 3000)
      } else if (attempts < 20) {
        setTimeout(() => tryScroll(attempts + 1), 300)
      }
    }
    tryScroll()
  }, [targetQId])

  const [actionModal, setActionModal]   = useState(null)
  const [modalRemarks, setModalRemarks] = useState('')
  const [showReports, setShowReports]   = useState(false)
  // Accordion open/close for the read-only APPROVE/observer panel
  const [openSections, setOpenSections] = useState({})
  const toggleSection = (key) => setOpenSections(s => ({ ...s, [key]: !s[key] }))

  const { mutate: performAction, isPending: acting } = useMutation({
    mutationFn: (data) => workflowsApi.tasks.action(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-tasks'] }); toast.success('Action submitted'); navigate('/workflow/inbox') },
    onError: (e) => toast.error(e?.response?.data?.error?.message || 'Action failed'),
  })

  const doAction = (type, remarks) => {
    if (!taskId) { toast.error('Open from your task inbox'); return }
    performAction({ taskInstanceId: parseInt(taskId), actionType: type, remarks })
  }

  const onPanelDone = () => {
    qc.invalidateQueries({ queryKey: ['my-tasks'] })
    qc.invalidateQueries({ queryKey: ['compound-progress', taskId ? Number(taskId) : null] })
    toast.success('Section complete')
  }

  if (isLoading || tasksLoading) return <div className="flex items-center justify-center min-h-screen"><Loader2 size={24} className="animate-spin text-text-muted"/></div>
  if (!assessment) return <div className="p-6 text-center text-text-muted text-sm">Assessment not found.</div>

  const canAct = !!actorTask && !!taskId
  const isCompleted = assessment.status === 'COMPLETED'

  return (
    <div className="min-h-screen bg-background-tertiary">
      {/* Header */}
      <div className="bg-surface border-b border-border px-6 py-4 flex items-center gap-4">
        <button onClick={() => navigate(-1)} className="text-text-muted hover:text-text-primary transition-colors"><ArrowLeft size={18}/></button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-base font-semibold text-text-primary truncate">{panelConfig.title} — {assessment.templateName || 'Assessment'}</h1>
            {sections.length > 0 && <CompoundTaskBadge sections={sections}/>}
            {isCompleted && <span className="text-[10px] px-2 py-0.5 rounded bg-status-pass-bg border border-status-pass-bd text-status-pass-fg font-medium">COMPLETED</span>}
          </div>
          <p className="text-xs text-text-muted">
            {assessment.vendorName}
            {taskId && <> · Task #{taskId}</>}
            {assessment.openRemediationCount > 0 && <span className="ml-2 text-status-warn-fg">{assessment.openRemediationCount} open remediation(s)</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Report summary — always visible to org users so CISO can review before sign-off */}
          <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => setShowReports(s => !s)}>
            {showReports ? 'Hide report' : 'Assessment report'}
          </Button>
          {canAct && panelConfig.panel === 'APPROVE' && (
            <>
              {canSendBack && (
                <Button size="sm" variant="ghost" icon={CornerDownLeft} onClick={() => { setModalRemarks(''); setActionModal('send_back') }}>Send back</Button>
              )}
              <Button size="sm" variant="danger" icon={XCircle} onClick={() => { setModalRemarks(''); setActionModal('reject') }}>Reject</Button>
              <Button size="sm" variant="primary" icon={CheckCircle2} onClick={() => { setModalRemarks(''); setActionModal('approve') }}>Approve</Button>
            </>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        {sections.length > 0 && <CompoundTaskProgress sections={sections}/>}

        {/* Report versions panel */}
        {showReports && (
          <Card><CardHeader title="Assessment report"/><CardBody><ReportVersionPanel assessmentId={id} assessment={assessment}/></CardBody></Card>
        )}

        {/* Step panel */}
        {canAct && panelConfig.panel !== 'APPROVE' && (
          <Card>
            <CardHeader title={panelConfig.title}/>
            <CardBody>
              {panelConfig.panel === 'ASSIGN_CISO'     && <AssignOrgCisoPanel    assessment={assessment} taskId={taskId} onDone={onPanelDone}/>}
              {panelConfig.panel === 'ASSIGN_SECTIONS' && <AssignReviewersPanel  assessment={assessment} taskId={taskId} onDone={onPanelDone}/>}
              {(panelConfig.panel === 'EVALUATE' || panelConfig.panel === 'CISO_APPROVE') && (
                <EvaluateQuestionsPanel assessment={assessment} taskId={taskId} activeTask={actorTask} onDone={onPanelDone} targetQId={targetQId}/>
              )}
              {panelConfig.panel === 'REVIEW'      && <ConsolidateFindingsPanel assessment={assessment} taskId={taskId} onDone={onPanelDone}/>}
              {panelConfig.panel === 'ACKNOWLEDGE' && (
                <FinalSignOffPanel assessment={assessment} taskId={taskId} acting={acting} canSendBack={canSendBack}
                  onApprove={(r) => doAction('APPROVE', r)} onSendBack={(r) => doAction('SEND_BACK', r)}/>
              )}
            </CardBody>
          </Card>
        )}

        {/* Read-only assessment view for APPROVE / observer steps — collapsible */}
        {panelConfig.panel === 'APPROVE' && (assessment.sections || []).map((sec, i) => {
          const secKey = sec.sectionInstanceId ?? i
          const isOpen = openSections[secKey] !== false  // default open
          const answered = (sec.questions || []).filter(q => q.currentResponse).length
          const total    = (sec.questions || []).length
          return (
            <div key={secKey} className="bg-surface rounded-card border border-border overflow-hidden">
              <button
                onClick={() => toggleSection(secKey)}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-overlay/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <FileText size={14} className="text-text-muted flex-shrink-0"/>
                  <div className="text-left">
                    <p className="text-sm font-medium text-text-primary">{sec.sectionName}</p>
                    <p className="text-xs text-text-muted mt-0.5">{answered}/{total} answered</p>
                  </div>
                </div>
                {isOpen
                  ? <ChevronDown size={14} className="text-text-muted flex-shrink-0"/>
                  : <ChevronRight size={14} className="text-text-muted flex-shrink-0"/>}
              </button>
              {isOpen && (
                <div className="border-t border-border px-5 divide-y divide-border">
                  {(sec.questions || []).map(q => {
                    const resp = q.currentResponse
                    const multiIds = (resp?.selectedOptionInstanceIds?.length
                      ? resp.selectedOptionInstanceIds : []).map(Number)
                    return (
                      <div key={q.questionInstanceId} data-qi={q.questionInstanceId}
                        className="py-3.5 rounded transition-all duration-500">
                        <div className="flex items-start gap-2">
                          <span className="text-xs font-mono text-text-muted pt-0.5 flex-shrink-0 w-5">{q.orderNo}.</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-text-primary mb-1.5">{q.questionText}</p>
                            {resp ? (
                              <div className="space-y-1">
                                {resp.responseText && !resp.responseText.startsWith('[') && (
                                  <div className="px-3 py-2 rounded-ctl bg-surface-overlay border border-border">
                                    <p className="text-xs text-text-secondary leading-relaxed">{resp.responseText}</p>
                                  </div>
                                )}
                                {(resp.selectedOptionInstanceId || multiIds.length > 0) && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {(q.options || []).map(o => {
                                      const sel = multiIds.length
                                        ? multiIds.includes(Number(o.optionInstanceId))
                                        : Number(o.optionInstanceId) === Number(resp.selectedOptionInstanceId)
                                      return (
                                        <span key={o.optionInstanceId}
                                          className={cn('text-xs px-2.5 py-1 rounded border',
                                            sel ? 'bg-brand-500/10 border-brand-500/30 text-brand-ink font-medium'
                                                : 'border-border text-text-muted opacity-40')}>
                                          {o.optionValue}
                                        </span>
                                      )
                                    })}
                                  </div>
                                )}
                                {resp.answeredByName && (
                                  <p className="text-[10px] text-text-muted">Answered by {resp.answeredByName}</p>
                                )}
                                {resp.reviewerStatus && resp.reviewerStatus !== 'PENDING' && (
                                  <span className={cn(
                                    'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border font-medium',
                                    resp.reviewerStatus === 'PASS'    && 'bg-status-pass-bg border-status-pass-bd text-status-pass-fg',
                                    resp.reviewerStatus === 'PARTIAL' && 'bg-status-warn-bg border-status-warn-bd text-status-warn-fg',
                                    resp.reviewerStatus === 'FAIL'    && 'bg-status-fail-bg border-status-fail-bd text-status-fail-fg',
                                  )}>{resp.reviewerStatus}</span>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-text-muted italic">Not answered</p>
                            )}
                          </div>
                        </div>
                        {/* Action items (remediations/clarifications) for this question */}
                        <RemediationActionBanner questionInstanceId={q.questionInstanceId} assessmentId={id}/>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Approve/Reject/SendBack modal */}
      <Modal open={!!actionModal} onClose={() => setActionModal(null)}
        title={actionModal === 'approve' ? 'Approve review' : actionModal === 'reject' ? 'Reject assessment' : 'Send back'}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            {actionModal === 'approve' ? 'This will advance the workflow to the next step.'
              : actionModal === 'reject' ? 'This will reject the assessment. The vendor will need to resubmit.'
              : 'Send this assessment back for revision.'}
          </p>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-secondary uppercase tracking-wide">
              Remarks {actionModal !== 'approve' && <span className="text-status-fail-fg">*</span>}
            </label>
            <textarea rows={3} value={modalRemarks} onChange={e => setModalRemarks(e.target.value)}
              placeholder="Add remarks…"
              className="w-full rounded-ctl border border-border glass-field px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"/>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setActionModal(null)}>Cancel</Button>
            <Button variant={actionModal === 'approve' ? 'primary' : 'danger'} loading={acting}
              disabled={actionModal !== 'approve' && !modalRemarks.trim()}
              onClick={() => { doAction(actionModal === 'approve' ? 'APPROVE' : actionModal === 'reject' ? 'REJECT' : 'SEND_BACK', modalRemarks); setActionModal(null) }}>
              {actionModal === 'approve' ? 'Approve' : actionModal === 'reject' ? 'Reject' : 'Send back'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}