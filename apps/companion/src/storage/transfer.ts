import {applyPlayChange} from './characters'
import {transferReward,type Holder} from '../library/transfer'
import {combatStore,characterStore,transact} from './database'
import {refreshOfficialRules} from '../library/current-rules'

export function saveTransfer(from:Holder,to:Holder,skill:string,combat:boolean,recipientPays:boolean){
  return transact<Holder[]>(combat?combatStore:characterStore,'readwrite',(store,done,abort)=>{
    const first=store.get(from.id),second=store.get(to.id)
    second.onsuccess=()=>{
      if(first.result?.revision!==from.revision||second.result?.revision!==to.revision)
        return abort(new Error('A sheet changed. Review the transfer again.'))
      try{
        const rows=transferReward(refreshOfficialRules(first.result),refreshOfficialRules(second.result),skill,combat,recipientPays)
        for(const row of rows){
          row.play=applyPlayChange(row.play,row.sheet,p=>p,combat)
          store.put(row)
        }
        done(rows)
      }catch(error){abort(error instanceof Error?error:new Error('Transfer failed.'))}
    }
  })
}
