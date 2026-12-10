-- =====================================================================
-- HSE Live - database schema for Supabase (PostgreSQL)
-- Aligned to NEOM OSH MS PRO-003 (incident classes), PRO-004 / FOR-001 (statistics),
-- PRO-005 (5x5 risk rating) and PRO-033 (enforcement notices).
-- Run once: Supabase dashboard > SQL Editor > New query > paste all > Run
-- =====================================================================

-- ---------- Users and roles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  role text not null default 'officer' check (role in ('officer', 'director', 'admin')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

-- ---------- Master lists ----------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  location text,
  latitude double precision,
  longitude double precision,
  active boolean not null default true
);

create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  project_code text not null,
  name text not null,
  latitude double precision,
  longitude double precision,
  active boolean not null default true,
  unique (project_code, name)
);

create table if not exists public.contractors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  scope text,
  active boolean not null default true
);

-- ---------- Record tables (one row per entry) ----------
create table if not exists public.manpower (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  contractor text not null,
  shift text,
  manpower integer not null check (manpower >= 0),
  manhours numeric not null check (manhours >= 0),
  safety_officers integer check (safety_officers >= 0),
  remarks text,
  constraint manhours_reasonable check (manhours <= manpower * 14)
);

create table if not exists public.incidents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  time text,
  project_code text not null,
  zone text,
  contractor text not null,
  location text,
  incident_class text not null,          -- NEOM OSH MS PRO-003 classification
  sub_type text,                         -- plant/vehicle damage type or environmental type (FOR-001 Part D/E)
  person_category text,                  -- FOR-001 Part B-01 / B-02 / B-03
  potential_severity integer check (potential_severity between 1 and 5),   -- PRO-005 severity
  description text not null,
  immediate_cause text,
  root_cause text,
  lost_workdays integer default 0 check (lost_workdays between 0 and 180),  -- PRO-003: capped at 180
  corrective_action text,
  action_owner text,
  due_date date,
  status text not null default 'Open',
  close_date date,
  photo_path text,
  latitude double precision,
  longitude double precision
);

create table if not exists public.observations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  zone text,
  contractor text not null,
  location text,
  obs_type text not null,
  category text not null,
  likelihood integer check (likelihood between 1 and 5),   -- PRO-005
  severity integer check (severity between 1 and 5),       -- PRO-005
  risk_score integer check (risk_score between 1 and 25),  -- likelihood x severity
  risk text,                                               -- band label
  description text not null,
  action_required text,
  action_owner text,
  due_date date,
  status text not null default 'Open',
  close_date date,
  photo_path text,
  latitude double precision,
  longitude double precision
);

create table if not exists public.permits (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  zone text,
  contractor text not null,
  permit_no text,
  work_type text not null,
  high_risk text,
  night_work text,
  officer_present text,
  valid_until date,
  status text not null default 'Active',
  closed_date date,
  description text
);

create table if not exists public.inspections (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  zone text,
  contractor text not null,
  insp_type text not null,
  planned text,
  score numeric check (score between 0 and 100),
  findings integer check (findings >= 0),
  remarks text,
  photo_path text
);

create table if not exists public.training (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  zone text,
  contractor text not null,
  train_type text not null,              -- FOR-001 Part H
  topic text not null,
  attendees integer not null check (attendees >= 0),
  duration_hours numeric check (duration_hours >= 0),
  remarks text,
  photo_path text
);

create table if not exists public.drills (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  contractor text,
  drill_type text not null,
  topic text,
  participants integer check (participants >= 0),
  duration_minutes integer check (duration_minutes >= 0),
  outcome text
);

create table if not exists public.notices (           -- PRO-033 / FOR-001 Part I
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  created_by_name text,
  date date not null,
  project_code text not null,
  zone text,
  contractor text not null,
  notice_type text not null,
  issued_by text not null,
  reference text,
  description text not null,
  due_date date,
  status text not null default 'Open',
  close_date date,
  photo_path text
);

do $$
declare t text;
begin
  foreach t in array array['manpower', 'incidents', 'observations', 'permits', 'inspections', 'training', 'drills', 'notices'] loop
    execute format('create index if not exists %I on public.%I (date)', t || '_date_idx', t);
  end loop;
end $$;

-- ---------- Row level security ----------
-- Everyone signed in can read. Officers and admins add records.
-- Officers edit only their own records (for example to close an observation); admins edit and delete all.
-- Directors are read-only.

alter table public.profiles enable row level security;
drop policy if exists "read own or managers read all" on public.profiles;
create policy "read own or managers read all" on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() in ('admin', 'director'));
drop policy if exists "admin updates profiles" on public.profiles;
create policy "admin updates profiles" on public.profiles for update to authenticated
  using (public.my_role() = 'admin');

do $$
declare t text;
begin
  foreach t in array array['projects', 'zones', 'contractors'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format('create policy "admin write" on public.%I for all to authenticated using (public.my_role() = ''admin'') with check (public.my_role() = ''admin'')', t);
  end loop;

  foreach t in array array['manpower', 'incidents', 'observations', 'permits', 'inspections', 'training', 'drills', 'notices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists "insert" on public.%I', t);
    execute format('create policy "insert" on public.%I for insert to authenticated with check (public.my_role() in (''officer'', ''admin'') and created_by = auth.uid())', t);
    execute format('drop policy if exists "update" on public.%I', t);
    execute format('create policy "update" on public.%I for update to authenticated using (public.my_role() = ''admin'' or (public.my_role() = ''officer'' and created_by = auth.uid()))', t);
    execute format('drop policy if exists "delete" on public.%I', t);
    execute format('create policy "delete" on public.%I for delete to authenticated using (public.my_role() = ''admin'')', t);
  end loop;
end $$;

-- ---------- Live updates: dashboard refreshes the moment a record is added ----------
do $$
declare t text;
begin
  foreach t in array array['manpower', 'incidents', 'observations', 'permits', 'inspections', 'training', 'drills', 'notices'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- Photo storage (private bucket) ----------
insert into storage.buckets (id, name, public)
values ('hse-photos', 'hse-photos', false)
on conflict (id) do nothing;

drop policy if exists "hse photos read" on storage.objects;
create policy "hse photos read" on storage.objects for select to authenticated
  using (bucket_id = 'hse-photos');
drop policy if exists "hse photos upload" on storage.objects;
create policy "hse photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hse-photos' and public.my_role() in ('officer', 'admin'));

-- ---------- Starter master data (replace with your projects, zones and contractors) ----------
insert into public.projects (code, name, location, latitude, longitude) values
  ('PRJ-01', 'Project Alpha', 'Site 1', 28.1127, 35.1152),
  ('PRJ-02', 'Project Bravo', 'Site 2', 28.0425, 35.2250)
on conflict (code) do nothing;

insert into public.zones (project_code, name) values
  ('PRJ-01', 'Zone A'), ('PRJ-01', 'Zone B'), ('PRJ-01', 'Laydown area'),
  ('PRJ-02', 'Zone C'), ('PRJ-02', 'Zone D'), ('PRJ-02', 'Batch plant')
on conflict (project_code, name) do nothing;

insert into public.contractors (name, scope) values
  ('Contractor A', 'Civil and structure'),
  ('Contractor B', 'MEP'),
  ('Contractor C', 'Infrastructure')
on conflict (name) do nothing;
