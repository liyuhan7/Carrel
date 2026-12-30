import type { Editor } from '@tiptap/react'
import { Fragment, type Node as PMNode, type NodeType, type Schema } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

export type BlockFormatId =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'

export interface BlockFormatOption {
  id: BlockFormatId
  label: string
  shortLabel: string
  hint: string
  keywords: string
}

export const BLOCK_FORMATS: readonly BlockFormatOption[] = [
  { id: 'paragraph', label: '正文', shortLabel: '正文', hint: '正文', keywords: 'p paragraph text 正文 段落 普通' },
  { id: 'h1', label: '一级标题', shortLabel: 'H1', hint: 'H1', keywords: 'h1 标题 heading title' },
  { id: 'h2', label: '二级标题', shortLabel: 'H2', hint: 'H2', keywords: 'h2 标题 heading subtitle' },
  { id: 'h3', label: '三级标题', shortLabel: 'H3', hint: 'H3', keywords: 'h3 标题 heading' },
  { id: 'bulletList', label: '无序列表', shortLabel: '无序列表', hint: '- 列表', keywords: 'ul bullet 列表 无序' },
  { id: 'orderedList', label: '有序列表', shortLabel: '有序列表', hint: '1. 列表', keywords: 'ol ordered 有序 编号' },
  { id: 'taskList', label: '待办清单', shortLabel: '待办', hint: '☐ 任务', keywords: 'todo task 待办 清单 checkbox' },
  { id: 'blockquote', label: '引用块', shortLabel: '引用', hint: '> 引用', keywords: 'quote blockquote 引用 摘录' },
  { id: 'codeBlock', label: '代码块', shortLabel: '代码', hint: '</>', keywords: 'code 代码' }
]

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList'])
const ITEM_TYPES = new Set(['listItem', 'taskItem'])

export function blockFormatOf (id: BlockFormatId): BlockFormatOption {
  return BLOCK_FORMATS.find((item) => item.id === id) ?? BLOCK_FORMATS[0]
}

export function activeBlockFormat (
  editor: (Pick<Editor, 'isActive'> & { state?: EditorState }) | null | undefined
): BlockFormatId {
  if (!editor) return 'paragraph'
  // Prefer deepest enclosing container/textblock so nested lists report the innermost list accurately.
  const state = editor.state
  if (state?.selection?.$from) {
    const { $from } = state.selection
    for (let d = $from.depth; d >= 1; d--) {
      const name = $from.node(d).type.name
      if (name === 'codeBlock') return 'codeBlock'
      if (name === 'heading') {
        const level = Number($from.node(d).attrs?.level)
        if (level === 1) return 'h1'
        if (level === 2) return 'h2'
        if (level === 3) return 'h3'
      }
      if (name === 'taskList') return 'taskList'
      if (name === 'bulletList') return 'bulletList'
      if (name === 'orderedList') return 'orderedList'
      if (name === 'blockquote') return 'blockquote'
    }
    return 'paragraph'
  }
  if (editor.isActive('codeBlock')) return 'codeBlock'
  if (editor.isActive('heading', { level: 1 })) return 'h1'
  if (editor.isActive('heading', { level: 2 })) return 'h2'
  if (editor.isActive('heading', { level: 3 })) return 'h3'
  if (editor.isActive('taskList')) return 'taskList'
  if (editor.isActive('bulletList')) return 'bulletList'
  if (editor.isActive('orderedList')) return 'orderedList'
  if (editor.isActive('blockquote')) return 'blockquote'
  return 'paragraph'
}

function isListFormat (format: BlockFormatId): format is 'bulletList' | 'orderedList' | 'taskList' {
  return format === 'bulletList' || format === 'orderedList' || format === 'taskList'
}

function listNodeType (schema: Schema, format: 'bulletList' | 'orderedList' | 'taskList'): NodeType | undefined {
  return schema.nodes[format]
}

function itemNodeType (schema: Schema, format: 'bulletList' | 'orderedList' | 'taskList'): NodeType | undefined {
  return schema.nodes[format === 'taskList' ? 'taskItem' : 'listItem']
}

function sliceChildren (node: PMNode, start: number, end: number): PMNode[] {
  const out: PMNode[] = []
  for (let i = start; i < end; i++) out.push(node.child(i))
  return out
}

function itemChildRange (node: PMNode, nodePos: number, from: number, to: number): { first: number; last: number } | null {
  let first = -1
  let last = -1
  let offset = nodePos + 1
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    const start = offset
    const end = offset + child.nodeSize
    const intersects = from === to
      ? from >= start && from <= end
      : end > from && start < to
    if (intersects) {
      if (first === -1) first = i
      last = i
    }
    offset = end
  }
  if (first === -1) return null
  return { first, last }
}

/**
 * Split any textblock that contains hardBreak (`<br>`) nodes along visual line
 * boundaries separating selected from unselected lines (and inside the selection
 * when `splitInsideSelection` is true), so formatting never leaks onto adjacent
 * `<br>` lines above or below the user's highlight.
 */
function splitHardBreaksForSelection (tr: Transaction, splitInsideSelection: boolean): void {
  const { from: origFrom, to: origTo, empty: origEmpty } = tr.selection
  type SplitOp = { pos: number; depth: number; role: 'before' | 'after' | 'inside' }
  const splits: SplitOp[] = []

  tr.doc.nodesBetween(origFrom, origTo, (node, pos) => {
    if (!node.isTextblock) return true
    if (node.type.name === 'codeBlock') return false

    const brs: number[] = []
    node.forEach((child, offset) => {
      if (child.type.name === 'hardBreak') brs.push(pos + 1 + offset)
    })
    if (brs.length === 0) return false

    const blockStart = pos + 1
    const blockEnd = pos + 1 + node.content.size
    const segments: Array<[number, number]> = []
    let segStart = blockStart
    for (const br of brs) {
      segments.push([segStart, br])
      segStart = br + 1
    }
    segments.push([segStart, blockEnd])

    const selected = new Set<number>()
    segments.forEach(([s, e], idx) => {
      if (origEmpty) {
        if (origFrom >= s && origFrom <= e) selected.add(idx)
      } else if (e > origFrom && s < origTo) {
        selected.add(idx)
      }
    })
    if (selected.size === 0) {
      segments.forEach(([s, e], idx) => {
        if (origFrom >= s && origFrom <= e) selected.add(idx)
      })
    }

    const $parent = tr.doc.resolve(pos)
    const depth = ITEM_TYPES.has($parent.parent.type.name) ? 2 : 1

    for (let i = 0; i < brs.length; i++) {
      const leftSel = selected.has(i)
      const rightSel = selected.has(i + 1)
      if (leftSel && !rightSel) {
        splits.push({ pos: brs[i], depth, role: 'after' })
      } else if (!leftSel && rightSel) {
        splits.push({ pos: brs[i], depth, role: 'before' })
      } else if (splitInsideSelection && leftSel && rightSel) {
        splits.push({ pos: brs[i], depth, role: 'inside' })
      }
    }
    return false
  })

  if (splits.length === 0) return

  splits.sort((a, b) => b.pos - a.pos)
  let selFrom = origFrom
  let selTo = origTo
  for (const op of splits) {
    const stepStart = tr.steps.length
    tr.delete(op.pos, op.pos + 1)
    tr.split(op.pos, op.depth)
    const map = tr.mapping.slice(stepStart)
    if (op.role === 'before') {
      selFrom = map.map(selFrom, 1)
      selTo = map.map(selTo, 1)
    } else if (op.role === 'after') {
      selFrom = map.map(selFrom, -1)
      selTo = map.map(selTo, -1)
    } else {
      selFrom = map.map(selFrom, 1)
      selTo = map.map(selTo, -1)
    }
  }
  const maxPos = tr.doc.content.size
  const clampedFrom = Math.max(0, Math.min(selFrom, maxPos))
  const clampedTo = Math.max(clampedFrom, Math.min(selTo, maxPos))
  tr.setSelection(TextSelection.create(tr.doc, clampedFrom, clampedTo))
}

function convertListItem (item: PMNode, targetItemType: NodeType, schema: Schema): PMNode {
  const children: PMNode[] = []
  item.forEach((child, _offset, idx) => {
    if (idx === 0 && child.type !== schema.nodes.paragraph && child.isTextblock) {
      children.push(schema.nodes.paragraph.create(null, child.content))
    } else {
      children.push(child)
    }
  })
  if (children.length === 0) children.push(schema.nodes.paragraph.create())
  const attrs = targetItemType.name === 'taskItem'
    ? { checked: Boolean(item.attrs?.checked) }
    : null
  return targetItemType.create(attrs, Fragment.from(children))
}

function makeParagraph (schema: Schema, textblock: PMNode): PMNode {
  if (textblock.type === schema.nodes.paragraph) return textblock
  if (textblock.type.spec.code) {
    const text = textblock.textContent
    return schema.nodes.paragraph.create(null, text ? schema.text(text) : null)
  }
  return schema.nodes.paragraph.create(null, textblock.content)
}

function splitCodeBlockLines (node: PMNode, nodePos: number, from: number, to: number, schema: Schema): {
  prefix: PMNode[]
  selected: PMNode[]
  suffix: PMNode[]
} {
  const text = node.textContent
  const contentStart = nodePos + 1
  const relFrom = Math.max(0, Math.min(text.length, from - contentStart))
  const relTo = Math.max(relFrom, Math.min(text.length, to - contentStart))
  const lines = text.split('\n')

  let pos = 0
  let firstLine = 0
  let lastLine = lines.length - 1
  let foundFirst = false
  for (let i = 0; i < lines.length; i++) {
    const start = pos
    const end = pos + lines[i].length
    const hits = relFrom === relTo
      ? relFrom >= start && relFrom <= end
      : end > relFrom && start < relTo
    if (hits) {
      if (!foundFirst) {
        firstLine = i
        foundFirst = true
      }
      lastLine = i
    }
    pos = end + 1
  }
  if (!foundFirst) {
    firstLine = 0
    lastLine = lines.length - 1
  }

  const prefixText = lines.slice(0, firstLine).join('\n')
  const suffixText = lines.slice(lastLine + 1).join('\n')
  const prefix = firstLine > 0 ? [node.type.create(node.attrs, prefixText ? schema.text(prefixText) : null)] : []
  const selected = lines.slice(firstLine, lastLine + 1).map((line) =>
    schema.nodes.paragraph.create(null, line ? schema.text(line) : null)
  )
  const suffix = lastLine < lines.length - 1 ? [node.type.create(node.attrs, suffixText ? schema.text(suffixText) : null)] : []
  return { prefix, selected, suffix }
}

/**
 * Partition a block node intersecting `[from, to]` into:
 * - `prefix`: untouched blocks strictly before the selection
 * - `selected`: flat unwrapped blocks representing ONLY the selected lines/items
 * - `suffix`: untouched blocks strictly after the selection
 */
function extractSelectedBlocks (
  node: PMNode,
  nodePos: number,
  from: number,
  to: number,
  schema: Schema
): { prefix: PMNode[]; selected: PMNode[]; suffix: PMNode[] } {
  const nodeEnd = nodePos + node.nodeSize
  if (from > nodeEnd || to < nodePos) {
    return { prefix: [node], selected: [], suffix: [] }
  }

  if (node.type.name === 'codeBlock') {
    return splitCodeBlockLines(node, nodePos, from, to, schema)
  }

  if (LIST_TYPES.has(node.type.name)) {
    const range = itemChildRange(node, nodePos, from, to)
    if (!range) return { prefix: [node], selected: [], suffix: [] }

    const prefix: PMNode[] = []
    if (range.first > 0) {
      prefix.push(node.type.create(node.attrs, Fragment.from(sliceChildren(node, 0, range.first))))
    }

    const selected: PMNode[] = []
    const trailingAfterSelected: PMNode[] = []

    let offset = nodePos + 1
    for (let i = 0; i < node.childCount; i++) {
      const item = node.child(i)
      const itemPos = offset
      offset += item.nodeSize
      if (i < range.first || i > range.last) continue

      // Unwrap children of this selected listItem/taskItem.
      let childOff = itemPos + 1
      for (let c = 0; c < item.childCount; c++) {
        const child = item.child(c)
        const childPos = childOff
        const childEnd = childOff + child.nodeSize
        childOff = childEnd

        const childIntersects = from === to
          ? from >= childPos && from <= childEnd
          : childEnd > from && childPos < to

        if (childIntersects) {
          const inner = extractSelectedBlocks(child, childPos, from, to, schema)
          if (inner.prefix.length > 0) {
            if (selected.length === 0) prefix.push(...inner.prefix)
            else trailingAfterSelected.push(...inner.prefix)
          }
          selected.push(...inner.selected)
          trailingAfterSelected.push(...inner.suffix)
        } else if (childPos >= to) {
          // Keep unselected nested sub-lists or trailing blocks intact after the converted block.
          trailingAfterSelected.push(child)
        } else if (childEnd <= from) {
          if (selected.length === 0) prefix.push(child)
          else trailingAfterSelected.push(child)
        }
      }
    }

    const suffix: PMNode[] = [...trailingAfterSelected]
    if (range.last < node.childCount - 1) {
      suffix.push(node.type.create(node.attrs, Fragment.from(sliceChildren(node, range.last + 1, node.childCount))))
    }
    return { prefix, selected, suffix }
  }

  if (node.type.name === 'blockquote') {
    const range = itemChildRange(node, nodePos, from, to)
    if (!range) return { prefix: [node], selected: [], suffix: [] }

    const prefix: PMNode[] = []
    if (range.first > 0) {
      prefix.push(node.type.create(node.attrs, Fragment.from(sliceChildren(node, 0, range.first))))
    }
    const selected: PMNode[] = []
    const midSuffix: PMNode[] = []
    let offset = nodePos + 1
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      const childPos = offset
      offset += child.nodeSize
      if (i < range.first || i > range.last) continue
      const inner = extractSelectedBlocks(child, childPos, from, to, schema)
      if (inner.prefix.length) prefix.push(...inner.prefix)
      selected.push(...inner.selected)
      if (inner.suffix.length) midSuffix.push(...inner.suffix)
    }
    const suffix: PMNode[] = [...midSuffix]
    if (range.last < node.childCount - 1) {
      suffix.push(node.type.create(node.attrs, Fragment.from(sliceChildren(node, range.last + 1, node.childCount))))
    }
    return { prefix, selected, suffix }
  }

  return { prefix: [], selected: [node], suffix: [] }
}

function convertFlatBlocks (blocks: PMNode[], format: BlockFormatId, schema: Schema): PMNode[] {
  if (blocks.length === 0) return []

  if (format === 'codeBlock') {
    const codeType = schema.nodes.codeBlock
    if (!codeType) return blocks
    const out: PMNode[] = []
    let buf: string[] = []
    const flush = () => {
      if (buf.length === 0) return
      const joined = buf.join('\n')
      out.push(codeType.create(null, joined ? schema.text(joined) : null))
      buf = []
    }
    for (const block of blocks) {
      if (block.isTextblock) {
        buf.push(block.textContent)
      } else {
        flush()
        out.push(block)
      }
    }
    flush()
    return out
  }

  if (format === 'blockquote') {
    const quoteType = schema.nodes.blockquote
    if (!quoteType) return blocks
    const out: PMNode[] = []
    let buf: PMNode[] = []
    const flush = () => {
      if (buf.length === 0) return
      out.push(quoteType.create(null, Fragment.from(buf)))
      buf = []
    }
    for (const block of blocks) {
      if (block.isTextblock) {
        buf.push(makeParagraph(schema, block))
      } else {
        flush()
        out.push(block)
      }
    }
    flush()
    return out
  }

  if (isListFormat(format)) {
    const listType = listNodeType(schema, format)
    const itemType = itemNodeType(schema, format)
    if (!listType || !itemType) return blocks
    const out: PMNode[] = []
    let items: PMNode[] = []
    const flush = () => {
      if (items.length === 0) return
      out.push(listType.create(null, Fragment.from(items)))
      items = []
    }
    for (const block of blocks) {
      if (block.isTextblock) {
        const para = makeParagraph(schema, block)
        const attrs = itemType.name === 'taskItem' ? { checked: false } : null
        items.push(itemType.create(attrs, para))
      } else {
        flush()
        out.push(block)
      }
    }
    flush()
    return out
  }

  if (format === 'paragraph') {
    return blocks.map((block) => (block.isTextblock ? makeParagraph(schema, block) : block))
  }

  const level = format === 'h1' ? 1 : format === 'h2' ? 2 : 3
  const headingType = schema.nodes.heading
  if (!headingType) return blocks
  return blocks.map((block) => {
    if (!block.isTextblock) return block
    if (block.type.spec.code) {
      const text = block.textContent
      return headingType.create({ level }, text ? schema.text(text) : null)
    }
    return headingType.create({ level }, block.content)
  })
}

function selectConvertedSpan (tr: Transaction, spanStart: number, spanEnd: number, wasEmpty: boolean): void {
  const max = tr.doc.content.size
  const safeStart = Math.max(0, Math.min(spanStart, max))
  const safeEnd = Math.max(safeStart, Math.min(spanEnd, max))
  if (wasEmpty) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(safeStart), 1))
    return
  }
  const $start = TextSelection.near(tr.doc.resolve(safeStart), 1).$from
  const $end = TextSelection.near(tr.doc.resolve(safeEnd), -1).$to
  if ($start.pos <= $end.pos) {
    tr.setSelection(TextSelection.create(tr.doc, $start.pos, $end.pos))
  } else {
    tr.setSelection(TextSelection.near(tr.doc.resolve(safeStart), 1))
  }
}

function deepestSharedContainer (
  tr: Transaction,
  names: Set<string>
): { node: PMNode; pos: number; depth: number } | null {
  const { $from, $to } = tr.selection
  const shared = $from.sharedDepth($to.pos)
  for (let d = shared; d >= 1; d--) {
    const node = $from.node(d)
    if (names.has(node.type.name)) {
      return { node, pos: $from.before(d), depth: d }
    }
  }
  return null
}

function isInsideTable (tr: Transaction): boolean {
  const { $from, $to } = tr.selection
  for (let d = $from.depth; d >= 1; d--) {
    const name = $from.node(d).type.name
    if (name === 'tableCell' || name === 'tableHeader') return true
  }
  for (let d = $to.depth; d >= 1; d--) {
    const name = $to.node(d).type.name
    if (name === 'tableCell' || name === 'tableHeader') return true
  }
  return false
}

/**
 * Pure ProseMirror transaction builder for block formatting.
 * Handles nested lists, parent list items with sub-lists, partial list selection,
 * soft `<br>` line breaks, blockquotes, and merged code blocks without touching
 * unselected lines above or below the selection.
 */
export function buildBlockFormatTransaction (state: EditorState, format: BlockFormatId): Transaction | null {
  const { schema } = state
  const tr = state.tr
  const wasEmpty = tr.selection.empty

  // 1. Isolate selected visual lines across hardBreaks (`<br>`).
  splitHardBreaksForSelection(tr, format !== 'codeBlock')

  const { from, to } = tr.selection

  // 2. When the selection stays inside a single list, operate at that list's exact depth.
  const sharedList = deepestSharedContainer(tr, LIST_TYPES)
  if (sharedList) {
    const { node: list, pos: listPos } = sharedList
    const range = itemChildRange(list, listPos, from, to)
    if (range) {
      // 2a. Switching list -> list at the exact same nesting level without touching sibling items.
      if (isListFormat(format)) {
        const targetListType = listNodeType(schema, format)
        const targetItemType = itemNodeType(schema, format)
        if (!targetListType || !targetItemType) return null

        // Already inside the requested list type; keep the list unchanged.
        if (list.type === targetListType) return tr.docChanged ? tr : null

        const before = range.first > 0
          ? [list.type.create(list.attrs, Fragment.from(sliceChildren(list, 0, range.first)))]
          : []
        const convertedItems = sliceChildren(list, range.first, range.last + 1)
          .map((item) => convertListItem(item, targetItemType, schema))
        const middle = targetListType.create(null, Fragment.from(convertedItems))
        const after = range.last < list.childCount - 1
          ? [list.type.create(list.attrs, Fragment.from(sliceChildren(list, range.last + 1, list.childCount)))]
          : []

        const parts = [...before, middle, ...after]
        const beforeSize = before.reduce((acc, n) => acc + n.nodeSize, 0)
        tr.replaceWith(listPos, listPos + list.nodeSize, Fragment.from(parts))
        selectConvertedSpan(tr, listPos + beforeSize, listPos + beforeSize + middle.nodeSize, wasEmpty)
        return tr
      }

      // 2b. Switching list -> non-list: replace only selected items while keeping sibling items nested.
      const { prefix, selected, suffix } = extractSelectedBlocks(list, listPos, from, to, schema)
      if (selected.length > 0) {
        const converted = convertFlatBlocks(selected, format, schema)
        const parts = [...prefix, ...converted, ...suffix]
        const prefixSize = prefix.reduce((acc, n) => acc + n.nodeSize, 0)
        const convertedSize = converted.reduce((acc, n) => acc + n.nodeSize, 0)
        tr.replaceWith(listPos, listPos + list.nodeSize, Fragment.from(parts))
        selectConvertedSpan(tr, listPos + prefixSize, listPos + prefixSize + convertedSize, wasEmpty)
        return tr
      }
    }
  }

  // 3. Operate on the exact top-level block range (or table-cell block range) intersecting `[from, to]`.
  let containerPos = 0
  let container = tr.doc
  if (isInsideTable(tr)) {
    const cell = deepestSharedContainer(tr, new Set(['tableCell', 'tableHeader']))
    if (cell) {
      container = cell.node
      containerPos = cell.pos + 1
    }
  }

  const startOffsetBase = container === tr.doc ? 0 : containerPos
  let firstIdx = -1
  let lastIdx = -1
  let firstPos = startOffsetBase
  let lastEnd = startOffsetBase
  let off = startOffsetBase
  for (let i = 0; i < container.childCount; i++) {
    const child = container.child(i)
    const start = off
    const end = off + child.nodeSize
    const hits = from === to
      ? from >= start && from <= end
      : end > from && start < to
    if (hits) {
      if (firstIdx === -1) {
        firstIdx = i
        firstPos = start
      }
      lastIdx = i
      lastEnd = end
    }
    off = end
  }
  if (firstIdx === -1) return null

  const prefix: PMNode[] = []
  const selected: PMNode[] = []
  const suffix: PMNode[] = []

  let curPos = firstPos
  for (let i = firstIdx; i <= lastIdx; i++) {
    const child = container.child(i)
    const res = extractSelectedBlocks(child, curPos, from, to, schema)
    if (res.prefix.length) {
      if (selected.length === 0) prefix.push(...res.prefix)
      else suffix.push(...res.prefix)
    }
    selected.push(...res.selected)
    if (res.suffix.length) suffix.push(...res.suffix)
    curPos += child.nodeSize
  }

  if (selected.length === 0) return null

  const converted = convertFlatBlocks(selected, format, schema)
  const parts = [...prefix, ...converted, ...suffix]
  const prefixSize = prefix.reduce((acc, n) => acc + n.nodeSize, 0)
  const convertedSize = converted.reduce((acc, n) => acc + n.nodeSize, 0)

  tr.replaceWith(firstPos, lastEnd, Fragment.from(parts))
  selectConvertedSpan(tr, firstPos + prefixSize, firstPos + prefixSize + convertedSize, wasEmpty)
  return tr
}

export function applyBlockFormat (editor: Editor, format: BlockFormatId): boolean {
  if (editor.state && editor.view) {
    const tr = buildBlockFormatTransaction(editor.state, format)
    editor.view.focus()
    if (!tr) return false
    editor.view.dispatch(tr.scrollIntoView())
    return true
  }

  // Fallback for lightweight unit-test stubs without a ProseMirror EditorState.
  const base = editor.chain().focus().clearNodes()
  switch (format) {
    case 'paragraph':
      return base.setParagraph().run()
    case 'h1':
      return base.setHeading({ level: 1 }).run()
    case 'h2':
      return base.setHeading({ level: 2 }).run()
    case 'h3':
      return base.setHeading({ level: 3 }).run()
    case 'bulletList':
      return base.toggleBulletList().run()
    case 'orderedList':
      return base.toggleOrderedList().run()
    case 'taskList':
      return base.toggleTaskList().run()
    case 'blockquote':
      return base.setBlockquote().run()
    case 'codeBlock':
      return base.setCodeBlock().run()
  }
}
