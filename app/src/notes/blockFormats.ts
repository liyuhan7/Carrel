import type { Editor } from '@tiptap/react'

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

export function blockFormatOf (id: BlockFormatId): BlockFormatOption {
  return BLOCK_FORMATS.find((item) => item.id === id) ?? BLOCK_FORMATS[0]
}

export function activeBlockFormat (editor: Pick<Editor, 'isActive'> | null | undefined): BlockFormatId {
  if (!editor) return 'paragraph'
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

export function applyBlockFormat (editor: Editor, format: BlockFormatId): boolean {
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
