import type { Course } from '../types'
import { displayTerm } from './terms.ts'

export const covers = [
  { id: 'hills', name: '山峦', series: '自然与科学', paper: '#f9e7bb', color: '#275741' },
  { id: 'sunset', name: '日落', series: '自然与科学', paper: '#f2bea0', color: '#993d41' },
  { id: 'orbit', name: '轨道', series: '自然与科学', paper: '#dbd1e9', color: '#493979' },
  { id: 'tide', name: '潮汐', series: '自然与科学', focus: '37%', paper: '#a5d4ce', color: '#155762' },
  { id: 'herb', name: '枝叶', series: '自然与科学', paper: '#f2dfae', color: '#346352' },
  { id: 'eclipse', name: '日食', series: '自然与科学', paper: '#223856', color: '#b37232' },
  { id: 'layers', name: '层叠', series: '几何与结构', paper: '#284893', color: '#36518f' },
  { id: 'prism', name: '晶格', series: '几何与结构', paper: '#f0d7ab', color: '#9e4836' },
  { id: 'mesh', name: '曲面', series: '几何与结构', paper: '#174e51', color: '#155a55' },
  { id: 'knot', name: '环结', series: '几何与结构', paper: '#edb862', color: '#5c372f' },
  { id: 'stairs', name: '阶梯', series: '几何与结构', paper: '#c2d4e0', color: '#234c70' },
  { id: 'bridge', name: '悬索', series: '几何与结构', focus: '36%', paper: '#f5dbc4', color: '#84312a' },
  { id: 'arch', name: '拱门', series: '人文与艺术', focus: '19%', paper: '#eda875', color: '#743027' },
  { id: 'forum', name: '柱廊', series: '人文与艺术', focus: '34%', paper: '#d1d5bf', color: '#544834' },
  { id: 'marble', name: '侧像', series: '人文与艺术', focus: '46%', paper: '#914537', color: '#8f4336' },
  { id: 'town', name: '城影', series: '人文与艺术', focus: '42%', paper: '#f4d4ab', color: '#934a37' },
  { id: 'vessel', name: '陶罐', series: '人文与艺术', paper: '#213f49', color: '#42626a' },
  { id: 'grove', name: '暮园', series: '人文与艺术', focus: '42%', paper: '#e2ba79', color: '#494529' },
  { id: 'bloom', name: '花瓣', series: '现代抽象', paper: '#f2d4cc', color: '#9c3254' },
  { id: 'cutout', name: '剪纸', series: '现代抽象', paper: '#f2dfbc', color: '#294f80' },
  { id: 'fold', name: '折线', series: '现代抽象', paper: '#9d422e', color: '#8f392e' },
  { id: 'check', name: '棋格', series: '现代抽象', paper: '#cadb9d', color: '#314c32' },
  { id: 'balance', name: '平衡', series: '现代抽象', paper: '#e9cdb3', color: '#353c52' },
  { id: 'fan', name: '扇面', series: '现代抽象', focus: '76%', paper: '#e8b83f', color: '#5d4326' },
  { id: 'mist', name: '云岫', series: '东方美学', paper: '#e9dfc8', color: '#355a52' },
  { id: 'bamboo', name: '竹影', series: '东方美学', paper: '#e2e1c0', color: '#234936' },
  { id: 'lattice', name: '窗棂', series: '东方美学', paper: '#f1d6a2', color: '#853b2a' },
  { id: 'scales', name: '青海波', series: '东方美学', paper: '#1e4759', color: '#235168' },
  { id: 'lotus', name: '荷塘', series: '东方美学', focus: '38%', paper: '#bfceb4', color: '#29534a' },
  { id: 'crane', name: '鹤归', series: '东方美学', paper: '#c35238', color: '#9f402a' },
  { id: 'parallel', name: '平行', series: '极简出版', paper: '#e6ddca', color: '#343e43' },
  { id: 'still', name: '留白', series: '极简出版', paper: '#eee3cd', color: '#976143' },
  { id: 'grid', name: '细网', series: '极简出版', paper: '#365179', color: '#304468' },
  { id: 'echo', name: '回声', series: '极简出版', paper: '#dec9bb', color: '#823e3a' },
  { id: 'crease', name: '折纸', series: '极简出版', paper: '#b6c3b4', color: '#375249' },
  { id: 'measure', name: '节律', series: '极简出版', paper: '#f3e9d7', color: '#263b47' }
]

export const series = [...new Set(covers.map(cover => cover.series))]

export function courseCover (course: Course) {
  const saved = covers.find(cover => cover.id === course.coverId)
  if (saved) return saved
  // Older courses have no saved artwork. Only the immutable ID determines their cover.
  let hash = 0
  for (const char of course.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return covers[hash % covers.length]
}

export function suggestCover (courses: Course[], term?: string) {
  const used = new Set(courses.filter(course => displayTerm(course.term) === displayTerm(term))
    .map(course => courseCover(course).id))
  // Alternate collections before taking a second print from the same series.
  const groups = series.map(name => covers.filter(cover => cover.series === name))
  const order = groups[0].flatMap((_, i) => groups.map(group => group[i]))
  return order.find(cover => !used.has(cover.id)) ?? order[courses.length % order.length]
}
