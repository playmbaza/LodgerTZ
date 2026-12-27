-- Short, permanent receptionist login aliases. Existing Auth IDs/passwords remain unchanged.
-- Global letter/year counters prevent ambiguous login IDs across lodges.
create table private.receptionist_login_counters (
  prefix text primary key check(prefix ~ '^[A-Z][0-9]{4}$'),
  last_number bigint not null check(last_number > 0)
);
create table private.receptionist_login_ids (
  user_id uuid primary key,
  lodge_id uuid not null,
  login_id text unique not null check(login_id ~ '^[A-Z][0-9]{4}-R[0-9]{3,19}$'),
  foreign key(lodge_id,user_id) references public.staff_members(lodge_id,user_id) on delete cascade
);
alter table private.receptionist_login_counters enable row level security;
alter table private.receptionist_login_ids enable row level security;
revoke all on private.receptionist_login_counters,private.receptionist_login_ids from public,anon,authenticated,service_role;

create function private.assign_receptionist_login_id(p_lodge uuid,p_user uuid,p_created timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare v_prefix text; v_number bigint; v_code text;
begin
  select a.login_id into v_code from private.receptionist_login_ids a where a.user_id=p_user;
  if found then return v_code; end if;
  select coalesce(nullif(left(regexp_replace(upper(l.name),'[^A-Z]','','g'),1),''),'L')
      || to_char(p_created at time zone 'Africa/Dar_es_Salaam','YYYY')
    into v_prefix
    from public.lodges l join public.profiles p on p.lodge_id=l.id
    where l.id=p_lodge and p.user_id=p_user and p.role='RECEPTIONIST';
  if v_prefix is null then return null; end if;
  insert into private.receptionist_login_counters(prefix,last_number) values(v_prefix,1)
    on conflict(prefix) do update set last_number=private.receptionist_login_counters.last_number+1
    returning last_number into v_number;
  v_code := v_prefix || '-R' || lpad(v_number::text,greatest(3,length(v_number::text)),'0');
  insert into private.receptionist_login_ids(user_id,lodge_id,login_id) values(p_user,p_lodge,v_code)
    on conflict(user_id) do nothing;
  select a.login_id into v_code from private.receptionist_login_ids a where a.user_id=p_user;
  return v_code;
end $$;
revoke all on function private.assign_receptionist_login_id(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

create function private.assign_receptionist_login_trigger()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.assign_receptionist_login_id(new.lodge_id,new.user_id,new.created_at);
  return new;
end $$;
revoke all on function private.assign_receptionist_login_trigger() from public,anon,authenticated,service_role;
create trigger assign_receptionist_login_after_insert after insert on public.staff_members
  for each row execute function private.assign_receptionist_login_trigger();

-- Backfill by original staff creation time in stable order. Keep revoked aliases
-- reserved as well so a removed receptionist's identifier is never reused.
do $$ declare v_staff record; begin
  for v_staff in select sm.lodge_id,sm.user_id,sm.created_at from public.staff_members sm
    join public.profiles p on p.user_id=sm.user_id and p.lodge_id=sm.lodge_id
    where p.role='RECEPTIONIST' order by sm.created_at,sm.id
  loop
    perform private.assign_receptionist_login_id(v_staff.lodge_id,v_staff.user_id,v_staff.created_at);
  end loop;
end $$;

-- Preserve existing provisioning/idempotency logic and return the assigned alias.
create function public.finish_owner_receptionist_account_v3(
  p_actor uuid,p_lodge uuid,p_login text,p_fingerprint text,p_full_name text,p_job_title text,
  p_employee_number text,p_phone text,p_id_type text,p_id_number text
) returns text language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_code text;
begin
  v_user:=public.finish_owner_receptionist_account_v2(p_actor,p_lodge,p_login,p_fingerprint,p_full_name,
    p_job_title,p_employee_number,p_phone,p_id_type,p_id_number);
  if v_user is null then return null; end if;
  select a.login_id into v_code from private.receptionist_login_ids a where a.user_id=v_user and a.lodge_id=p_lodge;
  if v_code is null then raise exception 'Receptionist login assignment unavailable'; end if;
  return v_code;
end $$;
revoke all on function public.finish_owner_receptionist_account_v3(uuid,uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_owner_receptionist_account_v3(uuid,uuid,text,text,text,text,text,text,text,text) to service_role;

-- The UI no longer needs the internal Auth address.
create function public.owner_staff_directory_v4(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,login_id text,job_title text,active boolean,phone text,id_type text,id_reference text,employee_number text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select d.id,d.user_id,d.full_name,a.login_id,d.job_title,d.active,d.phone,d.id_type,d.id_reference,d.employee_number
    from public.owner_staff_directory_v3(p_lodge) d
    join private.receptionist_login_ids a on a.user_id=d.user_id and a.lodge_id=p_lodge;
end $$;
revoke all on function public.owner_staff_directory_v4(uuid) from public,anon,service_role;
grant execute on function public.owner_staff_directory_v4(uuid) to authenticated;

-- Login resolution is only available to the server-side password handler.
-- Rate-limit short, predictable aliases per code and network; store only HMACs.
create table private.receptionist_login_attempts (
  code_hash text not null,
  network_hash text not null,
  attempted_at timestamptz not null default now()
);
alter table private.receptionist_login_attempts enable row level security;
revoke all on private.receptionist_login_attempts from public,anon,authenticated,service_role;
create index receptionist_login_attempts_time on private.receptionist_login_attempts(attempted_at);
create index receptionist_login_attempts_code on private.receptionist_login_attempts(code_hash,attempted_at);
create index receptionist_login_attempts_network on private.receptionist_login_attempts(network_hash,attempted_at);

create function public.resolve_receptionist_login(p_code text,p_code_hash text,p_network_hash text)
returns table(allowed boolean,login_email text)
language plpgsql security definer set search_path='' as $$
declare v_email text;
begin
  if coalesce(p_code,'') !~ '^[A-Z][0-9]{4}-R[0-9]{3,19}$'
    or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$'
    or coalesce(p_network_hash,'') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid login request' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('reception-login-code:'||p_code_hash));
  perform pg_advisory_xact_lock(hashtext('reception-login-network:'||p_network_hash));
  delete from private.receptionist_login_attempts where attempted_at < now()-interval '10 minutes';
  if (select count(*) from private.receptionist_login_attempts where code_hash=p_code_hash and attempted_at>now()-interval '5 minutes') >= 12
    or (select count(*) from private.receptionist_login_attempts where network_hash=p_network_hash and attempted_at>now()-interval '5 minutes') >= 80 then
    return query select false,null::text; return;
  end if;
  insert into private.receptionist_login_attempts(code_hash,network_hash) values(p_code_hash,p_network_hash);
  select u.email into v_email from private.receptionist_login_ids a
    join public.profiles p on p.user_id=a.user_id and p.lodge_id=a.lodge_id
    join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p.lodge_id
    join public.staff_members s on s.user_id=p.user_id and s.lodge_id=p.lodge_id
    join public.lodges l on l.id=a.lodge_id
    join auth.users u on u.id=p.user_id
    where a.login_id=p_code and p.role='RECEPTIONIST' and p.account_status='ACTIVE'
      and m.membership_role='RECEPTIONIST' and m.status='ACTIVE' and s.active and l.status='ACTIVE';
  return query select true,v_email;
end $$;
revoke all on function public.resolve_receptionist_login(text,text,text) from public,anon,authenticated;
grant execute on function public.resolve_receptionist_login(text,text,text) to service_role;
