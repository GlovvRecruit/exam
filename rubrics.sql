-- AI 가 만들고 어드민이 「적용」한 채점 기준. 행이 있으면 rubrics.js 기본값 대신 쓴다.
-- 적용: Supabase Dashboard → SQL Editor → 전체 붙여넣기 → Run (1회, 재실행 안전)
-- 응시 페이지가 브라우저에서 채점하므로 응시자(anon)도 읽을 수 있다 → 계정·비밀번호 등 내부 정보 금지.
create table if not exists exam_rubrics (
  exam_type     text not null,
  area          text not null,
  sections      jsonb not null,
  prev_sections jsonb,
  updated_at    timestamptz not null default now(),
  primary key (exam_type, area)
);
alter table exam_rubrics enable row level security;

drop policy if exists "anyone read rubrics" on exam_rubrics;
create policy "anyone read rubrics" on exam_rubrics for select to anon, authenticated using (true);
drop policy if exists "authenticated manage rubrics" on exam_rubrics;
create policy "authenticated manage rubrics" on exam_rubrics for all to authenticated using (true) with check (true);

revoke all on exam_rubrics from anon;
grant select on exam_rubrics to anon;
grant select, insert, update, delete on exam_rubrics to authenticated;
