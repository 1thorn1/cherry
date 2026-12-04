export type ProjectType = 'FREE' | 'PROGRESS' | 'EXAM'

export interface Project {
  id: number
  name: string
  type: ProjectType
  color: string
  total_units: number | null
  exam_date: string | null
  status: string
  shared: boolean
  starred: boolean
  work_days: number[]
  created_at: string
  completion_message: string | null // 모든 구간을 끝냈을 때 진행 카드에 띄울 한마디 (null이면 "다 마셨어요")
}

export interface Milestone {
  id: number
  seq: number
  title: string
  target_week: string | null
  completed: boolean
  completed_at: string | null
  started_at: string | null
  scheduled_today: boolean
}

export interface ProjectDetail {
  project: Project
  milestones: Milestone[]
}

export type NoteKind = 'NOTE' | 'LINK' | 'RETRO'

export interface TimelineEntry {
  kind: 'AUTO_LOG' | NoteKind
  ref_id: number
  title: string | null
  body: string | null
  url: string | null
  count: number | null
  milestone_id: number | null
  note_date: string | null
  at: string
}

export interface OtherProject {
  project_id: number
  name: string
  type: ProjectType
  color: string
  completed_milestones: number
  total_milestones: number
  key_metric: string
  starred: boolean
}

export interface ProjectOverview {
  overlap_warning: string | null
  others: OtherProject[]
}

// 구간(마일스톤) 문서에 붙인 파일. url은 로그인한 주인만 열 수 있다.
export interface Attachment {
  id: number
  name: string
  content_type: string
  size: number
  url: string
  image: boolean
  created_at: string
}

// 구간 문서 한 장 — 노션처럼 길게 쓰는 마크다운 본문 + 첨부 파일
export interface MilestonePage {
  project_id: number
  project_name: string
  milestone_id: number
  title: string
  completed: boolean
  body: string | null
  updated_at: string | null
  attachments: Attachment[]
}
