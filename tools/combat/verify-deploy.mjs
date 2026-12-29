import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

export function deployedVersion(output) {
  const id = output.trim().split('\n').map(line => JSON.parse(line))
    .findLast(row => row.type === 'deploy' && row.worker_name === 'mutts-combat')?.version_id
  if (!id) throw new Error('Wrangler did not report a mutts-combat version.')
  return id
}

// Require two matching uncached responses before opening production test rooms.
export async function waitForVersion(url, expected, request = fetch, pause = sleep, attempts = 30) {
  let matches = 0
  for (let i = 0; i < attempts; i++) {
    const endpoint = new URL('/version', url)
    endpoint.searchParams.set('check', crypto.randomUUID())
    let id
    try {
      const response = await request(endpoint, {cache:'no-store',signal:AbortSignal.timeout(5000)})
      if (response.ok) id = (await response.json()).id
    } catch { /* A deployment may still be propagating. */ }
    matches = id === expected ? matches + 1 : 0
    if (matches === 2) return
    if (i < attempts - 1) await pause(3000)
  }
  throw new Error('Production did not stabilize on Combat Worker ' + expected)
}

if (import.meta.main) {
  const expected = deployedVersion(readFileSync(process.argv[2], 'utf8'))
  await waitForVersion(process.argv[3], expected)
  console.log('Verified Combat Worker', expected)
}
