import { useState } from 'react'
import { IconDisclosure, IconImage, IconSource } from '../components/Icons'
import { citationGroups, type messageCitationIndex } from '../lib/citations'
import type { ChatMessage } from '../types'
import { jumpCitation, jumpEvidence } from './jump'
import './evidence.css'

export function Evidence ({ message: m, index }: { message: ChatMessage; index: ReturnType<typeof messageCitationIndex> }) {
  const [open, setOpen] = useState(false)
  const r = m.contextReceipt
  const source = m.evidence
  const jump = jumpEvidence.bind(null, m)
  if (!r && !m.citations?.length && !m.fileId) return null
  const { ordered, region, unverified, groupedIds } = index
  const groups = citationGroups(ordered, m.docRegistry ?? [], m.fileId)
  const name = m.docRegistry?.find(d=>d.fileId === m.fileId)?.fileName ?? '原资料'
  return <section className="answer-evidence">
    <div className="evidence-actions">
      {region && <button className="evidence-jump region-source" type="button"
        data-file-id={region.fileId} data-page={region.page}
        aria-label={`回看《${name}》第 ${region.page} 页框选区域`}
        onClick={() => void jump(region.fileId, region.page, '', [region.box])}>
        <IconImage size={15} />来自第 {region.page} 页框选区域<IconSource size={13} />
      </button>}
      <button className="link evidence-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起引用详情' : '查看引用详情'} <IconDisclosure expanded={open} size={14} />
      </button>
    </div>
    {open && <div className="evidence-body">
      {region && <div>框选截图 · {name} · 第 {region.page} 页</div>}
      {!region && m.fileId && <button className="evidence-jump" type="button" data-file-id={m.fileId} data-page={m.page ?? 1}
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
      {(!region || ordered.length > 0 || unverified > 0) &&
        <div className="evidence-stat">回答引用 · 原文匹配 {ordered.length} 处</div>}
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
      <small>
        {region && (groupedIds
          ? `原回答中的 ${groupedIds} 个引用编号未匹配到课件文字，请对照框选截图核对。`
          : '截图内容未做逐字核验，可点击上方来源回看原图。')}
        {(!region || ordered.length > 0) && '原文匹配仅核对摘录，结论仍需自行判断。'}
        {m.providerName === '演示模式' ? '本地演示未外发资料。' : ''}
      </small>
    </div>}
  </section>
}
