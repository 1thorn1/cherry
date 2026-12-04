import { IconChevronsRight } from '@tabler/icons-react'
import { useEffect, useRef, type ReactNode } from 'react'

// 노션의 "사이드 피크"처럼 오른쪽에서 스르륵 열리는 패널. 바깥(어두운 막)을 누르거나 Esc로 닫는다.
// 닫힐 때도 내용이 남아 있어야 미끄러져 나가는 동안 빈 판이 안 보인다 — 그래서 내용을 언제 치울지는
// 부모가 정하고, 다 닫혔다는 신호(onClosed)만 여기서 준다.
export default function SidePeek({ open, onClose, onClosed, label, children }: {
  open: boolean
  onClose: () => void
  onClosed?: () => void
  label: string
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    panel.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <div className={`fixed inset-0 z-40 ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div onClick={onClose} className={`absolute inset-0 bg-[rgba(40,28,18,0.18)] transition-opacity duration-200 motion-reduce:transition-none ${open ? 'opacity-100' : 'opacity-0'}`} />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        onTransitionEnd={(e) => { if (e.target === e.currentTarget && !open) onClosed?.() }}
        className={`absolute inset-y-0 right-0 flex w-full flex-col border-l border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-pop)] outline-none transition-transform duration-300 ease-out motion-reduce:transition-none sm:w-[min(680px,92vw)] ${open ? 'translate-x-0' : 'translate-x-full'}`}
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
        <div className="flex items-center px-3 pt-3">
          <button onClick={onClose} aria-label="닫기" title="닫기 (Esc)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)]">
            <IconChevronsRight size={18} stroke={1.8} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}
