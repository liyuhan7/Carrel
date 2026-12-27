// Keep existing annotations and colour filters aligned with the current swatches.
const swatches: Record<string, string> = {
  '#d9c48f': '#ffeb70',
  '#5f6f79': '#80d9ff',
  '#6d8272': '#87efa5',
  '#a4685c': '#ff9a91',
  '#8a7ba6': '#c6a4ff'
}

export const PALETTE = Object.values(swatches)

export function paletteColor (color = PALETTE[0]) {
  return swatches[color.toLowerCase()] ?? color
}
