import { activationGroups, type ActivationChoice } from '@mutts/core/library/activation'
import { activationDialog } from '../activation-dialog'
import { zoneMagnitudeLabel } from '@mutts/core/library/environmental-magnitude'
import { occupied, type EnvironmentalZone } from '../library/environment'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { ActionButton } from './ActionButton'
import type { Character } from '@mutts/core/domain/character'
import type { ChangePlay } from '../storage/characters'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { SheetThumbnail } from './SheetThumbnail'
import { emptyPlay } from '@mutts/core/domain/play'
import { effectiveThresholds, modifiedTotal, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, resolveCorePlay } from '../library/core'
import { PlayNumber, stepValue } from './PlayNumber'

export function CombatRow({row, href, change, onRemove, busy, initiative, current, zone}: {
  row: Character; href?: string; change?: ChangePlay; onRemove?: () => void; busy: boolean
  zone?: { zones: EnvironmentalZone[]; position?: number; move?: (position?: number, declaration?: ActivationChoice) => Promise<void> }
  initiative?: {value: number; stamina: number}; current?: boolean
}) {
  const sheet = row.sheet!
  const play = resolveCorePlay(row.play ?? emptyPlay(), sheet)
  const { root } = play
  function move(position?: number) {
    if (!zone?.move) return
    const submit = zone.move
    const groups = activationGroups(sheet, play)
    if (!zone.position && position && groups.length) {
      activationDialog({ name: row.name, groups, play, submit: choice => submit(position,choice) })
    } else void submit(position).catch(() => {})
  }
  const stat = (id: 'health' | 'stamina') => modifiedTotal(sheetUniversalTotal(sheet, id), { id, universal: true }, root.effects, conditionCatalogKey)
  const thresholds = effectiveThresholds(root, stat('health'), stat('stamina'), sheet, 'display')
  function adjust(key: 'damage' | 'ap', value: (current: number) => number) {
    void change?.(play => ({ ...play, root: { ...play.root, [key]: key === 'ap' && play.root.defeated ? 0 : value(play.root[key] ?? 0) } })).catch(() => {})
  }
  const environmental = zone && occupied(zone.zones, zone.position).map(z =>
    [z.name, ...root.effects.filter(e => e.id.startsWith('environment/' + z.id + '/'))
      .map(e => effectDisplayName(e) + ' ' + zoneMagnitudeLabel(e))].join(' · ')
  ).join(' / ')
  const identity = <>{initiative && <strong className="combat-initiative" aria-label={'Initiative ' + initiative.value}
    title={'Stamina ' + initiative.stamina}>{initiative.value}</strong>}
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
      <div><PlayNumber label="Action Points" shortLabel="AP" value={root.ap ?? 0} disabled={root.defeated || busy || !change} onChange={n => adjust('ap', () => n)}
        onStep={delta => adjust('ap', n => stepValue(n, delta))} /><small role="note" aria-label={'Action Point Threshold ' + (thresholds.ap ?? '—')}><span className="wide-label">Action Point Threshold</span><span className="narrow-label">Threshold</span> <strong>{thresholds.ap ?? '—'}</strong></small></div>
      {zone && <label className="combat-position">Zone
        <select aria-label={'Zone for ' + row.name} value={zone.position ?? ''} disabled={busy || !zone.move}
          onChange={event => move(Number(event.target.value) || undefined)}>
          <option value="">—</option>{[1,2,3,4,5].map(n => <option key={n}>{n}</option>)}
        </select>
      </label>}
    </div>
    {environmental&&<small className="zone-effects">{environmental}</small>}
  </article>
}
