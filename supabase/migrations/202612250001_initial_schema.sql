create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url text,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  language text not null check (language in ('c','cpp','java','python','javascript')),
  visibility text not null default 'private' check (visibility in ('private','public')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.source_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  path text not null check (char_length(path) between 1 and 240 and path !~ '(^/|(^|/)\.\.(/|$))'),
  content text not null check (octet_length(content) <= 1048576),
  updated_at timestamptz not null default now(),
  unique(project_id, path)
);

create table public.saved_test_cases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  stdin text not null default '' check (octet_length(stdin) <= 32768),
  expected_output text not null default '' check (octet_length(expected_output) <= 32768),
  created_at timestamptz not null default now()
);

create table public.execution_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  language text not null check (language in ('c','cpp','java','python','javascript')),
  status text not null check (status in ('success','compile_error','runtime_error','timeout','output_limit','worker_error')),
  duration_ms integer not null default 0 check (duration_ms between 0 and 1000000),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.source_files enable row level security;
alter table public.saved_test_cases enable row level security;
alter table public.execution_history enable row level security;

create policy "profile owner access" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy "project owner access" on public.projects for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "public projects readable" on public.projects for select using (visibility = 'public');
create policy "files owner access" on public.source_files for all using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())) with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "public project files readable" on public.source_files for select using (exists (select 1 from public.projects p where p.id = project_id and p.visibility = 'public'));
create policy "test cases owner access" on public.saved_test_cases for all using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid())) with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "execution owner access" on public.execution_history for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create or replace function public.bootstrap_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name) values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 80)) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.bootstrap_profile();
