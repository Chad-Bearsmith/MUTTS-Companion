export function BuildWarnings({ warnings }: { warnings: readonly string[] }) {
  if (!warnings.length) return null
  return (
    <details className="sheet-item build-warnings">
      <summary>Build Review · {warnings.length} {warnings.length === 1 ? 'item' : 'items'}</summary>
      <div className="sheet-fields">
        <ul className="build-review-list">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
        <p className="sheet-note">Use your table’s rulings. These checks are advisory.</p>
      </div>
    </details>
  )
}
