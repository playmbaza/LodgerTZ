-- Only synthetic records are used; the entire test transaction is rolled back.
begin;
do $smoke$
declare
  owner_id uuid:=gen_random_uuid(); receptionist_id uuid:=gen_random_uuid();
  lodge uuid; room uuid; ward uuid; guest_code uuid:=gen_random_uuid();
  request_id uuid; claim uuid; guest_status jsonb;
  login text:='reception-'||replace(gen_random_uuid()::text,'-','')||'@lodgeledger.invalid';
  fingerprint text:=repeat('a',64);
  guest_details jsonb:='{"full_name":"Production smoke test guest","phone":"+14155550123","id_type":"Passport","id_number":"SYNTHETIC-TEST","citizenship_iso":"US","residence_iso":"US","region":"","district":"","council":"","ward":"","email":"","guardian_contact":"","relationship":"","purpose":"Test"}';
begin
  select id into ward from public.geographic_jurisdictions where level='WARD' and active limit 1;
  if ward is null then raise exception 'No active geographic ward'; end if;
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values(owner_id,'smoke-'||owner_id||'@example.test',now(),'{"lodgeledger_owner_signup":true}');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  execute 'set local role authenticated';
  perform public.initialize_owner_profile();
  lodge:=public.owner_setup_lodge('Synthetic smoke test lodge','Test owner','+255700000000',ward,null);
  room:=public.create_room(lodge,'TEST-1','Standard',30000,gen_random_uuid());
  perform public.set_guest_access(lodge,true);
  perform public.set_guest_payment_instructions(lodge,'Pay at reception');
  execute 'reset role';
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values
    (receptionist_id,login,now(),jsonb_build_object('owner_receptionist_fingerprint',fingerprint));
  execute 'set local role service_role';
  if public.finish_owner_receptionist_account(owner_id,lodge,login,fingerprint,'Test receptionist','Reception','TEST')<>receptionist_id then
    raise exception 'Reception provisioning failed'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  if not ((public.guest_lodge_catalog(lodge,1)->'rooms') @> jsonb_build_array(jsonb_build_object('id',room))) then raise exception 'Room missing from guest QR catalog'; end if;
  request_id:=public.guest_submit_checkin(lodge,guest_code,room,1,30000,guest_details);
  if public.guest_stay_status(lodge,guest_code)->>'status'<>'PENDING' then raise exception 'Guest request not pending'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',receptionist_id::text,true);
  execute 'set local role authenticated';
  if not ((public.reception_guest_queue(lodge)->'checkins') @> jsonb_build_array(jsonb_build_object('id',request_id))) then raise exception 'Request not in reception queue'; end if;
  perform public.reception_review_guest_checkin(request_id,true);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  guest_status:=public.guest_stay_status(lodge,guest_code);
  if guest_status->>'status'<>'APPROVED' or (guest_status->>'balance')::bigint<>30000 then raise exception 'Check-in approval or balance incorrect'; end if;
  claim:=public.guest_claim_payment(lodge,guest_code,gen_random_uuid(),30000,'Cash','SYNTHETIC',true);
  guest_status:=public.guest_stay_status(lodge,guest_code);
  if (guest_status->>'paid')::bigint<>0 or jsonb_array_length(guest_status->'receipts')<>0 then raise exception 'Unverified payment recorded'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',receptionist_id::text,true);
  execute 'set local role authenticated';
  perform public.reception_review_guest_payment(claim,true);
  perform public.reception_approve_guest_checkout(request_id);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
  guest_status:=public.guest_stay_status(lodge,guest_code);
  if guest_status->>'status'<>'CHECKED_OUT' or (guest_status->>'balance')::bigint<>0 or jsonb_array_length(guest_status->'receipts')<>1 or (guest_status->'receipts'->0->>'amount')::bigint<>30000 then raise exception 'Checkout/receipt verification failed'; end if;
  execute 'reset role';
  if (select status from public.rooms where id=room)<>'Needs Cleaning' then raise exception 'Room not released'; end if;
end $smoke$;
rollback;
select 'PASS: owner setup, receptionist provisioning RPC, guest check-in, approved payment, downloadable receipt data, checkout (rolled back)' as result;
