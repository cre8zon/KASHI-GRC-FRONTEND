/**
 * Reply by email — on every enquiry that did not come from the website chat
 * (a chat enquiry is answered in SiteChatPanel, which emails too).
 *
 * The server sends first and records the reply on the timeline only if the
 * mail service accepted it; a refusal comes back with the mail service's own
 * reason and nothing is recorded. The email comes from noreply@ with Reply-To
 * set to the team's mailbox, so the person's answer reaches a human.
 *
 * Ready-made replies come from the email templates named enquiry-preset-*
 * (editable under Email templates), already filled in for this enquiry. The
 * one matching the enquiry's type is marked "Suggested".
 */
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Mail, Send, Sparkles, CornerUpLeft, AlertTriangle } from 'lucide-react'
import { Button } from '../ui/Button'
import { SectionTitle, TextIn, TextArea, errMsg } from '../billing/billingShared'
import { enquiriesApi } from '../../api/enquiries.api'
import { cn } from '../../lib/cn'

export function EmailReplyPanel({ enquiry, onSent }) {
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [picked, setPicked] = useState(null)

  const { data: cfg, isLoading } = useQuery({
    queryKey: ['enquiry-reply-presets', enquiry.id],
    queryFn: () => enquiriesApi.replyPresets(enquiry.id),
    enabled: open,
    staleTime: 60_000,
  })

  const send = useMutation({
    mutationFn: () => enquiriesApi.reply(enquiry.id, { subject: subject.trim() || null, body }),
    onSuccess: (fresh) => {
      toast.success(`Email sent to ${enquiry.email}`)
      setBody(''); setSubject(''); setPicked(null); setOpen(false)
      onSent?.(fresh)
    },
    // The server's message says why (e.g. the mail service refused the address).
    onError: (err) => toast.error(errMsg(err, 'The email was not sent'), { duration: 8000 }),
  })

  const applyPreset = (p) => {
    if (body.trim() && !window.confirm('Replace what you have written with this ready-made reply?')) return
    setPicked(p.key); setSubject(p.subject || ''); setBody(p.body || '')
  }

  const placeholderLeft = /\[booking link\]|\{\{\w+\}\}/.test(body)
  const presets = cfg?.presets || []

  if (!open) {
    return (
      <div className="flex items-center justify-between rounded-card border border-border glass-card p-3">
        <p className="text-sm text-text-secondary flex items-center gap-2 min-w-0">
          <Mail size={14} className="shrink-0 text-brand-ink" />
          <span className="truncate">Reply to {enquiry.fullName?.split(' ')[0] || 'them'} by email: it goes to <span className="font-medium text-text-primary">{enquiry.email}</span></span>
        </p>
        <Button size="sm" icon={CornerUpLeft} onClick={() => setOpen(true)} data-testid="enquiry-reply-open">Reply by email</Button>
      </div>
    )
  }

  return (
    <div data-testid="enquiry-reply">
      <SectionTitle>Reply by email</SectionTitle>
      <div className="rounded-card border border-border glass-card p-4 space-y-3">
        <div className="text-xs text-text-muted space-y-0.5">
          <p><span className="text-text-secondary font-medium">To:</span> {enquiry.fullName} &lt;{enquiry.email}&gt;</p>
          {cfg?.replyTo && <p>When they reply, it goes to <span className="text-text-secondary">{cfg.replyTo}</span>. Check that mailbox and add a note here for anything important.</p>}
        </div>

        {isLoading ? <p className="text-xs text-text-muted">Loading ready-made replies…</p> : presets.length > 0 && (
          <div>
            <p className="text-[11px] uppercase tracking-wide text-text-muted mb-1.5 flex items-center gap-1"><Sparkles size={11} /> Ready-made replies</p>
            <div className="flex flex-wrap gap-1.5">
              {presets.map(p => (
                <button key={p.key} type="button" onClick={() => applyPreset(p)} data-testid={`enquiry-preset-${p.key}`}
                  className={cn('text-xs px-2.5 py-1 rounded-ctl border transition-colors',
                    picked === p.key ? 'border-brand-500 bg-brand-500/10 text-brand-ink'
                      : 'border-border glass-field text-text-secondary hover:text-text-primary')}>
                  {p.label}{p.suggested && <span className="ml-1 text-[10px] text-brand-ink">· Suggested</span>}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wide text-text-muted" htmlFor="enquiry-reply-subject">Subject</label>
          <TextIn id="enquiry-reply-subject" value={subject} onChange={ev => setSubject(ev.target.value)}
            placeholder={cfg?.defaultSubject || 'Re: your request'} data-testid="enquiry-reply-subject" />
          <p className="text-[11px] text-text-muted">The reference {enquiry.reference} is always kept in the subject, so replies can be matched to this enquiry.</p>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] uppercase tracking-wide text-text-muted" htmlFor="enquiry-reply-body">Message</label>
          <TextArea id="enquiry-reply-body" rows={9} value={body} onChange={ev => setBody(ev.target.value)}
            placeholder="Write your reply. Links are made clickable; a blank line starts a new paragraph." data-testid="enquiry-reply-body" />
        </div>

        {placeholderLeft && (
          <p className="text-xs flex items-start gap-1.5 text-status-warn-fg bg-status-warn-bg rounded-ctl px-2.5 py-1.5">
            <AlertTriangle size={12} className="shrink-0 mt-0.5" />
            The message still has a placeholder like [booking link]. Replace it before sending.
            {cfg && !cfg.bookingLinkSet && ' (Set kashi.enquiries.booking-url on the server to fill it in automatically.)'}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <Button size="sm" variant="secondary" onClick={() => { setOpen(false); setPicked(null) }}>Cancel</Button>
          <div className="flex items-center gap-3">
            <p className="text-[11px] text-text-muted hidden md:block">Recorded on the timeline only once the email has been accepted for delivery.</p>
            <Button size="sm" icon={Send} disabled={!body.trim() || placeholderLeft} loading={send.isPending}
              onClick={() => send.mutate()} data-testid="enquiry-reply-send">Send email</Button>
          </div>
        </div>
      </div>
    </div>
  )
}