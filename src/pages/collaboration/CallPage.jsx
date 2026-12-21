import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import { FileText, UserPlus, Loader2, PhoneCall, X, PanelRightClose } from 'lucide-react'
import { useCall, endCall, setCallSlot, confirmJoin } from '../../components/collab/call/callStore'
import { CallSharePanel, useCallLobby } from '../../components/collab/call/CallControls'
import { MeetingNotesPanel, CallChatLog } from '../../components/collab/MeetingNotes'
import { openTab, closeTab, selectActiveTabId } from '../../store/slices/tabsSlice'
import { selectAuth } from '../../store/slices/authSlice'
import { store } from '../../store'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'

// LiveKit loads only when a call is opened.
const PreJoinCheck = lazy(() => import('../../components/collab/call/PreJoinCheck'))

/**
 * The call tab (/call). The call fills this tab's page area; switch to another
 * tab and it carries on in a small corner card.
 *
 *   1. Device check (prejoin): camera preview, microphone, which devices.
 *      Nothing is connected until "Join now".
 *   2. The call, with the meeting's notes (agenda, minutes, decisions) in a
 *      panel beside it — not in another tab — and Invite for adding people.
 *      Leave is in the call's own control bar (one Leave, not two).
 *
 * The page only provides the space: CallDock (app shell) owns the connection
 * and moves the call's element into the slot below while this page is shown.
 */
export default function CallPage() {
  const call = useCall()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const auth = useSelector(selectAuth)
  const slot = useRef(null)
  const [sharing, setSharing] = useState(false)
  const [notes, setNotes] = useState(false)
  const [panelTab, setPanelTab] = useState('notes')
  const connected = call.active && !call.prejoin
  const { canAdmit, waiting } = useCallLobby(connected ? call.meetingId : null)

  useLayoutEffect(() => {
    if (!connected) return undefined
    setCallSlot(slot.current)
    return () => setCallSlot(null)
  }, [connected])

  const openMeetingPage = () => dispatch(openTab({
    route: `/collaboration/meetings/${call.meetingId}`, title: call.title || 'Meeting', icon: 'FileText',
  }))
  const closeThisTab = () => {
    const id = selectActiveTabId(store.getState())
    if (id) dispatch(closeTab(id))
    else navigate('/collaboration/meetings')
  }

  if (!call.active) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="glass-card rounded-card px-8 py-10 text-center max-w-sm">
          {call.rejoining ? (
            <>
              <Loader2 size={22} className="mx-auto text-brand-ink animate-spin" />
              <p className="mt-3 text-sm font-medium text-text-primary">Getting you back into the call…</p>
              {call.title && <p className="text-xs text-text-muted mt-1">{call.title}</p>}
            </>
          ) : (
            <>
              <PhoneCall size={22} className="mx-auto text-text-muted" />
              <p className="mt-3 text-sm font-medium text-text-primary">No call in progress</p>
              <p className="text-xs text-text-muted mt-1">Start or join one from Meetings, a room, or a chat.</p>
              <div className="mt-4 flex justify-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => navigate('/collaboration/meetings')}>Go to Meetings</Button>
                <Button size="sm" variant="ghost" icon={X} onClick={closeThisTab}>Close tab</Button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  if (call.prejoin) {
    return (
      <div className="h-full overflow-y-auto flex items-start lg:items-center justify-center p-4">
        <div className="w-full max-w-2xl glass-card rounded-card p-5">
          <div className="flex items-start gap-3 mb-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-ink">Ready to join?</p>
              <h1 className="text-lg font-semibold text-text-primary truncate">{call.title || 'Call'}</h1>
              <p className="text-xs text-text-muted">Check your camera and microphone. Nothing is shared until you join.</p>
            </div>
            <Button size="sm" variant="ghost" icon={X} onClick={endCall}>Cancel</Button>
          </div>
          <Suspense fallback={<p className="py-10 text-center text-xs text-text-muted flex items-center justify-center gap-2"><Loader2 size={14} className="animate-spin" /> Getting your camera and microphone…</p>}>
            <PreJoinCheck name={auth?.fullName || ''} onJoin={confirmJoin} />
          </Suspense>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col gap-2 px-4 pb-4 pt-2 min-h-0">
      <div className="flex items-center gap-2 shrink-0">
        <span className="w-2 h-2 rounded-full bg-status-fail-fg animate-pulse shrink-0" aria-hidden />
        <h1 className="text-sm font-semibold text-text-primary truncate flex-1">{call.title || 'Call'}</h1>
        {call.meetingId && (
          <div className="relative">
            <Button size="sm" variant="secondary" icon={UserPlus} onClick={() => setSharing(s => !s)} aria-expanded={sharing}>
              Invite
              {canAdmit && waiting.length > 0 && <span className="count-badge-alert ml-1.5">{waiting.length}</span>}
            </Button>
            {sharing && (
              <div className="absolute right-0 top-full mt-2 z-50">
                <CallSharePanel meetingId={call.meetingId} title={call.title} onClose={() => setSharing(false)} />
              </div>
            )}
          </div>
        )}
        {call.meetingId && (
          <Button size="sm" variant={notes ? 'primary' : 'ghost'} icon={notes ? PanelRightClose : FileText} onClick={() => setNotes(n => !n)}
            title="Agenda, minutes and decisions, beside the call">Notes</Button>
        )}
      </div>
      <div className="flex-1 min-h-0 flex gap-2">
        {/* CallDock moves the live call in here. transform makes this the
            containing block for LiveKit's fixed-position toasts. */}
        <div ref={slot} className={cn('flex-1 min-w-0 min-h-0 rounded-card overflow-hidden border border-border bg-on-dark-inv',
          '[transform:translateZ(0)]')} />
        {notes && call.meetingId && (
          <aside className="w-[340px] shrink-0 min-h-0 flex flex-col rounded-card border border-border glass-card overflow-hidden">
            <div className="shrink-0 p-2 border-b border-border-subtle">
              <div className="flex rounded-ctl bg-surface-overlay/60 p-0.5" role="tablist">
                {[['notes', 'Notes'], ['chat', 'Chat history']].map(([k, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={panelTab === k} onClick={() => setPanelTab(k)}
                    className={cn('flex-1 h-7 rounded-ctl text-xs transition-colors',
                      panelTab === k ? 'bg-surface-raised text-text-primary font-medium shadow-elevated' : 'text-text-secondary hover:text-text-primary')}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {panelTab === 'notes'
                ? <MeetingNotesPanel meetingId={call.meetingId} onOpenPage={openMeetingPage} />
                : <CallChatLog meetingId={call.meetingId} title={call.title} live compact />}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
