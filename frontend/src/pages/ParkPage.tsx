import { Suspense, lazy, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { IconBox, IconPlant2 } from '@tabler/icons-react'
import type { Park } from '../types/park'
import type { Farm } from '../types/farm'
import type { DailyCount } from '../types/calendar'
import { getPark } from '../api/park'
import { getMonth } from '../api/calendar'
import { setBalance } from '../lib/balance'
import { getFarm, startProduction } from '../api/farm'
import { Card, EmptyState, ErrorBanner, PageHeader } from '../components/ui'
import { CoinIcon } from '../components/Coin'
// PixiJS(약 100KB gzip)는 농장 탭을 열 때만 받는다.
const FarmCanvas = lazy(() => import('../components/FarmCanvas'))

// FarmCanvas의 STAGE_MIN과 같은 단계. 범례는 HTML이라 PixiJS 청크를 끌어오지 않게 따로 둔다.
// 단계마다 흙 색(tile_tilled_N)과 작물 크기가 함께 바뀐다.
const LEGEND = [
  { image: null, label: '0개' },
  { image: 'bushberries_1', label: '1개' },
  { image: 'bushberries_2', label: '2~3개' },
  { image: 'bushberries_3', label: '4~5개' },
  { image: 'bushberries_4', label: '6개 이상' },
]
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

const itemLabels: Record<string, string> = {
  cherry: '체리',
  sugar: '설탕',
  milk: '우유',
  dough: '반죽',
  cherry_jam: '체리잼',
  cherry_latte: '체리 라떼',
  cherry_pie: '체리 파이',
}

function itemLabel(code: string) {
  return itemLabels[code] ?? code
}

function minutesLeft(doneAt: string) {
  return Math.max(0, Math.ceil((new Date(doneAt).getTime() - Date.now()) / 60000))
}

const seasonLabels: Record<string, string> = {
  SPRING: '봄',
  SUMMER: '여름',
  FALL: '가을',
  WINTER: '겨울',
}

function DayDetail({ day, today }: { day: DailyCount; today: string }) {
  const date = new Date(`${day.date}T00:00:00`)
  const future = day.date > today
  return (
    <section aria-live="polite" className="border-t border-[var(--line)] px-4 py-4 sm:px-5">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="font-display text-[20px] leading-7 text-[var(--ink)]">
          {date.getMonth() + 1}월 {date.getDate()}일 <span className="text-[var(--ink-muted)]">({WEEKDAYS[date.getDay()]})</span>
        </h3>
        {!future && <span className="rounded-[8px] bg-[var(--sprout-soft)] px-2 py-0.5 text-[12px] font-medium text-[var(--sprout)]">{day.count}개 완료</span>}
      </div>
      {future ? (
        <p className="text-[13px] text-[var(--ink-muted)]">아직 오지 않은 날이에요.</p>
      ) : day.titles.length === 0 ? (
        <p className="text-[13px] text-[var(--ink-muted)]">이날은 쉬어 갔어요. 밭은 그대로 기다리고 있어요.</p>
      ) : (
        <ul className="space-y-1.5">
          {day.titles.map((title, i) => (
            <li key={i} className="flex items-start gap-2 text-[15px] leading-[22px] text-[var(--ink)]">
              <IconPlant2 size={16} stroke={1.8} className="mt-[3px] shrink-0 text-[var(--sprout)]" aria-hidden />
              <span className="break-keep">{title}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function ParkPage() {
  const [park, setPark] = useState<Park | null>(null)
  const [farm, setFarm] = useState<Farm | null>(null)
  const [error, setError] = useState('')
  const [makingRecipe, setMakingRecipe] = useState<string | null>(null)
  const [days, setDays] = useState<DailyCount[]>([])
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const today = format(new Date(), 'yyyy-MM-dd')
  const selectedDay = days.find((day) => day.date === selectedDate)

  async function loadPark() {
    try {
      const next = await getPark()
      setPark(next)
      setBalance(next.point_balance)
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다')
    }
  }

  async function loadFarm() {
    try {
      setFarm(await getFarm())
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다')
    }
  }

  // 들판 한 칸 = 이번 달 하루. 캘린더 월간 요약의 "그날 완료한 개수"를 그대로 쓴다.
  async function loadMonth() {
    try {
      setDays((await getMonth(format(new Date(), 'yyyy-MM'))).daily_counts)
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다')
    }
  }

  useEffect(() => { loadPark(); loadFarm(); loadMonth() }, [])

  async function handleStartProduction(recipeCode: string) {
    if (makingRecipe) return
    setMakingRecipe(recipeCode)
    try {
      await startProduction(recipeCode)
      await loadFarm()
    } catch (e) {
      setError(e instanceof Error ? e.message : '만들지 못했습니다')
    } finally {
      setMakingRecipe(null)
    }
  }

  if (!park || !farm) {
    return (
      <div className="mx-auto max-w-5xl px-5 py-6 lg:px-8 lg:py-10">
        {error ? <ErrorBanner message={error} /> : <p className="text-xs text-[var(--ink-muted)]">농장을 불러오는 중...</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-6 lg:px-8 lg:py-10">
      <PageHeader crumb="농장 가꾸기" title="나의 농장" subtitle={`하루하루가 자라는 곳 · 지금은 ${seasonLabels[farm.season]}`} />

      <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4">
        {[
          { value: park.population, label: '농장 규모', color: 'var(--wood-deep)', bg: 'var(--wood-soft)' },
          { value: park.today_points_earned, label: '오늘 수확량', color: 'var(--sprout)', bg: 'var(--sprout-soft)' },
          { value: park.point_balance, label: '체리', color: 'var(--coin-ink)', bg: 'var(--coin-soft)' },
        ].map((stat, i) => (
          <div
            key={stat.label}
            className="animate-pop-in rounded-2xl p-4 text-center sm:p-5"
            style={{
              background: stat.bg,
              animationDelay: `${i * 60}ms`,
            }}
          >
            <p className="font-display text-[24px] leading-8 sm:text-[28px]" style={{ color: stat.color }}>{stat.label === '체리' && <CoinIcon size={18} />}{stat.value}</p>
            <p className="mt-1 text-[12px] text-[var(--ink-muted)]">{stat.label}</p>
          </div>
        ))}
      </div>

      <Card className="mb-8 overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-4 sm:px-5">
          <div>
            <h2 className="font-display text-[20px] leading-7 text-[var(--ink)]">{Number(today.slice(5, 7))}월 들판</h2>
            <p className="mt-0.5 break-keep text-[12px] text-[var(--ink-muted)]">한 칸이 하루예요. 할 일을 끝낸 만큼 그날 작물이 자라요.</p>
          </div>
          <p className="shrink-0 text-right text-[12px] text-[var(--ink-muted)]">
            <span className="font-display text-[20px] leading-7 text-[var(--sprout)]">{days.filter((day) => day.count > 0).length}</span>
            <span> / {days.length}일</span>
          </p>
        </div>
        {/* 하늘이 카드 가장자리까지 차도록 캔버스는 여백 없이 꽉 채운다 */}
        <Suspense fallback={<div className="aspect-[16/10] w-full" />}>
          <FarmCanvas days={days} today={today} season={farm.season} selected={selectedDate} onSelect={setSelectedDate} />
        </Suspense>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-3 text-[12px] text-[var(--ink-muted)] sm:px-5">
          <p>칸을 누르면 그날 한 일을 볼 수 있어요.</p>
          <div className="flex items-center gap-1" aria-label="범례: 적음에서 많음까지">
            <span>적음</span>
            {/* 밭 타일 위에 그 단계 작물을 겹쳐 그린다 (배경 이미지 두 장) */}
            {LEGEND.map((step, stage) => <span key={step.label} role="img" aria-label={step.label} title={step.label} className="inline-block h-9 w-9 bg-no-repeat"
              style={{
                backgroundImage: [step.image && `url(/farm/q/${step.image}.png)`, `url(/farm/q/tile_tilled_${stage}.png)`].filter(Boolean).join(', '),
                backgroundSize: '44px 66px', backgroundPosition: 'center bottom -4px',
              }} />)}
            <span>많음</span>
          </div>
        </div>
        {/* 누른 칸의 그날 한 일 — 달력 월간 요약(daily_counts)에 이미 완료 제목이 들어 있다 */}
        {selectedDay && <DayDetail day={selectedDay} today={today} />}
      </Card>

      {error && <ErrorBanner message={error} />}

      <div className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card className="p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-[16px] font-semibold text-[var(--ink)]"><IconBox size={18} stroke={1.8} /> 창고</h2>
      {Object.keys(farm.inventory).length === 0 ? (
        <EmptyState icon={<IconBox size={24} stroke={1.5} />} title="아직 모은 재료가 없어요" hint="마일스톤을 완료해서 재료를 모아보세요." />
      ) : (
        <div className="flex flex-wrap gap-2">
          {Object.entries(farm.inventory).map(([code, amount]) => (
            <span
              key={code}
              className="rounded-full px-3 py-1 text-[11px] font-medium"
              style={{ background: 'var(--cherry-bg)', color: 'var(--cherry)' }}
            >
              {itemLabel(code)} {amount}
            </span>
          ))}
        </div>
      )}

      </Card>
      <Card className="p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-[16px] font-semibold text-[var(--ink)]"><IconPlant2 size={18} stroke={1.8} /> 주민</h2>
      {farm.villager_requests.length === 0 ? (
        <EmptyState icon={<IconPlant2 size={24} stroke={1.5} />} title="요즘 오는 주민이 없어요" hint="가공품을 만들면 새로운 주민을 만날 수 있어요." />
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] text-neutral-400">지금 체리 {park.point_balance}개</p>
          {farm.villager_requests.map((req, i) => (
            <div
              key={req.id}
              className="animate-pop-in rounded-2xl bg-white p-3 text-xs text-neutral-600 border border-[var(--line)] shadow-[var(--shadow-card)]"
              style={{ animationDelay: `${i * 30}ms` }}
            >
              <span className="font-medium">{req.villager_name}</span> · {req.recipe_name} 만들어주면 좋아할 것 같아요
            </div>
          ))}
        </div>
      )}
      </Card>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <Card className="p-4 sm:p-5"><div className="flex items-center justify-between"><div><h2 className="text-[16px] font-semibold text-[var(--ink)]">최근 적립</h2><p className="mt-1 text-[13px] text-[var(--ink-muted)]">오늘 완료한 일에서 모은 체리예요.</p></div><span className="inline-flex items-center gap-1 rounded-lg bg-[var(--coin-soft)] px-2.5 py-1.5 text-[13px] font-semibold text-[var(--coin-ink)]"><CoinIcon size={14} />+{park.today_points_earned}</span></div></Card>
        <Card className="p-4 sm:p-5"><h2 className="text-[16px] font-semibold text-[var(--ink)]">농장 상점</h2><p className="mt-1 text-[13px] text-[var(--ink-muted)]">농작물을 키우는 데 필요한 물건이에요.</p><div className="mt-3 flex items-center justify-between rounded-xl bg-[var(--sprout-soft)] px-3 py-2"><span className="text-[13px] font-medium text-[var(--ink)]">🌱 씨앗 꾸러미</span><span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--coin-ink)]"><CoinIcon size={13} />30</span></div></Card>
      </div>

      <Link to="/shop" className="mb-8 flex items-center justify-between rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] transition-colors hover:bg-[var(--surface-sunken)] sm:p-5"><span><span className="block text-[16px] font-semibold text-[var(--ink)]">테마 상점</span><span className="mt-1 block text-[13px] text-[var(--ink-muted)]">앱의 테마와 아이콘, 효과를 꾸며보세요.</span></span><span className="rounded-xl bg-[var(--wood)] px-3 py-2 text-[13px] font-semibold text-[var(--on-wood)]">쇼핑하러가기</span></Link>

      <h2 className="mb-3 text-[16px] font-semibold text-[var(--ink)]">가공</h2>
      <div className="mb-10 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {farm.recipes.map((recipe, i) => {
          const missing = recipe.ingredients.filter(
            (ing) => (farm.inventory[ing.item_code] ?? 0) < ing.amount,
          )
          const inProgress = farm.pending_productions.find((p) => p.recipe_code === recipe.code)
          return (
            <div
              key={recipe.code}
              className="animate-pop-in rounded-2xl bg-white p-3 border border-[var(--line)] shadow-[var(--shadow-card)]"
              style={{ animationDelay: `${i * 30}ms` }}
            >
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-medium">{recipe.name}</p>
                <span className="text-[11px] text-neutral-400">체리 {recipe.sell_price}</span>
              </div>
              <p className="mb-2 text-[11px] text-neutral-400">
                {recipe.ingredients.map((ing) => `${itemLabel(ing.item_code)} ${ing.amount}`).join(' + ')}
              </p>
              {inProgress ? (
                <span className="inline-block rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-500">
                  가공 중 · {minutesLeft(inProgress.done_at)}분 후 완성
                </span>
              ) : (
                <button
                  onClick={() => handleStartProduction(recipe.code)}
                  disabled={missing.length > 0 || makingRecipe === recipe.code}
                  className="rounded-full px-3 py-1 text-[11px] font-medium text-white transition-transform active:scale-95 disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-400"
                  style={{ background: missing.length > 0 ? undefined : 'var(--cherry)' }}
                >
                  만들기
                </button>
              )}
            </div>
          )
        })}
      </div>

      {farm.discoveries.length > 0 && (
        <div className="mb-10">
          <h2 className="mb-3 text-sm font-medium tracking-tight">도감</h2>
          <div className="flex flex-wrap gap-2">
            {farm.discoveries.map((d) => (
              <span key={d.recipe_code} className="rounded-full bg-neutral-100 px-3 py-1 text-[11px] text-neutral-500">
                {itemLabel(d.recipe_code)} · {d.total_count}개 만듦
              </span>
            ))}
          </div>
        </div>
      )}

    </div>
  )
}
