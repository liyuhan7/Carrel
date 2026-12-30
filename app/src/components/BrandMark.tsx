/**
 * Inline SVG brand marks ("松柏微光") reading --brand-tab, --brand-primary,
 * and --text-primary directly from html[data-theme].
 */
export function BrandMark ({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="var(--brand-tab, #d4eee2)"
        d="M38.6 9.0 A24 24 0 1 0 33.4 55.9 C24.4 51.0 20.8 42.6 20.8 32.0 C20.8 21.2 25.6 13.0 38.6 9.0 Z"
      />
      <path
        fill="var(--brand-tab, #d4eee2)"
        fillOpacity="0.26"
        d="M26.8 41.2 C33.4 35.0 42.6 33.6 55.0 37.6 A24 24 0 0 1 53.2 43.2 C44.6 40.4 35.8 41.0 29.0 45.8 C27.8 44.4 27.1 42.8 26.8 41.2 Z"
      />
      <path
        fill="var(--brand-tab, #d4eee2)"
        fillOpacity="0.46"
        d="M29.0 45.8 C35.8 41.0 44.6 40.4 53.2 43.2 A24 24 0 0 1 37.6 55.3 C33.0 52.6 30.2 49.4 29.0 45.8 Z"
      />
      <circle cx="44.0" cy="22.8" r="7.2" fill="#e89a5c" />
    </svg>
  )
}

export function BrandLockup ({ height = 44, className }: { height?: number; className?: string }) {
  const width = Math.round((210 / 64) * height)
  return (
    <svg
      viewBox="0 0 210 64"
      width={width}
      height={height}
      fill="none"
      className={className}
      role="img"
      aria-label="Carrel"
    >
      <g>
        <path
          fill="var(--brand-primary, #225542)"
          d="M38.6 9.0 A24 24 0 1 0 33.4 55.9 C24.4 51.0 20.8 42.6 20.8 32.0 C20.8 21.2 25.6 13.0 38.6 9.0 Z"
        />
        <path
          fill="var(--brand-primary, #225542)"
          fillOpacity="0.24"
          d="M26.8 41.2 C33.4 35.0 42.6 33.6 55.0 37.6 A24 24 0 0 1 53.2 43.2 C44.6 40.4 35.8 41.0 29.0 45.8 C27.8 44.4 27.1 42.8 26.8 41.2 Z"
        />
        <path
          fill="var(--brand-primary, #225542)"
          fillOpacity="0.44"
          d="M29.0 45.8 C35.8 41.0 44.6 40.4 53.2 43.2 A24 24 0 0 1 37.6 55.3 C33.0 52.6 30.2 49.4 29.0 45.8 Z"
        />
        <circle cx="44.0" cy="22.8" r="7.2" fill="#cc6533" />
      </g>
      <text
        x="72"
        y="45"
        fill="var(--text-primary, #172e29)"
        fontFamily="Baskerville, 'Baskerville Old Face', Georgia, serif"
        fontSize="42"
        letterSpacing="-1.1"
      >
        Carrel
      </text>
    </svg>
  )
}
