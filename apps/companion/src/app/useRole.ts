import {useState} from 'react'
import type {ReactionRole, Trigger} from '@mutts/core/library/targeting'
import type {eligibility} from '../shared/targets'

export function useRole(event:string|undefined, rules:ReturnType<typeof eligibility>, trigger?:Trigger, keys?:string[]){
  const [choice,set]=useState<{event?:string;role:ReactionRole}>()
  const source=trigger?.source
  const options=source?rules.roles(source):[]
  const selected=choice?.event===event && choice && options.includes(choice.role)?choice.role:undefined
  return {
    source,options,
    show:!rules.automatic && !!trigger && options.length===2 && trigger.recipients.length>1 &&
      (rules.adjustment || keys?.some(key=>['defend','oppose','support'].includes(key))),
    read:(ids:string[])=>rules.roleFor(ids,selected),
    select:(role:ReactionRole)=>set({event,role}),
  }
}
