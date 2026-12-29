export interface ContinueCopyInput {
  hour: number
  paged: boolean
  currentPage?: number
  pageCount: number
  percent: number | null
  known: boolean
  isImage: boolean
  isMissing: boolean
  fitsViewport?: boolean
  fallbackLabel: string
  fallbackAction: string
}

export interface ContinueCopy {
  whisper: string
  progressText: string
  actionLabel: string
}

function timeWhisper (hour: number): string {
  if (hour >= 5 && hour < 11) return '晨光正好，把昨天的思路顺着书签接上。'
  if (hour >= 11 && hour < 14) return '午休间隙翻几页，刚好换换脑子。'
  if (hour >= 14 && hour < 18) return '午后适合慢慢啃一块硬骨头，接着上次留下的折页看起。'
  if (hour >= 18 && hour < 23) return '灯下读几页，不必赶路，把这一节慢慢理清。'
  return '夜色已深，再看几页重点就歇一歇吧。'
}

/** Style 2 (诗意书签): quiet time-and-progress aware copy without duplicating page numbers. */
export function continueCopy (input: ContinueCopyInput): ContinueCopy {
  const {
    hour, paged, currentPage, pageCount, percent, known,
    isImage, isMissing, fitsViewport, fallbackLabel, fallbackAction
  } = input

  if (isMissing) {
    return {
      whisper: '',
      progressText: '',
      actionLabel: fallbackAction
    }
  }

  const remaining = paged && currentPage && pageCount > 0 ? Math.max(0, pageCount - currentPage) : null

  let whisper: string
  if (paged && pageCount > 1 && (percent === 100 || remaining === 0)) {
    whisper = '这份资料已通读一遍，随时可以翻回重点再看。'
  } else if (paged && pageCount > 1 && percent !== null && percent >= 85 && remaining !== null && remaining > 0) {
    whisper = '余页不多，合上之前把最后一段读完。'
  } else if (paged && pageCount > 1 && currentPage === 1 && (percent === null || percent <= 10)) {
    whisper = '刚翻开扉页，先顺着开头慢慢读进去。'
  } else if (isImage) {
    whisper = '把画面重新摊开，细看上次停驻的细节。'
  } else {
    whisper = timeWhisper(hour)
  }

  let progressText: string
  if (paged && pageCount > 1 && currentPage && percent !== null) {
    progressText = remaining === 0
      ? `已读完 · 共 ${pageCount} 页`
      : `已读 ${percent}% · 余 ${remaining} 页`
  } else if (paged && pageCount === 1) {
    progressText = '共 1 页'
  } else if (!paged && known && percent !== null) {
    progressText = fitsViewport
      ? (isImage ? '完整可见' : '全文可见')
      : `已读 ${percent}%`
  } else {
    progressText = fallbackLabel
  }

  let actionLabel = fallbackAction
  if (paged && currentPage && currentPage > 1) {
    actionLabel = `回到第 ${currentPage} 页`
  } else if (paged && currentPage === 1) {
    actionLabel = '从第 1 页读起'
  }

  return { whisper, progressText, actionLabel }
}
