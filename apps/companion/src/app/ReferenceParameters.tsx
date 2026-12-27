import { whenBinding, whenHelp } from '@mutts/core/library/flaw-events'
import type { ReferenceParameter } from '@mutts/core/library/reference'

export function ReferenceParameters({ id, parameters }: { id:string; parameters: readonly ReferenceParameter[] }) {
  if (!parameters.length) return null
  return (
    <dl className="tag-parameters">
      {parameters.map((parameter) => (
        <div key={parameter.name}>
          <dt>{parameter.name}</dt>
          <dd>{parameter.kind === 'integer'
            ? parameter.minimum !== null && parameter.maximum !== null
              ? `${parameter.description}. Whole number from ${parameter.minimum} to ${parameter.maximum}.`
              : `${parameter.description}. See the rule for any limits.`
            : parameter.name === 'X' && whenBinding(id) ? whenHelp
            : parameter.kind === 'text' ? parameter.description
              : `Choose a ${parameter.categories.join(' or ')} Tag and specify its X, Y, and Z variables where applicable. N is optional unless the rules state otherwise.`}</dd>
        </div>
      ))}
    </dl>
  )
}
