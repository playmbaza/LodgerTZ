-- Preserve the live pending queue and add a bounded, lodge-scoped activity
-- history. Approved identities are read from the saved stay, not from the
-- temporary request payload (which is intentionally cleared on review).
create function private.guest_inbox_stay_summary(p_lodge uuid,p_stay uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'guest',g.full_name,'phone',g.phone,'id_type',g.id_type,
    'id_masked',case when nullif(g.id_number,'') is null then null
      when length(g.id_number)<=4 then '••••' else '•••• '||right(g.id_number,4) end,
    'citizenship_iso',g.id_issuing_country,'nationality',g.nationality,
    'residence_iso',g.residence_country,'residence',g.residence,
    'region',g.residence_region,'district',g.residence_district,'council',g.residence_council,'ward',g.residence_ward,
    'email',g.email,'purpose',g.purpose,'gender',g.gender,
    'room',rm.number,'nights',s.nights,'rate',s.rate,'guest_count',s.guest_count_at_checkin,
    'check_in',s.check_in,'expected_out',s.expected_out,'check_out',s.check_out,
    'booked',s.rate::numeric*s.nights+coalesce(s.additional_guest_charge_total,0),
    'paid',pay.total,'balance',greatest(s.rate::numeric*s.nights+coalesce(s.additional_guest_charge_total,0)-pay.total,0),
    'companions',coalesce((select jsonb_agg(jsonb_build_object('full_name',cg.full_name,'phone',cg.phone,
        'nationality',cg.nationality,'citizenship_iso',cg.id_issuing_country,'gender',cg.gender,'relationship',sg.relationship)
        order by sg.checked_in_at,sg.id)
      from public.stay_guests sg join public.guests cg on cg.id=sg.guest_id and cg.lodge_id=sg.lodge_id
      where sg.stay_id=s.id and sg.lodge_id=p_lodge and not sg.is_primary),'[]'::jsonb))
  from public.stays s
  join public.guests g on g.id=s.guest_id and g.lodge_id=s.lodge_id
  join public.rooms rm on rm.id=s.room_id and rm.lodge_id=s.lodge_id
  cross join lateral (select coalesce(sum(p.amount),0) total from public.payments p where p.stay_id=s.id and p.lodge_id=s.lodge_id) pay
  where s.id=p_stay and s.lodge_id=p_lodge
$$;
revoke all on function private.guest_inbox_stay_summary(uuid,uuid) from public,anon,authenticated,service_role;

create function public.reception_guest_inbox_v3(p_lodge uuid,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare queue jsonb; claims jsonb; outs jsonb; history jsonb;
begin
  if auth.uid() is null or not private.allowed(p_lodge,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  queue:=public.reception_guest_queue_v2(p_lodge);
  select coalesce(jsonb_agg(x.item||jsonb_build_object('guest_reference',q.guest_reference,
    'stay',private.guest_inbox_stay_summary(p_lodge,q.stay_id)) order by x.ord),'[]'::jsonb) into claims
  from jsonb_array_elements(queue->'payments') with ordinality x(item,ord)
  join private.guest_payment_claims c on c.id=(x.item->>'id')::uuid and c.lodge_id=p_lodge
  join private.guest_self_requests q on q.id=c.request_id and q.lodge_id=p_lodge;
  select coalesce(jsonb_agg(x.item||jsonb_build_object('guest_reference',q.guest_reference,
    'stay',private.guest_inbox_stay_summary(p_lodge,q.stay_id)) order by x.ord),'[]'::jsonb) into outs
  from jsonb_array_elements(queue->'checkouts') with ordinality x(item,ord)
  join private.guest_self_requests q on q.id=(x.item->>'id')::uuid and q.lodge_id=p_lodge;

  -- Expired or declined requests deliberately retain no personal identity
  -- in the response, even if an expired request has not yet been scrubbed.
  with events as (
    select q.id,'checkin'::text kind,
      case when q.status='PENDING' then 'EXPIRED' else q.status end status,
      q.created_at,case when q.status in ('EXPIRED','PENDING') then q.expires_at else coalesce(q.reviewed_at,q.created_at) end as reviewed_at,
      q.guest_reference,rm.number room,q.stay_id,
      null::bigint amount,null::text method,null::text reference,null::text receipt_code
    from private.guest_self_requests q join public.rooms rm on rm.id=q.room_id and rm.lodge_id=q.lodge_id
    where q.lodge_id=p_lodge and (q.status<>'PENDING' or q.expires_at<=now())
    union all
    select c.id,'payment',c.status,c.created_at,coalesce(c.reviewed_at,c.created_at),
      q.guest_reference,rm.number,q.stay_id,c.amount,c.method,c.reference,rc.receipt_code
    from private.guest_payment_claims c
      join private.guest_self_requests q on q.id=c.request_id and q.lodge_id=c.lodge_id
      join public.stays s on s.id=q.stay_id and s.lodge_id=q.lodge_id
      join public.rooms rm on rm.id=s.room_id and rm.lodge_id=s.lodge_id
      left join public.receipts rc on rc.id=c.receipt_id and rc.lodge_id=c.lodge_id
    where c.lodge_id=p_lodge and c.status in ('APPROVED','DECLINED')
    union all
    select q.id,'checkout','APPROVED',q.checkout_requested_at,coalesce(q.checkout_reviewed_at,s.check_out),
      q.guest_reference,rm.number,q.stay_id,null::bigint,null::text,null::text,null::text
    from private.guest_self_requests q
      join public.stays s on s.id=q.stay_id and s.lodge_id=q.lodge_id
      join public.rooms rm on rm.id=s.room_id and rm.lodge_id=s.lodge_id
    where q.lodge_id=p_lodge and q.checkout_requested_at is not null and s.check_out is not null
  ), recent as (
    select * from events order by reviewed_at desc,id,kind limit greatest(1,least(coalesce(p_limit,50),100))
  )
  select coalesce(jsonb_agg((to_jsonb(e)-'stay_id')||jsonb_build_object(
    'stay',case when e.kind='checkin' and e.status<>'APPROVED' then null
      else private.guest_inbox_stay_summary(p_lodge,e.stay_id) end)
    order by e.reviewed_at desc,e.id,e.kind),'[]'::jsonb) into history from recent e;
  return queue||jsonb_build_object('payments',claims,'checkouts',outs,'history',history);
end $$;
revoke all on function public.reception_guest_inbox_v3(uuid,integer) from public,anon,service_role;
grant execute on function public.reception_guest_inbox_v3(uuid,integer) to authenticated;
