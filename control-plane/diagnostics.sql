-- Additive. Apply in the independent Control Plane Supabase project only.
begin;
create table if not exists public.gp_cp_diagnostic_runs (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  kind text not null check(kind in ('test-ai','test-better-stack')),
  created_at timestamptz not null default now()
);
alter table public.gp_cp_diagnostic_runs enable row level security;
revoke all on public.gp_cp_diagnostic_runs from public,anon,authenticated;
grant select on public.gp_cp_diagnostic_runs to service_role;
create index if not exists gp_cp_diagnostic_actor_time on public.gp_cp_diagnostic_runs(actor,created_at desc);
create or replace function public.gp_cp_diagnostic_begin(p_actor uuid,p_kind text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if p_kind is null or p_kind not in ('test-ai','test-better-stack') then raise exception 'denied';end if;
  perform 1 from public.gp_cp_admins where user_id=p_actor and enabled for update;
  if not found then raise exception 'denied';end if;
  if exists(select 1 from public.gp_cp_diagnostic_runs where actor=p_actor and created_at>now()-interval '20 seconds') then
    return jsonb_build_object('allowed',false);
  end if;
  insert into public.gp_cp_diagnostic_runs(actor,kind) values(p_actor,p_kind);
  return jsonb_build_object('allowed',true);
end $$;
revoke all on function public.gp_cp_diagnostic_begin(uuid,text) from public,anon,authenticated;
grant execute on function public.gp_cp_diagnostic_begin(uuid,text) to service_role;
commit;
