import type { FileKind } from '../types'

const LABEL: Record<FileKind, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  md: 'MD',
  image: 'IMG',
  other: 'FILE'
}

/**
 * Crisp 24×24 mineral-duotone micro-vector icons for all 6 document kinds.
 * Silhouettes (portrait folded sheet, landscape slide, clean manuscript, # mark,
 * landscape frame, blank sheet) + low-saturation mineral inks stay distinguishable
 * from 15px workspace tabs up to 22px list rows and remain stable across themes.
 */
export function DocIcon ({ kind, size = 20 }: { kind: FileKind; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`doc-kind-icon is-${kind}`}
      data-kind={kind}
      aria-hidden="true"
    >
      {kind === 'pdf' && (
        <>
          <path
            d="M5.5 2.75H14l4.5 4.5v12.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 19.75V4.25a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="#f3eae7"
            stroke="#945b53"
            strokeWidth="1.5"
          />
          <path d="M14 2.75v3a1.5 1.5 0 0 0 1.5 1.5h3" fill="#e5cdc6" stroke="#945b53" strokeWidth="1.5" />
          <path d="M7.25 3v6.2l1.6-1.25 1.6 1.25V3" fill="#945b53" />
          <path d="M7.5 13.75h7.5M7.5 16.75h5" stroke="#945b53" strokeWidth="1.5" />
        </>
      )}
      {kind === 'pptx' && (
        <>
          <rect
            x="2.25"
            y="4.75"
            width="19.5"
            height="14.5"
            rx="2.25"
            fill="#f3ece2"
            stroke="#825f3d"
            strokeWidth="1.5"
          />
          <rect
            x="5.25"
            y="8.25"
            width="5.5"
            height="7.5"
            rx="1"
            fill="#e0cab0"
            stroke="#825f3d"
            strokeWidth="1.25"
          />
          <path d="M13.5 9.25h5M13.5 12.25h4.2M13.5 15.25h3" stroke="#825f3d" strokeWidth="1.5" />
        </>
      )}
      {kind === 'docx' && (
        <>
          <rect
            x="4.25"
            y="2.75"
            width="15.5"
            height="18.5"
            rx="2.25"
            fill="#e9eff4"
            stroke="#4d6478"
            strokeWidth="1.5"
          />
          <rect x="7.25" y="6.25" width="6.5" height="2.4" rx="1" fill="#4d6478" />
          <path d="M7.25 11.75h9.5M7.25 14.5h9.5M7.25 17.25h6" stroke="#4d6478" strokeWidth="1.5" />
        </>
      )}
      {kind === 'md' && (
        <>
          <rect
            x="4.25"
            y="2.75"
            width="15.5"
            height="18.5"
            rx="2.25"
            fill="#eeecf2"
            stroke="#6b6278"
            strokeWidth="1.5"
          />
          <path
            d="M10.4 8.25 9.3 15.75M14.7 8.25 13.6 15.75M7.75 10.75h8.5M7.25 13.5h8.5"
            stroke="#6b6278"
            strokeWidth="1.6"
          />
        </>
      )}
      {kind === 'image' && (
        <>
          <rect
            x="2.25"
            y="4.5"
            width="19.5"
            height="15"
            rx="2.5"
            fill="#edf5f1"
            stroke="#225542"
            strokeWidth="1.5"
          />
          <circle cx="8" cy="9.25" r="1.5" fill="#225542" />
          <path d="M3.2 18.4 9.2 12.6l3.4 3 3-2.6 5.2 5.4Z" fill="#c6dfd2" />
          <path d="M3.5 17.75 9.2 12.5l3.4 3 3-2.5 4.9 4.75" stroke="#225542" strokeWidth="1.45" />
        </>
      )}
      {kind === 'other' && (
        <>
          <path
            d="M5.5 2.75H14l4.5 4.5v12.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 19.75V4.25a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="#efede7"
            stroke="#666d67"
            strokeWidth="1.5"
          />
          <path d="M14 2.75v3a1.5 1.5 0 0 0 1.5 1.5h3" fill="#dfdcd3" stroke="#666d67" strokeWidth="1.5" />
          <path d="M8.5 13.75h7" stroke="#666d67" strokeOpacity="0.65" strokeWidth="1.5" />
        </>
      )}
    </svg>
  )
}

export function TypeBadge ({ kind, ext }: { kind: FileKind; ext?: string }) {
  const label = kind === 'other' && ext ? ext.toUpperCase().slice(0, 4) : LABEL[kind]
  return <span className={`type-badge type-${kind}`}>{label}</span>
}
