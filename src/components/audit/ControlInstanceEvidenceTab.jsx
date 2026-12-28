/**
 * ControlInstanceEvidenceTab
 *
 * Two-track evidence model with role-aware layout:
 *
 * AUDITEE (audit:control:submit-evidence):
 *   - Sees WHAT to upload, derived from the tests mapped to this control
 *   - Uploads manual evidence files
 *   - Sees automated integration checks (read-only)
 *
 * AUDITOR (audit:control:record-test-result):
 *   - Reviews auditee evidence (read-only)
 *   - Uploads own test documentation / work papers
 *   - Sees automated integration checks
 *   - Can accept/reject automated evidence
 *   - Records results and work papers from the Fieldwork tab
 *
 * Evidence requirements
 * ---------------------
 * Two sources, in precedence order:
 *   1. control.evidenceGuidanceSnapshot - authored on the library control and
 *      frozen at engagement creation. One requirement per line.
 *   2. the mapped AuditTestInstance rows, each carrying their own
 *      evidenceGuidanceSnapshot - the original source, kept as a fallback so
 *      engagements created before control-level guidance existed are unchanged.
 *
 * When (1) is present the tests query is not needed for this panel, but it is
 * still issued because ControlInstanceTestsTab and Fieldwork share the cache
 * key - skipping it here would just move the fetch to the next tab.
 *
 * Deliberately NOT shown to auditees:
 *   testProcedureSnapshot - auditor methodology (sampling, reperformance).
 *     Handing it over invites evidence assembled to satisfy the procedure
 *     rather than reflecting what happened. Flip AUDITEE_SEES_TEST_PROCEDURE
 *     below if your internal-audit practice differs.
 *   testResult / testerNotes - auditor conclusions, mid-fieldwork.
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Zap, Paperclip, CheckCircle2, Clock, XCircle,
  RefreshCw, FlaskConical, Info, Lock, ExternalLink, Link2,
  ListChecks, CalendarClock,
} from 'lucide-react'
import api            from '../../config/axios.config'
import EvidenceUploader from '../ui/EvidenceUploader'
import { DocumentPreviewDrawer } from '../ui/DocumentPreviewDrawer'
import { cn }         from '../../lib/cn'
import { AutomationPayloadView } from './AutomationPayloadView'
import toast          from 'react-hot-toast'
import { EvidencePeriodPanel } from './AuditPeriodPanels'
import { LibraryRequestsPanel } from '../evidence/EvidenceLibraryPanels'

/** Show auditors' test procedures to auditees. Off - see the header comment. */
const AUDITEE_SEES_TEST_PROCEDURE = false

// ── Status badge ──────────────────────────────────────────────────────────────
const STATUS_CFG = {
  AUTOMATION_VERIFIED: { icon: CheckCircle2, color: 'text-status-pass-fg',   bg: 'bg-status-pass-bg',    label: 'Verified'        },
  ACCEPTED:            { icon: CheckCircle2, color: 'text-status-pass-fg',   bg: 'bg-status-pass-bg',    label: 'Accepted'        },
  PENDING_REVIEW:      { icon: Clock,        color: 'text-status-warn-fg',   bg: 'bg-status-warn-bg',    label: 'Pending review'  },
  REJECTED:            { icon: XCircle,      color: 'text-status-fail-fg',     bg: 'bg-status-fail-bg',      label: 'Rejected'        },
  EXPIRED:             { icon: RefreshCw,    color: 'text-text-muted',  bg: 'bg-surface-overlay', label: 'Expired'         },
}

// A later run of the same integration check replaced this one (EXPIRED with the
// note EvidenceReuseEngine.SUPERSEDED_NOTE).
const isSuperseded = (link) => link?.status === 'EXPIRED' && (link.reviewerNote || '').startsWith('Superseded')

function StatusBadge({ status, superseded }) {
  const cfg = superseded
    ? { icon: RefreshCw, color: 'text-text-muted', bg: 'bg-surface-overlay', label: 'Superseded' }
    : STATUS_CFG[status] || STATUS_CFG.PENDING_REVIEW
  const Icon = cfg.icon
  return (
    <span className={cn(
      'inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full font-medium',
      cfg.color, cfg.bg
    )}>
      <Icon size={8} />{cfg.label}
    </span>
  )
}

// ── Section card wrapper ──────────────────────────────────────────────────────
function Section({ icon: Icon, label, accent, badge, locked, children }) {
  return (
    <div className={cn(
      'border rounded-card overflow-hidden',
      accent ? 'border-brand-500/25' : locked ? 'border-border/40' : 'border-border'
    )}>
      <div className={cn(
        'flex items-center gap-2 px-3 py-2 border-b',
        accent ? 'bg-brand-500/5 border-brand-500/20'
               : locked ? 'bg-surface-overlay/30 border-border/30'
               : 'bg-surface-overlay/40 border-border/40'
      )}>
        <div className={cn(
          'flex items-center justify-center w-5 h-5 rounded',
          accent ? 'bg-brand-500/15 text-brand-ink'
                 : locked ? 'bg-surface-overlay text-text-muted border border-border/50'
                 : 'bg-surface text-text-secondary border border-border'
        )}>
          {locked ? <Lock size={9} /> : <Icon size={10} />}
        </div>
        <span className={cn(
          'text-[11px] font-semibold',
          accent ? 'text-brand-ink' : locked ? 'text-text-muted' : 'text-text-secondary'
        )}>
          {label}
        </span>
        {locked && (
          <span className="text-[9px] text-text-muted ml-1">— read only</span>
        )}
        {badge != null && (
          <span className={cn(
            'ml-auto text-[9px] px-1.5 py-0.5 rounded-full font-medium',
            accent ? 'bg-brand-500/15 text-brand-ink' : 'bg-surface-overlay text-text-muted'
          )}>
            {badge}
          </span>
        )}
      </div>
      <div className="p-3">{children}</div>
    </div>
  )
}

// ── Automated evidence row ────────────────────────────────────────────────────
function AutomatedRow({ link, onAccept, onReject, canReview }) {
  const [open, setOpen] = useState(false)

  // Evidence fields are flat on the link (EvidenceLinkResponse), not nested
  // under `record` — the nested shape was never sent by the API.
  return (
    <div className="flex items-start gap-3 py-2.5 border-b border-border/20 last:border-0">
      <Zap size={12} className="shrink-0 mt-0.5 text-brand-ink" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-text-primary truncate">
          {link.evidenceTitle || `Integration check #${link.evidenceRecordId}`}
        </p>
        {link.automationMessage && (
          <p className="text-[10px] text-text-muted mt-0.5">{link.automationMessage}</p>
        )}
        <div className="flex items-center gap-2 mt-1.5">
          <StatusBadge status={link.status} superseded={isSuperseded(link)} />
          {link.status === 'PENDING_REVIEW' && (
            <span className="text-[9px] text-status-warn-fg">Check failed</span>
          )}
          {link.collectedAt && (
            <span className="text-[9px] text-text-muted">
              {new Date(link.collectedAt).toLocaleDateString('en-GB', {
                day: '2-digit', month: 'short', year: 'numeric',
              })}
            </span>
          )}
          {link.integrationKey && (
            <span className="text-[9px] text-text-muted uppercase tracking-wide">
              via {link.integrationKey.replace('_', ' ')}
            </span>
          )}
          {link.rawPayload && (
            <button
              onClick={() => setOpen(v => !v)}
              className="text-[9px] text-brand-ink hover:underline"
            >
              {open ? 'Hide collected evidence' : 'View collected evidence'}
            </button>
          )}
        </div>

        {open && link.rawPayload && (
          <div className="mt-2 pt-2 border-t border-border/30">
            <AutomationPayloadView payload={link.rawPayload} />
          </div>
        )}
      </div>
      {canReview && link.status === 'PENDING_REVIEW' && (
        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          <button onClick={() => onAccept(link.id)}
            title="Accept this result as evidence for the control (an exception you are documenting) — the control counts as having evidence"
            className="text-[9px] px-2 py-0.5 rounded-ctl bg-status-pass-bg text-status-pass-fg hover:bg-status-pass-bg font-medium">
            Accept as exception
          </button>
          <button onClick={() => onReject(link.id)}
            title="Reject: this failed result is not evidence for the control"
            className="text-[9px] px-2 py-0.5 rounded-ctl bg-status-fail-bg text-status-fail-fg hover:bg-status-fail-bg font-medium">
            Reject
          </button>
        </div>
      )}
    </div>
  )
}

// ── How-it-works guide ────────────────────────────────────────────────────────

/**
 * Split evidence guidance into items.
 *
 * Newlines are the intended separator, but guidance pasted from Word or from a
 * rendered HTML list arrives with them stripped:
 *
 *   "1. Context of Organization Document2. SWOT/PESTLE Analysis3. ..."
 *
 * Splitting on newlines alone turned that into ONE item — a single bullet
 * containing the whole list. So when a line still holds several "N." markers,
 * split on those too.
 *
 * Leading bullets AND numbering are stripped either way, or the rendered bullet
 * sits next to the author's own "1." and every item looks double-numbered.
 */
export function parseGuidanceItems(raw) {
  if (!raw) return []

  const lines = String(raw).split(/\r?\n/).flatMap(line => {
    const t = line.trim()
    if (!t) return []
    // Two or more "N." markers on one line means the newlines were lost.
    // Split BEFORE each marker that is not at the very start.
    const markers = t.match(/\d+[.)]\s*/g) || []
    if (markers.length >= 2) {
      return t.split(/(?=\d+[.)]\s)/).map(p => p.trim()).filter(Boolean)
    }
    return [t]
  })

  return lines
    .map(l => l.replace(/^[-•*\u2022]\s*/, '')       // bullet characters
               .replace(/^\d+[.)]\s*/, '')            // "1." / "1)" numbering
               .trim())
    .filter(Boolean)
}
// auditorView: same guidance, read as a checklist to judge evidence AGAINST
// rather than instructions to follow. Suppresses the upload how-to steps and
// retitles the panel — an auditor is not being told to upload anything.
function AuditeeGuide({ controlInstanceId, control, auditorView = false }) {
  // Shares the ['ctrl-inst-tests', id] key with ControlInstanceTestsTab and the
  // Fieldwork tab, so switching tabs hits cache instead of refetching.
  const { data, isLoading } = useQuery({
    queryKey: ['ctrl-inst-tests', controlInstanceId],
    queryFn: () => api.get(`/v1/audit/control-instances/${controlInstanceId}/tests`),
    enabled: !!controlInstanceId,
    staleTime: 60 * 1000,
  })

  const rows = Array.isArray(data) ? data : (data?.data?.data || data?.data || [])
  const requirements = rows.filter(r =>
    (r.evidenceGuidanceSnapshot && r.evidenceGuidanceSnapshot.trim()) ||
    (AUDITEE_SEES_TEST_PROCEDURE && r.testProcedureSnapshot))

  const dueDate = control?.evidenceDueDate

  // Free text, one requirement per line. Leading bullet characters are stripped
  // so guidance pasted from a Word checklist does not render a double bullet.
  const ownItems = parseGuidanceItems(control?.evidenceGuidanceSnapshot)

  const HowTo = () => (
    <div className="space-y-1.5">
      {[
        ['1', 'Upload evidence', 'Attach files that prove this control is operating effectively — policies, screenshots, reports, sign-off logs.'],
        ['2', 'Submit evidence', 'Once all files are ready, click "Submit evidence" at the top of the page to hand this control to the auditor for review.'],
        ['3', 'Automated checks', 'If integrations are configured, real-time evidence may also appear below automatically.'],
      ].map(([n, title, desc]) => (
        <div key={n} className="flex items-start gap-2">
          <span className="shrink-0 mt-0.5 w-4 h-4 rounded-full bg-brand-500/15 text-brand-ink text-[8px] font-bold flex items-center justify-center">{n}</span>
          <span><span className="font-medium text-text-primary">{title}</span> — {desc}</span>
        </div>
      ))}
    </div>
  )

  // Control-level guidance wins. Matches the server precedence in
  // AuditInstanceController.getControlInstance, so the Overview tab and this
  // panel can never disagree about what the auditee was asked for.
  if (ownItems.length) {
    return (
      <div className="rounded-card border border-brand-500/20 bg-brand-500/5 p-3.5 mb-4">
        <div className="flex items-start gap-2.5">
          <ListChecks size={13} className="shrink-0 text-brand-ink mt-0.5" />
          <div className="flex-1 min-w-0 space-y-2 text-[11px] text-text-secondary leading-relaxed">

            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-medium text-text-primary">{auditorView ? 'What the auditee was asked to provide' : 'What to upload for this control'}</p>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-brand-500/15 text-brand-ink font-medium">
                {ownItems.length} {ownItems.length === 1 ? 'item' : 'items'}
              </span>
              {dueDate && (
                <span className="inline-flex items-center gap-1 text-[9px] text-status-warn-fg ml-auto">
                  <CalendarClock size={9} />
                  due {new Date(dueDate).toLocaleDateString('en-GB', {
                    day: '2-digit', month: 'short', year: 'numeric',
                  })}
                </span>
              )}
            </div>

            {control?.descriptionSnapshot && (
              <p className="text-text-secondary">{control.descriptionSnapshot}</p>
            )}

            <ul className="space-y-1.5">
              {ownItems.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="shrink-0 mt-[5px] w-1.5 h-1.5 rounded-full bg-brand-500/50" />
                  <p className="text-text-primary min-w-0">{item}</p>
                </li>
              ))}
            </ul>

            {!auditorView && (
              <div className="pt-2 border-t border-brand-500/15">
                <HowTo />
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // No published guidance yet — keep the original how-to so the panel is never
  // emptier than it was before.
  if (isLoading || !requirements.length) {
    return (
      <div className="rounded-card border border-brand-500/20 bg-brand-500/5 p-3.5 mb-4">
        <div className="flex items-start gap-2.5">
          <Info size={13} className="shrink-0 text-brand-ink mt-0.5" />
          <div className="space-y-2 text-[11px] text-text-secondary leading-relaxed">
            <p className="font-medium text-text-primary">How to submit evidence for this control</p>
            {control?.descriptionSnapshot && (
              <p className="text-text-secondary">{control.descriptionSnapshot}</p>
            )}
            <HowTo />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-card border border-brand-500/20 bg-brand-500/5 p-3.5 mb-4">
      <div className="flex items-start gap-2.5">
        <ListChecks size={13} className="shrink-0 text-brand-ink mt-0.5" />
        <div className="flex-1 min-w-0 space-y-2 text-[11px] text-text-secondary leading-relaxed">

          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium text-text-primary">What to upload for this control</p>
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-brand-500/15 text-brand-ink font-medium">
              {requirements.length} {requirements.length === 1 ? 'requirement' : 'requirements'}
            </span>
            {dueDate && (
              <span className="inline-flex items-center gap-1 text-[9px] text-status-warn-fg ml-auto">
                <CalendarClock size={9} />
                due {new Date(dueDate).toLocaleDateString('en-GB', {
                  day: '2-digit', month: 'short', year: 'numeric',
                })}
              </span>
            )}
          </div>

          <ul className="space-y-2">
            {requirements.map(r => (
              <li key={r.testInstanceId} className="flex items-start gap-2">
                <span className="shrink-0 mt-[5px] w-1.5 h-1.5 rounded-full bg-brand-500/50" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {r.testRefSnapshot && (
                      <span className="font-mono text-[9px] text-brand-ink shrink-0">{r.testRefSnapshot}</span>
                    )}
                    {r.isRequired === false && (
                      <span className="text-[8px] text-text-muted">optional</span>
                    )}
                  </div>
                  <p className="text-text-primary font-medium">{r.testNameSnapshot}</p>
                  {r.evidenceGuidanceSnapshot && (
                    <p className="whitespace-pre-wrap mt-0.5">{r.evidenceGuidanceSnapshot}</p>
                  )}
                  {AUDITEE_SEES_TEST_PROCEDURE && r.testProcedureSnapshot && (
                    <p className="whitespace-pre-wrap mt-1 text-text-muted">{r.testProcedureSnapshot}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-brand-500/15">
            <HowTo />
          </div>
        </div>
      </div>
    </div>
  )
}

function AuditorGuide() {
  return (
    <div className="rounded-card border border-status-warn-bd bg-status-warn-bg p-3.5 mb-4">
      <div className="flex items-start gap-2.5">
        <FlaskConical size={13} className="shrink-0 text-status-warn-fg mt-0.5" />
        <div className="space-y-2 text-[11px] text-text-secondary leading-relaxed">
          <p className="font-medium text-text-primary">Evidence Review — Auditor actions</p>
          <div className="space-y-1.5">
            {[
              ['1', 'Review auditee evidence', 'Check the uploaded files below confirm the control is operating effectively.'],
              ['2', 'Test the control', 'Open the Fieldwork tab — procedure, work papers, result and tester notes for every mapped test, without leaving this control. A result cascades to all controls that test covers.'],
              ['3', 'Review linked policies', 'Same Fieldwork tab — check each linked policy is current, record its contribution to this control, and set the review result.'],
              ['4', 'Send back if needed', 'Use "Send back" at the top if evidence is insufficient — the auditee will be notified to re-upload before you can evaluate.'],
            ].map(([n, title, desc]) => (
              <div key={n} className="flex items-start gap-2">
                <span className="shrink-0 mt-0.5 w-4 h-4 rounded-full bg-status-warn-bg text-status-warn-fg text-[8px] font-bold flex items-center justify-center">{n}</span>
                <span><span className="font-medium text-text-primary">{title}</span> — {desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
export function ControlInstanceEvidenceTab({ controlInstanceId, entity, vc = {} }) {
  const qc = useQueryClient()
  const perms       = vc.permissions || []
  const canSubmit   = perms.includes('audit:control:submit-evidence')
  const canReview   = perms.includes('audit:evidence:review')
  const isAuditor   = perms.includes('audit:control:record-test-result')
  // Auditee = can submit but NOT record test result
  const isAuditee   = canSubmit && !isAuditor
  // Read-only org viewer: neither submits evidence nor records test results.
  // Without this branch both guides were skipped and the tab rendered bare.
  const isViewer    = !canSubmit && !isAuditor

  // The permission says which SIDE someone is on; it does not say this control
  // is theirs. entity.canSubmitEvidence / canRecordResult come from the same
  // server guard that refuses the write (assignee, section owner, delegate,
  // override). An auditee looking at a colleague's control sees it read-only
  // instead of an uploader whose submit then fails. Undefined (an older
  // payload) keeps the previous permission-only behaviour.
  const auditeeCanWork  = isAuditee && entity?.canSubmitEvidence !== false
  const auditeeReadOnly = isAuditee && !auditeeCanWork
  // Accepting or rejecting evidence is the auditor's judgement on THIS control.
  // Same rule as the server (EvidenceTargetAccess.requireCanReview): whoever may
  // record this control's result. audit:evidence:review is kept as an extra
  // grant, but on its own it was never given to anyone, so nobody saw the buttons.
  const canReviewHere   = (canReview || isAuditor) && entity?.canRecordResult !== false

  // Reused-evidence preview — same drawer EvidenceUploader uses for manual
  // uploads, so a reused link opens identically to a manually attached file
  // instead of being plain unclickable text.
  const [previewLink, setPreviewLink] = useState(null)

  // Automated evidence from integration checks
  const { data: linksData } = useQuery({
    queryKey: ['ctrl-inst-evidence-links', controlInstanceId],
    queryFn: () => api.get('/v1/evidence/links', {
      params: { entityType: 'AUDIT_CONTROL_INSTANCE', entityId: controlInstanceId },
    }),
    enabled: !!controlInstanceId,
    staleTime: 30 * 1000,
  })

  const { mutate: review } = useMutation({
    mutationFn: ({ linkId, action }) =>
      api.patch(`/v1/evidence/links/${linkId}/review`, { action }),
    onSuccess: () => {
      toast.success('Updated')
      qc.invalidateQueries({ queryKey: ['ctrl-inst-evidence-links', controlInstanceId] })
    },
    onError: e => toast.error(e?.message || 'Failed'),
  })

  const links     = Array.isArray(linksData) ? linksData : []
  // collectionType now comes through on the link; the old `automationVerified`
  // field never existed, so this filter always returned [].
  const automated = links.filter(l =>
    l.collectionType === 'AUTOMATED' || l.status === 'AUTOMATION_VERIFIED')
  // Evidence the engine pulled in from another control that shares this tag.
  const reused    = links.filter(l =>
    l.autoLinked && l.collectionType !== 'AUTOMATED' && l.status !== 'AUTOMATION_VERIFIED')

  return (
    <div className="flex flex-col gap-3 pb-6 max-w-2xl">

      {/* ── Role-specific guide ── */}
      {auditeeCanWork && <AuditeeGuide controlInstanceId={controlInstanceId} control={entity} />}
      {isAuditor  && <AuditorGuide />}

      {/* ── What was asked for ──

          The evidence guidance was rendering for the AUDITEE only, inside
          AuditeeGuide. An auditor saw the "Auditor actions" box instead and no
          guidance at all — so the person judging whether evidence is sufficient
          could not see what had been asked for, which is the one thing they need
          to judge it against.

          Same component, same server precedence (control guidance wins, else the
          rolled-up test guidance), so both roles read identical text. */}
      {(isAuditor || isViewer || auditeeReadOnly) && <AuditeeGuide controlInstanceId={controlInstanceId} control={entity} auditorView />}

      {auditeeReadOnly && (
        <div className="rounded-card border border-border bg-surface-overlay/40 px-3 py-2 text-[10px] text-text-muted leading-relaxed">
          This control's evidence is assigned to someone else. You can see it here; to
          work on it, ask its owner to delegate it to you from the Action items tab.
        </div>
      )}

      {/* ── Library documents this control asks for (nothing when none are mapped) ── */}
      <LibraryRequestsPanel controlInstanceId={controlInstanceId} engagementId={entity?.engagementId} isAuditor={isAuditor} />

      {/* ── Is the evidence from the audit period? (nothing when no period is set) ── */}
      <EvidencePeriodPanel entityType="AUDIT_CONTROL_INSTANCE" entityId={controlInstanceId} />

      {/* ── Auditee evidence ── */}
      <Section
        icon={Paperclip}
        label={isAuditor || isViewer || auditeeReadOnly ? 'Auditee evidence' : 'Your evidence'}
        locked={isAuditor || isViewer || auditeeReadOnly}   // auditors and viewers see it read-only
      >
        <EvidenceUploader
          entityType="AUDIT_CONTROL_INSTANCE"
          entityId={controlInstanceId}
          canUpload={auditeeCanWork}   // auditors, viewers and non-owners can't upload here
          canRemove={auditeeCanWork}
        />
      </Section>

      {/* Test documentation lives on the Test detail page, not here.
           Auditors navigate: Control → Tests tab → Test detail → Evidence tab → upload work papers */}

      {/* ── Reused evidence (KashiLink) ── */}
      {reused.length > 0 && (
        <Section icon={Link2} label="Reused evidence" badge={reused.length}>
          <p className="text-[10px] text-text-muted -mt-1 mb-2">
            From controls mapped to the same requirement — counts as this control's evidence. Library versions and partial matches wait for your review.
          </p>
          <div className="divide-y divide-border/20 -mx-3 -mb-3">
            {reused.map(l => (
              <div key={l.id}
                onClick={() => l.evidenceFileUrl && setPreviewLink(l)}
                className={cn(
                  'flex items-start gap-3 py-2.5 px-3 transition-colors',
                  l.evidenceFileUrl && 'cursor-pointer hover:bg-brand-500/5'
                )}>
                <Link2 size={12} className="shrink-0 mt-0.5 text-text-muted" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-text-primary truncate">
                    {l.evidenceTitle || `Evidence #${l.evidenceRecordId}`}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    {/* Reuse needs no review: the UCF links these controls because
                        they need the same evidence. Only a removed or expired link
                        shows its status. */}
                    {l.status === 'REJECTED' || l.status === 'EXPIRED'
                      ? <StatusBadge status={l.status} />
                      : <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-tag-bg text-status-tag-fg">
                          <RefreshCw size={9} /> Reused
                        </span>}
                    {l.matchedTagSnapshot && (
                      <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-status-tag-bg text-status-tag-fg">
                        {l.matchedTagSnapshot}
                      </span>
                    )}
                    {/* Library versions and partial matches are reviewed in each engagement. */}
                    {l.fromLibrary && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-tag-bg text-status-tag-fg">From library</span>
                    )}
                    {l.partialMatch && (
                      <span title="This control's clause is only partly covered by the evidence's common control. It does not count as evidence on its own."
                        className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-status-warn-bg text-status-warn-fg">Partial</span>
                    )}
                    {l.status === 'PENDING_REVIEW' && (
                      canReviewHere ? (
                        <span className="inline-flex items-center gap-1.5 ml-1">
                          <button type="button" data-testid={`reused-accept-${l.id}`}
                            onClick={() => review({ linkId: l.id, action: 'ACCEPT' })}
                            className="text-[10px] text-status-pass-fg hover:underline">Accept</button>
                          <button type="button" data-testid={`reused-reject-${l.id}`}
                            onClick={() => review({ linkId: l.id, action: 'REJECT' })}
                            className="text-[10px] text-status-fail-fg hover:underline">Reject</button>
                        </span>
                      ) : <span className="text-[9px] text-status-warn-fg">Awaiting review</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* ── Automated evidence ── */}
      {automated.length > 0 ? (
        <Section icon={Zap} label="Integration checks" accent badge={automated.length}>
          <div className="divide-y divide-border/20 -mx-3 -mb-3">
            {automated.map(l => (
              <AutomatedRow
                key={l.id}
                link={l}
                onAccept={() => review({ linkId: l.id, action: 'ACCEPT' })}
                onReject={() => review({ linkId: l.id, action: 'REJECT' })}
                canReview={canReviewHere}
              />
            ))}
          </div>
        </Section>
      ) : (
        <div className="border border-dashed border-border/50 rounded-card px-4 py-4 flex items-center gap-3 text-[11px] text-text-muted">
          <Zap size={13} className="shrink-0 text-border" />
          <span>
            <span className="font-medium text-text-secondary">No automated evidence yet.</span>
            {' '}Integration checks will appear here once configured for this control.
          </span>
        </div>
      )}

      <DocumentPreviewDrawer
        document={previewLink ? {
          documentId: previewLink.evidenceFileUrl, // holds documentId, not a raw URL — see EvidenceRecordRepository
          fileName:   previewLink.evidenceFileName || previewLink.evidenceTitle,
          mimeType:   previewLink.evidenceMimeType,
        } : null}
        open={!!previewLink}
        onClose={() => setPreviewLink(null)}
      />
    </div>
  )
}