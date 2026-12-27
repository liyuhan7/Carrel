export const cards = [
  { type: 'timeline', title: '从手工排版到桌面出版', events: [
    { date: '15 世纪', title: '金属活字印刷', detail: '欧洲印刷工人把可重复使用的单字排成版面。', impact: '同一套字模可以排出不同书页。' },
    { date: '19 世纪', title: '机械排字', detail: '排字机将键盘输入转化为整行铅字。' },
    { date: '20 世纪', title: '桌面出版', detail: '作者可以直接在屏幕上编辑版面。' }
  ] },
  { type: 'pros-cons', title: '保留命令行的取舍', proLabel: '优势', conLabel: '局限',
    pros: [{ title: '批量操作容易复用', detail: '把常用命令存成脚本，就能对整批文件重复执行。' }, { title: '便于复现操作', detail: '命令历史可以记录参数和执行顺序。' }],
    cons: [{ title: '学习成本较高', detail: '用户需要记住命令名和参数。' }, { title: '执行前难以预览', detail: '部分命令要等执行后才能看到效果。' }],
    takeaway: '常用操作放在界面上，重复任务保留命令入口。' },
  { type: 'checklist', title: '分类算法复习清单', items: [
    { title: '手算两点之间的欧氏距离 [[c1]]' }, { title: '观察邻居数量对分类的影响' }, { title: '解释过拟合的原因' }
  ] },
  { type: 'flashcards', title: '机器学习核心概念', cards: [
    { front: '什么是过拟合？', back: '模型过于贴合训练数据，在新样本上的表现反而变差。' },
    { front: '什么是正则化？', back: '通过约束模型复杂度来降低过拟合风险。' }
  ] },
  { type: 'quiz', title: '近邻分类小测', questions: [
    { question: 'k-NN 的 k 值很小时，什么最容易影响分类结果？', options: ['迭代次数', '局部噪声', '网络层数'],
      answer: 1, explanation: '近邻很少时，一个异常样本就可能改变投票结果。', feedback: ['k-NN 直接按近邻投票。'] },
    { question: 'k 越大，预测就一定越准。', options: ['正确', '错误'], answer: 1, explanation: '过大的 k 可能忽略局部差异。' }
  ] },
  { type: 'formula', title: '菲茨定律', latex: 'MT=a+b\\log_2\\left(1+\\frac{D}{W}\\right)', symbols: [
    { symbol: 'D', name: '移动距离', meaning: '起点到目标中心的距离。', unit: '与 W 一致' },
    { symbol: 'W', name: '目标宽度', meaning: '沿移动方向测得的目标宽度。', range: '$W>0$', intuition: '距离相同时，目标越宽，通常越容易点中。' }
  ], boundary: '系数 a 和 b 需要针对设备和任务标定。' },
  { type: 'chart', kind: 'bar', title: '不同模型的分类准确率', labels: ['k-NN', 'SVM', '逻辑回归'],
    series: [{ label: '训练集', values: [94, 98, 92] }, { label: '测试集', values: [82, 91, 87] }], unit: '%', origin: '示例数据' },
  { type: 'simulator', title: '正态分布的形状', parameters: [
    { id: 'mu', label: '均值 μ', min: -3, max: 3, step: 0.1, value: 0 },
    { id: 's', label: '标准差 σ', min: 0.1, max: 3, step: 0.1, value: 1 }
  ], latex: 'f(x)=\\frac{1}{\\sigma\\sqrt{2\\pi}}e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}',
  domain: { min: -5, max: 5 }, curves: [{ label: '密度', expression: 'exp(-((x-mu)^2)/(2*s^2))/(s*sqrt(2*pi))' }],
  presets: [{ label: '窄峰', values: [0, 0.5] }, { label: '宽峰', values: [0, 2] }] },
  { type: 'simulator', title: 'Softmax 温度实验', mode: 'softmax', scores: [4, 2, 1],
    parameters: [{ id: 'T', label: '温度 T', min: 0.1, max: 5, step: 0.1, value: 1 }] },
  { type: 'simulator', title: '梯度下降', mode: 'descent', parameters: [
    { id: 'rate', label: '学习率', min: 0, max: 3, step: 0.1, value: 0.4 },
    { id: 'start', label: '初始值', min: -5, max: 5, step: 0.1, value: 3 }
  ] },
  { type: 'diagram', title: '多通道交互如何完成一次选择', layers: [
    [{ label: '用户意图', detail: '打开桌面上的一份文档。' }],
    [{ label: '视线定位', from: ['用户意图'], detail: '目光停留在文档图标上，确定目标。' },
      { label: '手势确认', from: ['用户意图'], detail: '捏合手指，确认打开。' }],
    [{ label: '信号融合', from: ['视线定位', '手势确认'], detail: '系统把目标和动作合并为一条打开指令。' }],
    [{ label: '界面反馈', from: ['信号融合'], detail: '显示文档，用户可以确认操作结果。' }]
  ] },
  { type: 'prompt-form', title: '哪一步最容易出错？', options: [
    { label: '选错目标', result: '放大可选区域，并在确认前高亮当前目标。' },
    { label: '误触发', result: '把定位和确认分开，避免看一眼就打开文档。', question: '如何设计一个实验，比较捏合确认和注视停留的误触率？' },
    { label: '反馈太慢', question: '如何区分输入延迟和界面渲染延迟？' }
  ] }
]
