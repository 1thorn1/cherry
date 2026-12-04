import { useEffect, useId, useLayoutEffect, useRef } from 'react'

// 프로젝트 진행을 "줄어드는 체리 주스"로 보여 주는 잔. 남은 양 = 남은 구간.
// 구간을 끝내면(done이 늘면) 한 모금: 빨대가 아래부터 차오르고 → 그동안 수면이 내려가 살짝 출렁이고 → 빨대가 위부터 비워진다.
// 완료를 취소하면(done이 줄면) 주스가 부드럽게 다시 차오른다. 처음 그릴 때는 움직이지 않는다.
// 그림은 SVG로 직접 그리고, 움직임은 매번 React를 다시 그리지 않게 Web Animations API로 준다.
const TOP = 34 // 잔 안쪽 위 (꽉 찼을 때 수면)
const BOTTOM = 136 // 잔 안쪽 바닥 (다 마셨을 때 수면)
const STRAW = 'M70 128 L80 30 L96 8' // 아래 → 위 순서. 이 순서라 채우기·비우기를 dashoffset 하나로 한다

function waveD(amp: number) {
  let d = 'M-40 0'
  for (let x = -40; x <= 200; x += 20) d += ` Q ${x + 10} ${-amp} ${x + 20} 0`
  return `${d} L200 160 L-40 160 Z`
}
// 수면 높이(SVG y). 다 마시면 물결 끝이 바닥에 실선처럼 남지 않게 바닥보다 조금 더 내려 완전히 비운다
function levelOf(done: number, total: number) {
  if (total <= 0) return TOP
  return done >= total ? BOTTOM + 4 : TOP + (BOTTOM - TOP) * (done / total)
}
const BACK_WAVE = waveD(2.2)
const FRONT_WAVE = waveD(1.6)

export default function JuiceGlass({ total, done, className = '' }: { total: number; done: number; className?: string }) {
  const level = useRef<SVGGElement>(null)
  const strawJuice = useRef<SVGPathElement>(null)
  const bubbles = useRef<SVGGElement>(null)
  const prevDone = useRef(done)
  // 목록처럼 잔이 여러 개 그려질 때 SVG 안 id(clipPath·그라데이션·무늬)가 겹치지 않게 잔마다 고유 id
  const uid = useId().replace(/:/g, '')
  const ids = { inside: `jg-in-${uid}`, fill: `jg-fill-${uid}`, straw: `jg-straw-${uid}` }
  const y = levelOf(done, total)

  // 빨대 속 주스는 평소엔 비어 있다 (점선 길이 = 빨대 길이, 그만큼 밀어 둔다)
  useLayoutEffect(() => {
    const path = strawJuice.current
    if (!path) return
    const len = path.getTotalLength()
    path.style.strokeDasharray = `${len} ${len}`
    path.style.strokeDashoffset = `${len}`
  }, [])

  useEffect(() => {
    const from = prevDone.current
    prevDone.current = done
    const g = level.current
    const path = strawJuice.current
    if (!g || !path || from === done || total === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const y0 = levelOf(from, total)
    g.getAnimations().forEach((a) => a.cancel())
    if (done > from) {
      const len = path.getTotalLength()
      path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0, offset: 0.3 }, { strokeDashoffset: 0, offset: 0.7 }, { strokeDashoffset: len }], { duration: 1150, easing: 'ease-in-out' })
      g.animate([{ transform: `translateY(${y0}px)` }, { transform: `translateY(${y0}px)`, offset: 0.17 }, { transform: `translateY(${y + 1.6}px)`, offset: 0.85 }, { transform: `translateY(${y}px)` }], { duration: 850, easing: 'cubic-bezier(.45,0,.25,1)' })
      const box = bubbles.current
      for (let i = 0; i < 3 && box; i++) {
        const b = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
        b.setAttribute('cx', String(70 + (i - 1) * 3)); b.setAttribute('cy', '126'); b.setAttribute('r', String(1.4 + i * 0.4)); b.setAttribute('fill', '#fff'); b.setAttribute('opacity', '0')
        box.appendChild(b)
        b.animate([{ transform: 'translateY(0)', opacity: 0 }, { opacity: 0.7, offset: 0.2 }, { transform: `translateY(-${14 + i * 6}px)`, opacity: 0 }], { duration: 700, delay: 250 + i * 120, easing: 'ease-out', fill: 'forwards' }).onfinish = () => b.remove()
      }
    } else {
      g.animate([{ transform: `translateY(${y0}px)` }, { transform: `translateY(${y}px)` }], { duration: 700, easing: 'cubic-bezier(.45,0,.25,1)' })
    }
  }, [done, total, y])

  const left = Math.max(0, total - done)
  return (
    <svg viewBox="0 0 120 150" className={className} role="img" aria-label={`체리 주스 잔, 남은 양 ${total ? Math.round((left / total) * 100) : 0}%`}>
      <defs>
        <clipPath id={ids.inside}><path d="M22 28 L98 28 L90 134 Q60 141 30 134 Z" /></clipPath>
        <linearGradient id={ids.fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d94450" /><stop offset="1" stopColor="#a1222f" /></linearGradient>
        <pattern id={ids.straw} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="8" height="8" fill="#fbf4ea" /><rect width="3" height="8" fill="#f0b9bd" />
        </pattern>
      </defs>
      <ellipse cx="60" cy="143" rx="40" ry="4.5" fill="var(--glass-shadow)" />
      <path d={STRAW} stroke={`url(#${ids.straw})`} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path ref={strawJuice} d={STRAW} stroke="#c2303d" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <g clipPath={`url(#${ids.inside})`}>
        <g ref={level} style={{ transform: `translateY(${y}px)` }}>
          <path d={BACK_WAVE} fill="#ea8a90" className="juice-wave juice-wave-back" />
          <path d={FRONT_WAVE} fill={`url(#${ids.fill})`} className="juice-wave" />
        </g>
        <g ref={bubbles} />
      </g>
      <path d="M20 26 L100 26 L91 136 Q60 144 29 136 Z" fill="none" stroke="var(--line-strong)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M30 132 Q60 139 90 132" stroke="var(--line-strong)" strokeWidth="1" fill="none" opacity="0.5" />
      <path d="M29 40 L35 122" stroke="#fff" strokeWidth="4" opacity="0.55" strokeLinecap="round" />
      <ellipse cx="60" cy="26" rx="40" ry="3.5" fill="none" stroke="var(--line-strong)" strokeWidth="1.2" />
      {/* 잔 가장자리 체리 */}
      <g transform="translate(28 22) rotate(-12)">
        <path d="M0 -7 q 3 -8 8 -12" stroke="#5b7a2e" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <path d="M0 -6 C 7 -9 9 1 4 6 C 2 8 -2 8 -4 6 C -9 1 -7 -9 0 -6 Z" fill="#c0303b" />
        <ellipse cx="-2.5" cy="-1.5" rx="1.3" ry="2" fill="#fff" opacity="0.6" />
      </g>
    </svg>
  )
}
