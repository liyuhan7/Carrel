import type { FileKind } from '../types'

const LABEL: Record<FileKind, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  md: 'MD',
  image: 'IMG',
  other: 'FILE'
}

const ICON_SRC: Record<FileKind, string> = {
  pdf: 'icons/doc-pdf.png',
  docx: 'icons/doc-docx.png',
  pptx: 'icons/doc-pptx.png',
  md: 'icons/doc-markdown.png',
  image: 'icons/doc-image.png',
  other: 'icons/doc-pdf.png'
}

export function DocIcon ({ kind, size = 22 }: { kind: FileKind; size?: number }) {
  return (
    <img
      src={ICON_SRC[kind]}
      width={size}
      height={size}
      className="doc-kind-icon"
      alt=""
      aria-hidden="true"
    />
  )
}

export function TypeBadge ({ kind, ext }: { kind: FileKind; ext?: string }) {
  const label = kind === 'other' && ext ? ext.toUpperCase().slice(0, 4) : LABEL[kind]
  return <span className={`type-badge type-${kind}`}>{label}</span>
}
