import { useState } from 'react'
import { IconDisclosure } from '../components/Icons'
import { citationGroups, citationIndex } from '../lib/citations'
import type { ChatMessage } from '../types'
import { jumpCitation, jumpEvidence } from './jump'
import './evidence.css'

export function Evidence ({ message: m }: { message: ChatMessage }) {
  const [open, setOpen] = useState(false)
  const r = m.contextReceipt
  const source = m.evidence
  const jump = jumpEvidence.bind(null, m)
  if (!r && !m.citations?.length && !m.fileId) return null
  const { ordered } = citationIndex(m.content, m.citations ?? [], m.docRegistry, m.fileId)
  const groups = citationGroups(ordered, m.docRegistry ?? [], m.fileId)
  const name = m.docRegistry?.find(d=>d.fileId === m.fileId)?.fileName ?? '原资料'
  return <section className="answer-evidence">
    <button className="link evidence-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? '收起引用详情' : '查看引用详情'} <IconDisclosure expanded={open} size={14} />
    </button>
    {open && <div className="evidence-body">
      {m.fileId && <button className="evidence-jump" type="button" data-file-id={m.fileId} data-page={m.page ?? 1}
        onClick={() => void jump(m.fileId, m.page ?? 1, source?.region ? '' : source?.text, source?.rects)}>
        <strong>{source?.region ? (m.withImage ? '框选截图' : '框内文字行') : source?.text ? '提问选区' : '提问位置'} · {name} · 第 {m.page ?? 1} 页 ↗</strong>
        {source?.text && <span>{source.text}</span>}
        {source?.truncated && <small>选区过长，此处仅显示送入上下文的片段。</small>}
      </button>}
      {r && <>
        <div className="evidence-stat">本轮上下文 · {r.mode === 'retrieved' ? '检索选取' : r.mode === 'full' ? '整份资料' : '当前页'} · {r.pagesIncluded} 页
          {m.withImage && !source?.region ? ' · 本页截图' : ''} · {r.historyMessages} 条历史消息</div>
        {source?.pages?.map(d => <div key={d.fileId} className="evidence-pages">
          <span>{d.name}</span>
          {d.pages.map(page => <button type="button" className="link" key={page} data-file-id={d.fileId} data-page={page}
            onClick={() => void jump(d.fileId, page)}>第 {page} 页</button>)}
        </div>)}
        {r.mode === 'full' && m.docRegistry?.map(d => <div key={d.fileId}>{d.fileName}</div>)}
        {source?.notes?.length ? <div>附带笔记 · {source.notes.join('、')}</div> : null}
        {source?.annotations && <details><summary>随附批注</summary><div>{source.annotations}</div></details>}
      </>}
      <div className="evidence-stat">回答引用 · 原文匹配 {ordered.length} 处</div>
      {groups.map(({ key, title, fileId, page, rows }) => <details key={key} className="citation-group">
        <summary>
          <span title={title}>{title}</span>
          <span>· 第 {page} 页 · {rows.length} 处引用</span>
        </summary>
        {rows.map(({ citation, number }) => (
          <button type="button" key={number} className="evidence-jump" data-file-id={fileId}
            data-page={page} data-quote={citation.ambiguous ? '' : citation.quote}
            onClick={() => void jumpCitation(m, { citation, fileId, page, ambiguous: citation.ambiguous })}>
            <strong>{number}</strong>
            <span>{citation.quote}{citation.ambiguous && <small>（原文重复，仅定位到页）</small>}</span>
            <span aria-hidden="true">↗</span>
          </button>
        ))}
      </details>)}
      <small>原文匹配仅核对摘录，结论仍需自行判断。{m.providerName === '演示模式' ? '本地演示未外发资料。' : ''}</small>
    </div>}
  </section>
}
