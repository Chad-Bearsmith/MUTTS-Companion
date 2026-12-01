import { effectsPage as renderEffects } from '../../apps/foundry/src/effect-panel.js'
import { sheet, play } from './model.js'
export { groupsOf, esc } from '../../apps/foundry/src/effect-panel.js'
const opened=new Set([play.root.effects[0]?.id])
export function effectsPage(pane,options){
  renderEffects(pane,{...options,sheet,opened,getDialog:()=>options.dialog})
}
