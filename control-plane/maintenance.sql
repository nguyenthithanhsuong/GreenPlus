-- ADDITIVE: run only in the existing dedicated Control Plane Supabase project.
begin;
create table if not exists public.gp_cp_maintenance (
  id uuid primary key, actor uuid not null, store_id uuid not null,
  action text not null check(action in ('suspend','upgrade','activate')),
  state text not null check(state in ('running','succeeded','failed')),
  created_at timestamptz not null default now(), finished_at timestamptz
);
alter table public.gp_cp_maintenance enable row level security;
revoke all on public.gp_cp_maintenance from public,anon,authenticated;
grant select on public.gp_cp_maintenance to service_role;
create or replace function public.gp_cp_maintenance_begin(p_actor uuid,p_version integer,p_store uuid,p_action text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.gp_cp_state%rowtype; j uuid;
begin
 if not exists(select 1 from public.gp_cp_admins where user_id=p_actor and enabled) or p_store is null or p_action is null or p_action not in ('suspend','upgrade','activate') then raise exception 'denied'; end if;
 select * into strict s from public.gp_cp_state where singleton for update;
 if s.version<>p_version or not s.paused or exists(select 1 from public.gp_cp_leases) then return jsonb_build_object('conflict',true); end if;
 insert into public.gp_cp_leases(version) values(s.version) returning id into j;
 insert into public.gp_cp_maintenance(id,actor,store_id,action,state) values(j,p_actor,p_store,p_action,'running');
 return jsonb_build_object('id',j);
end $$;
create or replace function public.gp_cp_maintenance_finish(p_id uuid,p_success boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform 1 from public.gp_cp_state where singleton for update;
 update public.gp_cp_maintenance set state=case when p_success is true then 'succeeded' else 'failed' end,finished_at=now() where id=p_id and state='running';
 if found and p_success is true then delete from public.gp_cp_leases where id=p_id; end if;
end $$;
revoke all on function public.gp_cp_maintenance_begin(uuid,integer,uuid,text),public.gp_cp_maintenance_finish(uuid,boolean) from public,anon,authenticated;
grant execute on function public.gp_cp_maintenance_begin(uuid,integer,uuid,text),public.gp_cp_maintenance_finish(uuid,boolean) to service_role;
commit;
