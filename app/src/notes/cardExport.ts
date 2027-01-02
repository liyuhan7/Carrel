// Clear, structured Markdown serializer for all 14 Carrel learning card types.
// Preserves card boundaries without polluting document heading outlines and
// carries forward note-local study progress (checklists, quizzes, flashcards, sliders).

import { algorithmFrames, algorithmNames } from '../lib/algorithm.ts'
import { CARD_TYPE_LABEL, type NoteCardBlock } from '../lib/cardPlainText.ts'
import { displayValue, evaluateExperiment, experimentValues } from '../lib/experiment.ts'
import { CALLOUT_VARIANT_LABEL } from '../lib/intelligentUi.ts'
import type { CardProgress } from '../lib/learningCards.ts'

export interface CardExportOptions {
  progress?: CardProgress
  transformText?: (text: string) => string
}

function escapeCell (value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n+/g, '<br>').trim()
}

function table (headers: string[], rows: string[][]): string {
  const head = `| ${headers.map(escapeCell).join(' | ')} |`
  const sep = `| ${headers.map(() => '---').join(' | ')} |`
  const body = rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`)
  return [head, sep, ...body].join('\n')
}

function blockquote (text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
}

function sectionBlock (label: string, title: string | undefined, sections: Array<string | undefined>): string {
  const heading = title ? `**【${label}】${title}**` : `**【${label}】**`
  const body = [heading, ...sections.filter((s): s is string => Boolean(s && s.trim()))].join('\n\n')
  return `---\n\n${body}\n\n---`
}

function quoteCard (label: string, title: string | undefined, sections: Array<string | undefined>): string {
  const heading = title ? `**【${label}】${title}**` : `**【${label}】**`
  const body = [heading, ...sections.filter((s): s is string => Boolean(s && s.trim()))].join('\n\n')
  return blockquote(body)
}

function indentLines (text: string, prefix = '   '): string {
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `${prefix}${line}` : ''))
    .join('\n')
}

function escapeMermaidLabel (text: string): string {
  return text
    .replace(/"/g, "'")
    .replace(/\r?\n+/g, ' ')
    .trim()
}

function sampleIndices (length: number, maxPoints = 7): number[] {
  if (length <= 0) return []
  if (length <= maxPoints) return Array.from({ length }, (_, i) => i)
  const out = new Set<number>()
  for (let i = 0; i < maxPoints; i++) {
    out.add(Math.round((i * (length - 1)) / (maxPoints - 1)))
  }
  return [...out].sort((a, b) => a - b)
}

export function exportCardToMarkdown (spec: NoteCardBlock, options: CardExportOptions = {}): string {
  const { progress = {} } = options
  const tx = options.transformText ?? ((s: string) => s)
  const typeLabel = CARD_TYPE_LABEL[spec.type]

  switch (spec.type) {
    case 'callout': {
      const variantLabel = CALLOUT_VARIANT_LABEL[spec.variant]
      const parts: Array<string | undefined> = [
        spec.body ? tx(spec.body) : undefined,
        spec.bullets?.length ? spec.bullets.map((b) => `- ${tx(b)}`).join('\n') : undefined
      ]
      return quoteCard(variantLabel, tx(spec.title), parts)
    }

    case 'comparison': {
      const headers = ['维度', ...spec.subjects.map(tx)]
      const rows = spec.rows.map((row) => [
        row.highlight ? `**${tx(row.dimension)}**` : tx(row.dimension),
        ...row.values.map(tx)
      ])
      return sectionBlock(typeLabel, spec.title ? tx(spec.title) : undefined, [
        table(headers, rows),
        spec.takeaway ? `> **结论**：${tx(spec.takeaway)}` : undefined
      ])
    }

    case 'pros-cons': {
      const proLabel = spec.proLabel ? tx(spec.proLabel) : '优势'
      const conLabel = spec.conLabel ? tx(spec.conLabel) : '局限'
      const formatPoints = (points: typeof spec.pros) =>
        points
          .map((p) => {
            const title = `**${tx(p.title)}**`
            return p.detail ? `- ${title}：${tx(p.detail)}` : `- ${title}`
          })
          .join('\n')
      return sectionBlock(typeLabel, tx(spec.title), [
        `**${proLabel}**\n\n${formatPoints(spec.pros)}`,
        `**${conLabel}**\n\n${formatPoints(spec.cons)}`,
        spec.takeaway ? `> **结论**：${tx(spec.takeaway)}` : undefined
      ])
    }

    case 'checklist': {
      const checked = new Set(progress.checked ?? [])
      const items = spec.items
        .map((item, idx) => {
          const mark = checked.has(idx) ? 'x' : ' '
          const head = `- [${mark}] **${tx(item.title)}**`
          return item.detail ? `${head}\n${indentLines(tx(item.detail), '  ')}` : head
        })
        .join('\n')
      return quoteCard(typeLabel, tx(spec.title), [items])
    }

    case 'steps': {
      const list = spec.steps
        .map((step, idx) => {
          const head = step.summary
            ? `${idx + 1}. **${tx(step.title)}** — ${tx(step.summary)}`
            : `${idx + 1}. **${tx(step.title)}**`
          return `${head}\n${indentLines(tx(step.detail), '   ')}`
        })
        .join('\n\n')
      return quoteCard(typeLabel, spec.title ? tx(spec.title) : undefined, [list])
    }

    case 'timeline': {
      const rows = spec.events.map((ev) => {
        const detail = ev.impact ? `${tx(ev.detail)}（影响：${tx(ev.impact)}）` : tx(ev.detail)
        return [tx(ev.date), `**${tx(ev.title)}**`, detail]
      })
      return sectionBlock(typeLabel, tx(spec.title), [
        table(['阶段', '事件', '说明与影响'], rows)
      ])
    }

    case 'tabs': {
      const blocks = spec.tabs.map((tab) => `**${tx(tab.label)}**\n\n${tx(tab.content)}`)
      return quoteCard(typeLabel, spec.title ? tx(spec.title) : undefined, blocks)
    }

    case 'flashcards': {
      const items = spec.cards
        .map((card, idx) => {
          const status = progress.marks?.[idx]
          const tag = status === 'known' ? '（已掌握）' : status === 'again' ? '（待复习）' : ''
          const front = `${idx + 1}. **${tx(card.front).replace(/\r?\n+/g, ' ')}**${tag}`
          const back = tx(card.back)
          return [
            front,
            '',
            '   <details>',
            '   <summary>查看答案</summary>',
            '',
            indentLines(back, '   '),
            '',
            '   </details>'
          ].join('\n')
        })
        .join('\n\n')
      return sectionBlock(typeLabel, tx(spec.title), [items])
    }

    case 'quiz': {
      const items = spec.questions
        .map((q, idx) => {
          const chosen = progress.answers?.[idx]
          const head = `${idx + 1}. **${tx(q.question)}**`
          const opts = q.options
            .map((opt, optIdx) => {
              const letter = String.fromCharCode(65 + optIdx)
              const fb = q.feedback?.[optIdx]?.trim()
              const suffix = fb ? `（${tx(fb)}）` : ''
              return `   - ${letter}. ${tx(opt)}${suffix}`
            })
            .join('\n')
          const chosenLine = chosen != null
            ? `   - *我的选择：${String.fromCharCode(65 + chosen)}（${chosen === q.answer ? '正确' : '错误'}）*`
            : undefined
          const answerLetter = String.fromCharCode(65 + q.answer)
          const answerBody = `**答案**：${answerLetter}\n\n**解析**：${tx(q.explanation)}`
          return [
            head,
            opts,
            chosenLine,
            '',
            '   <details>',
            '   <summary>查看答案与解析</summary>',
            '',
            indentLines(answerBody, '   '),
            '',
            '   </details>'
          ]
            .filter((line): line is string => line !== undefined)
            .join('\n')
        })
        .join('\n\n')
      return sectionBlock(typeLabel, tx(spec.title), [items])
    }

    case 'formula': {
      const rows = spec.symbols.map((s) => {
        const extras: string[] = [tx(s.meaning)]
        if (s.unit) extras.push(`单位：${tx(s.unit)}`)
        if (s.range) extras.push(`范围：${tx(s.range)}`)
        if (s.intuition) extras.push(`直觉：${tx(s.intuition)}`)
        return [`$${s.symbol}$`, tx(s.name), extras.join('；')]
      })
      return sectionBlock(typeLabel, tx(spec.title), [
        `$$\n${spec.latex}\n$$`,
        table(['符号', '名称', '含义与说明'], rows),
        spec.boundary ? `> **适用条件**：${tx(spec.boundary)}` : undefined,
        spec.source ? `*来源：${tx(spec.source)}*` : undefined
      ])
    }

    case 'chart': {
      const headers = [
        spec.axis ? tx(spec.axis) : '项目',
        ...spec.series.map((s) => (spec.unit ? `${tx(s.label)} (${tx(spec.unit)})` : tx(s.label)))
      ]
      const rows = spec.labels.map((label, rowIdx) => [
        tx(label),
        ...spec.series.map((s) => (s.values[rowIdx] == null ? '—' : String(s.values[rowIdx])))
      ])
      const meta = [
        `数据性质：${spec.origin}`,
        spec.source ? `出处：${tx(spec.source)}` : undefined
      ].filter(Boolean).join(' · ')
      return sectionBlock(typeLabel, tx(spec.title), [
        table(headers, rows),
        meta ? `*${meta}*` : undefined
      ])
    }

    case 'simulator': {
      const values = experimentValues(spec, progress.values)
      const data = evaluateExperiment(spec, values)
      const paramLine = spec.parameters.map((p, i) => `${tx(p.label)} = \`${values[i]}\``).join('，')
      const picked = sampleIndices(data.labels.length, spec.mode === 'softmax' ? data.labels.length : 7)
      const headers = [
        spec.mode === 'softmax' ? '输入项' : spec.mode === 'descent' ? '迭代步' : '自变量',
        ...data.series.map((s) => (data.unit ? `${tx(s.label)} (${data.unit})` : tx(s.label)))
      ]
      const rows = picked.map((idx) => [
        data.labels[idx],
        ...data.series.map((s) => displayValue(s.values[idx]))
      ])
      return sectionBlock(typeLabel, tx(spec.title), [
        spec.latex ? `$$\n${spec.latex}\n$$` : undefined,
        `**当前参数**：${paramLine}${data.equation ? `；${tx(data.equation)}` : ''}`,
        table(headers, rows),
        spec.source ? `*来源：${tx(spec.source)}*` : undefined
      ])
    }

    case 'algorithm': {
      const frames = algorithmFrames(spec)
      const arrayOf = (i: number) => `\`[${frames[i].items.map((v) => v.value).join(', ')}]\``
      const last = frames.length - 1
      const algName = algorithmNames[spec.algorithm]
      const orderName = spec.order === 'desc' ? '降序' : '升序'

      // Summarize by pass: initial state + end of each pass + final result.
      const rows: string[][] = [['初始', arrayOf(0), frames[0].description]]
      let prevPass = 0
      for (let i = 1; i < frames.length; i++) {
        const isLastOfPass = i === last || frames[i + 1].pass !== frames[i].pass
        if (isLastOfPass && frames[i].pass !== prevPass) {
          prevPass = frames[i].pass
          rows.push([`第 ${frames[i].pass} 趟`, arrayOf(i), frames[i].description])
        }
      }
      if (rows.length === 1 && last > 0) {
        rows.push(['最终', arrayOf(last), frames[last].description])
      }

      const summary = `${algName}（${orderName}），结果 ${arrayOf(last)}，共 ${last} 步，交换 ${frames[last].swaps} 次。`
      return sectionBlock(typeLabel, tx(spec.title), [
        summary,
        table(['阶段', '数组状态', '说明'], rows),
        spec.source ? `*来源：${tx(spec.source)}*` : undefined
      ])
    }

    case 'diagram': {
      const nodeIdByLabel = new Map<string, string>()
      const tableRows: string[][] = []
      const mermaidLines: string[] = ['flowchart TD']
      let counter = 0

      spec.layers.forEach((layer, layerIdx) => {
        for (const node of layer) {
          const id = `N${counter++}`
          nodeIdByLabel.set(node.label, id)
          mermaidLines.push(`  ${id}["${escapeMermaidLabel(node.label)}"]`)
        }
        for (const node of layer) {
          const toId = nodeIdByLabel.get(node.label)!
          for (const parent of node.from) {
            const fromId = nodeIdByLabel.get(parent)
            if (fromId) mermaidLines.push(`  ${fromId} --> ${toId}`)
          }
          const detail = node.source ? `${tx(node.detail)}（${tx(node.source)}）` : tx(node.detail)
          tableRows.push([`第 ${layerIdx + 1} 层`, `**${tx(node.label)}**`, detail])
        }
      })

      return sectionBlock(typeLabel, tx(spec.title), [
        `\`\`\`mermaid\n${mermaidLines.join('\n')}\n\`\`\``,
        table(['层级', '节点', '说明'], tableRows)
      ])
    }
  }
}
