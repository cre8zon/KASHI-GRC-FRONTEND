/**
 * Questions the website assistant could not answer from the website — the
 * list of content the site is missing. Grouped by the question's wording so
 * the same gap asked ten times reads as one line with a count.
 */
import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { HelpCircle, RefreshCw, AlertTriangle, BookOpen, Globe2 } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Empty, SelectIn, errMsg, fmtDate } from '../billing/billingShared'
import { siteAssistantApi } from '../../api/siteAssistant.api'

const norm = (q) => String(q || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

export function UnansweredQuestionsModal({ open, onClose, onOpenEnquiry, canManage }) {
  const [days, setDays] = useState('30')
  const { data, isLoading } = useQuery({
    queryKey: ['site-chat-unanswered', days],
    queryFn: () => siteAssistantApi.unanswered(Number(days)),
    enabled: open,
  })
  // What the assistant can answer from. When it says "I could not find
  // information" to everything, this is usually 0 pages / 0 chunks.
  const { data: status, refetch: refetchStatus } = useQuery({
    queryKey: ['site-chat-status'],
    queryFn: siteAssistantApi.status,
    enabled: open,
  })
  const reindex = useMutation({
    mutationFn: siteAssistantApi.reindexPosts,
    onSuccess: (r) => {
      toast.success(`${r?.queued ?? 0} published posts queued for the assistant`)
      setTimeout(() => refetchStatus(), 4000)
    },
    onError: (err) => toast.error(errMsg(err)),
  })
  // The backend reads the website itself (hourly, and after a restart); this
  // is for "I just deployed, don't wait". It runs in the background, so the
  // status is re-read a few times until the run shows up.
  const syncNow = useMutation({
    mutationFn: siteAssistantApi.syncPages,
    onSuccess: () => {
      toast.success('Reading the website — passages appear here as they are indexed')
      ;[8000, 30000, 90000].forEach(ms => setTimeout(() => refetchStatus(), ms))
    },
    onError: (err) => toast.error(errMsg(err)),
  })

  const groups = useMemo(() => {
    const m = new Map()
    for (const it of data || []) {
      const k = norm(it.question)
      if (!k) continue
      const g = m.get(k) || { question: it.question, count: 0, last: it.at, pages: new Set(), enquiryId: null }
      g.count += 1
      if (it.page) g.pages.add(it.page)
      if (!g.enquiryId && it.enquiryId) g.enquiryId = it.enquiryId
      if (new Date(it.at) > new Date(g.last)) g.last = it.at
      m.set(k, g)
    }
    return [...m.values()].sort((a, b) => b.count - a.count || new Date(b.last) - new Date(a.last))
  }, [data])

  return (
    <Modal open={open} onClose={onClose} size="xl" title="Questions the assistant couldn't answer"
      subtitle="Asked in the website chat, with no page on the site that answered them. Each one is a page or FAQ worth writing.">
      <div className="space-y-3">
        {status && <KnowledgeStatus s={status} />}
        <div className="flex items-center gap-2">
          <div className="w-40">
            <SelectIn value={days} onChange={e => setDays(e.target.value)}
              options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }]} />
          </div>
          <span className="text-xs text-text-muted">{groups.length} question{groups.length === 1 ? '' : 's'}</span>
          {canManage && (
            <Button className="ml-auto" size="sm" variant="secondary" icon={Globe2} loading={syncNow.isPending || !!status?.autoSync?.running}
              onClick={() => syncNow.mutate()} title="Read the website's pages now instead of waiting for the hourly sync">
              Sync website now
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="secondary" icon={RefreshCw} loading={reindex.isPending}
              onClick={() => reindex.mutate()} title="Make every published blog, glossary and resource post available to the assistant">
              Re-index published posts
            </Button>
          )}
        </div>

        {isLoading ? <p className="text-sm text-text-muted">Loading…</p> : groups.length === 0 ? (
          <Empty icon={HelpCircle} title="Nothing unanswered">
            Every question in this period was answered from the website's own pages.
          </Empty>
        ) : (
          <ul className="divide-y divide-border-subtle rounded-card border border-border glass-card">
            {groups.map(g => (
              <li key={g.question} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 min-w-[28px] h-6 px-1.5 rounded-badge bg-status-warn-bg text-status-warn-fg text-xs font-semibold flex items-center justify-center">
                  {g.count}×
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-text-primary">{g.question}</p>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    Last asked {fmtDate(g.last)}{g.pages.size > 0 && ` · on ${[...g.pages].slice(0, 3).join(', ')}`}
                  </p>
                </div>
                {g.enquiryId && (
                  <button type="button" onClick={() => onOpenEnquiry?.(g.enquiryId)}
                    className="shrink-0 text-xs text-brand-ink hover:underline">Open enquiry</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

function KnowledgeStatus({ s }) {
  const empty = !s.pageChunks && !s.postChunks
  const failed = s.failedIndexing || []
  return (
    <div className={`rounded-card border p-3 text-xs ${empty ? 'border-status-warn-fg/30 bg-status-warn-bg' : 'border-border glass-card'}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary">
          <BookOpen size={13} /> What the assistant answers from
        </span>
        <span className="text-text-secondary">{s.pages} website pages · {s.pageChunks} page passages</span>
        <span className="text-text-secondary">{s.postChunks} blog/resource passages</span>
        {s.lastPageSync && <span className="text-text-muted">pages last synced {fmtDate(s.lastPageSync)}</span>}
      </div>
      {empty && (
        <p className="mt-2 flex items-start gap-1.5 text-status-warn-fg">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          Nothing is indexed yet, so every question gets "I could not find information". The website is read
          automatically every hour and after a restart; use Sync website now to do it straight away, and re-index
          published posts for the blog.
        </p>
      )}
      <AutoSyncLine a={s.autoSync} />
      {s.quarantinedChunks > 0 && (
        <p className="mt-1.5 text-status-warn-fg">{s.quarantinedChunks} passages held back by the injection scanner.</p>
      )}
      {failed.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-status-fail-fg">{failed.length} indexing failure{failed.length === 1 ? '' : 's'} in the last 7 days</summary>
          <ul className="mt-1 space-y-0.5 text-text-secondary">
            {failed.slice(0, 5).map(f => (
              <li key={f.id}>{f.type === 'WEBSITE_PAGE' ? 'Page' : 'Post'} #{f.sourceId} · {fmtDate(f.at)} · {String(f.error || '').slice(0, 160)}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** Where pages come from and how the last automatic read went. */
function AutoSyncLine({ a }) {
  if (!a) return null
  const when = a.at ? new Date(a.at).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : null
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-text-muted">
      <Globe2 size={12} className="shrink-0" />
      <span>{a.automatic ? 'Synced automatically every hour from' : 'Automatic sync is off · source'} <span className="text-text-secondary break-all">{a.source}</span></span>
      {a.running && <span className="text-text-secondary">· reading the site now…</span>}
      {!a.running && when && (a.ok
        ? <span>· last read {when}: {a.pages} pages{a.queued != null && `, ${a.queued} sent for indexing`}{a.retired ? `, ${a.retired} removed` : ''}</span>
        : <span className="text-status-fail-fg">· last read {when} failed{a.error ? `: ${String(a.error).slice(0, 140)}` : ''}</span>)}
    </p>
  )
}

export default UnansweredQuestionsModal