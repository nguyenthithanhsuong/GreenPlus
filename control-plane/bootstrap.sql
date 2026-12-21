-- Run ONLY in a NEW, dedicated Control Plane Supabase project, not the business project.
begin;
revoke create on schema public from public, anon, authenticated;
create table if not exists public.gp_cp_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true
);
create table if not exists public.gp_cp_providers (
  id text primary key, label text not null, adapter text not null,
  enabled boolean not null default true
);
insert into public.gp_cp_providers(id,label,adapter) values
 ('supabase-online','Supabase Online','supabase-online'),
 ('docker-multitenant','Docker Canonical','docker-multitenant') on conflict do nothing;
create table if not exists public.gp_cp_router_credentials (
  singleton boolean primary key default true check(singleton),
  key_hash bytea not null check(octet_length(key_hash)=32)
);
create table if not exists public.gp_cp_state (
  singleton boolean primary key default true check(singleton),
  provider text not null references public.gp_cp_providers(id),
  version integer not null default 1 check(version>0),
  paused boolean not null default false
);
insert into public.gp_cp_state(singleton,provider) values(true,'supabase-online') on conflict do nothing;
create table if not exists public.gp_cp_leases (
  id uuid primary key default gen_random_uuid(),
  version integer not null,
  created_at timestamptz not null default now()
);
create table if not exists public.gp_cp_audit (
  id bigint generated always as identity primary key,
  actor uuid not null, operation text not null, from_provider text not null,
  to_provider text not null, version integer not null, created_at timestamptz not null default now()
);
alter table public.gp_cp_admins enable row level security;
alter table public.gp_cp_providers enable row level security;
alter table public.gp_cp_state enable row level security;
alter table public.gp_cp_router_credentials enable row level security;
alter table public.gp_cp_leases enable row level security;
alter table public.gp_cp_audit enable row level security;
revoke all on public.gp_cp_admins, public.gp_cp_providers, public.gp_cp_state, public.gp_cp_leases, public.gp_cp_audit, public.gp_cp_router_credentials from public, anon, authenticated;
grant select on public.gp_cp_admins, public.gp_cp_providers, public.gp_cp_state, public.gp_cp_audit to service_role;
-- All routing mutations serialize on the single state row. No automatic lease expiry:
-- crashed requests require operator verification that all preview workers are stopped.
create or replace function public.gp_cp_acquire(p_router_key text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.gp_cp_state%rowtype; l uuid;
begin
 if p_router_key is null or p_router_key !~ '^[a-f0-9]{64}$' or not exists(
   select 1 from public.gp_cp_router_credentials where singleton and key_hash=sha256(convert_to(p_router_key,'UTF8'))
 ) then raise exception 'denied'; end if;
 select * into strict s from public.gp_cp_state where singleton for update;
 if s.paused then return jsonb_build_object('paused',true); end if;
 if not exists(select 1 from public.gp_cp_providers where id=s.provider and enabled and adapter=s.provider) then
   raise exception 'provider unavailable';
 end if;
 insert into public.gp_cp_leases(version) values(s.version) returning id into l;
 return jsonb_build_object('provider',s.provider,'version',s.version,'lease',l);
end $$;
create or replace function public.gp_cp_release(p_router_key text,p_lease uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if p_router_key is null or p_router_key !~ '^[a-f0-9]{64}$' or not exists(
   select 1 from public.gp_cp_router_credentials where singleton and key_hash=sha256(convert_to(p_router_key,'UTF8'))
 ) then raise exception 'denied'; end if;
 delete from public.gp_cp_leases where id=p_lease;
end $$;
create or replace function public.gp_cp_status() returns jsonb language sql security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object('provider',provider,'version',version,'paused',paused,'leases',(select count(*) from public.gp_cp_leases)) from public.gp_cp_state where singleton;
$$;
create or replace function public.gp_cp_change(p_actor uuid,p_version integer,p_operation text,p_provider text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.gp_cp_state%rowtype; target text;
begin
 if not exists(select 1 from public.gp_cp_admins where user_id=p_actor and enabled) then raise exception 'denied'; end if;
 select * into strict s from public.gp_cp_state where singleton for update;
 if s.version<>p_version then return jsonb_build_object('conflict',true); end if;
 target:=s.provider;
 if p_operation='pause' then
   if s.paused then return jsonb_build_object('conflict',true); end if;
 elsif p_operation in ('activate','resume') then
   if not s.paused or exists(select 1 from public.gp_cp_leases) then return jsonb_build_object('conflict',true); end if;
   if p_operation='activate' then target:=p_provider; end if;
   if not exists(select 1 from public.gp_cp_providers where id=target and enabled and adapter=target and id in ('supabase-online','docker-multitenant')) then raise exception 'invalid target'; end if;
 else raise exception 'invalid operation';
 end if;
 update public.gp_cp_state set provider=target, version=s.version+1, paused=(p_operation='pause') where singleton;
 insert into public.gp_cp_audit(actor,operation,from_provider,to_provider,version) values(p_actor,p_operation,s.provider,target,s.version+1);
 return public.gp_cp_status();
end $$;
revoke all on function public.gp_cp_acquire(text), public.gp_cp_release(text,uuid), public.gp_cp_status(), public.gp_cp_change(uuid,integer,text,text) from public, anon, authenticated;
grant execute on function public.gp_cp_acquire(text), public.gp_cp_release(text,uuid) to anon, service_role;
grant execute on function public.gp_cp_status(), public.gp_cp_change(uuid,integer,text,text) to service_role;
commit;
