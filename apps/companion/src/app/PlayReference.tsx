export function PlayReference() {
  return (
    <section className="sheet-fields" aria-label="Rules quick reference">
      <section className="panel">
        <h2>Action Points</h2>
        <p>Roll Stamina at the table and enter the AP you gain or spend. The AP threshold is the amount you can keep at the end of your turn. The base threshold is Stamina divided by 10, rounded up.</p>
      </section>
      <section className="panel">
        <h2>Damage &amp; Defeat</h2>
        <p>The base Defeat Threshold is three times Health. Record damage and Defeated separately. When the effective threshold falls below current damage, reduce damage to that threshold and mark Defeated. Raising the threshold leaves a Defeated entity in that state until it recovers.</p>
      </section>
      <section className="panel">
        <h2>Independent Skills</h2>
        <p>Use the enclosing Skill Total for Health. Independent Skills have their own damage and effects. They usually spend the parent’s AP. An Autonomous Tag shows a separate AP pool. You can override it in Build.</p>
      </section>
      <section className="panel">
        <h2>Improvement &amp; Resets</h2>
        <p>Mark qualifying Skills for Improvement at the table. In Build, choose End Session and enter the BP gained at the table for each marked Skill. Confirm to apply the gains and clear the marks. End Session also runs scene cleanup. Both cleanup actions reset Action Points.</p>
      </section>
      <p className="sheet-note">Quick reference for the manual Play controls.</p>
    </section>
  )
}
