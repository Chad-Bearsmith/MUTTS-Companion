import { summaryText } from './sheet-display'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { ListRender } from './SheetLayoutView'
import { PlayNumber, stepValue } from './PlayNumber'
import { PortraitField } from './PortraitField'
import { resetScopes } from '@mutts/core/domain/play'
import type { EntityPlay, SkillTracker } from '@mutts/core/domain/play'
import { useDraftNameOrder } from './alphabetical'

export function CharacterArt({ art, description, settings, onChange, onDescriptionChange, onLoading }: {
  art?: string
  description: string
  settings?: NativeFieldSetting[]
  onChange: (art?: string) => void
  onDescriptionChange: (description: string) => void
  onLoading: (loading: boolean) => void
}) {
  return (
    <section className="panel sheet-fields" aria-label="Character Art">
      <h2>Character Art</h2>
      <NativeFields section="art" mode="build" settings={settings} views={{
        art: (label) => <PortraitField art={art} alt="Character art preview" label={label ?? 'Choose Character Art'} onChange={onChange} onLoading={onLoading} />,
        'art-divider': () => art && description && <hr className="portrait-divider" />,
        description: (label) => <label>{label ?? 'Description'}
          <textarea value={description} onChange={(event) => onDescriptionChange(event.target.value)} />
        </label>,
      }} />
    </section>
  )
}

export function BuildCounters({ state, skill, activeSkills, onChange, list }: {
  state: EntityPlay
  skill?: { id: string; name: string }
  activeSkills?: ReadonlySet<string>
  list?: ListRender
  onChange: (state: EntityPlay) => void
}) {
  const skillId = skill?.id ?? null
  const names = useDraftNameOrder()
  const counters = state.trackers.filter((tracker) => !tracker.automatic && (!list || list.contains(tracker)) && (tracker.skillId === skillId ||
    (activeSkills && tracker.skillId !== null && !activeSkills.has(tracker.skillId))))

  function update(tracker: SkillTracker) {
    onChange({ ...state, trackers: state.trackers.map((item) => item.id === tracker.id ? tracker : item) })
  }

  return (
    <div className="sheet-fields">
      {names.sort(counters).map((tracker) => (
        <details className="sheet-item counter-editor" key={tracker.id} {...names.events(tracker)}>
          <summary>{summaryText([['name', tracker.name || 'New Counter']], list?.summaryFields?.(tracker.id))}</summary>
          <div className="sheet-fields">
            {activeSkills && tracker.skillName && <p className="sheet-note">Originally recorded for {tracker.skillName}</p>}
            <NativeFields section="counters" entryId={tracker.id} mode="build" settings={list?.nativeFields} views={{
              name: (label) => <label>{label ?? 'Counter Name'}
                <input required value={tracker.name} onChange={(event) => update({ ...tracker, name: event.target.value })} />
              </label>,
              scope: (label) => <label>{label ?? 'Reset Scope'}
                <select value={tracker.scope} onChange={(event) => {
                  const scope = resetScopes.find((value) => value === event.target.value)
                  if (scope) update({ ...tracker, scope })
                }}>
                  {resetScopes.map((scope) => <option key={scope}>{scope}</option>)}
                </select>
              </label>,
              reset: (label) => <PlayNumber label={label ?? 'Reset Value'} value={tracker.resetTo ?? 0}
                onChange={(resetTo) => update({ ...tracker, resetTo })}
                onStep={(delta) => update({ ...tracker, resetTo: stepValue(tracker.resetTo ?? 0, delta) })} />,
              count: (label) => list && <PlayNumber label={label ?? 'Count'} value={tracker.count}
                onChange={(count) => update({ ...tracker, count })}
                onStep={(delta) => update({ ...tracker, count: stepValue(tracker.count, delta) })} />,
            }} defaults={(draw) => <>{draw('name')}{draw('scope')}{draw('reset')}</>} />
            {list?.entryFields(tracker.id)}
            <button className="secondary-button" type="button" onClick={() =>
              onChange({ ...state, trackers: state.trackers.filter(({ id }) => id !== tracker.id) })
            }>Remove Counter</button>
          </div>
        </details>
      ))}
      <div><button className="secondary-button" type="button" onClick={() => {
        const tracker: SkillTracker = { id: crypto.randomUUID(), ...(list?.listKey && { layoutList: list.listKey }), name: '', skillId, skillName: skill?.name ?? '', count: 0, scope: 'Manual' }
        onChange({ ...state, trackers: [...state.trackers, tracker] })
      }}>{skill ? 'Add Counter' : 'Add General Counter'}</button></div>
    </div>
  )
}
