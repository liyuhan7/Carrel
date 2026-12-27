// Study Studio generation, JSON parsing, citation resolution, and HCI local demo engine.
// Pure functions for parsing & demo generation so unit tests run directly in Node.

import type {
  MindMapArtifact,
  MindMapNode,
  QuizGrading,
  QuizQuestion,
  QuizQuestionType,
  QuizSet,
  StudySourceRef
} from './types'

export interface StudioSourceInput {
  files: Array<{ id: string; name: string; pages: string[] }>
  notes: Array<{ id: string; title: string; body: string }>
}

export interface QuizGenerationConfig {
  counts: { choice: number; concept: number; scenario: number }
  focusTopic?: string
}

// ─── Resilient JSON extractor for LLM outputs ─────────────────────────────

export function extractJsonBlock (raw: string): unknown {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : trimmed
  try {
    return JSON.parse(candidate)
  } catch {
    // Fallback: locate outermost { ... } or [ ... ]
    const objStart = candidate.indexOf('{')
    const objEnd = candidate.lastIndexOf('}')
    if (objStart >= 0 && objEnd > objStart) {
      return JSON.parse(candidate.slice(objStart, objEnd + 1))
    }
    const arrStart = candidate.indexOf('[')
    const arrEnd = candidate.lastIndexOf(']')
    if (arrStart >= 0 && arrEnd > arrStart) {
      return JSON.parse(candidate.slice(arrStart, arrEnd + 1))
    }
    throw new Error('模型未返回有效的结构化 JSON')
  }
}

function resolveSourceRef (
  raw: Record<string, unknown> | undefined,
  sources: StudioSourceInput
): StudySourceRef | undefined {
  if (!raw) return undefined
  const title = String(raw.title || raw.fileName || raw.source || '').trim()
  const quote = typeof raw.quote === 'string' ? raw.quote.trim() : ''
  if (!quote || (!raw.id && !title)) return undefined
  const matches = (id: string, name: string) =>
    (!raw.id || id === raw.id) && (!title || name.includes(title))
  const compact = (text: string) => text.normalize('NFKC').replace(/\s+/g, '')
  const excerpt = compact(quote)
  if (!excerpt) return undefined
  if (raw.kind === 'note') {
    const notes = sources.notes.filter((n) =>
      matches(n.id, n.title || '未命名笔记') && compact(n.body).includes(excerpt))
    if (notes.length !== 1) return undefined
    return { kind: 'note', id: notes[0].id, title: notes[0].title || '未命名笔记', quote }
  }
  const page = raw.page
  if (raw.kind !== 'file' || typeof page !== 'number' || !Number.isInteger(page) || page < 1) return undefined
  const files = sources.files.filter((f) =>
    matches(f.id, f.name) && compact(f.pages[page - 1] ?? '').includes(excerpt))
  if (files.length !== 1) return undefined
  return { kind: 'file', id: files[0].id, title: files[0].name, page, quote }
}

export function parseQuizResponse (
  rawText: string,
  sources: StudioSourceInput,
  nextId: () => string
): { title: string; questions: QuizQuestion[] } {
  const parsed = extractJsonBlock(rawText) as Record<string, unknown>
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
      ? parsed.questions
      : []
  const title = typeof parsed?.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '课程自测题库'
  const questions: QuizQuestion[] = []

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const rawType = String(rec.type || 'choice')
    const type: QuizQuestionType =
      rawType === 'concept' || rawType === 'scenario' ? rawType : 'choice'
    const prompt = String(rec.prompt || rec.question || '').trim()
    if (!prompt) continue
    let options: string[] | undefined
    let answerIndex: number | undefined
    if (type === 'choice') {
      if (!Array.isArray(rec.options) || rec.options.length < 2 ||
          !rec.options.every((o) => typeof o === 'string' && o.trim()) ||
          typeof rec.answerIndex !== 'number' || !Number.isInteger(rec.answerIndex) ||
          rec.answerIndex < 0 || rec.answerIndex >= rec.options.length) continue
      options = rec.options.map((o: string) => o.trim())
      answerIndex = rec.answerIndex
    }
    const keyPoints = Array.isArray(rec.keyPoints)
      ? rec.keyPoints.map((k) => String(k).trim()).filter(Boolean)
      : []
    questions.push({
      id: nextId(),
      type,
      prompt,
      scenario: typeof rec.scenario === 'string' && rec.scenario.trim() ? rec.scenario.trim() : undefined,
      options,
      answerIndex,
      referenceAnswer: String(rec.referenceAnswer || rec.explanation || '请结合课件原文整理要点。').trim(),
      keyPoints: keyPoints.length > 0 ? keyPoints : ['准确界定核心概念', '结合资料依据说明机制'],
      source: resolveSourceRef(rec.source as Record<string, unknown> | undefined, sources)
    })
  }
  if (questions.length === 0) throw new Error('未能解析出有效题目，请重试')
  return { title, questions }
}

function normalizeMindNode (
  raw: unknown,
  sources: StudioSourceInput,
  nextId: () => string,
  depth = 0
): MindMapNode | null {
  if (!raw || typeof raw !== 'object' || depth > 5) return null
  const rec = raw as Record<string, unknown>
  const label = String(rec.label || rec.title || rec.name || '').trim()
  if (!label) return null
  const children = Array.isArray(rec.children)
    ? rec.children
        .map((child) => normalizeMindNode(child, sources, nextId, depth + 1))
        .filter((n): n is MindMapNode => Boolean(n))
    : undefined
  return {
    id: nextId(),
    label,
    summary: typeof rec.summary === 'string' && rec.summary.trim() ? rec.summary.trim() : undefined,
    source: resolveSourceRef(rec.source as Record<string, unknown> | undefined, sources),
    children: children && children.length > 0 ? children : undefined
  }
}

export function parseMindMapResponse (
  rawText: string,
  sources: StudioSourceInput,
  nextId: () => string
): { title: string; root: MindMapNode } {
  const parsed = extractJsonBlock(rawText) as Record<string, unknown>
  const rawRoot = (parsed?.root && typeof parsed.root === 'object') ? parsed.root : parsed
  const root = normalizeMindNode(rawRoot, sources, nextId, 0)
  if (!root) throw new Error('未能解析出有效的知识导图结构，请重试')
  const title = typeof parsed?.title === 'string' && parsed.title.trim() ? parsed.title.trim() : root.label
  return { title, root }
}

export function parseGradingResponse (rawText: string): QuizGrading {
  const parsed = extractJsonBlock(rawText) as Record<string, unknown>
  if (typeof parsed?.score !== 'number' || !Number.isFinite(parsed.score)) throw new Error('评分结果缺少有效分数，请重试。')
  const score = Math.max(0, Math.min(100, Math.round(parsed.score)))
  const verdict: QuizGrading['verdict'] =
    score >= 80 ? 'mastered' : score >= 55 ? 'partial' : 'review'
  return {
    score,
    verdict,
    matchedPoints: Array.isArray(parsed?.matchedPoints) ? parsed.matchedPoints.map(String) : [],
    missedPoints: Array.isArray(parsed?.missedPoints) ? parsed.missedPoints.map(String) : [],
    feedback: String(parsed?.feedback || '已对照参考要点完成评估。').trim(),
    gradedAt: Date.now()
  }
}

// ─── Prompts for real LLM providers ───────────────────────────────────────

/** Resolve the original question and quiz across courses, independent of generator defaults. */
export function followUpSources<F extends { id: string }, N extends { id: string }> (
  quiz: Pick<QuizSet, 'sourceFileIds' | 'sourceNoteIds'>, source: StudySourceRef | undefined,
  files: F[], notes: N[]
) {
  const pick = <T extends { id: string }>(items: T[], ids: string[], kind: 'file' | 'note') => {
    const byId = new Map(items.map(item => [item.id, item]))
    const ordered = new Set(source?.kind === kind ? [source.id, ...ids] : ids)
    return Array.from(ordered, id => byId.get(id)).filter((item): item is T => !!item)
  }
  return { files: pick(files, quiz.sourceFileIds, 'file'), notes: pick(notes, quiz.sourceNoteIds, 'note') }
}

export function serializeStudioSources (sources: StudioSourceInput, maxChars = 14000): string {
  const blocks: string[] = []
  const totalCount = Math.max(1, sources.files.length + sources.notes.length)
  const budgetEach = Math.max(1500, Math.floor(maxChars / totalCount))

  for (const file of sources.files) {
    const content = file.pages
      .map((text, idx) => text.trim() ? `[第 ${idx + 1} 页] ${text.trim()}` : '')
      .filter(Boolean)
      .join('\n')
      .slice(0, budgetEach)
    if (content) blocks.push(`=== 课件（kind: file, title: ${file.name}）===\n${content}`)
  }
  for (const note of sources.notes) {
    const content = note.body.trim().slice(0, budgetEach)
    if (content) blocks.push(`=== 个人笔记（kind: note, title: ${note.title || '未命名笔记'}）===\n${content}`)
  }
  return blocks.join('\n\n')
}

export function buildQuizPrompt (sources: StudioSourceInput, cfg: QuizGenerationConfig, maxChars = 14000): string {
  const { choice, concept, scenario } = cfg.counts
  const focus = cfg.focusTopic?.trim() ? `本次出题请重点聚焦主题：「${cfg.focusTopic.trim()}」。\n` : ''
  return [
    '你是一位严谨的大学课程助教。请严格基于下方提供的学习资料与个人笔记，生成一份高质量中文自测题库。',
    focus,
    `题目数量要求：选择题（type: "choice"）${choice} 道、概念阐释题（type: "concept"）${concept} 道、具体情景主观题（type: "scenario"）${scenario} 道。`,
    '要求：',
    '1. 情景主观题必须在 scenario 字段给出贴近真实学科场景的问题背景与约束条件，prompt 提出明确分析/设计任务。',
    '2. 每道题必须包含 referenceAnswer、keyPoints（3~4条采分要点）以及 source（{ "kind": "file"|"note", "title": "资料名", "page": 页码整数, "quote": "资料中的简短原文摘录" }）。',
    '3. 只输出合法 JSON，不要输出任何额外说明文字。格式如下：',
    '{"title":"题库标题","questions":[{"type":"choice","prompt":"题干","options":["A","B","C","D"],"answerIndex":0,"referenceAnswer":"解析","keyPoints":["要点1"],"source":{"kind":"file","title":"文件名","page":1,"quote":"原文"}}]}',
    '',
    serializeStudioSources(sources, maxChars)
  ].join('\n')
}

export function buildMindMapPrompt (sources: StudioSourceInput, focusTopic?: string, maxChars = 14000): string {
  const focus = focusTopic?.trim() ? `请重点围绕「${focusTopic.trim()}」构建知识脉络。\n` : ''
  return [
    '你是一位擅长梳理课程知识体系的大学助教。请严格基于下方资料与笔记，生成一份层级清晰（3层：根节点 → 3~5个一级主题 → 每个主题 2~4 个关键概念/方法子节点）的中文知识脉络导图 JSON。',
    focus,
    '每个节点包含 label（简洁名称）、summary（1~2句核心说明）、source（{ "kind":"file"|"note", "title":"资料名", "page":页码, "quote":"简短原文摘录" }）和可选 children。',
    '只输出合法 JSON，不要附加解释。格式：',
    '{"title":"导图标题","root":{"label":"核心主题","summary":"总体概括","children":[{"label":"分支1","summary":"说明","source":{"kind":"file","title":"文件名","page":1,"quote":"摘录"},"children":[]}]}}',
    '',
    serializeStudioSources(sources, maxChars)
  ].join('\n')
}

export function buildGradingPrompt (question: QuizQuestion, userAnswer: string): string {
  return [
    '你是一位严谨友善的大学课程助教，请根据参考答案与采分要点，对学生的中文主观题作答进行评分与点评。',
    `题型：${question.type === 'concept' ? '概念阐释题' : '具体情景主观题'}`,
    question.scenario ? `情景背景：${question.scenario}` : '',
    `题目：${question.prompt}`,
    `参考答案：${question.referenceAnswer}`,
    `采分要点：${question.keyPoints.join('；')}`,
    `学生作答：${userAnswer}`,
    '只输出合法 JSON：{"score":0到100整数,"matchedPoints":["答出的要点"],"missedPoints":["遗漏或待补充要点"],"feedback":"100字以内具体改进建议"}'
  ].filter(Boolean).join('\n')
}

// ─── Built-in HCI Local Demo Mode (works out of the box with zero API keys) ─

// Older versions attached the first selected file to the built-in examples.
// Ignore those artificial links without changing saved answers or grades.
export function quizForDisplay (quiz: QuizSet): QuizSet {
  if (!quiz.isDemo) return quiz
  return {
    ...quiz, sourceFileIds: [], sourceNoteIds: [],
    questions: quiz.questions.map((q) => ({ ...q, source: undefined }))
  }
}

export function mapForDisplay (map: MindMapArtifact): MindMapArtifact {
  if (!map.isDemo) return map
  const unlink = (node: MindMapNode): MindMapNode => ({
    ...node, source: undefined, children: node.children?.map(unlink)
  })
  return { ...map, sourceFileIds: [], sourceNoteIds: [], root: unlink(map.root) }
}

export function buildHciDemoQuiz (
  courseId: string | null,
  nextId: () => string
): QuizSet {
  const now = Date.now()
  const title = '人机交互导论 · 启发式评估与可用性测试自测（本地演示）'

  const questions: QuizQuestion[] = [
    {
      id: nextId(),
      type: 'choice',
      prompt: '在 Jakob Nielsen 提出的十大可用性原则中，「把当前页码、选区范围和历史会话直接呈现在当前视口，减少学生跨页记忆负担」最直接体现哪一条原则？',
      options: [
        '系统状态可见性（Visibility of system status）',
        '识别而非回忆（Recognition rather than recall）',
        '美观与极简设计（Aesthetic and minimalist design）',
        '灵活性与使用效率（Flexibility and efficiency of use）'
      ],
      answerIndex: 1,
      referenceAnswer: '「识别而非回忆」强调让对象、操作与上下文线索保持可见或易于检索，尽量降低用户的短期工作记忆负担，避免用户被迫记住上一个页面中的页码或条件。',
      keyPoints: ['识别而非回忆降低短期记忆负荷', '上下文线索就地可见']
    },
    {
      id: nextId(),
      type: 'choice',
      prompt: '在可用性测试中，关于 SUS（System Usability Scale）系统可用性量表的计分与行业基准，下列说法正确的是？',
      options: [
        '10 道题全部按正向 1–5 分直接相加乘以 2',
        '奇数题为正向陈述按 (x - 1) 计分，偶数题为负向陈述按 (5 - x) 计分，总和乘以 2.5，68 分约为行业均值',
        'SUS 得分高于 50 分即代表产品达到优秀可用性等级（Grade A）',
        'SUS 量表仅能用于移动端 App，不能评估桌面端效率软件'
      ],
      answerIndex: 1,
      referenceAnswer: 'SUS 包含 10 题 5 点李克特量表，奇数题正向计 (x - 1)、偶数题负向计 (5 - x)，求和后乘以 2.5 换算至 0–100 分；行业均值约为 68 分，80.3 分以上进入优秀区间（Grade A）。',
      keyPoints: ['奇正向偶负向换算', '总分乘以 2.5 映射至 0-100', '68 分行业均值 / 80.3 优秀']
    },
    {
      id: nextId(),
      type: 'concept',
      prompt: '请用自己的话阐释什么是「启发式评估（Heuristic Evaluation）」，并说明它与「放声思考（Think-Aloud）真实用户测试」在评估流程中应如何衔接？',
      referenceAnswer: '启发式评估是由 3–5 名评估者依据公认可用性原则独立走查原型、汇总去重并评定严重度（0–4 级）的专家审查方法，能在早期低成本发现约 75% 的显性交互缺陷。但它不能替代真实用户测试，合理流程是先用启发式评估清理导航遮挡、快捷键冲突和状态反馈缺失等显性问题，再用 5 名目标用户的放声思考测试验证心智模型是否匹配。',
      keyPoints: ['3–5 名评估者独立走查并汇总评定严重度', '早期低成本发现显性可用性缺陷', '不能替代真实用户测试', '先启发式清障再做 5 人放声思考验证心智模型']
    },
    {
      id: nextId(),
      type: 'concept',
      prompt: '在人机交互设计中，「心智模型（Mental Model）」与「概念模型（Conceptual Model）」的区别是什么？当两者不一致时会导致什么现象？',
      referenceAnswer: '概念模型是设计者通过界面结构、视觉隐喻与反馈向用户传达的系统运作方式；心智模型是用户基于过往经验在头脑中形成的对系统行为的预期。当两者错位时，用户会在关键入口犹豫、误操作或无法预测点击结果（例如预期点击来源会回跳原页却跳转到了其他无关视图）。',
      keyPoints: ['概念模型源自设计者与界面表达', '心智模型是用户头脑中的行为预期', '错位会引发操作困惑、犹豫与错误预期']
    },
    {
      id: nextId(),
      type: 'scenario',
      scenario: '某高校开发了一款面向本科生的论文与课件辅助学习桌面软件。5 名学生在放声思考测试中出现了以下高频痛点：\n1) 切换课件后，右侧笔记仍停在上一门课的笔记，3 名学生不小心把新课件摘录写进了错的笔记；\n2) AI 回答里标了“第 5 页”，但学生点进去发现根本没有这句话，且界面没有任何警示；\n3) 写笔记时必须手动在「编辑源码」和「预览」之间来回切，2 名学生不小心删掉了来源链接的右括号导致溯源失效。',
      prompt: '请结合 Nielsen 十大可用性原则与 0–4 级严重度分级标准：（1）指出上述 3 个问题分别违反的核心原则与建议严重度级别；（2）为每个问题给出具体的交互改版方案。',
      referenceAnswer: '（1）问题 1 违反「防错（Error prevention）」与「系统状态可见性」，建议评为 3 级（严重）；问题 2 违反「系统状态可见性」与「容错/帮助用户识别错误」，直接损害学习信任度，建议评为 3–4 级；问题 3 违反「识别而非回忆」与「用户控制与自由」，建议评为 3 级。\n（2）改版方案：① 切换课件时在笔记栏顶部提示关联笔记并支持一键切换，并在关联脉络抽屉中显式展示文件↔笔记映射；② 对 AI 出处实行逐字核验，核对失败显式标为「未核实」；③ 改为所见即所得块级编辑，并将来源链接封装为不可误删的原子芯片。',
      keyPoints: ['识别防错/状态可见/识别而非回忆等原则', '给出合理的 3–4 级严重度判断及依据', '针对跨文件误写提出关联联动或提示方案', '针对虚假引用提出逐字核验与未核实标记', '针对裸源码误删提出所见即所得或原子芯片方案']
    },
    {
      id: nextId(),
      type: 'scenario',
      scenario: '你需要为一款「信息可视化课程复习工具」设计一个展示 8 门课程学习进度的首页模块，包含每门课的资料数（定量）、已完成自测率（定量 0–100%）以及所属学期（分类，共 3 个学期）。团队成员提议用「8 个不同彩虹色气泡的面积大小」来同时编码所有字段。',
      prompt: '请依据 Tamara Munzner 的视觉通道有效性原则，评估该气泡方案存在哪些视觉编码缺陷，并提出更清晰的替代可视化与布局方案。',
      referenceAnswer: '气泡方案存在三处缺陷：① 面积通道在定量比较中精度显著低于「共同基线上的位置」和「长度」，难以准确比较完成率；② 同时使用 8 种高饱和彩虹色超过人类快速辨别上限（通常 ≤ 6 类），造成视觉噪声；③ 学期分类与定量进度混杂在同一通道中缺乏层级。\n替代方案：按学期分区域（空间分区编码分类），每门课以统一书册/列表行展示，使用同基线水平进度条（长度通道）编码完成率，辅以清晰数字标签，仅用 2–3 种克制低饱和色区分状态或书脊。',
      keyPoints: ['指出面积编码定量数据精度低于位置与长度', '指出过多高饱和色相造成视觉干扰', '提出用空间分区/分组编码学期分类', '提出用共同基线长度/进度条编码完成率']
    }
  ]

  return {
    id: nextId(),
    courseId,
    title,
    sourceFileIds: [],
    sourceNoteIds: [],
    questions,
    createdAt: now,
    updatedAt: now,
    isDemo: true
  }
}

export function buildHciDemoMindMap (
  courseId: string | null,
  nextId: () => string
): MindMapArtifact {
  const now = Date.now()
  const rootLabel = '人机交互与可用性工程'

  const root: MindMapNode = {
    id: nextId(),
    label: rootLabel,
    summary: '以用户认知规律与真实任务闭环为中心，贯通原则审查、原型实证测试与清晰视觉信息架构。',
    children: [
      {
        id: nextId(),
        label: '启发式评估与十大原则',
        summary: '3–5 名评估者依据公认可用性原则独立走查界面，在开发早期低成本发现约 75% 显性缺陷。',
        children: [
          {
            id: nextId(),
            label: '识别而非回忆',
            summary: '让对象、页码范围与操作线索就地可见，避免跨视图切换造成的短期工作记忆负担。'
          },
          {
            id: nextId(),
            label: '系统状态可见性',
            summary: '在合理时间内用清晰反馈告知系统正在执行的操作与核验状态（如已验证/未核实出处）。'
          },
          {
            id: nextId(),
            label: '0–4 级严重度分级',
            summary: '综合发生频率、任务影响与持续性打分，3–4 级问题发布前必须优先修复。'
          }
        ]
      },
      {
        id: nextId(),
        label: '用户研究与可用性测试',
        summary: '在启发式评估清理显性缺陷后，通过目标用户实测验证高阶心智模型是否一致。',
        children: [
          {
            id: nextId(),
            label: '放声思考（Think-Aloud）',
            summary: '让被试在无口头提示下完成核心任务并说出想法，区分「术语困惑」与「入口难找」。'
          },
          {
            id: nextId(),
            label: 'SUS 系统可用性量表',
            summary: '10 题奇正向偶负向 5 点量表，换算 0–100 分；≥ 68 达均值，> 80.3 为优秀。'
          },
          {
            id: nextId(),
            label: '证据驱动的复盘报告',
            summary: '每条缺陷需附带触发页面、违反原则与现场证据，便于设计与开发回跳定位。'
          }
        ]
      },
      {
        id: nextId(),
        label: '认知负荷与读写工作流',
        summary: '通过同屏空间组织与双向溯源降低工具切换成本，让注意力停留在思考本身。',
        children: [
          {
            id: nextId(),
            label: '心智模型一致性',
            summary: '让概念模型与用户预期对齐，点击出处芯片直接回跳并高亮原文。'
          },
          {
            id: nextId(),
            label: '防错与原子操作',
            summary: '所见即所得块编辑 + 不可拆分来源芯片，防止手写语法误删破坏引用链。'
          }
        ]
      },
      {
        id: nextId(),
        label: '信息架构与视觉编码',
        summary: '按数据类型选择精度最高的视觉通道，控制视觉噪声与信息密度。',
        children: [
          {
            id: nextId(),
            label: '定量通道：位置与长度',
            summary: '共同基线上的位置与柱长最适合精确数值比较，避免滥用面积气泡。'
          },
          {
            id: nextId(),
            label: '分类通道：空间与克制色相',
            summary: '通过空间分组与不超过 6 种低饱和色相建立清晰层级与归属感。'
          }
        ]
      }
    ]
  }

  return {
    id: nextId(),
    courseId,
    title: `${rootLabel} · 知识脉络导图（本地演示）`,
    sourceFileIds: [],
    sourceNoteIds: [],
    root,
    createdAt: now,
    updatedAt: now,
    isDemo: true
  }
}

export function gradeDemoSubjectiveAnswer (question: QuizQuestion, userAnswer: string): QuizGrading {
  const answer = userAnswer.trim()
  const lower = answer.toLowerCase()
  const matched: string[] = []
  const missed: string[] = []

  for (const point of question.keyPoints) {
    // Extract meaningful Chinese 2-char bigrams or ASCII words from each rubric point
    const tokens = [
      ...(point.match(/[a-z0-9]{2,}/gi) ?? []),
      ...(point.match(/[\u4e00-\u9fa5]{2}/g) ?? [])
    ]
    const hits = tokens.filter((t) => lower.includes(t.toLowerCase())).length
    const threshold = tokens.length <= 2 ? 1 : Math.max(1, Math.ceil(tokens.length * 0.25))
    if (hits >= threshold) matched.push(point)
    else missed.push(point)
  }

  const ratio = question.keyPoints.length > 0 ? matched.length / question.keyPoints.length : 0
  const lengthBonus = answer.length >= 45 ? 10 : answer.length >= 20 ? 5 : 0
  const score = Math.max(15, Math.min(100, Math.round(ratio * 90 + lengthBonus)))
  const verdict: QuizGrading['verdict'] =
    score >= 80 ? 'mastered' : score >= 55 ? 'partial' : 'review'

  const feedback =
    verdict === 'mastered'
      ? '（本地演示评分）核心要点覆盖较完整，能够结合课程原理展开说明。建议再对照参考答案精炼结构表述。'
      : verdict === 'partial'
        ? `（本地演示评分）已答出 ${matched.length}/${question.keyPoints.length} 个关键要点，建议补充遗漏项并结合原文案例完善论述。`
        : '（本地演示评分）回答偏简略或偏离采分点，建议先点击下方出处回看课件原文，再按采分要点重新组织作答。'

  return {
    score,
    verdict,
    matchedPoints: matched,
    missedPoints: missed,
    feedback,
    gradedAt: Date.now()
  }
}

export function mindMapBranchToMarkdown (node: MindMapNode, depth = 0): string {
  const indent = '  '.repeat(depth)
  const prefix = depth === 0 ? '## ' : `${indent}- `
  const head = `${prefix}**${node.label}**${node.summary ? `：${node.summary}` : ''}`
  const childLines = (node.children ?? []).map((child) => mindMapBranchToMarkdown(child, depth + 1))
  return [head, ...childLines].join('\n')
}

export function buildQuizFollowUpSystemPrompt (
  question: QuizQuestion,
  sourcesText = ''
): string {
  const lines: string[] = [
    '你是一位严谨友善的大学课程助教，正在针对一道自测题与学生进行题下追问对话。',
    '请结合当前题目、学生作答和参考资料直接解答疑问，条理清晰、精炼准确；如果问题超出资料范围，可结合学科通识补充并说明。',
    '',
    '【当前题目】',
    `题型：${question.type === 'choice' ? '选择题' : question.type === 'concept' ? '概念阐释题' : '情景主观题'}`
  ]
  if (question.scenario) lines.push(`情景背景：${question.scenario}`)
  lines.push(`题干：${question.prompt}`)
  if (question.type === 'choice' && question.options?.length) {
    lines.push('选项：')
    question.options.forEach((opt, idx) => {
      const key = String.fromCharCode(65 + idx)
      const tags: string[] = []
      if (idx === question.answerIndex) tags.push('正确答案')
      if (idx === question.userChoice) tags.push('学生所选')
      lines.push(`${key}. ${opt}${tags.length ? `（${tags.join('，')}）` : ''}`)
    })
  } else if (question.userAnswer) {
    lines.push(`学生作答：${question.userAnswer}`)
  }
  if (question.grading) {
    lines.push(`批改结果：${question.grading.score} 分，${question.grading.feedback}`)
    if (question.grading.missedPoints.length > 0) {
      lines.push(`遗漏要点：${question.grading.missedPoints.join('；')}`)
    }
  }
  lines.push(`参考解析：${question.referenceAnswer}`)
  if (question.keyPoints.length > 0) {
    lines.push(`采分要点：${question.keyPoints.join('；')}`)
  }
  if (sourcesText.trim()) {
    lines.push('', '【相关课程资料】', sourcesText.trim())
  }
  return lines.join('\n')
}

export function hasQuestionUserAnswer (question: QuizQuestion): boolean {
  return question.type === 'choice'
    ? question.userChoice !== undefined
    : Boolean(question.userAnswer?.trim())
}

export function buildQuestionNoteMarkdown (
  question: QuizQuestion,
  options: {
    includePrompt: boolean
    includeAnswer: boolean
    includeExplanation: boolean
    includeChat: boolean
    chat: Array<{ role: 'user' | 'assistant'; content: string }>
  }
): string {
  const sections: string[] = []
  if (options.includePrompt) {
    const promptLines = [`### 自测复盘：${question.prompt}`]
    if (question.scenario) promptLines.push(`> **情景**：${question.scenario}`)
    if (question.type === 'choice' && question.options?.length) {
      promptLines.push(
        question.options
          .map((opt, idx) => `- ${String.fromCharCode(65 + idx)}. ${opt}`)
          .join('\n')
      )
    }
    sections.push(promptLines.join('\n\n'))
  }
  if (options.includeAnswer && hasQuestionUserAnswer(question)) {
    const answerLines: string[] = []
    if (question.type === 'choice' && question.userChoice !== undefined) {
      const pickedKey = String.fromCharCode(65 + question.userChoice)
      const pickedText = question.options?.[question.userChoice] ?? ''
      const verdict = question.userChoice === question.answerIndex ? '正确' : '有误'
      answerLines.push(`**我的作答**：${pickedKey}. ${pickedText}（${verdict}）`)
    } else if (question.userAnswer?.trim()) {
      answerLines.push(`**我的作答**：${question.userAnswer.trim()}`)
    }
    if (question.grading) {
      answerLines.push(`**评估（${question.grading.score} 分）**：${question.grading.feedback}`)
    }
    if (answerLines.length > 0) sections.push(answerLines.join('\n\n'))
  }
  if (options.includeExplanation) {
    const parts: string[] = []
    if (question.type === 'choice' && question.answerIndex !== undefined && question.options?.[question.answerIndex]) {
      const rightKey = String.fromCharCode(65 + question.answerIndex)
      parts.push(`**正确答案**：${rightKey}. ${question.options[question.answerIndex]}`)
    }
    parts.push(`**参考解析**：${question.referenceAnswer}`)
    sections.push(parts.join('\n\n'))
  }
  if (options.includeChat && options.chat.length > 0) {
    const qaLines = ['**AI 追问记录**']
    for (const msg of options.chat) {
      const prefix = msg.role === 'user' ? '**我**' : '**AI**'
      qaLines.push(`${prefix}：${msg.content.trim()}`)
    }
    sections.push(qaLines.join('\n\n'))
  }
  return sections.join('\n\n')
}

export function pickDefaultTargetNoteId (
  notes: Array<{ id: string; title: string; courseId?: string | null; updatedAt: number }>,
  courseId: string | null
): string | null {
  const sameCourse = notes
    .filter((note) => (note.courseId ?? null) === courseId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  if (sameCourse.length === 0) return null
  const reviewNote = sameCourse.find((note) => /错题|复盘/.test(note.title))
  return (reviewNote ?? sameCourse[0]).id
}
