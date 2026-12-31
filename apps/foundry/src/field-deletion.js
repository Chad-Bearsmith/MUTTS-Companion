// Foundry v14 document updates take an operator at the actual field path.
export function deleteField() {
  return new globalThis.foundry.data.operators.ForcedDeletion()
}
