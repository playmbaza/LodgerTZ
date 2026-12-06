-- 20261206180000_multi_guest_reception_completion.sql
-- Multi-guest stays and complete reception operations.
--
-- Adds: countries reference dataset, stay_guests association table, guest/room
-- extensions (max occupancy, additional guest charges, structured residence),
-- immutable receipt snapshots, stay_transfers audit, payment_attempts durable
-- idempotency, and the reception RPCs that complete the hospitality operations
-- (multi-guest check-in, add-guest-to-stay, individual guest checkout, primary
-- reassignment, room transfer, refund reject/settle, payment recovery, receipt
-- recovery, reception dashboard, guest search, payment collection).
--
-- Backward compatible: single-guest stays and all existing RPC signatures are
-- preserved. Existing single-guest stays are backfilled into stay_guests.

-- 1. Countries reference dataset (citizenship / residence validation source).
--    Names are produced from Intl.DisplayNames(['en'], {type:'region'}), the
--    same source the frontend CountryField uses, so DB and UI cannot drift.
create table if not exists public.countries (
  iso_alpha2 text primary key check (char_length(iso_alpha2) = 2),
  name text not null,
  calling_code text,
  active boolean not null default true
);
alter table public.countries enable row level security;
drop policy if exists countries_select on public.countries;
create policy countries_select on public.countries for select to authenticated using (true);
grant select on public.countries to authenticated;


insert into public.countries (iso_alpha2, name, calling_code) values
  ('AD','Andorra',NULL),
  ('AE','United Arab Emirates','+971'),
  ('AF','Afghanistan','+93'),
  ('AG','Antigua & Barbuda','+1'),
  ('AI','Anguilla',NULL),
  ('AL','Albania','+355'),
  ('AM','Armenia','+374'),
  ('AO','Angola','+244'),
  ('AQ','Antarctica',NULL),
  ('AR','Argentina','+54'),
  ('AS','American Samoa',NULL),
  ('AT','Austria','+43'),
  ('AU','Australia','+61'),
  ('AW','Aruba',NULL),
  ('AX','Åland Islands',NULL),
  ('AZ','Azerbaijan','+994'),
  ('BA','Bosnia & Herzegovina','+387'),
  ('BB','Barbados','+1'),
  ('BD','Bangladesh','+880'),
  ('BE','Belgium','+32'),
  ('BF','Burkina Faso','+226'),
  ('BG','Bulgaria','+359'),
  ('BH','Bahrain','+973'),
  ('BI','Burundi','+257'),
  ('BJ','Benin','+229'),
  ('BL','St. Barthélemy',NULL),
  ('BM','Bermuda',NULL),
  ('BN','Brunei','+673'),
  ('BO','Bolivia','+591'),
  ('BQ','Caribbean Netherlands',NULL),
  ('BR','Brazil','+55'),
  ('BS','Bahamas','+1'),
  ('BT','Bhutan','+975'),
  ('BV','Bouvet Island',NULL),
  ('BW','Botswana','+267'),
  ('BY','Belarus','+375'),
  ('BZ','Belize','+501'),
  ('CA','Canada','+1'),
  ('CC','Cocos (Keeling) Islands',NULL),
  ('CD','Congo - Kinshasa','+243'),
  ('CF','Central African Republic','+236'),
  ('CG','Congo - Brazzaville','+242'),
  ('CH','Switzerland','+41'),
  ('CI','Côte d’Ivoire','+225'),
  ('CK','Cook Islands','+682'),
  ('CL','Chile','+56'),
  ('CM','Cameroon','+237'),
  ('CN','China','+86'),
  ('CO','Colombia','+57'),
  ('CR','Costa Rica','+506'),
  ('CU','Cuba','+53'),
  ('CV','Cape Verde','+238'),
  ('CW','Curaçao',NULL),
  ('CX','Christmas Island',NULL),
  ('CY','Cyprus','+357'),
  ('CZ','Czechia','+420'),
  ('DE','Germany','+49'),
  ('DJ','Djibouti','+253'),
  ('DK','Denmark','+45'),
  ('DM','Dominica','+1'),
  ('DO','Dominican Republic','+1'),
  ('DZ','Algeria','+213'),
  ('EC','Ecuador','+593'),
  ('EE','Estonia','+372'),
  ('EG','Egypt','+20'),
  ('EH','Western Sahara','+212'),
  ('ER','Eritrea','+291'),
  ('ES','Spain','+34'),
  ('ET','Ethiopia','+251'),
  ('FI','Finland','+358'),
  ('FJ','Fiji','+679'),
  ('FK','Falkland Islands',NULL),
  ('FM','Micronesia','+691'),
  ('FO','Faroe Islands',NULL),
  ('FR','France','+33'),
  ('GA','Gabon','+241'),
  ('GB','United Kingdom','+44'),
  ('GD','Grenada','+1'),
  ('GE','Georgia','+995'),
  ('GF','French Guiana',NULL),
  ('GG','Guernsey',NULL),
  ('GH','Ghana','+233'),
  ('GI','Gibraltar',NULL),
  ('GL','Greenland',NULL),
  ('GM','Gambia',NULL),
  ('GN','Guinea','+224'),
  ('GP','Guadeloupe',NULL),
  ('GQ','Equatorial Guinea','+240'),
  ('GR','Greece','+30'),
  ('GS','South Georgia & South Sandwich Islands',NULL),
  ('GT','Guatemala','+502'),
  ('GU','Guam',NULL),
  ('GW','Guinea-Bissau',NULL),
  ('GY','Guyana','+592'),
  ('HK','Hong Kong SAR China','+852'),
  ('HM','Heard & McDonald Islands',NULL),
  ('HN','Honduras','+504'),
  ('HR','Croatia','+385'),
  ('HT','Haiti','+509'),
  ('HU','Hungary','+36'),
  ('ID','Indonesia','+62'),
  ('IE','Ireland','+353'),
  ('IL','Israel','+972'),
  ('IM','Isle of Man',NULL),
  ('IN','India','+91'),
  ('IO','British Indian Ocean Territory',NULL),
  ('IQ','Iraq','+964'),
  ('IR','Iran','+98'),
  ('IS','Iceland','+354'),
  ('IT','Italy','+39'),
  ('JE','Jersey',NULL),
  ('JM','Jamaica','+1'),
  ('JO','Jordan','+962'),
  ('JP','Japan','+81'),
  ('KE','Kenya','+254'),
  ('KG','Kyrgyzstan','+996'),
  ('KH','Cambodia','+855'),
  ('KI','Kiribati','+686'),
  ('KM','Comoros','+269'),
  ('KN','St. Kitts & Nevis','+1'),
  ('KP','North Korea','+850'),
  ('KR','South Korea','+82'),
  ('KW','Kuwait','+965'),
  ('KY','Cayman Islands',NULL),
  ('KZ','Kazakhstan','+7'),
  ('LA','Laos','+856'),
  ('LB','Lebanon','+961'),
  ('LC','St. Lucia','+1'),
  ('LI','Liechtenstein',NULL),
  ('LK','Sri Lanka','+94'),
  ('LR','Liberia','+231'),
  ('LS','Lesotho','+266'),
  ('LT','Lithuania','+370'),
  ('LU','Luxembourg','+352'),
  ('LV','Latvia','+371'),
  ('LY','Libya','+218'),
  ('MA','Morocco','+212'),
  ('MC','Monaco',NULL),
  ('MD','Moldova','+373'),
  ('ME','Montenegro','+382'),
  ('MF','St. Martin',NULL),
  ('MG','Madagascar','+261'),
  ('MH','Marshall Islands','+692'),
  ('MK','North Macedonia','+389'),
  ('ML','Mali','+223'),
  ('MM','Myanmar (Burma)','+95'),
  ('MN','Mongolia','+976'),
  ('MO','Macao SAR China','+853'),
  ('MP','Northern Mariana Islands',NULL),
  ('MQ','Martinique',NULL),
  ('MR','Mauritania','+222'),
  ('MS','Montserrat',NULL),
  ('MT','Malta','+356'),
  ('MU','Mauritius','+230'),
  ('MV','Maldives','+960'),
  ('MW','Malawi','+265'),
  ('MX','Mexico','+52'),
  ('MY','Malaysia','+60'),
  ('MZ','Mozambique','+258'),
  ('NA','Namibia','+264'),
  ('NC','New Caledonia',NULL),
  ('NE','Niger','+227'),
  ('NF','Norfolk Island',NULL),
  ('NG','Nigeria','+234'),
  ('NI','Nicaragua','+505'),
  ('NL','Netherlands','+31'),
  ('NO','Norway','+47'),
  ('NP','Nepal','+977'),
  ('NR','Nauru','+674'),
  ('NU','Niue','+683'),
  ('NZ','New Zealand','+64'),
  ('OM','Oman','+968'),
  ('PA','Panama','+507'),
  ('PE','Peru','+51'),
  ('PF','French Polynesia',NULL),
  ('PG','Papua New Guinea','+675'),
  ('PH','Philippines','+63'),
  ('PK','Pakistan','+92'),
  ('PL','Poland','+48'),
  ('PM','St. Pierre & Miquelon',NULL),
  ('PN','Pitcairn Islands',NULL),
  ('PR','Puerto Rico',NULL),
  ('PS','Palestinian Territories','+970'),
  ('PT','Portugal','+351'),
  ('PW','Palau','+680'),
  ('PY','Paraguay','+595'),
  ('QA','Qatar','+974'),
  ('RE','Réunion',NULL),
  ('RO','Romania','+40'),
  ('RS','Serbia','+381'),
  ('RU','Russia','+7'),
  ('RW','Rwanda','+250'),
  ('SA','Saudi Arabia','+966'),
  ('SB','Solomon Islands','+677'),
  ('SC','Seychelles','+248'),
  ('SD','Sudan','+249'),
  ('SE','Sweden','+46'),
  ('SG','Singapore','+65'),
  ('SH','St. Helena',NULL),
  ('SI','Slovenia','+386'),
  ('SJ','Svalbard & Jan Mayen',NULL),
  ('SK','Slovakia','+421'),
  ('SL','Sierra Leone','+232'),
  ('SM','San Marino',NULL),
  ('SN','Senegal','+221'),
  ('SO','Somalia','+252'),
  ('SR','Suriname','+597'),
  ('SS','South Sudan','+211'),
  ('ST','São Tomé & Príncipe','+239'),
  ('SV','El Salvador','+503'),
  ('SX','Sint Maarten',NULL),
  ('SY','Syria','+963'),
  ('SZ','Eswatini','+268'),
  ('TC','Turks & Caicos Islands',NULL),
  ('TD','Chad','+235'),
  ('TF','French Southern Territories',NULL),
  ('TG','Togo','+228'),
  ('TH','Thailand','+66'),
  ('TJ','Tajikistan','+992'),
  ('TK','Tokelau',NULL),
  ('TL','Timor-Leste','+670'),
  ('TM','Turkmenistan','+993'),
  ('TN','Tunisia','+216'),
  ('TO','Tonga','+676'),
  ('TR','Türkiye',NULL),
  ('TT','Trinidad & Tobago','+1'),
  ('TV','Tuvalu','+688'),
  ('TW','Taiwan','+886'),
  ('TZ','Tanzania','+255'),
  ('UA','Ukraine','+380'),
  ('UG','Uganda','+256'),
  ('UM','U.S. Outlying Islands',NULL),
  ('US','United States','+1'),
  ('UY','Uruguay','+598'),
  ('UZ','Uzbekistan','+998'),
  ('VA','Vatican City',NULL),
  ('VC','St. Vincent & Grenadines','+1'),
  ('VE','Venezuela','+58'),
  ('VG','British Virgin Islands',NULL),
  ('VI','U.S. Virgin Islands',NULL),
  ('VN','Vietnam','+84'),
  ('VU','Vanuatu','+678'),
  ('WF','Wallis & Futuna',NULL),
  ('WS','Samoa','+685'),
  ('YE','Yemen','+967'),
  ('YT','Mayotte',NULL),
  ('ZA','South Africa','+27'),
  ('ZM','Zambia','+260'),
  ('ZW','Zimbabwe','+263')
on conflict (iso_alpha2) do nothing;


-- 2. Guest identity extensions (citizenship/residence kept independent; email,
--    issuing country, Tanzanian administrative residence, guardian contact,
--    relationship to primary). nationality/residence free-text kept for legacy
--    consumers; new code also stores structured _iso + resolved names.
alter table public.guests add column if not exists email text;
alter table public.guests add column if not exists id_issuing_country text;
alter table public.guests add column if not exists residence_country text;
alter table public.guests add column if not exists residence_region text;
alter table public.guests add column if not exists residence_district text;
alter table public.guests add column if not exists residence_council text;
alter table public.guests add column if not exists residence_ward text;
alter table public.guests add column if not exists guardian_contact text;
alter table public.guests add column if not exists relationship_to_primary text;
alter table public.guests add column if not exists created_at timestamptz not null default now();

-- 3. Room capacity + owner-configured additional guest charges.
--    Room charge is NEVER multiplied by guest count; the additional guest charge
--    is a separate, agreed figure captured at check-in (see stays below).
alter table public.rooms add column if not exists max_occupancy integer not null default 2 check (max_occupancy between 1 and 20);
alter table public.rooms add column if not exists additional_guest_charge bigint not null default 0 check (additional_guest_charge >= 0);
alter table public.room_categories add column if not exists max_occupancy integer not null default 2 check (max_occupancy between 1 and 20);
alter table public.room_categories add column if not exists additional_guest_charge bigint not null default 0 check (additional_guest_charge >= 0);

-- 4. Stay pricing snapshot: agreed additional-guest charge total and the guest
--    count agreed at check-in. Never recomputed from mutable room prices.
alter table public.stays add column if not exists additional_guest_charge_total bigint not null default 0 check (additional_guest_charge_total >= 0);
alter table public.stays add column if not exists guest_count_at_checkin integer not null default 1 check (guest_count_at_checkin > 0);

-- 5. stay_guests association table: one stay -> many guests, exactly one active
--    primary per active stay, unique active guest assignment, lodge-scoped.
create table if not exists public.stay_guests (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id),
  stay_id uuid not null,
  guest_id uuid not null,
  is_primary boolean not null default false,
  relationship text,
  checked_in_at timestamptz not null default now(),
  checked_out_at timestamptz,
  created_by uuid references auth.users(id),
  request_id uuid,
  created_at timestamptz not null default now()
);
alter table public.stay_guests add constraint stay_guests_stay_fk
  foreign key (stay_id, lodge_id) references public.stays(id, lodge_id) on delete cascade;
alter table public.stay_guests add constraint stay_guests_guest_fk
  foreign key (guest_id, lodge_id) references public.guests(id, lodge_id) on delete cascade;
alter table public.stay_guests add constraint stay_guests_id_lodge_unique unique (id, lodge_id);
create unique index if not exists one_active_guest_stay
  on public.stay_guests(guest_id, lodge_id) where checked_out_at is null;
create unique index if not exists one_active_primary_per_stay
  on public.stay_guests(stay_id) where is_primary and checked_out_at is null;
create index if not exists stay_guests_stay_idx on public.stay_guests(stay_id);
create index if not exists stay_guests_lodge_idx on public.stay_guests(lodge_id, created_at desc);
alter table public.stay_guests enable row level security;
drop policy if exists stay_guests_select on public.stay_guests;
create policy stay_guests_select on public.stay_guests for select to authenticated
  using (private.allowed(lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]));
grant select on public.stay_guests to authenticated;

-- 5a. Backfill existing single-guest stays into the association model.
insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, checked_in_at, checked_out_at, created_by)
select s.lodge_id, s.id, s.guest_id, true, s.check_in, s.check_out, s.created_by
from public.stays s
on conflict (guest_id, lodge_id) where checked_out_at is null do nothing;

-- 6. stay_transfers audit (preserves guest associations + payment history; the
--    stay row itself moves rooms, so stay_guests/payments follow automatically).
create table if not exists public.stay_transfers (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id),
  stay_id uuid not null,
  from_room_id uuid not null,
  to_room_id uuid not null,
  rate_before bigint not null,
  rate_after bigint not null,
  reason text,
  created_by uuid not null references auth.users(id),
  request_id uuid not null unique,
  created_at timestamptz not null default now()
);
alter table public.stay_transfers add constraint stay_transfers_stay_fk
  foreign key (stay_id, lodge_id) references public.stays(id, lodge_id) on delete cascade;
alter table public.stay_transfers add constraint stay_transfers_from_room_fk
  foreign key (from_room_id, lodge_id) references public.rooms(id, lodge_id);
alter table public.stay_transfers add constraint stay_transfers_to_room_fk
  foreign key (to_room_id, lodge_id) references public.rooms(id, lodge_id);
create index if not exists stay_transfers_stay_idx on public.stay_transfers(stay_id);
alter table public.stay_transfers enable row level security;
drop policy if exists stay_transfers_select on public.stay_transfers;
create policy stay_transfers_select on public.stay_transfers for select to authenticated
  using (private.allowed(lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]));
grant select on public.stay_transfers to authenticated;

-- 7. payment_attempts: durable idempotency + recovery for payments. A replay
--    with identical parameters returns the original; a replay with different
--    parameters is rejected; an unresolved PENDING attempt is resolved safely.
create table if not exists public.payment_attempts (
  request_id uuid primary key,
  lodge_id uuid not null references public.lodges(id),
  stay_id uuid not null,
  amount bigint not null check (amount >= 0),
  method text,
  fingerprint text not null,
  status text not null default 'PENDING' check (status in ('PENDING','SETTLED','REJECTED')),
  payment_id uuid,
  error text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
alter table public.payment_attempts add constraint payment_attempts_stay_fk
  foreign key (stay_id, lodge_id) references public.stays(id, lodge_id) on delete cascade;
alter table public.payment_attempts add constraint payment_attempts_payment_fk
  foreign key (payment_id, lodge_id) references public.payments(id, lodge_id) on delete set null;
create index if not exists payment_attempts_stay_idx on public.payment_attempts(stay_id);
alter table public.payment_attempts enable row level security;
drop policy if exists payment_attempts_select on public.payment_attempts;
create policy payment_attempts_select on public.payment_attempts for select to authenticated
  using (private.allowed(lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]));
grant select on public.payment_attempts to authenticated;

-- 8. Immutable receipt snapshots. Later payments, rate changes or guest
--    corrections must not alter previously issued receipts.
alter table public.receipts add column if not exists guest_name_snapshot text;
alter table public.receipts add column if not exists room_number_snapshot text;
alter table public.receipts add column if not exists amount_snapshot bigint;
alter table public.receipts add column if not exists method_snapshot text;
alter table public.receipts add column if not exists rate_snapshot bigint;
alter table public.receipts add column if not exists nights_snapshot integer;
alter table public.receipts add column if not exists check_in_snapshot timestamptz;
alter table public.receipts add column if not exists expected_out_snapshot timestamptz;
alter table public.receipts add column if not exists total_paid_at_issuance bigint;
alter table public.receipts add column if not exists outstanding_at_issuance bigint;
alter table public.receipts add column if not exists classification text not null default 'INTERNAL_ONLY';

-- 9. Keep new PII tables out of the realtime broadcast set (mirrors the guests
--    guard in 20261206120000_security_hardening.sql).
do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stay_guests') then
    alter publication supabase_realtime drop table public.stay_guests;
  end if;
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'payment_attempts') then
    alter publication supabase_realtime drop table public.payment_attempts;
  end if;
end $$;

-- 10. Guest payload validation helper (E.164 contact, known country codes,
--     optional email, Tanzanian administrative hierarchy when residence is TZ).
create or replace function private.validate_guest_payload(
  p_full_name text, p_phone text, p_id_type text, p_id_number text,
  p_citizenship_iso text, p_residence_iso text,
  p_region text, p_district text, p_council text, p_ward text,
  p_email text, p_guardian_contact text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_contact text;
  v_region_id uuid;
  v_district_id uuid;
  v_council_id uuid;
begin
  if nullif(trim(p_full_name), '') is null or length(trim(p_full_name)) > 200 then
    raise exception 'Guest full name is required';
  end if;
  if p_id_type not in ('NIDA','Voter ID','Passport','Driving License') then
    raise exception 'Invalid identification type';
  end if;
  if nullif(trim(p_id_number), '') is null or length(trim(p_id_number)) > 100 then
    raise exception 'Identification number is required';
  end if;
  v_contact := coalesce(nullif(trim(p_phone), ''), nullif(trim(p_guardian_contact), ''));
  if v_contact is null or v_contact !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'A valid mobile number with country code is required (or a guardian contact for dependants)';
  end if;
  if nullif(trim(p_citizenship_iso), '') is null
     or not exists (select 1 from public.countries where iso_alpha2 = upper(trim(p_citizenship_iso)) and active) then
    raise exception 'Citizenship country is required and must be a known country';
  end if;
  if nullif(trim(p_residence_iso), '') is null
     or not exists (select 1 from public.countries where iso_alpha2 = upper(trim(p_residence_iso)) and active) then
    raise exception 'Country of residence is required and must be a known country';
  end if;
  if nullif(trim(p_email), '') is not null
     and trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email address is not valid';
  end if;
  if upper(trim(p_residence_iso)) = 'TZ' then
    if nullif(trim(p_region), '') is null or nullif(trim(p_district), '') is null or nullif(trim(p_council), '') is null then
      raise exception 'Tanzanian residence requires region, district and council';
    end if;
    select id into v_region_id from public.geographic_jurisdictions
      where level = 'REGION' and lower(name) = lower(trim(p_region)) and active;
    if not found then raise exception 'Region is not a recognised Tanzanian region'; end if;
    select id into v_district_id from public.geographic_jurisdictions
      where level = 'DISTRICT' and lower(name) = lower(trim(p_district)) and parent_id = v_region_id and active;
    if not found then raise exception 'District does not belong to the selected region'; end if;
    select id into v_council_id from public.geographic_jurisdictions
      where level = 'COUNCIL' and lower(name) = lower(trim(p_council)) and parent_id = v_district_id and active;
    if not found then raise exception 'Council does not belong to the selected district'; end if;
    if nullif(trim(p_ward), '') is not null
       and not exists (select 1 from public.geographic_jurisdictions where level = 'WARD' and lower(name) = lower(trim(p_ward)) and parent_id = v_council_id and active) then
      raise exception 'Ward does not belong to the selected council';
    end if;
  end if;
end $$;
revoke all on function private.validate_guest_payload(text,text,text,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;

-- 11. Multi-guest check-in: creates the stay + every guest assignment + optional
--     initial payment atomically. Capacity enforced against room.max_occupancy.
create or replace function public.check_in_multi_guest(
  p_room uuid, p_nights integer, p_guests jsonb,
  p_amount bigint, p_method text,
  p_checkin_request uuid, p_payment_request uuid
) returns table(stay_id uuid, payment_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_stay_id uuid;
  v_payment_id uuid;
  v_existing public.stays;
  v_existing_payment uuid;
  v_count integer;
  v_idx integer;
  v_g jsonb;
  v_guest_id uuid;
  v_rel text;
  v_charge_total bigint;
begin
  if p_checkin_request is null then raise exception 'Check-in request id is required'; end if;
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into v_existing from public.stays where request_id = p_checkin_request;
  if found then
    if v_existing.room_id = p_room and v_existing.created_by = auth.uid() and v_existing.nights = p_nights then
      select id into v_existing_payment from public.payments where request_id = p_payment_request;
      return query select v_existing.id, v_existing_payment;
      return;
    end if;
    raise exception 'Request id was already used';
  end if;

  if v_room.status <> 'Available' or p_nights not between 1 and 365 then
    raise exception 'Invalid check-in';
  end if;
  if jsonb_typeof(p_guests) <> 'array' or jsonb_array_length(p_guests) < 1 then
    raise exception 'At least one guest is required';
  end if;
  v_count := jsonb_array_length(p_guests);
  if v_count > v_room.max_occupancy then
    raise exception 'Guest count exceeds the room capacity of %', v_room.max_occupancy;
  end if;
  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room.id and r.status = 'CONFIRMED'
      and r.check_in < now() + make_interval(days => p_nights)
      and r.expected_out > now()
  ) then
    raise exception 'Room is reserved during the requested stay';
  end if;

  v_charge_total := v_room.additional_guest_charge * (v_count - 1) * p_nights;

  -- primary guest (first element) + the stay
  v_g := p_guests->0;
  perform private.validate_guest_payload(
    v_g->>'full_name', v_g->>'phone', v_g->>'id_type', v_g->>'id_number',
    v_g->>'citizenship_iso', v_g->>'residence_iso',
    v_g->>'region', v_g->>'district', v_g->>'council', v_g->>'ward',
    v_g->>'email', v_g->>'guardian_contact');
  insert into public.guests(lodge_id, full_name, phone, id_type, id_number,
      residence, nationality, purpose, email, id_issuing_country, residence_country,
      residence_region, residence_district, residence_council, residence_ward,
      guardian_contact, relationship_to_primary)
    values (v_room.lodge_id, trim(v_g->>'full_name'),
      nullif(trim(v_g->>'phone'), ''), v_g->>'id_type', trim(v_g->>'id_number'),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'residence_iso'))),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'citizenship_iso'))),
      nullif(trim(v_g->>'purpose'), ''), nullif(trim(v_g->>'email'), ''),
      upper(trim(v_g->>'citizenship_iso')), upper(trim(v_g->>'residence_iso')),
      nullif(trim(v_g->>'region'), ''), nullif(trim(v_g->>'district'), ''),
      nullif(trim(v_g->>'council'), ''), nullif(trim(v_g->>'ward'), ''),
      nullif(trim(v_g->>'guardian_contact'), ''),
      nullif(trim(v_g->>'relationship'), ''))
    returning id into v_guest_id;
  insert into public.stays(lodge_id, room_id, guest_id, expected_out, rate, nights,
      created_by, request_id, additional_guest_charge_total, guest_count_at_checkin)
    values (v_room.lodge_id, v_room.id, v_guest_id,
      now() + make_interval(days => p_nights), v_room.rate, p_nights, auth.uid(), p_checkin_request,
      v_charge_total, v_count)
    returning id into v_stay_id;
  insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, relationship, checked_in_at, created_by)
    values (v_room.lodge_id, v_stay_id, v_guest_id, true, null, now(), auth.uid());

  -- accompanying guests
  for v_idx in 1..v_count - 1 loop
    v_g := p_guests->v_idx;
    perform private.validate_guest_payload(
      v_g->>'full_name', v_g->>'phone', v_g->>'id_type', v_g->>'id_number',
      v_g->>'citizenship_iso', v_g->>'residence_iso',
      v_g->>'region', v_g->>'district', v_g->>'council', v_g->>'ward',
      v_g->>'email', v_g->>'guardian_contact');
    v_rel := nullif(trim(v_g->>'relationship'), '');
    insert into public.guests(lodge_id, full_name, phone, id_type, id_number,
        residence, nationality, purpose, email, id_issuing_country, residence_country,
        residence_region, residence_district, residence_council, residence_ward,
        guardian_contact, relationship_to_primary)
      values (v_room.lodge_id, trim(v_g->>'full_name'),
        nullif(trim(v_g->>'phone'), ''), v_g->>'id_type', trim(v_g->>'id_number'),
        (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'residence_iso'))),
        (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'citizenship_iso'))),
        nullif(trim(v_g->>'purpose'), ''), nullif(trim(v_g->>'email'), ''),
        upper(trim(v_g->>'citizenship_iso')), upper(trim(v_g->>'residence_iso')),
        nullif(trim(v_g->>'region'), ''), nullif(trim(v_g->>'district'), ''),
        nullif(trim(v_g->>'council'), ''), nullif(trim(v_g->>'ward'), ''),
        nullif(trim(v_g->>'guardian_contact'), ''),
        v_rel)
      returning id into v_guest_id;
    insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, relationship, checked_in_at, created_by)
      values (v_room.lodge_id, v_stay_id, v_guest_id, false, v_rel, now(), auth.uid());
  end loop;

  update public.rooms set status = 'Occupied' where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_room.lodge_id, auth.uid(), 'MULTI_GUEST_CHECK_IN', v_stay_id);

  if p_amount is not null and p_amount > 0 then
    if nullif(trim(p_method), '') is null then raise exception 'Payment method is required'; end if;
    v_payment_id := public.record_payment(v_stay_id, p_amount, p_method, p_payment_request);
  end if;
  return query select v_stay_id, v_payment_id;
end $$;
revoke all on function public.check_in_multi_guest(uuid,integer,jsonb,bigint,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.check_in_multi_guest(uuid,integer,jsonb,bigint,text,uuid,uuid) to authenticated;

-- 12. Add an accompanying guest to an existing active stay (no new booking).
--     Capacity enforced under a room lock so concurrent additions cannot exceed it.
create or replace function public.add_guest_to_stay(p_stay uuid, p_guest jsonb, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_room public.rooms;
  v_guest_id uuid;
  v_sg_id uuid;
  v_active_count integer;
  v_g jsonb;
  v_rel text;
begin
  if p_request is null then raise exception 'Request id is required'; end if;
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_stay.check_out is not null then raise exception 'Cannot add a guest to a checked-out stay'; end if;
  select * into v_room from public.rooms where id = v_stay.room_id for update;
  select count(*) into v_active_count from public.stay_guests
    where stay_id = v_stay.id and checked_out_at is null;
  if v_active_count >= v_room.max_occupancy then
    raise exception 'Room capacity of % has been reached', v_room.max_occupancy;
  end if;
  select id into v_sg_id from public.stay_guests where request_id = p_request;
  if found then return v_sg_id; end if;

  v_g := p_guest;
  perform private.validate_guest_payload(
    v_g->>'full_name', v_g->>'phone', v_g->>'id_type', v_g->>'id_number',
    v_g->>'citizenship_iso', v_g->>'residence_iso',
    v_g->>'region', v_g->>'district', v_g->>'council', v_g->>'ward',
    v_g->>'email', v_g->>'guardian_contact');
  v_rel := nullif(trim(v_g->>'relationship'), '');
  insert into public.guests(lodge_id, full_name, phone, id_type, id_number,
      residence, nationality, purpose, email, id_issuing_country, residence_country,
      residence_region, residence_district, residence_council, residence_ward,
      guardian_contact, relationship_to_primary)
    values (v_stay.lodge_id, trim(v_g->>'full_name'),
      nullif(trim(v_g->>'phone'), ''), v_g->>'id_type', trim(v_g->>'id_number'),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'residence_iso'))),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'citizenship_iso'))),
      nullif(trim(v_g->>'purpose'), ''), nullif(trim(v_g->>'email'), ''),
      upper(trim(v_g->>'citizenship_iso')), upper(trim(v_g->>'residence_iso')),
      nullif(trim(v_g->>'region'), ''), nullif(trim(v_g->>'district'), ''),
      nullif(trim(v_g->>'council'), ''), nullif(trim(v_g->>'ward'), ''),
      nullif(trim(v_g->>'guardian_contact'), ''),
      v_rel)
    returning id into v_guest_id;
  insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, relationship, checked_in_at, created_by, request_id)
    values (v_stay.lodge_id, v_stay.id, v_guest_id, false, v_rel, now(), auth.uid(), p_request)
    returning id into v_sg_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'GUEST_ADDED_TO_STAY', v_sg_id);
  return v_sg_id;
end $$;
revoke all on function public.add_guest_to_stay(uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.add_guest_to_stay(uuid,jsonb,uuid) to authenticated;

-- 13. Check out a single guest. The primary cannot leave while other active
--     guests remain (reassign first). Whole-stay checkout closes the rest.
create or replace function public.checkout_guest(p_stay_guest uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sg public.stay_guests;
  v_others integer;
begin
  select * into v_sg from public.stay_guests where id = p_stay_guest for update;
  if not found or not private.allowed(v_sg.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_sg.checked_out_at is not null then return; end if;
  if v_sg.is_primary then
    select count(*) into v_others from public.stay_guests
      where stay_id = v_sg.stay_id and checked_out_at is null and id <> v_sg.id;
    if v_others > 0 then
      raise exception 'Reassign the primary guest before checking out the current primary';
    end if;
  end if;
  update public.stay_guests set checked_out_at = now() where id = v_sg.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_sg.lodge_id, auth.uid(), 'GUEST_CHECKED_OUT', v_sg.id);
end $$;
revoke all on function public.checkout_guest(uuid) from public, anon, authenticated;
grant execute on function public.checkout_guest(uuid) to authenticated;

-- 14. Reassign the primary guest of an active stay (exactly one invariant kept).
create or replace function public.reassign_primary_guest(p_stay uuid, p_new_guest_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_target public.stay_guests;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into v_target from public.stay_guests
    where stay_id = p_stay and guest_id = p_new_guest_id and checked_out_at is null for update;
  if not found then
    raise exception 'The selected guest is not an active member of this stay';
  end if;
  if v_target.is_primary then return; end if;
  update public.stay_guests set is_primary = false
    where stay_id = p_stay and is_primary and checked_out_at is null;
  update public.stay_guests set is_primary = true where id = v_target.id;
  update public.stays set guest_id = p_new_guest_id where id = p_stay;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'PRIMARY_GUEST_REASSIGNED', v_target.id);
end $$;
revoke all on function public.reassign_primary_guest(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reassign_primary_guest(uuid,uuid) to authenticated;

-- 15. Room transfer: preserves guest associations + payment history (the stay
--     row moves rooms). Rate is preserved by default; an explicit new rate is
--     required to change it (never silently overwritten).
create or replace function public.transfer_room(p_stay uuid, p_to_room uuid, p_new_rate bigint, p_reason text, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_from public.rooms;
  v_to public.rooms;
  v_rate_after bigint;
  v_transfer_id uuid;
  v_existing public.stay_transfers;
begin
  if p_request is null then raise exception 'Request id is required'; end if;
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_stay.check_out is not null then raise exception 'Cannot transfer a checked-out stay'; end if;
  select * into v_from from public.rooms where id = v_stay.room_id for update;
  select * into v_to from public.rooms where id = p_to_room for update;
  if not found or v_to.lodge_id <> v_stay.lodge_id then
    raise exception 'Target room does not belong to this lodge';
  end if;
  if v_to.id = v_from.id then raise exception 'Target room is the same as the current room'; end if;
  if v_to.status <> 'Available' then raise exception 'Target room is not available'; end if;
  if p_new_rate is not null then
    if p_new_rate <= 0 then raise exception 'New rate must be positive'; end if;
    v_rate_after := p_new_rate;
  else
    v_rate_after := v_stay.rate;
  end if;
  if exists (
    select 1 from public.reservations r
    where r.room_id = v_to.id and r.status = 'CONFIRMED'
      and r.check_in < v_stay.expected_out and r.expected_out > now()
  ) or exists (
    select 1 from public.stays s
    where s.room_id = v_to.id and s.check_out is null and s.id <> v_stay.id
  ) then
    raise exception 'Target room is reserved or occupied for the remaining stay';
  end if;
  select * into v_existing from public.stay_transfers where request_id = p_request;
  if found then return v_existing.id; end if;

  update public.stays set room_id = v_to.id, rate = v_rate_after where id = v_stay.id;
  update public.rooms set status = 'Occupied' where id = v_to.id;
  update public.rooms set status = 'Needs Cleaning' where id = v_from.id;
  insert into public.stay_transfers(lodge_id, stay_id, from_room_id, to_room_id, rate_before, rate_after, reason, created_by, request_id)
    values (v_stay.lodge_id, v_stay.id, v_from.id, v_to.id, v_stay.rate, v_rate_after, nullif(trim(p_reason), ''), auth.uid(), p_request)
    returning id into v_transfer_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'ROOM_TRANSFERRED', v_transfer_id);
  return v_transfer_id;
end $$;
revoke all on function public.transfer_room(uuid,uuid,bigint,text,uuid) from public, anon, authenticated;
grant execute on function public.transfer_room(uuid,uuid,bigint,text,uuid) to authenticated;

-- 16. Refund workflow completion: reject (LODGE_OWNER) and settle (LODGE_OWNER).
create or replace function public.reject_refund(p_refund uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_refund public.refunds;
begin
  select * into v_refund from public.refunds where id = p_refund for update;
  if not found or not private.allowed(v_refund.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then raise exception 'A rejection reason is required'; end if;
  if v_refund.status = 'REJECTED' then return; end if;
  if v_refund.status <> 'REQUESTED' then raise exception 'Only requested refunds can be rejected'; end if;
  update public.refunds set status = 'REJECTED', updated_at = now() where id = v_refund.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_refund.lodge_id, auth.uid(), 'REFUND_REJECTED', v_refund.id);
end $$;
revoke all on function public.reject_refund(uuid,text) from public, anon, authenticated;
grant execute on function public.reject_refund(uuid,text) to authenticated;

create or replace function public.settle_refund(p_refund uuid, p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_refund public.refunds;
begin
  if p_request is null then raise exception 'Request id is required'; end if;
  select * into v_refund from public.refunds where id = p_refund for update;
  if not found or not private.allowed(v_refund.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_refund.status = 'SETTLED' then return; end if;
  if v_refund.status <> 'AUTHORIZED' then raise exception 'Only authorized refunds can be settled'; end if;
  update public.refunds set status = 'SETTLED', updated_at = now() where id = v_refund.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_refund.lodge_id, auth.uid(), 'REFUND_SETTLED', v_refund.id);
end $$;
revoke all on function public.settle_refund(uuid,uuid) from public, anon, authenticated;
grant execute on function public.settle_refund(uuid,uuid) to authenticated;

-- 17. record_payment: redefined with durable idempotency via payment_attempts.
--     Same signature/behavior for the happy paths; adds recovery semantics.
create or replace function public.record_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_payment_id uuid;
  v_paid bigint;
  v_booked bigint;
  v_attempt public.payment_attempts;
  v_fingerprint text;
begin
  if p_request is null then raise exception 'Payment request id is required'; end if;
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  v_fingerprint := md5(v_stay.id::text || ':' || coalesce(p_amount, 0)::text || ':' || coalesce(p_method, ''));
  v_booked := v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total, 0);

  select * into v_attempt from public.payment_attempts where request_id = p_request;
  if found then
    if v_attempt.lodge_id <> v_stay.lodge_id or v_attempt.stay_id <> v_stay.id
       or v_attempt.amount <> p_amount or v_attempt.fingerprint <> v_fingerprint then
      raise exception 'Request id was already used with different parameters';
    end if;
    if v_attempt.status = 'SETTLED' then return v_attempt.payment_id; end if;
    if v_attempt.status = 'REJECTED' then
      raise exception 'A previous attempt with this request id was rejected; use a new request id';
    end if;
    select id into v_payment_id from public.payments where request_id = p_request;
    if v_payment_id is not null then
      update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
        where request_id = p_request;
      return v_payment_id;
    end if;
  else
    insert into public.payment_attempts(request_id, lodge_id, stay_id, amount, method, fingerprint, status, created_by)
      values (p_request, v_stay.lodge_id, v_stay.id, p_amount, p_method, v_fingerprint, 'PENDING', auth.uid());
  end if;

  select id into v_payment_id from public.payments where request_id = p_request;
  if v_payment_id is not null then
    update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
      where request_id = p_request;
    return v_payment_id;
  end if;

  if p_amount is null or p_amount <= 0 then raise exception 'Invalid payment amount'; end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  if v_paid + p_amount > v_booked then raise exception 'Invalid payment amount'; end if;

  insert into public.payments(lodge_id, stay_id, amount, method, received_by, request_id)
    values (v_stay.lodge_id, v_stay.id, p_amount, p_method, auth.uid(), p_request)
    returning id into v_payment_id;
  update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
    where request_id = p_request;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'PAYMENT', v_payment_id);
  return v_payment_id;
end $$;
revoke all on function public.record_payment(uuid,bigint,text,uuid) from public, anon, authenticated;
grant execute on function public.record_payment(uuid,bigint,text,uuid) to authenticated;

-- 18. recover_payment: durable recovery after refresh/network loss. Returns the
--     attempt state; resolves an unresolved PENDING attempt safely (no duplicate).
create or replace function public.recover_payment(p_request uuid)
returns table(request_id uuid, status text, payment_id uuid, amount bigint, method text, stay_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.payment_attempts;
  v_payment uuid;
begin
  if p_request is null then return; end if;
  -- alias the tables so the WHERE columns are not ambiguous with the OUT
  -- parameter names (request_id, status, payment_id, ...) of this function.
  select * into v_attempt from public.payment_attempts pa where pa.request_id = p_request;
  if not found then return; end if;
  if not private.allowed(v_attempt.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_attempt.status = 'PENDING' then
    select id into v_payment from public.payments pm where pm.request_id = p_request;
    if v_payment is not null then
      update public.payment_attempts as pa set status = 'SETTLED', payment_id = v_payment, settled_at = now()
        where pa.request_id = p_request;
      v_attempt.status := 'SETTLED'; v_attempt.payment_id := v_payment;
    else
      update public.payment_attempts as pa set status = 'REJECTED', error = 'unresolved pending, no payment', settled_at = now()
        where pa.request_id = p_request;
      v_attempt.status := 'REJECTED';
    end if;
  end if;
  return query select v_attempt.request_id, v_attempt.status, v_attempt.payment_id,
    v_attempt.amount, v_attempt.method, v_attempt.stay_id;
end $$;
revoke all on function public.recover_payment(uuid) from public, anon, authenticated;
grant execute on function public.recover_payment(uuid) to authenticated;

-- 19. check_out: redefined to close all remaining active guest assignments
--     together (authorized whole-stay checkout) before freeing the room.
create or replace function public.check_out(p_stay uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_stay public.stays;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_stay.check_out is not null then return; end if;
  update public.stay_guests set checked_out_at = now()
    where stay_id = v_stay.id and checked_out_at is null;
  update public.stays set check_out = now() where id = v_stay.id;
  update public.rooms set status = 'Needs Cleaning' where id = v_stay.room_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'CHECK_OUT', v_stay.id);
end $$;
revoke all on function public.check_out(uuid) from public, anon, authenticated;
grant execute on function public.check_out(uuid) to authenticated;

-- 20. create_internal_receipt: redefined to write immutable snapshots.
create or replace function public.create_internal_receipt(p_payment uuid, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_payment public.payments;
  v_receipt_id uuid;
  v_existing public.receipts;
  v_stay public.stays;
  v_guest public.guests;
  v_room public.rooms;
  v_total_paid bigint;
  v_outstanding bigint;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then raise exception 'Request id is required'; end if;

  select * into v_existing from public.receipts where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.created_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;
  select * into v_existing from public.receipts where payment_id = v_payment.id;
  if found then return v_existing.id; end if;

  select * into v_stay from public.stays where id = v_payment.stay_id;
  select * into v_guest from public.guests where id = v_stay.guest_id;
  select * into v_room from public.rooms where id = v_stay.room_id;
  select coalesce(sum(amount), 0) into v_total_paid from public.payments where stay_id = v_stay.id;
  v_outstanding := v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total, 0) - v_total_paid;

  insert into public.receipts(lodge_id, payment_id, receipt_code, created_by, request_id,
      guest_name_snapshot, room_number_snapshot, amount_snapshot, method_snapshot,
      rate_snapshot, nights_snapshot, check_in_snapshot, expected_out_snapshot,
      total_paid_at_issuance, outstanding_at_issuance, classification)
    values (v_payment.lodge_id, v_payment.id, 'INTERNAL-' || gen_random_uuid()::text, auth.uid(), p_request,
      v_guest.full_name, v_room.number, v_payment.amount, v_payment.method,
      v_stay.rate, v_stay.nights, v_stay.check_in, v_stay.expected_out,
      v_total_paid, v_outstanding, 'INTERNAL_ONLY')
    returning id into v_receipt_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_payment.lodge_id, auth.uid(), 'INTERNAL_RECEIPT_CREATED', v_receipt_id);
  return v_receipt_id;
end $$;
revoke all on function public.create_internal_receipt(uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_internal_receipt(uuid,uuid) to authenticated;

-- 21. recover_receipt: safe idempotent receipt recovery (delegates to the
--     idempotent create_internal_receipt).
create or replace function public.recover_receipt(p_payment uuid, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  return public.create_internal_receipt(p_payment, p_request);
end $$;
revoke all on function public.recover_receipt(uuid,uuid) from public, anon, authenticated;
grant execute on function public.recover_receipt(uuid,uuid) to authenticated;

-- 22. configure_room_capacity (LODGE_OWNER): max occupancy + additional charge.
create or replace function public.configure_room_capacity(p_room uuid, p_max_occupancy integer, p_additional_guest_charge bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_max_occupancy is null or p_max_occupancy not between 1 and 20 then
    raise exception 'Maximum occupancy must be between 1 and 20';
  end if;
  if p_additional_guest_charge is null or p_additional_guest_charge < 0 then
    raise exception 'Additional guest charge cannot be negative';
  end if;
  update public.rooms set max_occupancy = p_max_occupancy, additional_guest_charge = p_additional_guest_charge
    where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_room.lodge_id, auth.uid(), 'ROOM_CAPACITY_CONFIGURED', v_room.id);
end $$;
revoke all on function public.configure_room_capacity(uuid,integer,bigint) from public, anon, authenticated;
grant execute on function public.configure_room_capacity(uuid,integer,bigint) to authenticated;

-- 23. calculate_outstanding_balance: include the agreed additional-guest total.
create or replace function public.calculate_outstanding_balance(p_stay uuid)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_paid bigint;
begin
  select * into v_stay from public.stays where id = p_stay;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  return v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total, 0) - v_paid;
end $$;
revoke all on function public.calculate_outstanding_balance(uuid) from public, anon, authenticated;
grant execute on function public.calculate_outstanding_balance(uuid) to authenticated;

-- 24. Reception dashboard: server-side aggregates over the authorized lodge.
create or replace function public.get_reception_dashboard()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lodge uuid;
  v_today date := current_date;
  v_open_shift jsonb;
begin
  select lodge_id into v_lodge from public.profiles where user_id = auth.uid() and role = 'RECEPTIONIST';
  if v_lodge is null or not private.allowed(v_lodge, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select to_jsonb(t) into v_open_shift from (
    select id, opening_cash, opened_at, closed_at, expected_cash, counted_cash, difference
    from public.staff_shifts
    where lodge_id = v_lodge and user_id = auth.uid() and closed_at is null
    order by opened_at desc limit 1
  ) t;
  return jsonb_build_object(
    'lodge_id', v_lodge,
    'rooms', (select count(*) from public.rooms where lodge_id = v_lodge),
    'available', (select count(*) from public.rooms where lodge_id = v_lodge and status = 'Available'),
    'occupied', (select count(*) from public.rooms where lodge_id = v_lodge and status = 'Occupied'),
    'cleaning', (select count(*) from public.rooms where lodge_id = v_lodge and status = 'Needs Cleaning'),
    'maintenance', (select count(*) from public.rooms where lodge_id = v_lodge and status = 'Maintenance'),
    'reserved', (select count(distinct r.room_id) from public.reservations r
      where r.lodge_id = v_lodge and r.status = 'CONFIRMED' and r.check_in > now()),
    'active_stays', (select count(*) from public.stays where lodge_id = v_lodge and check_out is null),
    'current_guests', (select count(*) from public.stay_guests where lodge_id = v_lodge and checked_out_at is null),
    'arrivals_today', (select count(*) from public.stays where lodge_id = v_lodge and check_in::date = v_today),
    'departures_today', (select count(*) from public.stays where lodge_id = v_lodge and expected_out::date = v_today and check_out is null),
    'booked_revenue_today', coalesce((select sum(rate * nights + coalesce(additional_guest_charge_total, 0))
      from public.stays where lodge_id = v_lodge and check_in::date = v_today), 0),
    'payments_collected_today', coalesce((select sum(amount) from public.payments
      where lodge_id = v_lodge and received_at::date = v_today), 0),
    'outstanding_balances', coalesce((select sum(s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0)
      - coalesce((select sum(p.amount) from public.payments p where p.stay_id = s.id), 0))
      from public.stays s where s.lodge_id = v_lodge and s.check_out is null), 0),
    'shift', v_open_shift
  );
end $$;
revoke all on function public.get_reception_dashboard() from public, anon, authenticated;
grant execute on function public.get_reception_dashboard() to authenticated;

-- 25. Guest register search with server-side filtering + pagination.
create or replace function public.search_guests(p_query text, p_filters jsonb, p_limit integer, p_offset integer)
returns table(
  id uuid, lodge_id uuid, full_name text, phone text, citizenship text,
  residence_country text, id_type text, id_number text, stay_id uuid,
  room_number text, is_primary boolean, is_active boolean, created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  v_lodge uuid;
  v_active text;
  v_role_filter text;
begin
  select lodge_id into v_lodge from public.profiles where user_id = auth.uid() and role = 'RECEPTIONIST';
  if v_lodge is null or not private.allowed(v_lodge, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  v_active := p_filters->>'active';
  v_role_filter := p_filters->>'role';
  return query
    select g.id, g.lodge_id, g.full_name, g.phone,
      g.nationality, g.residence_country, g.id_type, g.id_number,
      sg.stay_id, rm.number, sg.is_primary,
      (sg.checked_out_at is null) as is_active,
      g.created_at
    from public.guests g
    left join public.stay_guests sg on sg.guest_id = g.id and sg.lodge_id = g.lodge_id
    left join public.stays s on s.id = sg.stay_id
    left join public.rooms rm on rm.id = s.room_id
    where g.lodge_id = v_lodge
      and (p_query is null or nullif(trim(p_query), '') is null
        or g.full_name ilike '%' || trim(p_query) || '%'
        or g.phone ilike '%' || trim(p_query) || '%'
        or g.id_number ilike '%' || trim(p_query) || '%')
      and (p_filters->>'citizenship' is null or g.nationality = p_filters->>'citizenship')
      and (p_filters->>'from_date' is null or g.created_at >= (p_filters->>'from_date')::timestamptz)
      and (p_filters->>'to_date' is null or g.created_at <= (p_filters->>'to_date')::timestamptz)
      and (v_active is null
        or (v_active = 'true' and sg.checked_out_at is null)
        or (v_active = 'false' and sg.checked_out_at is not null))
      and (v_role_filter is null
        or (v_role_filter = 'primary' and sg.is_primary)
        or (v_role_filter = 'accompanying' and sg.is_primary = false))
    order by g.created_at desc
    limit coalesce(p_limit, 50) offset coalesce(p_offset, 0);
end $$;
revoke all on function public.search_guests(text,jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.search_guests(text,jsonb,integer,integer) to authenticated;

-- 26. Stay guests, payment history, receipt detail, payment collection views.
create or replace function public.get_stay_guests(p_stay uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_stay public.stays;
begin
  select * into v_stay from public.stays where id = p_stay;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'stay_guest_id', sg.id, 'guest_id', g.id, 'full_name', g.full_name, 'phone', g.phone,
      'email', g.email, 'citizenship', g.nationality, 'residence_country', g.residence_country,
      'id_type', g.id_type, 'id_number', g.id_number, 'is_primary', sg.is_primary,
      'relationship', sg.relationship, 'checked_in_at', sg.checked_in_at,
      'checked_out_at', sg.checked_out_at
    ) order by sg.is_primary desc, sg.checked_in_at), '[]'::jsonb)
    from public.stay_guests sg
    join public.guests g on g.id = sg.guest_id and g.lodge_id = sg.lodge_id
    where sg.stay_id = p_stay);
end $$;
revoke all on function public.get_stay_guests(uuid) from public, anon, authenticated;
grant execute on function public.get_stay_guests(uuid) to authenticated;

create or replace function public.get_payment_history(p_stay uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_stay public.stays;
begin
  select * into v_stay from public.stays where id = p_stay;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'payment_id', p.id, 'amount', p.amount, 'method', p.method, 'received_at', p.received_at,
      'received_by', p.received_by,
      'receipt_id', (select r.id from public.receipts r where r.payment_id = p.id)
    ) order by p.received_at), '[]'::jsonb)
    from public.payments p where p.stay_id = p_stay);
end $$;
revoke all on function public.get_payment_history(uuid) from public, anon, authenticated;
grant execute on function public.get_payment_history(uuid) to authenticated;

create or replace function public.get_receipt_detail(p_receipt uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_receipt public.receipts;
begin
  select * into v_receipt from public.receipts where id = p_receipt;
  if not found or not private.allowed(v_receipt.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', v_receipt.id, 'receipt_code', v_receipt.receipt_code, 'classification', v_receipt.classification,
    'status', v_receipt.status, 'created_at', v_receipt.created_at, 'created_by', v_receipt.created_by,
    'payment_id', v_receipt.payment_id, 'lodge_id', v_receipt.lodge_id,
    'guest_name', v_receipt.guest_name_snapshot, 'room_number', v_receipt.room_number_snapshot,
    'amount', v_receipt.amount_snapshot, 'method', v_receipt.method_snapshot,
    'rate', v_receipt.rate_snapshot, 'nights', v_receipt.nights_snapshot,
    'check_in', v_receipt.check_in_snapshot, 'expected_out', v_receipt.expected_out_snapshot,
    'total_paid_at_issuance', v_receipt.total_paid_at_issuance,
    'outstanding_at_issuance', v_receipt.outstanding_at_issuance,
    'note', 'INTERNAL RECEIPT — NOT AN OFFICIAL TRA FISCAL RECEIPT'
  );
end $$;
revoke all on function public.get_receipt_detail(uuid) from public, anon, authenticated;
grant execute on function public.get_receipt_detail(uuid) to authenticated;

create or replace function public.get_payment_collection(p_limit integer, p_offset integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lodge uuid;
  v_summary jsonb;
begin
  select lodge_id into v_lodge from public.profiles where user_id = auth.uid() and role = 'RECEPTIONIST';
  if v_lodge is null or not private.allowed(v_lodge, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total_outstanding', coalesce(sum(greatest(s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0)
      - coalesce((select sum(p.amount) from public.payments p where p.stay_id = s.id), 0), 0)), 0),
    'total_collected', coalesce(sum((select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)), 0),
    'unpaid', count(*) filter (where (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id) = 0),
    'partial', count(*) filter (where (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)
      between 1 and s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0) - 1),
    'fully_paid', count(*) filter (where (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)
      >= s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0)),
    'overpaid', count(*) filter (where (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)
      > s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0))
  ) into v_summary
  from public.stays s where s.lodge_id = v_lodge and s.check_out is null;

  return jsonb_build_object(
    'summary', v_summary,
    'rows', coalesce((select jsonb_agg(row_to_json(t)) from (
      select s.id as stay_id, rm.number as room_number, g.full_name as primary_guest,
        s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0) as booked,
        coalesce((select sum(p.amount) from public.payments p where p.stay_id = s.id), 0) as paid,
        s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0)
          - coalesce((select sum(p.amount) from public.payments p where p.stay_id = s.id), 0) as outstanding,
        case
          when (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)
            > s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0) then 'OVERPAID'
          when (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id)
            >= s.rate * s.nights + coalesce(s.additional_guest_charge_total, 0) then 'FULLY_PAID'
          when (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id) = 0 then 'UNPAID'
          else 'PARTIAL'
        end as status
      from public.stays s
      left join public.rooms rm on rm.id = s.room_id
      left join public.guests g on g.id = s.guest_id
      where s.lodge_id = v_lodge and s.check_out is null
      order by outstanding desc
      limit coalesce(p_limit, 50) offset coalesce(p_offset, 0)
    ) t), '[]'::jsonb)
  );
end $$;
revoke all on function public.get_payment_collection(integer,integer) from public, anon, authenticated;
grant execute on function public.get_payment_collection(integer,integer) to authenticated;
