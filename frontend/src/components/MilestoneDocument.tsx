import { IconAlertCircle, IconCheck, IconCloudCheck, IconLoader2 } from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getMilestonePage, saveMilestonePage, uploadAttachment } from '../api/projects'
import type { Milestone } from '../types/project'
import PageEditor, { type UploadedFile } from './PageEditor'

const MAX_SIZE = 20 * 1024 * 1024 // 서버 AttachmentService.MAX_SIZE와 같게
const SAVE_DELAY = 800 // 입력이 멈추고 이만큼 지나면 자동 저장

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

// 구간(마일스톤) 문서 한 장 — 사이드 피크 안에 뜬다. 제목·완료·오늘 일정은 위에서 바로, 본문은 노션처럼.
// 파일은 본문에 끌어다 놓거나 붙여넣으면 올라가서 그 자리에 들어간다(이미지는 그림, 나머지는 파일 이름 칩).
// 다른 구간을 열면 key가 바뀌어 새로 그려지고, 그때 저장 안 된 내용은 마저 보낸다.
export default function MilestoneDocument({ projectId, milestone, onRename, onToggleComplete, onSendToday, busy }: {
  projectId: number
  milestone: Milestone
  onRename: (title: string) => Promise<void>
  onToggleComplete: () => void
  onSendToday: () => void
  busy: boolean
}) {
  const [body, setBody] = useState<string | null>(null) // null = 아직 불러오는 중
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [uploading, setUploading] = useState(0)
  const [title, setTitle] = useState(milestone.title)
  const pending = useRef<string | null>(null) // 아직 저장 안 된 최신 본문
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    let alive = true
    getMilestonePage(projectId, milestone.id)
      .then((p) => { if (alive) setBody(p.body ?? '') })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : '문서를 불러오지 못했어요') })
    return () => { alive = false }
  }, [projectId, milestone.id])

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    const next = pending.current
    if (next === null) return
    pending.current = null
    setSaveState('saving')
    try {
      await saveMilestonePage(projectId, milestone.id, next)
      setSaveState(pending.current === null ? 'saved' : 'dirty')
    } catch {
      pending.current ??= next // 실패하면 다음 입력 때 다시 시도
      setSaveState('error')
    }
  }, [projectId, milestone.id])

  useEffect(() => () => { if (pending.current !== null) void flush() }, [flush])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pending.current !== null) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  function handleChange(markdown: string) {
    pending.current = markdown
    setSaveState('dirty')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void flush() }, SAVE_DELAY)
  }

  async function upload(files: File[]): Promise<UploadedFile[]> {
    setError('')
    const done: UploadedFile[] = []
    for (const file of files) {
      if (file.size > MAX_SIZE) { setError(`"${file.name}"은(는) 20MB가 넘어서 넣을 수 없어요.`); continue }
      setUploading((n) => n + 1)
      try {
        done.push(await uploadAttachment(projectId, milestone.id, file))
      } catch (e) {
        setError(e instanceof Error ? `"${file.name}"을(를) 넣지 못했어요: ${e.message}` : `"${file.name}"을(를) 넣지 못했어요.`)
      } finally {
        setUploading((n) => n - 1)
      }
    }
    return done
  }

  async function commitTitle() {
    const next = title.trim()
    if (!next) { setTitle(milestone.title); return }
    if (next !== milestone.title) await onRename(next)
  }

  const status = uploading > 0
    ? { icon: <IconLoader2 size={14} stroke={1.8} className="animate-spin" />, text: `파일 넣는 중 ${uploading}개`, color: 'var(--ink-muted)' }
    : {
        saved: { icon: <IconCloudCheck size={14} stroke={1.8} />, text: '저장됨', color: 'var(--ink-muted)' },
        dirty: { icon: <IconLoader2 size={14} stroke={1.8} />, text: '입력 중', color: 'var(--ink-muted)' },
        saving: { icon: <IconLoader2 size={14} stroke={1.8} className="animate-spin" />, text: '저장 중', color: 'var(--ink-muted)' },
        error: { icon: <IconAlertCircle size={14} stroke={1.8} />, text: '저장 실패 · 계속 쓰면 다시 시도해요', color: 'var(--barn)' },
      }[saveState]

  return (
    <article className="px-6 pb-16 pt-2 sm:px-12">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button onClick={onToggleComplete} disabled={busy} aria-pressed={milestone.completed}
          className={`inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium disabled:opacity-50 ${milestone.completed ? 'bg-[var(--sprout-soft)] text-[var(--sprout)]' : 'bg-[var(--surface-sunken)] text-[var(--ink-muted)] hover:text-[var(--ink)]'}`}>
          <span className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] ${milestone.completed ? 'bg-[var(--sprout)] text-white' : 'border border-[var(--line-strong)]'}`}>{milestone.completed && <IconCheck size={10} stroke={3} />}</span>
          {milestone.completed ? `완료${milestone.completed_at ? ` · ${milestone.completed_at.slice(5, 10).replace('-', '/')}` : ''}` : '완료하기'}
        </button>
        {!milestone.completed && (
          <button onClick={onSendToday} disabled={busy}
            className={`inline-flex h-7 items-center rounded-[8px] px-2.5 text-[12px] font-medium disabled:opacity-50 ${milestone.scheduled_today ? 'bg-[var(--wood-soft)] text-[var(--wood-deep)]' : 'bg-[var(--surface-sunken)] text-[var(--ink-muted)] hover:text-[var(--ink)]'}`}>
            {milestone.scheduled_today ? '오늘 할 일에 있음 · 빼기' : '오늘 할 일에 추가'}
          </button>
        )}
        <span className="ml-auto inline-flex items-center gap-1 text-[12px]" style={{ color: status.color }} aria-live="polite">{status.icon}{status.text}</span>
      </div>

      {/* 제목은 그대로 고칠 수 있다 (노션처럼). 엔터나 바깥 클릭으로 저장 */}
      <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => void commitTitle()}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }}
        aria-label="구간 제목"
        className="mb-6 w-full bg-transparent font-display text-[30px] leading-[40px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-faint)]"
        placeholder="제목 없음" />

      {error && <p role="alert" className="mb-4 flex items-start gap-1.5 rounded-xl bg-[var(--barn-soft)] px-3 py-2 text-[13px] text-[var(--barn)]"><IconAlertCircle size={16} stroke={1.8} className="mt-0.5 flex-none" />{error}</p>}

      {body === null
        ? !error && <p className="text-[13px] text-[var(--ink-muted)]">문서를 불러오는 중...</p>
        : <PageEditor initial={body} onChange={handleChange} upload={upload} />}
    </article>
  )
}
