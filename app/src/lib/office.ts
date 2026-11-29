// Helpers for Office documents (DOCX / PPTX) converted to cached PDF previews.
import type { FileRec } from '../types.ts'

/** True for Office formats that preview by converting to a cached PDF. */
export function isOfficeDocument (file: FileRec | null | undefined): boolean {
  return Boolean(file && (file.kind === 'docx' || file.kind === 'pptx'))
}

/** True when this file can be rendered by PdfViewer right now (native PDF or ready converted PDF). */
export function isPdfMode (file: FileRec | null | undefined): boolean {
  if (!file) return false
  if (file.kind === 'pdf') return true
  return (
    isOfficeDocument(file) &&
    Boolean(file.pdfPreview?.path) &&
    file.pdfPreview?.sourceHash === file.hash
  )
}

/** True when the file uses paginated PDF viewing (including Office docs backed by PDF). */
export function isPagedFile (file: FileRec | null | undefined): boolean {
  return isPdfMode(file)
}

/** Path passed to PdfViewer / thumbnail renderer when rendering in PDF mode. */
export function effectivePdfPath (file: FileRec): string {
  if (file.kind === 'pdf') return file.path
  return file.pdfPreview?.path || file.path
}

/** Revision token for PdfAdapter so converted PDFs invalidate stale geometry when output changes. */
export function effectivePdfRevision (file: FileRec): string {
  if (file.kind === 'pdf') return file.hash
  return file.pdfPreview?.pdfHash ? `${file.hash}:${file.pdfPreview.pdfHash}` : file.hash
}
