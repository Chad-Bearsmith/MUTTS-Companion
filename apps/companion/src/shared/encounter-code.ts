export const codeHint = 'Use 3–24 letters, numbers, or hyphens. Start and end with a letter or number.'

export function encounterCode(input: string): string | null {
  const code = input.trim()
  return /^[a-zA-Z0-9][a-zA-Z0-9-]{1,22}[a-zA-Z0-9]$/.test(code) ? code.toUpperCase() : null
}
