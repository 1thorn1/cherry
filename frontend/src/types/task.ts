export interface Task {
  id: number
  title: string
  horizon: string
  task_date: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  completed_at: string | null
  effective_at: string | null
  routine_id: number | null
  project_id: number | null
  milestone_id: number | null
  notify_offset_min: number | null
  memo: string | null
  sort_order: number
  created_at?: string | null // 없으면(방금 만든 낙관적 항목) "지금 막 적음"으로 본다 — 보상 숙성 계산용
}

export interface TodayResponse {
  date: string
  todo: Task[]
  done: Task[]
  backlog: Task[]
}
