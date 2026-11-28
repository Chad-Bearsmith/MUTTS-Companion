export function PlayReference() {
  return (
    <section className="sheet-fields" aria-label="Rules quick reference">
      <section className="panel">
        <h2>Action Points</h2>
        <p>Roll Stamina at the table and enter the AP you gain or spend. The AP threshold is the amount you can keep at the end of your turn. The base threshold is Stamina divided by 10, rounded up.</p>
      </section>
      <section className="panel">
        <h2>Damage and Defeat</h2>
        <p>The base Defeat Threshold is three times Health. Record damage and Defeated separately. When the effective threshold falls below current damage, reduce damage to that threshold and mark Defeated. Raising the threshold leaves a Defeated entity in that state until it recovers.</p>
      </section>
      <section className="panel">
        <h2>Independent Skills</h2>
        <p>Use the enclosing Skill Total for Health. Independent Skills have their own damage and effects. They usually spend the parent’s AP. Enable an Autonomous pool when the table uses one.</p>
      </section>
      <section className="panel">
        <h2>Improvement and resets</h2>
        <p>Mark qualifying Skills Pending at the table. After resolving Improvement, apply the build changes and mark the Skill Resolved. Starting a new session clears Improvement marks. Manage effect Magnitudes and counter resets according to their sources.</p>
      </section>
      <p className="sheet-note">Quick reference for the manual Play controls.</p>
    </section>
  )
}
