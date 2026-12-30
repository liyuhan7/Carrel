import { Extension, type Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

const PROSE_INDENT = '\u3000\u3000'
const CODE_INDENT = '  '

export function indentPlainTextLines (
  value: string,
  start: number,
  end: number,
  outdent: boolean
): { value: string; start: number; end: number } | null {
  if (!outdent && start === end) {
    return {
      value: `${value.slice(0, start)}${CODE_INDENT}${value.slice(end)}`,
      start: start + CODE_INDENT.length,
      end: start + CODE_INDENT.length
    }
  }
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const lineEndIdx = value.indexOf('\n', end)
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx
  const lines = value.slice(lineStart, lineEnd).split('\n')

  let changed = false
  let firstDelta = 0
  let totalDelta = 0
  const nextLines = lines.map((line, idx) => {
    if (!outdent) {
      changed = true
      if (idx === 0) firstDelta = CODE_INDENT.length
      totalDelta += CODE_INDENT.length
      return CODE_INDENT + line
    }
    const removed = line.startsWith(CODE_INDENT)
      ? 2
      : line.startsWith('\t') || line.startsWith(' ')
        ? 1
        : 0
    if (removed > 0) {
      changed = true
      if (idx === 0) firstDelta = -removed
      totalDelta -= removed
      return line.slice(removed)
    }
    return line
  })

  if (!changed) return null
  const nextStart = Math.max(lineStart, start + firstDelta)
  return {
    value: value.slice(0, lineStart) + nextLines.join('\n') + value.slice(lineEnd),
    start: nextStart,
    end: Math.max(nextStart, end + totalDelta)
  }
}

function indentCodeBlock (editor: Editor, outdent: boolean): boolean {
  const { state, view } = editor
  const { from, to, $from } = state.selection
  if ($from.parent.type.name !== 'codeBlock') return false
  const blockStart = $from.start()
  const blockText = $from.parent.textContent
  const next = indentPlainTextLines(blockText, from - blockStart, to - blockStart, outdent)
  if (!next) return true
  const tr = state.tr.insertText(next.value, blockStart, blockStart + blockText.length)
  tr.setSelection(TextSelection.create(tr.doc, blockStart + next.start, blockStart + next.end)).scrollIntoView()
  view.dispatch(tr)
  return true
}

function leadingIndentLength (text: string): number {
  if (text.startsWith(PROSE_INDENT)) return 2
  if (text.startsWith('\u3000') || text.startsWith('\t')) return 1
  if (text.startsWith(CODE_INDENT)) return 2
  if (text.startsWith(' ')) return 1
  return 0
}

function indentProse (editor: Editor, outdent: boolean): boolean {
  const { state, view } = editor
  const { from, to, empty, $from } = state.selection
  if (!$from.parent.isTextblock) return true

  const blocks: Array<{ start: number; text: string }> = []
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      blocks.push({ start: pos + 1, text: node.textContent })
      return false
    }
    return true
  })
  if (blocks.length === 0) return true

  if (!outdent) {
    const wholeSingleBlock = blocks.length === 1 && !empty &&
      from <= blocks[0].start && to >= blocks[0].start + blocks[0].text.length
    if (blocks.length > 1 || wholeSingleBlock) {
      const tr = state.tr
      for (let i = blocks.length - 1; i >= 0; i--) {
        tr.insert(blocks[i].start, state.schema.text(PROSE_INDENT))
      }
      view.dispatch(tr.scrollIntoView())
      return true
    }
    if (empty && $from.parentOffset === 0) {
      const tr = state.tr.insert(from, state.schema.text(PROSE_INDENT))
      tr.setSelection(TextSelection.create(tr.doc, from + PROSE_INDENT.length)).scrollIntoView()
      view.dispatch(tr)
      return true
    }
    view.dispatch(state.tr.insertText(PROSE_INDENT, from, to).scrollIntoView())
    return true
  }

  const tr = state.tr
  let changed = false
  for (let i = blocks.length - 1; i >= 0; i--) {
    const remove = leadingIndentLength(blocks[i].text)
    if (remove > 0) {
      tr.delete(blocks[i].start, blocks[i].start + remove)
      changed = true
    }
  }
  if (!changed && empty && $from.parentOffset > 0) {
    const before = $from.parent.textContent.slice(0, $from.parentOffset)
    const remove = before.endsWith(PROSE_INDENT)
      ? 2
      : before.endsWith('\u3000') || before.endsWith('\t')
        ? 1
        : before.endsWith(CODE_INDENT)
          ? 2
          : 0
    if (remove > 0) {
      tr.delete(from - remove, from)
      changed = true
    }
  }
  if (changed) view.dispatch(tr.scrollIntoView())
  return true
}

export function handleEditorTab (editor: Editor, outdent: boolean): boolean {
  if (editor.view.composing) return false
  if (editor.isActive('codeBlock')) return indentCodeBlock(editor, outdent)
  if (editor.isActive('table')) return true
  if (editor.isActive('listItem') || editor.isActive('taskItem')) return true
  return indentProse(editor, outdent)
}

/**
 * Indent/outdent prose and code blocks below Table and ListItem keymaps;
 * Escape blurs the editor when no inline menu is open.
 */
export const NoteTabExtension = Extension.create({
  name: 'noteTabHandler',
  priority: 50,
  addKeyboardShortcuts () {
    return {
      Tab: () => handleEditorTab(this.editor, false),
      'Shift-Tab': () => handleEditorTab(this.editor, true),
      Escape: () => {
        if (this.editor.view.composing) return false
        const host = this.editor.view.dom.closest('.wysiwyg-host')
        if (host?.querySelector('.wysiwyg-bubble-menu')) return false
        this.editor.view.dom.blur()
        return true
      }
    }
  }
})
