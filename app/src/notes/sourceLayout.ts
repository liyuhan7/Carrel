export interface SourcePoint {
  id: string
  top: number
}

/** Keep each group aligned with the first paragraph, even when another source is selected. */
export function sourceGroups (points: SourcePoint[], gap: number) {
  const groups: Array<{ top: number; entries: Array<SourcePoint & { number: number }> }> = []
  points.forEach((point, index) => {
    const last = groups.at(-1)
    const entry = { ...point, number: index + 1 }
    if (last && point.top - last.top < gap) last.entries.push(entry)
    else groups.push({ top: point.top, entries: [entry] })
  })
  return groups
}
