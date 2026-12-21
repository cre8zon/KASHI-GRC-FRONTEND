import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSelector } from 'react-redux'
import { Globe2, Building2, Laptop } from 'lucide-react'
import toast from 'react-hot-toast'
import { Card, CardHeader, CardBody } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { GlassSelect } from '../../components/ui/GlassSelect'
import { selectAuth } from '../../store/slices/authSlice'
import { timeZoneApi } from '../../api/timeZone.api'
import { TIME_ZONE_QUERY } from '../../hooks/useTimeZoneSync'
import { allZones, browserZone, installTimeZone, zoneLabel } from '../../lib/timeZone'

/** Zones grouped by region (Asia, Europe, America …) for the picker. */
function useZoneGroups() {
  return useMemo(() => {
    const groups = {}
    for (const z of allZones()) {
      const region = z.includes('/') ? z.split('/')[0] : 'Other'
      ;(groups[region] = groups[region] || []).push(z)
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  }, [])
}

function ZonePicker({ value, onChange, disabled }) {
  const groups = useZoneGroups()
  return (
    <GlassSelect value={value || ''} onChange={e => onChange(e.target.value)} disabled={disabled}
      className="w-full h-9 rounded-ctl border border-border bg-surface-raised px-3 text-sm text-text-primary">
      {groups.map(([region, zones]) => (
        <optgroup key={region} label={region}>
          {zones.map(z => <option key={z} value={z}>{zoneLabel(z)}</option>)}
        </optgroup>
      ))}
    </GlassSelect>
  )
}

/** "Sat 19 Dec, 01:52" — the time now in a zone, as a check that the pick is right. */
function NowIn({ zone }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30_000); return () => clearInterval(t) }, [])
  if (!zone) return null
  return (
    <span className="text-[11px] text-text-muted">
      It is {new Date().toLocaleString(undefined, { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} there now
    </span>
  )
}

/**
 * Settings → Profile → Time zone.
 *
 *   Your time zone       every screen, email, notification and reminder uses
 *                        it. Filled in from the browser at first sign-in.
 *   Organisation default for people who have not chosen one, and for the
 *                        morning reminders (they go out at 08:00 there).
 *                        Only organisation admins can change it.
 * Saving reloads the page, so every screen redraws on the new clock at once.
 */
export function TimeZoneSettings() {
  const { userId } = useSelector(selectAuth)
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: [...TIME_ZONE_QUERY, userId],
    queryFn: () => timeZoneApi.get(),
    enabled: !!userId,
  })
  const d = data?.timeZone ? data : data?.data?.timeZone ? data.data : {}
  const [saving, setSaving] = useState(null)
  const here = browserZone()

  const saveMine = async (zone) => {
    if (!zone || zone === d.timeZone) return
    setSaving('mine')
    try {
      await timeZoneApi.setMine(zone)
      installTimeZone(zone)
      toast.success('Time zone saved — showing times on the new clock')
      setTimeout(() => window.location.reload(), 600)
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not save your time zone')
      setSaving(null)
    }
  }
  const saveOrg = async (zone) => {
    if (!zone || zone === d.organisationTimeZone) return
    setSaving('org')
    try {
      await timeZoneApi.setOrganisation(zone)
      await qc.invalidateQueries({ queryKey: TIME_ZONE_QUERY })
      toast.success('Organisation time zone saved')
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not save the organisation time zone')
    } finally {
      setSaving(null)
    }
  }

  return (
    <Card>
      <CardHeader title="Time zone" icon={Globe2} />
      <CardBody className="flex flex-col gap-5">
        {isLoading ? <p className="text-xs text-text-muted">Loading…</p> : (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-text-secondary">Your time zone</span>
              <ZonePicker value={d.timeZone} onChange={saveMine} disabled={saving === 'mine'} />
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <NowIn zone={d.timeZone} />
                {here !== d.timeZone && (
                  <Button variant="ghost" size="xs" icon={Laptop} onClick={() => saveMine(here)} disabled={saving === 'mine'}>
                    Use this computer’s ({here.split('/').pop().replace(/_/g, ' ')})
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-text-muted">
                Every time in the app — and in your emails, notifications and reminders — is shown on this clock.
                Meetings you schedule use it unless you pick another zone for that meeting.
              </p>
            </div>

            <div className="flex flex-col gap-1.5 pt-4 border-t border-border">
              <span className="text-xs font-medium text-text-secondary flex items-center gap-1.5"><Building2 size={12} /> Organisation default</span>
              {d.canEditOrganisation ? (
                <ZonePicker value={d.organisationTimeZone} onChange={saveOrg} disabled={saving === 'org'} />
              ) : (
                <p className="text-sm text-text-primary">{d.organisationTimeZone ? zoneLabel(d.organisationTimeZone) : '—'}</p>
              )}
              <p className="text-[11px] text-text-muted">
                For people who have not chosen their own, and for morning reminders, which go out at 08:00 on this clock.
                {!d.canEditOrganisation && ' Your organisation’s admins can change it.'}
              </p>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}
