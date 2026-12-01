import { useState } from 'react'
import { SheetIcon } from './SheetIcon'

const topics = [
  { title: 'Action Points', icon: 'Combat', text: 'Roll Stamina at the table and enter the AP you gain or spend. The AP threshold is the amount you can keep at the end of your turn. The base threshold is Stamina divided by 10, rounded up.' },
  { title: 'Damage & Defeat', icon: 'Flaws', text: 'The base Defeat Threshold is three times Health. Record damage and Defeated separately. When the effective threshold falls below current damage, reduce damage to that threshold and mark Defeated. Raising the threshold leaves a Defeated entity in that state until it recovers.' },
  { title: 'Independent Skills', icon: 'Independent', text: 'Use the enclosing Skill Total for Health. Independent Skills have their own damage and effects. They usually spend the parent’s AP. An Autonomous Tag shows a separate AP pool. You can override it in Build.' },
  { title: 'Improvement & Resets', icon: 'Build', text: 'Mark qualifying Skills for Improvement at the table. In Build, choose End Session and enter the BP gained at the table for each marked Skill. Confirm to apply the gains and clear the marks. End Session also runs scene cleanup. Both cleanup actions reset Action Points.' },
]

export function PlayReference() {
  const [selected, select] = useState(0)
  const topic = topics[selected]
  return <section className="help-workspace" aria-label="Rules quick reference">
    <nav aria-label="Rule topics">{topics.map(({ title, icon }, index) =>
      <button type="button" key={title} aria-pressed={selected === index} onClick={() => select(index)}>
        <SheetIcon name={icon} />{title}</button>)}</nav>
    <article className="reading-pane" aria-live="polite"><h2>{topic.title}</h2><p>{topic.text}</p></article>
  </section>
}
