import { useState, type MouseEvent } from 'react'
import { IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp } from '@tabler/icons-react'
import type { Milestone } from '../types/project'
import Collapse from './Collapse'

const ROW_SIZE = 5

// 시험형(EXAM) 마일스톤은 이제 날짜 하나하나("1주차 월요일 (9/29)")라, 개수가
// 많으면(시험이 멀수록 수십 개) 한 번에 다 보여주면 눈에 안 들어온다 — 제목 맨
// 앞의 "N주차"로 주 단위 아코디언 섹션을 만들고, 그 안은 회차형(진도형)과 똑같은
// 옆으로 넘기는 칩 캐러셀로 보여준다(회차형과 형식을 맞춰 달라는 요청, 2026-09-29).
function parseWeekGroup(title: string): number | null {
  const match = title.match(/^(\d+)주차/)
  return match ? Number(match[1]) : null
}

// 칩(날짜·회차·항목)을 누르면 그 구간 문서가 오른쪽 사이드 피크로 열린다 (노션처럼). 예전엔 칩 아래에
// 메모 패널을 펼쳤는데, 구간마다 길게 쓰는 문서로 바뀌면서 패널은 없앴다 (2026-12-04).
// 완료/취소는 여전히 칩 왼쪽 위 작은 체크로만 — 문서를 열려다 완료가 바뀌면 안 된다.
export default function MilestoneChipGrid({
  milestones,
  selectedId,
  onSelect,
  onComplete,
  onUncomplete,
  onSendToday,
  completingId,
  sendingId,
  groupByWeek,
  groupByStatus,
  onChangeProgress,
  progressingId,
}: {
  milestones: Milestone[]
  selectedId: number | null
  onSelect: (m: Milestone) => void
  onComplete: (m: Milestone) => void
  onUncomplete: (m: Milestone) => void
  onSendToday: (m: Milestone) => void
  completingId: number | null
  sendingId: number | null
  // 시험형처럼 날짜 단위로 쪼개져 개수가 많은 마일스톤을 주 단위 아코디언으로 묶어 보여준다.
  groupByWeek?: boolean
  groupByStatus?: boolean
  onChangeProgress?: (m: Milestone, inProgress: boolean) => void
  progressingId?: number | null
}) {
  const [page, setPage] = useState(0)
  const [pageByWeek, setPageByWeek] = useState<Record<number, number>>({})
  const [openWeeks, setOpenWeeks] = useState<Set<number>>(() => new Set([1]))

  if (milestones.length === 0 && !groupByStatus) {
    return <p className="py-4 text-center text-xs text-[var(--ink-muted)]">마일스톤이 없어요</p>
  }

  function toggleWeek(week: number) {
    setOpenWeeks((prev) => {
      const next = new Set(prev)
      if (next.has(week)) next.delete(week)
      else next.add(week)
      return next
    })
  }

  function handleToggleComplete(e: MouseEvent, m: Milestone) {
    e.stopPropagation()
    if (completingId) return
    if (m.completed) onUncomplete(m)
    else onComplete(m)
  }

  // 옆으로 넘기는 칩 캐러셀 — 평평한 칩 그리드(진도형·자유형)와 주 단위 아코디언
  // 안(시험형)에서 똑같이 쓴다. stripWeekPrefix는 아코디언 섹션 헤더에 이미 "N주차"가
  // 있으니 칩 안 제목에서는 중복되는 접두어를 뺀다.
  function renderCarousel(
    items: Milestone[],
    page: number,
    setPage: (updater: (prev: number) => number) => void,
    stripWeekPrefix: boolean,
  ) {
    const pageCount = Math.ceil(items.length / ROW_SIZE)
    const hasPages = pageCount > 1
    const currentPage = Math.min(page, pageCount - 1)

    return (
      <>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={!hasPages || currentPage === 0}
            aria-label="이전"
            className="flex h-7 w-5 shrink-0 items-center justify-center text-[var(--ink-faint)] disabled:opacity-0"
          >
            <IconChevronLeft size={16} stroke={2} />
          </button>

          <div className="flex-1 overflow-hidden">
            <div
              className="flex transition-transform duration-300 ease-out"
              style={{ transform: `translateX(-${currentPage * 100}%)` }}
            >
              {Array.from({ length: pageCount }).map((_, pageIndex) => (
                <div key={pageIndex} className="grid w-full shrink-0 grid-cols-5 gap-2">
                  {items.slice(pageIndex * ROW_SIZE, pageIndex * ROW_SIZE + ROW_SIZE).map((m) => (
                    <div
                      key={m.id}
                      onClick={() => onSelect(m)}
                      role="button"
                      tabIndex={0}
                      aria-label={`${m.title} 문서 열기`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelect(m)
                        }
                      }}
                      className="relative flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-1.5 pb-3 pt-7 text-center transition-colors hover:border-[var(--line-strong)]"
                      style={{
                        // 완료 여부는 채우기 색으로만 표시한다(테두리색으로 구분하지 않는다) — 완료
                        // 안 됐다고 흰 배경에 옅은 테두리만 두면 눈에 잘 안 띄어서, 명확한 회색
                        // 채우기를 기본값으로 준다. 선택(문서 열림) 표시만 링(box-shadow)으로 얹는다.
                        // inset을 써서 칩 박스 안쪽으로만 그린다 — 바깥쪽 링은 페이지 캐러셀의
                        // overflow-hidden에 가장자리 칩(첫/끝 칸)의 테두리가 잘려 보이는 문제가 있었다.
                        background: m.completed ? 'var(--sprout-soft)' : 'var(--surface-sunken)',
                        boxShadow: selectedId === m.id ? 'inset 0 0 0 2px var(--sprout)' : 'none',
                      }}
                    >
                      <button
                        onClick={(e) => handleToggleComplete(e, m)}
                        disabled={completingId === m.id}
                        aria-label={`${m.title} ${m.completed ? '완료 취소' : '완료 처리'}`}
                        className={`absolute left-2 top-2 flex h-5 w-5 items-center justify-center text-white disabled:opacity-50 ${
                          m.completed ? 'rounded-sm' : 'rounded-sm border-[1.5px] border-[var(--line-strong)] bg-[var(--surface)]'
                        }`}
                        style={m.completed ? { background: 'var(--sprout)' } : undefined}
                      >
                        {m.completed && <IconCheck size={12} stroke={3} />}
                      </button>
                      <span className="text-[13px] font-semibold tabular-nums" style={{ color: m.completed ? 'var(--sprout)' : 'var(--ink-faint)' }}>
                        {m.seq}
                      </span>
                      <span className="line-clamp-2 w-full text-[11px] leading-snug text-[var(--ink-muted)]">
                        {stripWeekPrefix ? m.title.replace(/^\d+주차\s*/, '') : m.title}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            disabled={!hasPages || currentPage === pageCount - 1}
            aria-label="다음"
            className="flex h-7 w-5 shrink-0 items-center justify-center text-[var(--ink-faint)] disabled:opacity-0"
          >
            <IconChevronRight size={16} stroke={2} />
          </button>
        </div>

        {hasPages && (
          <div className="mt-1.5 flex justify-center gap-1">
            {Array.from({ length: pageCount }).map((_, i) => (
              <button
                key={i}
                onClick={() => setPage(() => i)}
                aria-label={`${i + 1}페이지`}
                className="h-1.5 w-1.5 rounded-full transition-colors"
                style={{ background: i === currentPage ? 'var(--sprout)' : 'var(--line)' }}
              />
            ))}
          </div>
        )}
      </>
    )
  }

  const weekGroups: { week: number; items: Milestone[] }[] = []
  if (groupByWeek) {
    const byWeek = new Map<number, Milestone[]>()
    for (const m of milestones) {
      const week = parseWeekGroup(m.title) ?? 0
      byWeek.set(week, [...(byWeek.get(week) ?? []), m])
    }
    for (const [week, items] of byWeek) weekGroups.push({ week, items })
  }

  if (groupByStatus) {
    const sections = [
      { key: 'ready', title: '시작 전', color: 'var(--ink-muted)', soft: 'var(--surface-sunken)', empty: '새로 추가한 항목이 여기에 표시돼요.', items: milestones.filter((m) => !m.completed && !m.started_at) },
      { key: 'active', title: '진행 중', color: 'var(--wood)', soft: 'var(--wood-soft)', empty: '시작한 항목이 여기에 표시돼요.', items: milestones.filter((m) => !m.completed && m.started_at) },
      { key: 'done', title: '완료', color: 'var(--sprout)', soft: 'var(--sprout-soft)', empty: '완료한 항목이 여기에 표시돼요.', items: milestones.filter((m) => m.completed) },
    ]
    return (
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        {sections.map((section) => (
          <section key={section.key} aria-label={section.title} className="min-w-0 rounded-2xl border border-[var(--line)] bg-[var(--surface-sunken)] p-3 lg:min-h-64">
            <div className="mb-3 flex items-center gap-2 px-1 py-1">
              <span className="h-2 w-2 rounded-full" style={{ background: section.color }} />
              <h3 className="text-[14px] font-semibold text-[var(--ink)]">{section.title}</h3>
              <span className="rounded-full px-2 py-0.5 text-[12px] tabular-nums" style={{ color: section.color, background: section.soft }}>{section.items.length}</span>
            </div>
            {section.items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--line-strong)] px-4 py-5 text-[12px] leading-relaxed text-[var(--ink-muted)]">{section.empty}</p>
            ) : (
              <div className="space-y-2">
                {section.items.map((m) => (
                  <div key={m.id} className="rounded-xl border bg-[var(--surface)] p-3" style={{ borderColor: selectedId === m.id ? 'var(--sprout)' : 'var(--line)' }}>
                    <div className="flex items-start gap-3">
                      <button
                        onClick={(e) => handleToggleComplete(e, m)}
                        disabled={completingId !== null || progressingId != null}
                        aria-label={`${m.title} ${m.completed ? '완료 취소' : '완료 처리'}`}
                        aria-pressed={m.completed}
                        className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-md border border-[var(--line-strong)] disabled:opacity-50"
                        style={m.completed ? { background: 'var(--sprout)', borderColor: 'var(--sprout)', color: 'white' } : undefined}
                      >{m.completed && <IconCheck size={13} stroke={2.5} />}</button>
                      <div className="min-w-0 flex-1">
                        <button onClick={() => onSelect(m)} aria-label={`${m.title} 문서 열기`} className="flex w-full items-start gap-2 text-left">
                          <span className={`break-words text-[14px] font-medium hover:underline ${m.completed ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink)]'}`}>{m.title}</span>
                        </button>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {m.scheduled_today && !m.completed && <span className="rounded-md bg-[var(--wood-soft)] px-2 py-0.5 text-[11px] text-[var(--wood)]">오늘 할 일</span>}
                          {!m.completed && <button
                            onClick={() => onChangeProgress?.(m, !m.started_at)}
                            disabled={progressingId != null || completingId !== null}
                            className="rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1 text-[12px] font-medium text-[var(--wood)] disabled:opacity-50"
                          >{progressingId === m.id ? '변경 중...' : m.started_at ? '시작 전으로' : '시작'}</button>}
                          {!m.completed && <button onClick={() => onSendToday(m)} disabled={sendingId !== null} className="text-[12px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50">{m.scheduled_today ? '오늘 일정에서 빼기' : '오늘 일정에 추가'}</button>}
                          {m.completed_at && <span className="text-[11px] text-[var(--ink-muted)]">{m.completed_at.slice(0, 10)} 완료</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    )
  }

  return (
    <div>
      {!groupByWeek && (
        <>
          {renderCarousel(milestones, page, (updater) => setPage(updater), false)}
        </>
      )}

      {groupByWeek && (
        <div className="space-y-1.5">
          {weekGroups.map(({ week, items }) => {
            const doneCount = items.filter((m) => m.completed).length
            const isOpen = openWeeks.has(week)
            return (
              <div key={week} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
                <button
                  onClick={() => toggleWeek(week)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left"
                >
                  <span className="text-[14px] font-semibold text-[var(--ink)]">{week > 0 ? `${week}주차` : '기타'}</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">{doneCount}/{items.length} 완료</span>
                  <span className="ml-auto text-[var(--ink-faint)]">
                    {isOpen ? <IconChevronUp size={14} stroke={1.75} /> : <IconChevronDown size={14} stroke={1.75} />}
                  </span>
                </button>

                <Collapse open={isOpen}>
                  <div className="border-t border-[var(--line)] p-3">
                    {renderCarousel(
                      items,
                      pageByWeek[week] ?? 0,
                      (updater) => setPageByWeek((prev) => ({ ...prev, [week]: updater(prev[week] ?? 0) })),
                      true,
                    )}
                  </div>
                </Collapse>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
