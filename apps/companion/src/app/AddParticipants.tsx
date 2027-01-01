import {useReturningSheet} from './CombatSync'
import {useState, type ReactNode} from 'react'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { alphabetical } from './alphabetical'

type Add = (source: Character, quantity: number) => Promise<void>
type Panel = 'enemy' | 'character' | null

export function AddParticipants({ library, present, panel, select, busy, add, children }: {
  library: Character[]; present: string[]; panel: string | null; select: (panel: Panel) => void
  busy: boolean; add: Add; children: ReactNode
}) {
  const characters = library.filter(a => !isEnemy(a.sheet?.sheetType) && !present.includes(a.id))
  const enemies = library.filter(a => isEnemy(a.sheet?.sheetType))
  return <>
    <footer className="sheet-footer encounter-footer">
      {children}
      <div className="participant-actions">
        <button className="primary-button" aria-expanded={panel === 'character'} disabled={busy || !characters.length}
          onClick={() => select(panel === 'character' ? null : 'character')}>Add Characters</button>
        <button className="primary-button" aria-expanded={panel === 'enemy'} disabled={busy || !enemies.length}
          onClick={() => select(panel === 'enemy' ? null : 'enemy')}>Add Enemies</button>
      </div>
    </footer>
    {(panel === 'character' || panel === 'enemy') &&
      <ParticipantForm key={panel} kind={panel} busy={busy} add={add}
        choices={panel === 'character' ? characters : enemies} close={() => select(null)} />}
  </>
}

export function ParticipantForm({ choices, kind, busy, add, close }: {
  choices: Character[]; kind: 'character' | 'enemy' | 'join'
  busy: boolean; add: Add; close: () => void
}) {
  const enemy = kind === 'enemy'
  const joining = kind === 'join'
  const sorted=alphabetical(choices,a=>a.name)
  const [selected,setSelected]=useState('')
  const id=choices.some(c=>c.id===selected)?selected:sorted[0]?.id??''
  const saving=useReturningSheet(enemy?'':id)
  const label = joining ? 'Character' : enemy ? 'Enemy Sheet' : 'Character Sheet'
  return <form className="combat-add panel" onSubmit={async event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const source = choices.find(a => a.id === fields.get('sheet'))
    if (!source || busy || saving) return
    try {
      await add(source, Number(fields.get('quantity') ?? 1))
      close()
    } catch { /* The tracker displays errors and keeps the selection available. */ }
  }}>
    <label>{label}<select name="sheet" required value={id} onChange={e=>setSelected(e.currentTarget.value)}>
      {sorted.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select></label>
    {enemy && <label>Quantity<input type="number" inputMode="numeric" name="quantity" min={1} max={30} required defaultValue={1} /></label>}
    {saving && (saving.failed ? <p role="alert">Combat progress could not be saved. <button type="button" onClick={saving.retry}>Retry</button></p>
      : <p role="status">Saving combat progress…</p>)}
    <div className="combat-add-actions">
      <button className="primary-button" disabled={busy || !choices.length || !!saving}>{joining ? 'Join Encounter' : 'Add to Combat'}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
    </div>
    {!choices.length && <small>{joining ? 'Create or import a sheet in your library first.' : 'No additional sheets available.'}</small>}
  </form>
}
