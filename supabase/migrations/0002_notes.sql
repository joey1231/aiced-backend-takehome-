-- ===========================================================================
-- Tenant-scoped `notes` feature.
--
-- A note belongs to exactly one group (tenant). Row-Level Security restricts
-- every read and write to groups the calling user belongs to (via memberships)
-- — the database is the source of truth, not the application layer.
--
-- Re-runnable: drops and recreates, mirroring 0001_init.sql's style.
-- ===========================================================================

drop table if exists notes cascade;

create table notes (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references groups(id) on delete cascade,
  -- Defaults to the caller (auth.uid()); RLS also pins it so a user can't
  -- author a note as someone else.
  author_id  uuid not null default auth.uid() references users(id) on delete cascade,
  body       text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS filters by group_id on every query, so index it.
create index notes_group_id_idx on notes (group_id);

-- Keep updated_at honest on any future UPDATE.
create or replace function notes_touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger notes_set_updated_at
  before update on notes
  for each row execute function notes_touch_updated_at();

grant select, insert on notes to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table notes enable row level security;

-- READ: only notes that belong to a group the caller is a member of.
create policy "notes are visible to group members"
  on notes for select
  to authenticated
  using (
    exists (
      select 1
      from memberships m
      where m.group_id = notes.group_id
        and m.user_id  = auth.uid()
    )
  );

-- CREATE: only into a group the caller belongs to, and only as themselves.
create policy "group members can add notes"
  on notes for insert
  to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1
      from memberships m
      where m.group_id = notes.group_id
        and m.user_id  = auth.uid()
    )
  );
