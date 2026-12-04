-- 구간(마일스톤)마다 노션처럼 길게 쓰는 문서 한 장. 기존 project_note(짧은 메모 여러 개)는 그대로 두고,
-- 문서는 구간당 한 행이라 milestone_id를 기본키로 쓴다. 본문은 마크다운 원문(편집기가 마크다운으로 저장).
CREATE TABLE milestone_page (
  milestone_id BIGINT     NOT NULL,
  user_id      BIGINT     NOT NULL,
  body         MEDIUMTEXT NULL,
  updated_at   DATETIME   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (milestone_id),
  CONSTRAINT fk_page_milestone FOREIGN KEY (milestone_id) REFERENCES milestone(id),
  CONSTRAINT fk_page_user FOREIGN KEY (user_id) REFERENCES user(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 구간 문서에 붙이는 파일. 파일 자체는 디스크(app.attachment-dir)에 무작위 이름(stored_name)으로 두고,
-- 원래 이름·종류·크기만 여기 적는다. 공개 폴더(uploads)와 분리 — 주인만 받을 수 있게 컨트롤러가 확인 후 내려준다.
CREATE TABLE attachment (
  id            BIGINT       NOT NULL AUTO_INCREMENT,
  user_id       BIGINT       NOT NULL,
  project_id    BIGINT       NOT NULL,
  milestone_id  BIGINT       NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name   VARCHAR(80)  NOT NULL,
  content_type  VARCHAR(120) NOT NULL,
  size_bytes    BIGINT       NOT NULL,
  deleted_at    DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_attachment_stored (stored_name),
  KEY idx_attachment_milestone (milestone_id, created_at),
  CONSTRAINT fk_attachment_project FOREIGN KEY (project_id) REFERENCES project(id),
  CONSTRAINT fk_attachment_milestone FOREIGN KEY (milestone_id) REFERENCES milestone(id),
  CONSTRAINT fk_attachment_user FOREIGN KEY (user_id) REFERENCES user(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
