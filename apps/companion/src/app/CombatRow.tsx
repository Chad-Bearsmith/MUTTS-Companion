import {ZoneButton,type ZoneProps} from './CombatZones'
import { zoneMagnitudeLabel } from '@mutts/core/library/environmental-magnitude'
import { occupied, type EnvironmentalZone } from '../library/environment'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { ActionButton } from './ActionButton'
import type { Character } from '@mutts/core/domain/character'
import type { ChangePlay } from '../storage/characters'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { SheetThumbnail } from './SheetThumbnail'
import { autonomousAmount } from '@mutts/core/library/skill-trackers'
import { entityPlay, emptyPlay } from '@mutts/core/domain/play'
import { combatThresholds } from '../shared/model'
import { coreReference, resolveCorePlay } from '../library/core'
import { PlayNumber, stepValue } from './PlayNumber'

export function CombatRow({row, href, change, onRemove, busy, initiative, current, zone, tracked}: {
  row: Character; href?: string; change?: ChangePlay; onRemove?: () => void; busy: boolean
  tracked?:ZoneProps
  zone?: { zones: EnvironmentalZone[]; position?: number }
  initiative?: {value: number|null; stamina: number}; current?: boolean
}) {
  const sheet = row.sheet!
  const play = resolveCorePlay(row.play ?? emptyPlay(), sheet)
  const { root } = play
  const thresholds = combatThresholds(sheet, root)
  const autonomous = tracked?.turn && sheet.skills.flatMap(skill => {
    const cap=autonomousAmount(coreReference,skill)
    if (!cap || tracked.actor.review?.children?.[skill.id]===null) return []
    const balance=entityPlay(play,skill.id).ap
    return balance===null ? [] : [skill.name+' · '+balance+' AP · Threshold '+cap]
  })
  function adjust(key: 'damage' | 'ap', value: (current: number) => number) {
    void change?.(play => ({ ...play, root: { ...play.root, [key]: key === 'ap' && play.root.defeated ? 0 : value(play.root[key] ?? 0) } })).catch(() => {})
  }
  const environmental = zone && occupied(zone.zones, zone.position).map(z =>
    [z.name, ...root.effects.filter(e => e.id.startsWith('environment/' + z.id + '/'))
      .map(e => effectDisplayName(e) + ' ' + zoneMagnitudeLabel(e))].join(' · ')
  ).join(' / ')
  const identity = <>{initiative && <strong className="combat-initiative" aria-label={'Initiative ' + (initiative.value??'pending')}
    title={'Stamina ' + initiative.stamina}>{initiative.value??'—'}</strong>}
    <SheetThumbnail art={sheet.art} name={row.name.replace(/ \d+$/u, '')} />
    <span>{row.name}{initiative ? <small>{isEnemy(sheet.sheetType) ? 'Enemy' : 'Character'}</small> : <span aria-hidden="true"> ›</span>}</span></>
  return <article className={initiative ? 'combat-row shared-row' : 'combat-row'} aria-label={row.name} data-current={current || undefined}>
    <header className="combat-identity">
      {href ? <a className="combat-name" href={href}>{identity}</a> : <div className="combat-name">{identity}</div>}
      <div className="combat-row-actions">
        <span className="combat-status">{root.recoveryLocked?'Removed':root.defeated ? 'Defeated' : 'Active'}</span>

        {onRemove && <ActionButton icon="Trash" label={'Remove ' + row.name} disabled={busy} onClick={onRemove} />}
      </div>
    </header>
    <div className="combat-resources">
      <div><PlayNumber label="Damage Value" shortLabel="Damage" value={root.damage} min={root.recoveryLocked?root.damage:0} disabled={busy || !change} max={thresholds.defeat ?? undefined} onChange={n => adjust('damage', () => n)}
        onStep={delta => adjust('damage', n => stepValue(n, delta))} /><small role="note" aria-label={'Defeat Threshold ' + (thresholds.defeat ?? '—')}><span className="wide-label">Defeat Threshold</span><span className="narrow-label">Defeat</span> <strong>{thresholds.defeat ?? '—'}</strong></small></div>
      <div><PlayNumber label="Action Points" shortLabel="AP" value={root.ap ?? 0} disabled={!tracked?.turn || root.defeated || tracked?.round===1 || !!tracked?.actor.review?.gmRoll?.reserved || busy || !change} onChange={n => adjust('ap', () => n)}
        onStep={delta => adjust('ap', n => stepValue(n, delta))} /><small role="note" aria-label={'Action Point Threshold ' + (thresholds.ap ?? '—')}><span className="wide-label">Action Point Threshold</span><span className="narrow-label">Threshold</span> <strong>{thresholds.ap ?? '—'}</strong></small></div>
      {tracked && tracked.actor.position && <ZoneButton {...tracked}/>}
    </div>
    {autonomous && autonomous.length>0 && <small className="zone-effects">{autonomous.join(' / ')}</small>}
    {environmental&&<small className="zone-effects">{environmental}</small>}
  </article>
}
