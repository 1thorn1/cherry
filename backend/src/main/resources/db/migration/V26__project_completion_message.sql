-- 프로젝트의 모든 구간을 끝냈을 때 진행 카드(체리 주스 잔)에 띄울 한마디. 만들 때 사용자가 정한다.
-- 비워 두면(NULL) 화면이 기본 문구("다 마셨어요")를 쓴다.
ALTER TABLE project ADD COLUMN completion_message VARCHAR(60) NULL;
