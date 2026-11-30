import { categoryOrder, packLockKey, tagCategories } from '@mutts/core/domain/sheet'
import { canUseTagDefinition, referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { button, choose, el, field } from './controls.js'
import { reference } from './exchange.ts'

function library(packs) {
  return [reference,...packs].flatMap(({manifest,tags}) => tags.map(def => ({
    def, pin:{packId:manifest.packId ?? manifest.id,contentVersion:manifest.contentVersion,rulesRevision:manifest.rulesRevision},
    attribution:[manifest.source.title,manifest.source.attribution,manifest.source.license].filter(Boolean).join(' · '),
    origin:manifest.displayName ?? 'MUTTS'
  })))
}

function instance({def,pin,attribution}) {
  return {id:crypto.randomUUID(),label:def.label,category:def.category,variables:def.parameters.map(p => ({name:p.name,value:''})),
    reference:{...pin,definitionId:def.id,snapshot:tagSnapshot(def,attribution)}}
}

export function tagEditor(parent,entry,packs,refresh,bindings=[]) {
  const categories = categoryOrder[entry.function] ?? ['Flaw','Bane']
  const definitions = library(packs)
  const available = definitions.filter(({def}) => canUseTagDefinition(def,categories,entry.function))
  const panel = el('div')
  parent.append(panel)
  function rebuild() {
    panel.replaceChildren(el('h3','Tags'))
    function row(tag,remove,depth=0) {
      const article = el('article')
      article.className = 'mutts-card'
      article.append(el('b',tagDisplayName(tag)))
      const definition = tag.reference && definitions.find(o => o.def.id === tag.reference.definitionId && packLockKey(o.pin) === packLockKey(tag.reference))?.def
      if (tag.reference) {
        article.append(el('p',tag.reference.snapshot.description),el('small',tag.reference.snapshot.printedCost))
        if (tag.creditConfirmed || definition?.contexts.includes('Reward') || definition?.category === 'Restriction' || definition?.id === 'range.self-only') {
          const credit = choose(article,'Cost credit',[['no','Unconfirmed'],['yes','Confirmed']])
          credit.value = tag.creditConfirmed ? 'yes' : 'no'
          credit.onchange = () => { tag.creditConfirmed = credit.value === 'yes'; refresh() }
        }
      } else {
        const label = field(article,'Custom Tag name',tag.label)
        label.oninput = () => { tag.label = label.value; refresh() }
        const category = choose(article,'Category',(entry.function ? tagCategories : [tag.category]).filter(Boolean).map(c => [c,c]))
        category.value = tag.category
        category.onchange = () => { tag.category = category.value; refresh() }
        const cost = field(article,'Manual cost',tag.cost,'number')
        cost.removeAttribute('min')
        cost.oninput = () => { tag.cost = cost.value === '' ? null : cost.valueAsNumber; refresh() }
      }

      if (!tag.reference) {
        const addName = field(article,'New variable name','')
        article.append(button('Add variable',() => {
          const name = addName.value.trim()
          if (!name || tag.variables.some(v => v.name === name)) throw new Error('Enter a distinct variable name.')
          tag.variables.push({name,value:''})
          rebuild(); refresh()
        }))
      }
      for (const variable of tag.variables) {
        const input = field(article,variable.name,variable.value)
        if (bindings.length) {
          const options = el('datalist')
          options.id = 'bindings-'+crypto.randomUUID()
          for (const b of bindings) options.append(new Option(b,b))
          input.setAttribute('list',options.id)
          article.append(options)
        }
        input.oninput = () => { variable.value = input.value; if (variable.name === 'X') delete tag.nestedTag; refresh() }
        if (!tag.reference) article.append(button('Remove '+variable.name,() => {
          tag.variables = tag.variables.filter(v => v !== variable); rebuild(); refresh()
        }))
        const param = definition?.parameters.find(p => p.name === variable.name)
        if (param?.kind === 'tag' && depth < 8) {
          const choices = definitions.filter(o => param.categories.includes(o.def.category))
          const select = choose(article,'Bind library Tag',[['','Choose a Tag'],...choices.map((o,i) => [i,o.def.label+' · '+o.origin])])
          select.onchange = () => {
            if (!select.value) return
            tag.nestedTag = instance(choices[Number(select.value)])
            variable.value = tagDisplayName(tag.nestedTag)
            rebuild(); refresh()
          }
        }
      }
      article.append(button('Remove Tag',() => { remove(); rebuild(); refresh() }))
      panel.append(article)
      if (tag.nestedTag) row(tag.nestedTag,() => delete tag.nestedTag,depth+1)
    }
    if (entry.bane) row(entry.bane,() => { entry.bane = null })
    for (const tag of entry.tags) row(tag,() => { entry.tags = entry.tags.filter(t => t !== tag) })
    const search = field(panel,'Search Tags','','search')
    const category = choose(panel,'Filter by category',[['','All categories'], ...categories.map(c => [c,c])])
    const select = choose(panel,'Library Tag',[])
    const description = el('p')
    panel.append(description)
    function describe() {
      const option = available[Number(select.value)]
      description.textContent = select.value === '' || !option ? 'No matching Tags.' : option.def.ruleText ?? option.def.summary
    }
    function filter() {
      select.replaceChildren()
      for (const [index,{def,origin}] of available.entries()) {
        if (category.value && def.category !== category.value) continue
        if (!(def.label+' '+def.category+' '+(def.summary ?? '')).toLowerCase().includes(search.value.toLowerCase())) continue
        select.add(new Option(def.label+' · '+def.category+' · '+referenceCost(def)+' · '+origin,index))
      }
      describe()
    }
    category.onchange = search.oninput = filter
    select.onchange = describe
    filter()
    function add(tag) {
      if (!entry.function && tag.category === 'Bane') entry.bane = tag
      else entry.tags.push(tag)
      rebuild()
      refresh()
    }
    panel.append(button('Add selected Tag',() => {
      if (select.value === '') return
      add(instance(available[Number(select.value)]))
    }),button('Add custom Tag',() => add({id:crypto.randomUUID(),label:'Custom Tag',category:category.value || categories[0],cost:null,variables:[]})))
  }
  rebuild()
}
