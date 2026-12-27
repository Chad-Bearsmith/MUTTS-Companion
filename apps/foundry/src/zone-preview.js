// Setup is a visual sample at elevation 0. Actual drops use Region.testPoint.
export function sampleCoverage(rect, regions, assignments, size = 90) {
  const overlaps = new Set(), cells = [], groups = new Map()
  const active = regions.map((region, i) => ({region, zone: Number(assignments[i])})).filter(a => a.zone)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const point = {
        x: rect.x + (x + 0.5) * rect.width / size,
        y: rect.y + (y + 0.5) * rect.height / size,
        elevation: 0,
      }
      const hits = active.filter(a => a.region.testPoint(point))
      const first = hits[0]?.zone ?? 0
      const value = hits.some(a => a.zone !== first) ? -1 : first
      if (value < 0) for (const a of hits) overlaps.add(a.region.name)
      cells.push(value)
      if (!groups.has(value)) groups.set(value, [])
      groups.get(value).push({x, y})
    }
  }
  const pins = []
  for (const [value, points] of groups) {
    // Keep the label inside the sampled shape, even on a concave Region.
    const cx = points.reduce((sum,p) => sum + p.x, 0) / points.length
    const cy = points[Math.floor(points.length * (value > 0 ? 0.1 : 0.5))].y
    const distance = p => (cx - p.x) ** 2 + (cy - p.y) ** 2
    const {x,y} = points.reduce((a,b) => distance(a) <= distance(b) ? a : b)
    pins.push({value, x: (x + 0.5) / size, y: (y + 0.5) / size})
  }
  return {size, cells, pins, gaps: groups.has(0), overlaps: [...overlaps]}
}
