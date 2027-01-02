import { useState } from 'react'
import { currentTerm } from '../courses/terms'
import { useStore } from '../store'
import type { FolderScanResult } from '../types'
import { ActionDialog } from './ActionDialog'
import { CourseCoverDialog } from './CourseCover'
import { IconClose, IconLibrary } from './Icons'
import { TermSelect } from './TermSelect'

export function NewCourseDialog ({ onClose, onCreated }: {
  onClose: () => void
  onCreated?: (id: string) => void
}) {
  const createCourse = useStore((s) => s.createCourse)
  const importPaths = useStore((s) => s.importPaths)
  const notify = useStore((s) => s.notify)
  const [name, setName] = useState('')
  const [term, setTerm] = useState(currentTerm)
  const [folder, setFolder] = useState<FolderScanResult | null>(null)
  const [pickingFolder, setPickingFolder] = useState(false)
  const [createdId, setCreatedId] = useState<string>()
  const course = useStore(s => s.courses.find(item => item.id === createdId))

  const chooseFolder = async () => {
    if (!window.cs?.pickFolder || !window.cs?.scanFolder) {
      notify('当前环境不支持文件夹导入', 'error')
      return
    }
    setPickingFolder(true)
    try {
      const dirPath = await window.cs.pickFolder()
      if (!dirPath) return
      const scan = await window.cs.scanFolder(dirPath)
      if (!scan.files.length) {
        notify('该文件夹中没有可导入的资料', 'error')
        return
      }
      setFolder(scan)
      if (!name.trim() && scan.folderName) setName(scan.folderName)
    } catch (err) {
      notify(`读取文件夹失败：${(err as Error).message}`, 'error')
    } finally {
      setPickingFolder(false)
    }
  }

  if (course) {
    return <CourseCoverDialog course={course} created onClose={() => {
      onCreated?.(course.id)
      onClose()
    }} />
  }

  return (
    <ActionDialog
      title="新建课程" action="创建" disabled={!name.trim()} onClose={onClose}
      onConfirm={() => {
        const id = createCourse(name, term)
        setCreatedId(id)
        if (folder?.files.length) {
          void importPaths(folder.files, id, {
            openFirst: false,
            skipped: folder.skipped,
            truncated: folder.truncated
          })
        }
      }}
    >
      <label className="field">
        <span>名称</span>
        <input data-dialog-input value={name} onChange={(event) => setName(event.target.value)} placeholder="如 高等数学" />
      </label>
      <TermSelect value={term} onChange={setTerm} markCurrent />
      <div className="field">
        <span>导入文件夹（可选）</span>
        <div className="folder-pick-row">
          <button type="button" className="btn btn-small icon-label" disabled={pickingFolder} onClick={() => void chooseFolder()}>
            <IconLibrary size={14} />
            {pickingFolder ? '扫描中…' : folder ? '更换文件夹' : '选择文件夹'}
          </button>
          {folder && (
            <div className="folder-pick-pill" title={folder.folderPath}>
              <span className="folder-pick-name">{folder.folderName}</span>
              <span className="folder-pick-count">
                {folder.files.length} 份资料{folder.truncated ? '+' : ''}
              </span>
              <button
                type="button"
                className="icon-btn"
                aria-label="移除所选文件夹"
                title="移除所选文件夹"
                onClick={() => setFolder(null)}
              >
                <IconClose size={13} />
              </button>
            </div>
          )}
        </div>
      </div>
    </ActionDialog>
  )
}
