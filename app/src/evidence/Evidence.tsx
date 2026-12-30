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
  const { ordered, region, groupedIds, unverified } = index
  const groups = citationGroups(ordered, m.docRegistry ?? [], m.fileId)
  const name = m.docRegistry?.find(d => d.fileId === m.fileId)?.fileName ?? '原资料'

  const showOrigin = !region && Boolean(m.fileId) && (Boolean(source?.text) || Boolean(source?.region) || ordered.length === 0)
  const extraPages = (source?.pages ?? []).filter(d =>
    d.pages.length > 1 || d.fileId !== m.fileId || (d.pages.length === 1 && d.pages[0] !== (m.page ?? 1))
  )
  const extraDocs = r?.mode === 'full' ? (m.docRegistry ?? []).filter(d => d.fileId !== m.fileId) : []
  const toggleLabel = ordered.length > 0 ? `引用 (${ordered.length})` : '来源'

  return <section className="answer-evidence">
    <div className="evidence-actions">
      {region && <button className="evidence-jump region-source" type="button"
        data-file-id={region.fileId} data-page={region.page}
        aria-label={`回看《${name}》第 ${region.page} 页框选区域`}
        onClick={() => void jump(region.fileId, region.page, '', [region.box])}>
        <IconImage size={15} />第 {region.page} 页框选<IconSource size={13} />
      </button>}
      <button
        className="link evidence-toggle"
        type="button"
        aria-expanded={open}
        aria-label={open ? '收起引用来源' : '查看引用来源'}
        onClick={() => setOpen(!open)}
      >
        {toggleLabel} <IconDisclosure expanded={open} size={14} />
      </button>
      {unverified > 0 && (
        <span className="evidence-unverified-hint">{unverified} 处未能逐字核实</span>
      )}
    </div>
    {open && <div className="evidence-body">
      {region && (
        <button className="evidence-origin" type="button" data-file-id={region.fileId} data-page={region.page}
          onClick={() => void jump(region.fileId, region.page, '', [region.box])}>
          <div className="evidence-origin-head">
            <span className="evidence-tag">框选</span>
            <span className="evidence-doc" title={name}>{name}</span>
            <span className="evidence-page">第 {region.page} 页</span>
            <span className="evidence-arrow" aria-hidden="true">↗</span>
          </div>
        </button>
      )}
      {showOrigin && m.fileId && (
        <button className="evidence-origin" type="button" data-file-id={m.fileId} data-page={m.page ?? 1}
          onClick={() => void jump(m.fileId, m.page ?? 1, source?.region ? '' : source?.text, source?.rects)}>
          <div className="evidence-origin-head">
            <span className="evidence-tag">{source?.region ? '框选' : source?.text ? '选区' : '当前页'}</span>
            <span className="evidence-doc" title={name}>{name}</span>
            <span className="evidence-page">第 {m.page ?? 1} 页</span>
            <span className="evidence-arrow" aria-hidden="true">↗</span>
          </div>
          {source?.text && <span className="evidence-excerpt">{source.text}</span>}
        </button>
      )}
      {groups.map(({ key, title, fileId, page, rows }) => (
        <details key={key} className="citation-group" open={groups.length === 1}>
          <summary>
            <span className="citation-group-doc" title={title}>{title}</span>
            <span className="citation-group-meta">第 {page} 页 · {rows.length} 处</span>
          </summary>
          {rows.map(({ citation, number }) => (
            <button type="button" key={number} className="evidence-jump" data-file-id={fileId}
              data-page={page} data-quote={citation.ambiguous ? '' : citation.quote}
              onClick={() => void jumpCitation(m, { citation, fileId, page, ambiguous: citation.ambiguous })}>
              <strong>{number}</strong>
              <span>{citation.quote}{citation.ambiguous && <small>（仅定位到页）</small>}</span>
              <span className="evidence-arrow" aria-hidden="true">↗</span>
            </button>
          ))}
        </details>
      ))}
      {extraPages.map(d => (
        <div key={d.fileId} className="evidence-extra">
          <span className="evidence-tag">参考</span>
          <span className="evidence-doc" title={d.name}>{d.name}</span>
          <div className="evidence-pages">
            {d.pages.map(page => (
              <button type="button" className="link" key={page} data-file-id={d.fileId} data-page={page}
                onClick={() => void jump(d.fileId, page)}>P{page}</button>
            ))}
          </div>
        </div>
      ))}
      {extraDocs.length > 0 && (
        <div className="evidence-extra">
          <span className="evidence-tag">整份</span>
          <span>{extraDocs.map(d => d.fileName).join('、')}</span>
        </div>
      )}
      {source?.notes?.length ? (
        <div className="evidence-extra">
          <span className="evidence-tag">笔记</span>
          <span>{source.notes.join('、')}</span>
        </div>
      ) : null}
      {source?.annotations && (
        <details className="evidence-extra-note">
          <summary>附带批注</summary>
          <div>{source.annotations}</div>
        </details>
      )}
      {((region && groupedIds > 0) || unverified > 0 || m.providerName === '演示模式') && (
        <small className="evidence-footnote">
          {region && groupedIds > 0 ? `${groupedIds} 处引用未匹配文字，请对照截图。` : ''}
          {unverified > 0 ? `${unverified} 处引用未能逐字核实，请对照原页确认。` : ''}
          {m.providerName === '演示模式' ? '本地演示 · 未外发资料' : ''}
        </small>
      )}
    </div>}
  </section>
}
