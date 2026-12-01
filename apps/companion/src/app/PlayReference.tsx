import { SheetIcon } from './SheetIcon'

const topics = [
  { title: 'Action Points', icon: 'Combat', text: 'Roll Stamina at the table and enter the AP you gain or spend. The AP threshold is the amount you can keep at the end of your turn. The base threshold is Stamina divided by 10, rounded up.' },
  { title: 'Damage & Defeat', icon: 'Flaws', text: 'The base Defeat Threshold is three times Health. Record damage and Defeated separately. When the effective threshold falls below current damage, reduce damage to that threshold and mark Defeated. Raising the threshold leaves a Defeated entity in that state until it recovers.' },
  { title: 'Independent Skills', icon: 'Independent', text: 'Use the enclosing Skill Total for Health. Independent Skills have their own damage and effects. They usually spend the parent’s AP. An Autonomous Tag shows a separate AP pool. You can override it in Build.' },
  { title: 'Improvement & Resets', icon: 'Build', text: 'Mark qualifying Skills for Improvement at the table. End Scene/Combat under the sheet name resets Action Points and scene trackers and keeps the marks. At the end of the session, open Build on the owning sheet and choose End Session under Improvements. Enter the BP gained for each marked Skill. Confirm to apply the gains, clear the marks and reset scene and session trackers.' },
]

export function PlayReference() {
  return <section className="quick-rules" aria-label="Quick Rules">
    <a href="https://docs.google.com/document/d/1-6kdlDALGNzKrOguzxKeVZMQhvBGUXS4QPWreO-lFTw/edit?usp=sharing"
      target="_blank" rel="noreferrer">Read the full rulebook online</a>
    {topics.map(({ title, icon, text }) => <article key={title} className="reading-pane">
      <h2><SheetIcon name={icon} />{title}</h2><p>{text}</p>
    </article>)}
  </section>
}
