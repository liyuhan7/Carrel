import type { IntelligentUiType } from './intelligentUi.ts'

// Each example is a complete, valid block. Keep the catalogue stable across turns.
const templates: Record<IntelligentUiType, string> = {
  diagram: '{"type":"diagram","title":"信号处理","layers":[[{"label":"输入","detail":"采集信号"}],[{"label":"处理","from":["输入"],"detail":"去除噪声"}]]}',
  'prompt-form': '{"type":"prompt-form","title":"卡在哪一步？","options":[{"label":"选变量","result":"先找研究对象。"},{"label":"验证结果","question":"能用具体数字检验刚才的推导吗？"}]}',
  callout: '{"type":"callout","title":"易错点","variant":"pitfall","body":"关键提醒"}',
  comparison: '{"type":"comparison","subjects":["甲","乙"],"rows":[{"dimension":"维度","values":["特点甲","特点乙"]}]}',
  steps: '{"type":"steps","steps":[{"title":"条件","detail":"已知量"},{"title":"求解","detail":"推导过程"}]}',
  tabs: '{"type":"tabs","tabs":[{"label":"直觉","content":"解释"},{"label":"案例","content":"实例"}]}',
  algorithm: '{"type":"algorithm","title":"冒泡排序","algorithm":"bubble","values":[5,2,9,1],"order":"asc"}',
  timeline: '{"type":"timeline","title":"发展历程","events":[{"date":"阶段一","title":"早期","detail":"特点"},{"date":"阶段二","title":"转型期","detail":"变化"}]}',
  'pros-cons': '{"type":"pros-cons","title":"议题","pros":[{"title":"支持","detail":"依据"}],"cons":[{"title":"质疑","detail":"依据"}]}',
  checklist: '{"type":"checklist","title":"清单","items":[{"title":"可完成的任务"}]}',
  flashcards: '{"type":"flashcards","title":"记忆卡","cards":[{"front":"问题","back":"答案"}]}',
  quiz: '{"type":"quiz","title":"自测","questions":[{"question":"题目","options":["甲","乙"],"answer":0,"explanation":"解析"}]}',
  formula: '{"type":"formula","title":"公式","latex":"v=s/t","symbols":[{"symbol":"v","name":"速率","meaning":"单位时间内的路程"}],"boundary":"适用条件"}',
  chart: '{"type":"chart","title":"趋势","kind":"line","labels":["甲","乙"],"series":[{"label":"系列","values":[1,2]}],"origin":"示例数据"}',
  simulator: '{"type":"simulator","title":"调参","parameters":[{"id":"a","label":"系数","min":-3,"max":3,"step":0.1,"value":1}],"domain":{"min":-5,"max":5},"curves":[{"label":"f(x)","expression":"a*x^2"}]}'
}

const types = Object.keys(templates) as IntelligentUiType[]
const catalogue = [
  '结合问题、资料和对话上下文，按答案的知识结构选择表达方式。事实、定义、翻译、改写、只问数量或名称时用文字直答。不要因提问简短就忽略适合交互的内容。',
  '时间线 timeline 为 2–20 个事件，date 可填时期或序号，不编造日期。横向比较 comparison 为 2–4 个对象、1–12 行，各行值与对象一一对应。pros-cons 利弊各 1–8 项。多视角 tabs 仅 2–6 个标签，提示 callout 最多 8 条要点。',
  '演示冒泡、选择、插入排序，或追问逐步查看排序数组时，用 algorithm，算法分别为 bubble、selection、insertion。values 只填初始数组（2–12 个 -999 到 999 的整数），order 为 asc 升序或 desc 降序。沿用题中数组和方向，本地计算步骤，不用 tabs 或 steps 模拟。超出范围请用文字完整讲解，不截断输入。',
  '概念关联、因果链、流程分支或汇合用 diagram，2–8 层，每层 1–3 个节点。layers 为二维数组，label 唯一且简短（最多 18 字、不含引用编号），首层以外 from 列出上层相连的 label，节点引用放 detail 或 source。',
  '概念讲解、梳理、对比、推导或总结的末尾，尽量用独立的 \x60\x60\x60carrel-ui 围栏附带一张 prompt-form 卡片引导下一步提问（不占用正文卡片名额，不以普通列表替代；单一事实、翻译或极短直答可省略）。title 简短自然，给出 2–4 个紧贴当前内容且有区分度的选项，每项含可直接发出的完整追问 question（可附简短 result，引用只放 result）。',
  '推导或操作用 steps（2–10 步，每步都含 title 和 detail），仅在明确询问答题方法时列作答步骤。任务用 checklist（1–30 项），主动回忆用 flashcards（1–20 张），练习用 quiz（1–8 题，默认 1–2 题，每题 2–6 个不同选项，answer 从 0 计，正文不提前给答案）。',
  '整理多轮问答、常见问题或复习问答时，优先输出一张 flashcards，增加字段 "view":"list"。每个问题放 front，对应答案和引用放 back，不再重复列出 Q1、Q2。仅有一问时正常直答。',
  '公式用 formula（1–12 个符号，latex 和 symbol 不加美元符号，反斜杠按 JSON 转义）。chart 用 bar 或 line，2–60 个标签，1–5 组数据，各组与标签等长，缺失填 null。origin 取资料、用户输入、计算结果或示例数据，资料须在 source 中引用，不编造实测数据。',
  '参数实验用 simulator，1–3 个参数，1–3 条曲线，最多 4 组预设。仅用 x、参数、pi、e、显式 +-*/^ 和 exp log log2 sqrt abs sin cos tan min max。特殊 mode 省略 domain 和 curves，softmax 需 2–8 个 scores 和一个正温度参数，descent 固定 f(x)=x²/2，参数依次为学习率（0 到 3）、初始值。',
  '检查字段和数量限制。内容超过上限时改用普通 Markdown 继续，保留完整信息，不要只介绍卡片却省略实际内容。',
  '每张卡片用独立的 \x60\x60\x60carrel-ui 围栏，内含一个合法 JSON 对象，另起一行用 \x60\x60\x60 闭合。只展示知识和用户任务，正文不介绍或复述卡片。引用 [[c1]] 放在详情、解析或 source，@cite 统一放在所有围栏后。',
  ...Object.values(templates)
].join('\n')

export type CardPolicy = { types: readonly IntelligentUiType[]; limit: number }

// Only explicit output constraints belong here. The model decides which structure fits.
const textOnly = [
  /(?:^|请|用|要|以|给我|[，,：:\s])纯文[字本](?!编辑器|文件)|(?:只用|只要|仅用|直接用)文字/,
  /(?:不要|不用|禁止|无需|别|不使用|不需要)(?:再|任何|使用|展示|生成|用|加|插入|输出|智能|交互式?)*卡片/,
  /(?:^|用|就|只需|只要)一句话(?:回答|概括|解释|说明|总结|介绍|讲|说)|只给我?答案|直接告诉我答案/,
  /(?:直接|可以|能|可).{0,6}(?:写在试卷|抄到试卷|复制粘贴|复制的(?:完整)?(?:文本|文字|正文|答案))/
]

export function cardPolicy (question: string, enabled: boolean): CardPolicy {
  const q = question.trim()
  if (!enabled || textOnly.some(rule => rule.test(q))) return { types: [], limit: 0 }
  const count = q.match(/(\d+|[一二三四五六七八九十两])\s*张(?:智能|交互式?)?卡片/)?.[1]
  if (!count || count === '两') return { types, limit: 2 }
  const requested = /^\d+$/.test(count) ? Number(count) : '一二三四五六七八九十'.indexOf(count) + 1
  return { types, limit: Math.min(6, requested) }
}

export function cardPrompt ({ limit }: CardPolicy) {
  if (!limit) return ''
  return '交互比纯文字或静态表格更有帮助时可用内容卡片（通常一张，本次最多' + limit + '张）；常规回答末尾可额外附一张 prompt-form 引导下一步提问。\n' + catalogue
}
