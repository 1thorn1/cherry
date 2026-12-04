import { request } from './client'
import type { Attachment, Milestone, MilestonePage, NoteKind, Project, ProjectDetail, ProjectOverview, TimelineEntry } from '../types/project'

export function getProjects() {
  return request<Project[]>('/api/projects')
}

export function getProjectOverview() {
  return request<ProjectOverview>('/api/projects/overview')
}

export function getProject(id: number) {
  return request<ProjectDetail>(`/api/projects/${id}`)
}

export interface CreateProjectInput {
  name: string
  type?: 'PROGRESS' | 'EXAM'
  total_units?: number
  exam_date?: string
  milestone_titles?: string[]
  completion_message?: string
}

export function createProject(input: CreateProjectInput) {
  return request<Project>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

// 프로젝트 수정: 이름 + 다 끝냈을 때 한마디 (빈 문자열이면 기본 문구 "다 마셨어요")
export function updateProject(id: number, input: { name: string; completion_message: string }) {
  return request<Project>(`/api/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function updateProjectShared(id: number, shared: boolean) {
  return request<Project>(`/api/projects/${id}/shared`, {
    method: 'PATCH',
    body: JSON.stringify({ shared }),
  })
}

export function updateProjectStarred(id: number, starred: boolean) {
  return request<Project>(`/api/projects/${id}/starred`, {
    method: 'PATCH',
    body: JSON.stringify({ starred }),
  })
}

export function updateProjectWorkDays(id: number, workDays: number[]) {
  return request<Project>(`/api/projects/${id}/work-days`, {
    method: 'PATCH',
    body: JSON.stringify({ work_days: workDays }),
  })
}

export function deleteProject(id: number) {
  return request<void>(`/api/projects/${id}`, { method: 'DELETE' })
}

export function addMilestone(projectId: number, title: string) {
  return request<Milestone>(`/api/projects/${projectId}/milestones`, {
    method: 'POST',
    body: JSON.stringify({ title }),
  })
}

export function renameMilestone(projectId: number, milestoneId: number, title: string) {
  return request<Milestone>(`/api/projects/${projectId}/milestones/${milestoneId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })
}

export function completeMilestoneNow(milestoneId: number) {
  return request<void>(`/api/milestones/${milestoneId}/complete`, {
    method: 'PATCH',
  })
}

export function updateMilestoneProgress(projectId: number, milestoneId: number, inProgress: boolean) {
  return request<Milestone>(`/api/projects/${projectId}/milestones/${milestoneId}/progress`, {
    method: 'PATCH',
    body: JSON.stringify({ in_progress: inProgress }),
  })
}

export function uncompleteMilestoneNow(milestoneId: number) {
  return request<void>(`/api/milestones/${milestoneId}/uncomplete`, {
    method: 'PATCH',
  })
}

export function scheduleMilestoneToday(milestoneId: number) {
  return request<void>(`/api/milestones/${milestoneId}/schedule-today`, {
    method: 'PATCH',
  })
}

export function unscheduleMilestoneToday(milestoneId: number) {
  return request<void>(`/api/milestones/${milestoneId}/unschedule-today`, {
    method: 'PATCH',
  })
}

export function getTimeline(projectId: number) {
  return request<TimelineEntry[]>(`/api/projects/${projectId}/timeline`)
}

export function addNote(
  projectId: number,
  kind: NoteKind,
  body: string | null,
  url: string | null,
  milestoneId?: number | null,
  noteDate?: string | null,
) {
  return request<void>(`/api/projects/${projectId}/notes`, {
    method: 'POST',
    body: JSON.stringify({ kind, body, url, milestone_id: milestoneId ?? null, note_date: noteDate ?? null }),
  })
}

export function updateNote(projectId: number, noteId: number, body: string | null, url: string | null) {
  return request<void>(`/api/projects/${projectId}/notes/${noteId}`, {
    method: 'PATCH',
    body: JSON.stringify({ body, url }),
  })
}

export function deleteNote(projectId: number, noteId: number) {
  return request<void>(`/api/projects/${projectId}/notes/${noteId}`, { method: 'DELETE' })
}

// ── 구간 문서 · 첨부 파일 ──
export function getMilestonePage(projectId: number, milestoneId: number) {
  return request<MilestonePage>(`/api/projects/${projectId}/milestones/${milestoneId}/page`)
}

// 자동 저장 — 문서 전체(마크다운)를 덮어쓴다
export function saveMilestonePage(projectId: number, milestoneId: number, body: string) {
  return request<MilestonePage>(`/api/projects/${projectId}/milestones/${milestoneId}/page`, {
    method: 'PUT',
    body: JSON.stringify({ body }),
  })
}

// 파일은 FormData로 보낸다. headers를 비워야 브라우저가 multipart 경계(boundary)를 붙인 Content-Type을 직접 넣는다
export function uploadAttachment(projectId: number, milestoneId: number, file: File) {
  const formData = new FormData()
  formData.append('file', file)
  return request<Attachment>(`/api/projects/${projectId}/milestones/${milestoneId}/attachments`, {
    method: 'POST',
    body: formData,
    headers: {},
    signal: AbortSignal.timeout(120_000), // 20MB는 기본 15초 제한으로 부족할 수 있다
  })
}

export function deleteAttachment(attachmentId: number) {
  return request<void>(`/api/attachments/${attachmentId}`, { method: 'DELETE' })
}
