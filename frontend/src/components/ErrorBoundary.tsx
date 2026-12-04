import { IconAlertCircle, IconRefresh } from '@tabler/icons-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

// 화면 일부에서 오류가 나도 앱 전체가 하얗게 지워지지 않게 받아 주는 칸막이.
// React는 렌더 중 오류를 아무도 안 받으면 화면 전체를 내린다 — 실제로 편집기 파일을 못 불러왔을 때
// 사이드바까지 사라진 빈 화면이 됐다 (2026-12-04, B-11).
// 파일을 못 불러온 경우(열어 둔 탭이 오래돼서 개발 서버·배포의 파일 이름이 바뀐 경우)는 새로고침이면 풀리므로
// 한 번은 자동으로 새로고침한다. 그래도 또 나면 무한 새로고침 대신 안내와 버튼을 보여 준다.
const RELOADED_KEY = 'cherry:chunk-reloaded'

function isChunkLoadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(message)
}

export default class ErrorBoundary extends Component<{ children: ReactNode; compact?: boolean }, { error: unknown }> {
  state = { error: null as unknown }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('화면 오류:', error, info.componentStack)
    if (!isChunkLoadError(error)) return
    try {
      if (sessionStorage.getItem(RELOADED_KEY)) return // 이미 한 번 새로고침했다 — 또 하지 않는다
      sessionStorage.setItem(RELOADED_KEY, '1')
    } catch {
      return // 저장소를 못 쓰면 반복 새로고침이 될 수 있으니 자동으로는 안 한다
    }
    window.location.reload()
  }

  componentDidMount() {
    // 정상으로 떴으면 다음에 또 문제가 생길 때 다시 한 번 자동 새로고침할 수 있게 표시를 지운다
    window.setTimeout(() => { try { sessionStorage.removeItem(RELOADED_KEY) } catch { /* 무시 */ } }, 5000)
  }

  render() {
    if (this.state.error === null) return this.props.children
    const chunk = isChunkLoadError(this.state.error)
    return (
      <div role="alert" className={`flex flex-col items-start gap-3 ${this.props.compact ? 'px-6 py-6 sm:px-12' : 'mx-auto max-w-xl px-5 py-12'}`}>
        <p className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ink)]">
          <IconAlertCircle size={18} stroke={1.8} className="text-[var(--barn)]" />
          {chunk ? '화면 파일을 불러오지 못했어요' : '화면을 그리다 문제가 생겼어요'}
        </p>
        <p className="text-[13px] text-[var(--ink-muted)]">
          {chunk ? '앱이 업데이트돼서 열어 둔 화면이 오래된 것 같아요. 새로고침하면 대부분 바로 풀려요.' : '새로고침해도 계속되면 어떤 화면에서 무엇을 눌렀는지 알려 주세요.'}
        </p>
        <button onClick={() => window.location.reload()}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[var(--wood)] px-4 text-[14px] font-semibold text-[var(--on-wood)] hover:bg-[var(--wood-deep)]">
          <IconRefresh size={16} stroke={2} />새로고침
        </button>
      </div>
    )
  }
}
