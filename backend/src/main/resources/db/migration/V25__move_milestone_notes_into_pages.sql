-- 구간(마일스톤) 칩 아래의 짧은 메모 패널을 없애고 구간 문서(milestone_page)로 바꿨다 (2026-12-04).
-- 그동안 구간에 남긴 메모가 화면에서 사라지지 않게, 날짜를 붙여 그 구간 문서 본문으로 옮겨 둔다.
-- 원본 project_note는 지우지 않는다 — 프로젝트 "기록" 탭에는 그대로 남는다.
-- 이미 문서가 있는 구간은 건드리지 않는다 (사용자가 새로 쓴 내용을 덮어쓰지 않게).

-- GROUP_CONCAT 기본 한도(1024자)에서 잘리지 않게 이 연결에서만 늘린다
SET SESSION group_concat_max_len = 16777216;

INSERT INTO milestone_page (milestone_id, user_id, body, updated_at)
SELECT n.milestone_id,
       MIN(n.user_id),
       GROUP_CONCAT(
         CONCAT('**', DATE_FORMAT(COALESCE(n.note_date, n.created_at), '%Y-%m-%d'), ' 메모**\n\n',
                COALESCE(n.body, ''),
                IF(n.url IS NULL OR n.url = '', '', CONCAT(IF(n.body IS NULL OR n.body = '', '', '\n\n'), n.url)))
         ORDER BY COALESCE(n.note_date, n.created_at), n.id
         SEPARATOR '\n\n'),
       NOW()
FROM project_note n
LEFT JOIN milestone_page p ON p.milestone_id = n.milestone_id
WHERE n.milestone_id IS NOT NULL
  AND n.deleted_at IS NULL
  AND n.kind IN ('NOTE', 'LINK', 'RETRO')
  AND p.milestone_id IS NULL
GROUP BY n.milestone_id;
