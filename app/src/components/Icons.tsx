import type { ReactNode } from 'react'
import '../desk-theme.css'

export interface IconProps {
  size?: number
  className?: string
  strokeWidth?: number
}

function Svg ({
  size = 16,
  className,
  strokeWidth = 1.5,
  children
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `ui-icon ${className}` : 'ui-icon'}
    >
      {children}
    </svg>
  )
}

export function IconSearch (props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="7.25" cy="7.25" r="4.75" />
      <path d="M10.8 10.8 13.75 13.75" />
    </Svg>
  )
}

export function IconFolderPin (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.3 1.5h5.1A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
      <path d="M6.8 10.3 9.9 7.2M7.7 7.2h2.2v2.2" />
    </Svg>
  )
}

export function IconStar ({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Svg {...props}>
      <path
        d="M8 2.25 9.76 5.82l3.94.57-2.85 2.78.67 3.92L8 11.24l-3.52 1.85.67-3.92L2.3 6.39l3.94-.57L8 2.25Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </Svg>
  )
}

export function IconMore (props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconClose (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" />
    </Svg>
  )
}

export function IconChevronLeft (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </Svg>
  )
}

export function IconChevronRight (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </Svg>
  )
}

export function IconArrowUp (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 12.75V3.5M4.5 7 8 3.5 11.5 7" />
    </Svg>
  )
}

export function IconArrowDown (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 3.25v9.25M4.5 9 8 12.5 11.5 9" />
    </Svg>
  )
}

export function IconPlus (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 3.5v9M3.5 8h9" />
    </Svg>
  )
}

export function IconMinus (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 8h9" />
    </Svg>
  )
}

export function IconHeading (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 3.5v9M12 3.5v9M4 8h8" />
    </Svg>
  )
}

export function IconBold (props: IconProps) {
  return (
    <Svg strokeWidth={1.7} {...props}>
      <path d="M4.5 3.5h4a2.25 2.25 0 0 1 0 4.5h-4zM4.5 8h4.75a2.25 2.25 0 0 1 0 4.5H4.5z" />
    </Svg>
  )
}

export function IconList (props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="3.25" cy="4.25" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="3.25" cy="8" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="3.25" cy="11.75" r="0.85" fill="currentColor" stroke="none" />
      <path d="M6 4.25h7.25M6 8h7.25M6 11.75h7.25" />
    </Svg>
  )
}

export function IconQuote (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6.5 5.25H4.25A1.25 1.25 0 0 0 3 6.5v1.85A1.25 1.25 0 0 0 4.25 9.6H6.2v.65a1.85 1.85 0 0 1-1.85 1.85" />
      <path d="M13 5.25h-2.25A1.25 1.25 0 0 0 9.5 6.5v1.85A1.25 1.25 0 0 0 10.75 9.6h1.95v.65a1.85 1.85 0 0 1-1.85 1.85" />
    </Svg>
  )
}

export function IconPenTool (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11.35 2.65a1.5 1.5 0 0 1 2.12 2.12l-7.2 7.2L3 13l1.03-3.27 7.32-7.08Z" />
      <path d="M9.8 4.2 11.9 6.3" />
    </Svg>
  )
}

export function IconArchive (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 3.5h11v2.5h-11z" />
      <path d="M3.5 6v5.75A1.25 1.25 0 0 0 4.75 13h6.5a1.25 1.25 0 0 0 1.25-1.25V6" />
      <path d="M6.5 9h3" />
    </Svg>
  )
}

export function IconRotateCcw (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 7.5a4.75 4.75 0 1 1 1.15 3.45" />
      <path d="M3.5 4.25V7.5h3.25" />
    </Svg>
  )
}
