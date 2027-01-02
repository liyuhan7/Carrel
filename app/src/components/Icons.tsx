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

export function IconNotice ({ error, ...props }: IconProps & { error?: boolean }) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="6.4" />
      <path d={error ? 'M8 4.8v4M8 11.3v.1' : 'M8 4.6v.1M8 7.2v4'} />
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

export function IconDisclosure ({ expanded = false, ...props }: IconProps & { expanded?: boolean }) {
  return (
    <Svg {...props}>
      <path d={expanded ? 'M3.5 10 8 5.5l4.5 4.5' : 'M3.5 6 8 10.5 12.5 6'} />
    </Svg>
  )
}

export function IconArrowLeft (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M13 8H3m4-4L3 8l4 4" />
    </Svg>
  )
}

export function IconArrowRight (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 8h10M9 4l4 4-4 4" />
    </Svg>
  )
}

export function IconSource (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3.5 12.5 9-9m-7 0h7v7" />
    </Svg>
  )
}

export function IconExternalLink (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 2.5h4.5V7m0-4.5L7 9M6 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </Svg>
  )
}

export function IconRefresh (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 6.5A5.7 5.7 0 0 1 13 5l.5 1M10 6h3.5V2.5M13.5 9.5A5.7 5.7 0 0 1 3 11l-.5-1M6 10H2.5v3.5" />
    </Svg>
  )
}

export function IconPin ({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Svg {...props}>
      <path d="M5 2.5h6l-1 5 2.5 2v1h-9v-1l2.5-2z" fill={filled ? 'currentColor' : 'none'} />
      <path d="M8 10.5V14" />
    </Svg>
  )
}

export function IconStop (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none" />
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

export function IconTrash (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 4.25h12M6 4.25V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.25" />
      <path d="m3.5 4.25.65 8.45A1.4 1.4 0 0 0 5.55 14h4.9a1.4 1.4 0 0 0 1.4-1.3l.65-8.45M6.5 7v4.25M9.5 7v4.25" />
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

export function IconCheck (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.2 8.4 6.4 11.6 12.8 4.8" />
    </Svg>
  )
}

export function IconScope (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="2.5" width="10" height="11" rx="1.8" />
      <path d="M5.5 6h5M5.5 8.8h5M5.5 11.4h3" />
    </Svg>
  )
}

export function IconStack (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2.4 2.5 5.4 8 8.4l5.5-3-5.5-3Z" />
      <path d="M2.5 8.2 8 11.2l5.5-3M2.5 11 8 14l5.5-3" />
    </Svg>
  )
}

export function IconGlobe (props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.6 1.5 2.4 3.4 2.4 5.5S9.6 12 8 13.5C6.4 12 5.6 10.1 5.6 8S6.4 4 8 2.5Z" />
    </Svg>
  )
}

export function IconImage (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="3" width="11" height="10" rx="1.8" />
      <circle cx="6" cy="6.4" r="1" fill="currentColor" stroke="none" />
      <path d="M3 11.2 6.4 8.2l2.4 2.1 1.7-1.5L13 11.2" />
    </Svg>
  )
}

export function IconLayoutCards (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="2.8" width="11" height="4.2" rx="1.2" />
      <rect x="2.5" y="9" width="4.7" height="4.2" rx="1.2" />
      <rect x="8.8" y="9" width="4.7" height="4.2" rx="1.2" />
    </Svg>
  )
}

export function IconHome (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 7.4 8 2.8l5.5 4.6" />
      <path d="M4 6.6v6.2a.9.9 0 0 0 .9.9h6.2a.9.9 0 0 0 .9-.9V6.6" />
      <path d="M6.6 13.7V9.8h2.8v3.9" />
    </Svg>
  )
}

export function IconCourses (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 3.6h4.1A1.9 1.9 0 0 1 8 5.1a1.9 1.9 0 0 1 1.4-1.5h4.1v8.9H9.4A1.9 1.9 0 0 0 8 13.4a1.9 1.9 0 0 0-1.4-.9H2.5V3.6Z" />
      <path d="M8 5.1v8.3" />
    </Svg>
  )
}

export function IconLibrary (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 4.3A1.3 1.3 0 0 1 3.8 3h2.7l1.3 1.5h4.4a1.3 1.3 0 0 1 1.3 1.3v6.1a1.3 1.3 0 0 1-1.3 1.3H3.8a1.3 1.3 0 0 1-1.3-1.3V4.3Z" />
      <path d="M5.2 8.8h5.6" />
    </Svg>
  )
}

export function IconNotes (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 2.5h5.6l2.9 2.9v8.1a.9.9 0 0 1-.9.9H4a.9.9 0 0 1-.9-.9V3.4a.9.9 0 0 1 .9-.9Z" />
      <path d="M9.5 2.5v3h3" />
      <path d="M5.5 8.2h5M5.5 10.8h3.4" />
    </Svg>
  )
}

export function IconWorkspace (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.6" />
      <path d="M6.2 2.8v10.4M10.2 2.8v10.4" />
    </Svg>
  )
}

export function IconSliders (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 4.6h11M2.5 8h11M2.5 11.4h11" />
      <circle cx="5.5" cy="4.6" r="1.4" fill="var(--bg-app)" />
      <circle cx="10.5" cy="8" r="1.4" fill="var(--bg-app)" />
      <circle cx="6.5" cy="11.4" r="1.4" fill="var(--bg-app)" />
    </Svg>
  )
}

export function IconTable (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="3" width="11" height="10" rx="1.4" />
      <path d="M2.5 6.4h11M2.5 9.7h11M6.6 3v10" />
    </Svg>
  )
}

export function IconFormula (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.2H4.4L8.8 8l-4.4 4.8H12" />
    </Svg>
  )
}

export function IconSlash (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" />
      <path d="M9.6 5.2 6.4 10.8" />
    </Svg>
  )
}

export function IconCode (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5.6 4.5 2.4 8l3.2 3.5M10.4 4.5 13.6 8l-3.2 3.5M9.1 3.6 6.9 12.4" />
    </Svg>
  )
}

export function IconBookmark ({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Svg {...props}>
      <path
        d="M4.2 2.8h7.6a.8.8 0 0 1 .8.8v9.9L8 10.9l-4.6 2.6V3.6a.8.8 0 0 1 .8-.8Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </Svg>
  )
}

export function IconGripVertical (props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="5.75" cy="4" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="10.25" cy="4" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="5.75" cy="8" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="10.25" cy="8" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="5.75" cy="12" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="10.25" cy="12" r="0.95" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function IconPaneCollapse (props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="3" width="11" height="10" rx="1.8" />
      <path d="M5.5 8h5" />
    </Svg>
  )
}

export function IconImport (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2.5v7.2M5.2 7.1 8 9.9l2.8-2.8" />
      <path d="M3 10.6v1.6a1.3 1.3 0 0 0 1.3 1.3h7.4a1.3 1.3 0 0 0 1.3-1.3v-1.6" />
    </Svg>
  )
}

export function IconExport (props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 9.7V2.5M5.2 5.1 8 2.3l2.8 2.8" />
      <path d="M3 10.6v1.6a1.3 1.3 0 0 0 1.3 1.3h7.4a1.3 1.3 0 0 0 1.3-1.3v-1.6" />
    </Svg>
  )
}
