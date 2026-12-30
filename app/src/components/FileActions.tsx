import { useStore } from '../store'
import type { FileRec } from '../types'
import { IconFolderPin, IconMore, IconStar } from './Icons'
import { Popover } from './Popover'
import { FileTrashButton } from './TrashDialog'

export function FileActions ({ file }: { file: FileRec }) {
  const toggleFavorite = useStore(s => s.toggleFavorite)
  const revealFile = useStore(s => s.revealFile)
  const label = file.favorite ? '取消收藏' : '收藏'
  return (
    <>
      <button type="button" title={label} aria-label={label} aria-pressed={file.favorite} onClick={() => toggleFavorite(file.id)}>
        <IconStar filled={file.favorite} />
      </button>
      <button type="button" title="在文件夹中显示" aria-label="在文件夹中显示" onClick={() => revealFile(file.id)}>
        <IconFolderPin />
      </button>
      <FileTrashButton file={file} />
    </>
  )
}

export function FileMoreMenu ({ file, onTrash }: { file: FileRec; onTrash: (file: FileRec) => void }) {
  const toggleFavorite = useStore(s => s.toggleFavorite)
  const revealFile = useStore(s => s.revealFile)
  return (
    <Popover triggerLabel={`${file.name} 的更多操作`} width={170} align="right" dismissOnClick
      trigger={() => <span title="更多操作"><IconMore size={20} /></span>}>
      <button className="menu-item" type="button" onClick={() => toggleFavorite(file.id)}>
        {file.favorite ? '取消收藏' : '收藏'}
      </button>
      <button className="menu-item" type="button" onClick={() => revealFile(file.id)}>在文件夹中显示</button>
      <button className="menu-item is-danger" type="button" onClick={() => onTrash(file)} aria-haspopup="dialog">
        移入回收站
      </button>
    </Popover>
  )
}
