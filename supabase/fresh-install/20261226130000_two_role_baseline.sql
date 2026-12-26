-- Fresh two-role production installation. Replaces ONLY the known empty partial bootstrap.
-- Never run against an existing lodge database. Historical upgrade files remain separate.

set local search_path = public, extensions;
set local check_function_bodies = off;
do $guard$
declare r record; n bigint;
begin
 for r in select schemaname,tablename from pg_tables where schemaname in ('public','private') loop
   if (r.schemaname||'.'||r.tablename) not in ('public.lodges','public.profiles','public.rooms','public.guests','public.stays','public.payments','public.audit_logs','public.returns','public.statutory_rates','public.inspections','public.integration_events','public.staff_members','public.reservations','public.reservation_contacts','public.stay_extensions','public.room_tasks','public.payment_adjustments','public.refunds','public.receipts','public.staff_shifts','public.expenses','public.revenue_ledger','public.municipal_levy_assessments','public.municipal_levy_collections','public.compliance_records','public.audit_notices','public.notifications','public.lodge_documents','private.system_settings') then raise exception 'Not an empty known bootstrap: %',r.tablename; end if;
   execute format('select count(*) from %I.%I',r.schemaname,r.tablename) into n;
   if n <> 0 then raise exception 'Refusing to replace nonempty app relation: %',r.tablename; end if;
 end loop;
end $guard$;
drop function if exists "private"."allowed"(p_lodge uuid, p_roles portal_role[]) cascade;
drop function if exists "private"."storage_lodge_id"(p_name text) cascade;
drop function if exists "private"."touch_updated_at"() cascade;
drop function if exists "private"."write_payment_ledger_entry"() cascade;
drop function if exists "public"."authorize_refund"(p_refund uuid) cascade;
drop function if exists "public"."calculate_municipal_levy"(p_lodge uuid, p_period date, p_turnover bigint) cascade;
drop function if exists "public"."cancel_reservation"(p_reservation uuid) cascade;
drop function if exists "public"."check_in"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_request uuid) cascade;
drop function if exists "public"."check_in_with_payment"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_checkin_request uuid, p_amount bigint, p_method text, p_payment_request uuid) cascade;
drop function if exists "public"."check_out"(p_stay uuid) cascade;
drop function if exists "public"."close_staff_shift"(p_shift uuid, p_counted_cash bigint) cascade;
drop function if exists "public"."create_audit_notice"(p_lodge uuid, p_notice_type text, p_reference text, p_reason_code text) cascade;
drop function if exists "public"."create_inspection"(p_lodge uuid, p_notes text) cascade;
drop function if exists "public"."create_internal_receipt"(p_payment uuid, p_request uuid) cascade;
drop function if exists "public"."create_reservation"(p_room uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone, p_request uuid) cascade;
drop function if exists "public"."dashboard"(p_from timestamp with time zone, p_to timestamp with time zone) cascade;
drop function if exists "public"."extend_stay"(p_stay uuid, p_new_expected_out timestamp with time zone, p_request uuid) cascade;
drop function if exists "public"."mark_clean"(p_room uuid) cascade;
drop function if exists "public"."mark_notification_read"(p_notification uuid) cascade;
drop function if exists "public"."open_staff_shift"(p_opening_cash bigint, p_request uuid) cascade;
drop function if exists "public"."record_expense"(p_amount bigint, p_category text, p_description text, p_incurred_on date, p_request uuid) cascade;
drop function if exists "public"."record_payment"(p_stay uuid, p_amount bigint, p_method text, p_request uuid) cascade;
drop function if exists "public"."request_refund"(p_payment uuid, p_amount bigint, p_reason text, p_request uuid) cascade;
drop function if exists "public"."submit_return"(p_lodge uuid, p_period date, p_turnover bigint) cascade;
drop table if exists public.lodges cascade;
drop table if exists public.profiles cascade;
drop table if exists public.rooms cascade;
drop table if exists public.guests cascade;
drop table if exists public.stays cascade;
drop table if exists public.payments cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.returns cascade;
drop table if exists public.statutory_rates cascade;
drop table if exists public.inspections cascade;
drop table if exists public.integration_events cascade;
drop table if exists public.staff_members cascade;
drop table if exists public.reservations cascade;
drop table if exists public.reservation_contacts cascade;
drop table if exists public.stay_extensions cascade;
drop table if exists public.room_tasks cascade;
drop table if exists public.payment_adjustments cascade;
drop table if exists public.refunds cascade;
drop table if exists public.receipts cascade;
drop table if exists public.staff_shifts cascade;
drop table if exists public.expenses cascade;
drop table if exists public.revenue_ledger cascade;
drop table if exists public.municipal_levy_assessments cascade;
drop table if exists public.municipal_levy_collections cascade;
drop table if exists public.compliance_records cascade;
drop table if exists public.audit_notices cascade;
drop table if exists public.notifications cascade;
drop table if exists public.lodge_documents cascade;
drop table if exists private.system_settings cascade;
drop type if exists public.portal_role;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
create type public.portal_role as enum ('LODGE_OWNER','RECEPTIONIST');
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
create table "private"."guest_payment_claims"(
 "created_at" timestamp with time zone default now() not null,
 "lodge_id" uuid not null,
 "client_request" uuid not null,
 "receipt_id" uuid,
 "reviewed_by" uuid,
 "reviewed_at" timestamp with time zone,
 "id" uuid default gen_random_uuid() not null,
 "status" text default 'PENDING'::text not null,
 "request_id" uuid not null,
 "payment_id" uuid,
 "reference" text,
 "method" text not null,
 "amount" bigint not null
);
alter table "private"."guest_payment_claims" enable row level security;
revoke all on table "private"."guest_payment_claims" from public, anon, authenticated, service_role;
create table "private"."guest_self_requests"(
 "reviewed_at" timestamp with time zone,
 "stay_id" uuid,
 "quoted_rate" bigint not null,
 "id" uuid default gen_random_uuid() not null,
 "checkout_reviewed_at" timestamp with time zone,
 "checkout_requested_at" timestamp with time zone,
 "reviewed_by" uuid,
 "lodge_id" uuid not null,
 "room_id" uuid not null,
 "code_hash" bytea not null,
 "phone_hash" bytea not null,
 "details" jsonb,
 "nights" integer not null,
 "expires_at" timestamp with time zone default (now() + '02:00:00'::interval) not null,
 "created_at" timestamp with time zone default now() not null,
 "status" text default 'PENDING'::text not null
);
alter table "private"."guest_self_requests" enable row level security;
revoke all on table "private"."guest_self_requests" from public, anon, authenticated, service_role;
create table "private"."owner_registration_attempts"(
 "attempted_at" timestamp with time zone default now() not null,
 "email_hash" text not null,
 "id" bigint generated always as identity not null,
 "network_hash" text not null
);
alter table "private"."owner_registration_attempts" enable row level security;
revoke all on table "private"."owner_registration_attempts" from public, anon, authenticated, service_role;
create table "private"."system_settings"(
 "value" jsonb not null,
 "key" text not null,
 "updated_at" timestamp with time zone default now() not null
);
alter table "private"."system_settings" enable row level security;
revoke all on table "private"."system_settings" from public, anon, authenticated, service_role;
create table "public"."administrative_audit_logs"(
 "action" text not null,
 "details" jsonb default '{}'::jsonb not null,
 "id" bigint generated always as identity not null,
 "actor_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "reason" text not null,
 "target_id" text,
 "target_type" text not null
);
alter table "public"."administrative_audit_logs" enable row level security;
revoke all on table "public"."administrative_audit_logs" from public, anon, authenticated, service_role;
create table "public"."audit_logs"(
 "entity_id" uuid,
 "action" text not null,
 "actor" uuid,
 "lodge_id" uuid not null,
 "id" bigint generated always as identity not null,
 "created_at" timestamp with time zone default now() not null
);
alter table "public"."audit_logs" enable row level security;
revoke all on table "public"."audit_logs" from public, anon, authenticated, service_role;
create table "public"."countries"(
 "name" text not null,
 "active" boolean default true not null,
 "calling_code" text,
 "iso_alpha2" text not null
);
alter table "public"."countries" enable row level security;
revoke all on table "public"."countries" from public, anon, authenticated, service_role;
create table "public"."expenses"(
 "request_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "created_by" uuid not null,
 "incurred_on" date not null,
 "description" text not null,
 "category" text not null,
 "amount" bigint not null,
 "lodge_id" uuid not null
);
alter table "public"."expenses" enable row level security;
revoke all on table "public"."expenses" from public, anon, authenticated, service_role;
create table "public"."geographic_jurisdictions"(
 "active" boolean default true not null,
 "id" uuid default gen_random_uuid() not null,
 "created_at" timestamp with time zone default now() not null,
 "code" text,
 "name" text not null,
 "level" text not null,
 "parent_id" uuid
);
alter table "public"."geographic_jurisdictions" enable row level security;
revoke all on table "public"."geographic_jurisdictions" from public, anon, authenticated, service_role;
create table "public"."guests"(
 "id_type" text not null,
 "email" text,
 "id_issuing_country" text,
 "residence_country" text,
 "residence_region" text,
 "residence_district" text,
 "residence_council" text,
 "residence_ward" text,
 "guardian_contact" text,
 "relationship_to_primary" text,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "purpose" text,
 "nationality" text,
 "residence" text,
 "id_number" text not null,
 "phone" text,
 "full_name" text not null,
 "lodge_id" uuid not null
);
alter table "public"."guests" enable row level security;
revoke all on table "public"."guests" from public, anon, authenticated, service_role;
create table "public"."integration_events"(
 "provider" text not null,
 "lodge_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "status" text default 'Not Configured'::text not null,
 "id" uuid default gen_random_uuid() not null
);
alter table "public"."integration_events" enable row level security;
revoke all on table "public"."integration_events" from public, anon, authenticated, service_role;
create table "public"."lodge_documents"(
 "uploaded_by" uuid not null,
 "document_kind" text not null,
 "object_name" text not null,
 "bucket_id" text not null,
 "lodge_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null
);
alter table "public"."lodge_documents" enable row level security;
revoke all on table "public"."lodge_documents" from public, anon, authenticated, service_role;
create table "public"."lodge_memberships"(
 "created_at" timestamp with time zone default now() not null,
 "membership_role" text not null,
 "user_id" uuid not null,
 "lodge_id" uuid not null,
 "assigned_by" uuid,
 "status" text default 'ACTIVE'::text not null,
 "updated_at" timestamp with time zone default now() not null
);
alter table "public"."lodge_memberships" enable row level security;
revoke all on table "public"."lodge_memberships" from public, anon, authenticated, service_role;
create table "public"."lodge_ownership"(
 "lodge_id" uuid not null,
 "verified_by" uuid,
 "verified_at" timestamp with time zone,
 "status" text default 'ACTIVE'::text not null,
 "created_at" timestamp with time zone default now() not null,
 "owner_user_id" uuid not null
);
alter table "public"."lodge_ownership" enable row level security;
revoke all on table "public"."lodge_ownership" from public, anon, authenticated, service_role;
create table "public"."lodges"(
 "owner_name" text not null,
 "phone" text,
 "street" text,
 "id" uuid default gen_random_uuid() not null,
 "name" text not null,
 "region" text not null,
 "district" text not null,
 "council" text not null,
 "ward" text not null,
 "vrn" text,
 "tin" text,
 "status" text default 'ACTIVE'::text not null,
 "jurisdiction_id" uuid,
 "license_no" text,
 "guest_self_service_enabled" boolean default false not null,
 "guest_payment_instructions" text
);
alter table "public"."lodges" enable row level security;
revoke all on table "public"."lodges" from public, anon, authenticated, service_role;
create table "public"."monthly_lodge_summaries"(
 "booked_turnover" bigint not null,
 "collected" bigint not null,
 "refunded" bigint not null,
 "expenses" bigint not null,
 "occupied_nights" bigint not null,
 "created_at" timestamp with time zone default now() not null,
 "generated_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "declared_turnover" bigint,
 "updated_at" timestamp with time zone default now() not null,
 "lodge_id" uuid not null,
 "period" date not null,
 "rooms" bigint not null
);
alter table "public"."monthly_lodge_summaries" enable row level security;
revoke all on table "public"."monthly_lodge_summaries" from public, anon, authenticated, service_role;
create table "public"."notifications"(
 "title" text not null,
 "lodge_id" uuid,
 "user_id" uuid not null,
 "updated_at" timestamp with time zone default now() not null,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "read_at" timestamp with time zone,
 "body" text not null
);
alter table "public"."notifications" enable row level security;
revoke all on table "public"."notifications" from public, anon, authenticated, service_role;
create table "public"."payment_adjustments"(
 "status" text default 'REQUESTED'::text not null,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "reviewed_at" timestamp with time zone,
 "request_id" uuid not null,
 "reviewed_by" uuid,
 "requested_by" uuid not null,
 "reason_code" text not null,
 "amount_delta" bigint not null,
 "payment_id" uuid not null,
 "lodge_id" uuid not null
);
alter table "public"."payment_adjustments" enable row level security;
revoke all on table "public"."payment_adjustments" from public, anon, authenticated, service_role;
create table "public"."payment_attempts"(
 "request_id" uuid not null,
 "lodge_id" uuid not null,
 "method" text,
 "amount" bigint not null,
 "stay_id" uuid not null,
 "payment_id" uuid,
 "fingerprint" text not null,
 "created_at" timestamp with time zone default now() not null,
 "status" text default 'PENDING'::text not null,
 "settled_at" timestamp with time zone,
 "created_by" uuid,
 "error" text
);
alter table "public"."payment_attempts" enable row level security;
revoke all on table "public"."payment_attempts" from public, anon, authenticated, service_role;
create table "public"."payments"(
 "amount" bigint not null,
 "received_by" uuid,
 "request_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "received_at" timestamp with time zone default now() not null,
 "stay_id" uuid not null,
 "method" text not null,
 "lodge_id" uuid not null
);
alter table "public"."payments" enable row level security;
revoke all on table "public"."payments" from public, anon, authenticated, service_role;
create table "public"."profiles"(
 "updated_at" timestamp with time zone default now() not null,
 "council" text,
 "ward" text,
 "created_at" timestamp with time zone default now() not null,
 "created_by" uuid,
 "region" text,
 "district" text,
 "employee_number" text,
 "email" text,
 "email_verified" boolean default false not null,
 "phone" text,
 "full_name" text,
 "account_status" text default 'ACTIVE'::text not null,
 "lodge_id" uuid,
 "role" portal_role not null,
 "user_id" uuid not null
);
alter table "public"."profiles" enable row level security;
revoke all on table "public"."profiles" from public, anon, authenticated, service_role;
create table "public"."receipts"(
 "id" uuid default gen_random_uuid() not null,
 "classification" text default 'INTERNAL_ONLY'::text not null,
 "lodge_id" uuid not null,
 "payment_id" uuid not null,
 "receipt_code" text not null,
 "created_by" uuid not null,
 "request_id" uuid not null,
 "status" text default 'INTERNAL_ONLY'::text not null,
 "created_at" timestamp with time zone default now() not null,
 "outstanding_at_issuance" bigint,
 "total_paid_at_issuance" bigint,
 "expected_out_snapshot" timestamp with time zone,
 "check_in_snapshot" timestamp with time zone,
 "nights_snapshot" integer,
 "rate_snapshot" bigint,
 "method_snapshot" text,
 "amount_snapshot" bigint,
 "room_number_snapshot" text,
 "guest_name_snapshot" text
);
alter table "public"."receipts" enable row level security;
revoke all on table "public"."receipts" from public, anon, authenticated, service_role;
create table "public"."reference_datasets"(
 "imported_at" timestamp with time zone default now() not null,
 "source_title" text not null,
 "source_url" text not null,
 "published_at" text,
 "dataset_version" text not null,
 "coverage" jsonb not null,
 "dataset_key" text not null,
 "notes" text,
 "id" uuid default gen_random_uuid() not null
);
alter table "public"."reference_datasets" enable row level security;
revoke all on table "public"."reference_datasets" from public, anon, authenticated, service_role;
create table "public"."refunds"(
 "authorized_at" timestamp with time zone,
 "request_id" uuid not null,
 "authorized_by" uuid,
 "requested_by" uuid not null,
 "reason" text not null,
 "amount" bigint not null,
 "payment_id" uuid not null,
 "updated_at" timestamp with time zone default now() not null,
 "created_at" timestamp with time zone default now() not null,
 "status" text default 'REQUESTED'::text not null,
 "id" uuid default gen_random_uuid() not null,
 "lodge_id" uuid not null
);
alter table "public"."refunds" enable row level security;
revoke all on table "public"."refunds" from public, anon, authenticated, service_role;
create table "public"."reservation_contacts"(
 "reservation_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "phone" text,
 "guest_name" text not null,
 "lodge_id" uuid not null
);
alter table "public"."reservation_contacts" enable row level security;
revoke all on table "public"."reservation_contacts" from public, anon, authenticated, service_role;
create table "public"."reservations"(
 "created_at" timestamp with time zone default now() not null,
 "request_id" uuid not null,
 "created_by" uuid not null,
 "lodge_id" uuid not null,
 "expected_out" timestamp with time zone not null,
 "status" text default 'CONFIRMED'::text not null,
 "check_in" timestamp with time zone not null,
 "room_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "rate" bigint not null,
 "updated_at" timestamp with time zone default now() not null
);
alter table "public"."reservations" enable row level security;
revoke all on table "public"."reservations" from public, anon, authenticated, service_role;
create table "public"."revenue_ledger"(
 "recorded_at" timestamp with time zone default now() not null,
 "id" bigint generated always as identity not null,
 "lodge_id" uuid not null,
 "entry_type" text not null,
 "source_id" uuid not null,
 "amount" bigint not null
);
alter table "public"."revenue_ledger" enable row level security;
revoke all on table "public"."revenue_ledger" from public, anon, authenticated, service_role;
create table "public"."room_categories"(
 "updated_at" timestamp with time zone default now() not null,
 "max_occupancy" integer default 2 not null,
 "additional_guest_charge" bigint default 0 not null,
 "lodge_id" uuid not null,
 "name" text not null,
 "default_rate" bigint not null,
 "id" uuid default gen_random_uuid() not null,
 "active" boolean default true not null,
 "created_at" timestamp with time zone default now() not null
);
alter table "public"."room_categories" enable row level security;
revoke all on table "public"."room_categories" from public, anon, authenticated, service_role;
create table "public"."room_tasks"(
 "assigned_to" uuid,
 "updated_at" timestamp with time zone default now() not null,
 "completed_at" timestamp with time zone,
 "room_id" uuid not null,
 "created_by" uuid not null,
 "description" text not null,
 "task_type" text not null,
 "lodge_id" uuid not null,
 "request_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "status" text default 'OPEN'::text not null,
 "created_at" timestamp with time zone default now() not null
);
alter table "public"."room_tasks" enable row level security;
revoke all on table "public"."room_tasks" from public, anon, authenticated, service_role;
create table "public"."rooms"(
 "lodge_id" uuid not null,
 "rate" bigint not null,
 "id" uuid default gen_random_uuid() not null,
 "room_type" text not null,
 "additional_guest_charge" bigint default 0 not null,
 "max_occupancy" integer default 2 not null,
 "status" text default 'Available'::text not null,
 "number" text not null
);
alter table "public"."rooms" enable row level security;
revoke all on table "public"."rooms" from public, anon, authenticated, service_role;
create table "public"."staff_members"(
 "active" boolean default true not null,
 "updated_at" timestamp with time zone default now() not null,
 "created_at" timestamp with time zone default now() not null,
 "id" uuid default gen_random_uuid() not null,
 "job_title" text not null,
 "user_id" uuid not null,
 "lodge_id" uuid not null
);
alter table "public"."staff_members" enable row level security;
revoke all on table "public"."staff_members" from public, anon, authenticated, service_role;
create table "public"."staff_shifts"(
 "updated_at" timestamp with time zone default now() not null,
 "created_at" timestamp with time zone default now() not null,
 "difference" bigint,
 "lodge_id" uuid not null,
 "user_id" uuid not null,
 "closed_at" timestamp with time zone,
 "expected_cash" bigint,
 "counted_cash" bigint,
 "id" uuid default gen_random_uuid() not null,
 "opened_at" timestamp with time zone default now() not null,
 "opening_cash" bigint default 0 not null,
 "request_id" uuid not null
);
alter table "public"."staff_shifts" enable row level security;
revoke all on table "public"."staff_shifts" from public, anon, authenticated, service_role;
create table "public"."stay_extensions"(
 "created_at" timestamp with time zone default now() not null,
 "stay_id" uuid not null,
 "previous_expected_out" timestamp with time zone not null,
 "new_expected_out" timestamp with time zone not null,
 "added_nights" integer not null,
 "created_by" uuid not null,
 "request_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "lodge_id" uuid not null
);
alter table "public"."stay_extensions" enable row level security;
revoke all on table "public"."stay_extensions" from public, anon, authenticated, service_role;
create table "public"."stay_guests"(
 "created_at" timestamp with time zone default now() not null,
 "is_primary" boolean default false not null,
 "request_id" uuid,
 "checked_out_at" timestamp with time zone,
 "created_by" uuid,
 "lodge_id" uuid not null,
 "relationship" text,
 "guest_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "stay_id" uuid not null,
 "checked_in_at" timestamp with time zone default now() not null
);
alter table "public"."stay_guests" enable row level security;
revoke all on table "public"."stay_guests" from public, anon, authenticated, service_role;
create table "public"."stay_transfers"(
 "created_by" uuid not null,
 "lodge_id" uuid not null,
 "stay_id" uuid not null,
 "from_room_id" uuid not null,
 "to_room_id" uuid not null,
 "rate_before" bigint not null,
 "rate_after" bigint not null,
 "reason" text,
 "request_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "created_at" timestamp with time zone default now() not null
);
alter table "public"."stay_transfers" enable row level security;
revoke all on table "public"."stay_transfers" from public, anon, authenticated, service_role;
create table "public"."stays"(
 "overdue_flagged_at" timestamp with time zone,
 "check_out" timestamp with time zone,
 "rate" bigint not null,
 "nights" integer not null,
 "created_by" uuid,
 "request_id" uuid not null,
 "id" uuid default gen_random_uuid() not null,
 "check_in" timestamp with time zone default now() not null,
 "additional_guest_charge_total" bigint default 0 not null,
 "expected_out" timestamp with time zone not null,
 "guest_count_at_checkin" integer default 1 not null,
 "lodge_id" uuid not null,
 "room_id" uuid not null,
 "guest_id" uuid not null
);
alter table "public"."stays" enable row level security;
revoke all on table "public"."stays" from public, anon, authenticated, service_role;
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_amount_check" CHECK ((amount > 0));
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_payment_id_key" UNIQUE (payment_id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_pkey" PRIMARY KEY (id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_request_id_client_request_key" UNIQUE (request_id, client_request);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'APPROVED'::text, 'DECLINED'::text])));
alter table "private"."guest_self_requests" add constraint "guest_self_requests_code_hash_key" UNIQUE (code_hash);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_nights_check" CHECK (((nights >= 1) AND (nights <= 365)));
alter table "private"."guest_self_requests" add constraint "guest_self_requests_pkey" PRIMARY KEY (id);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'APPROVED'::text, 'DECLINED'::text, 'EXPIRED'::text])));
alter table "private"."guest_self_requests" add constraint "guest_self_requests_stay_id_key" UNIQUE (stay_id);
alter table "private"."owner_registration_attempts" add constraint "owner_registration_attempts_email_hash_check" CHECK ((email_hash ~ '^[0-9a-f]{64}$'::text));
alter table "private"."owner_registration_attempts" add constraint "owner_registration_attempts_network_hash_check" CHECK ((network_hash ~ '^[0-9a-f]{64}$'::text));
alter table "private"."owner_registration_attempts" add constraint "owner_registration_attempts_pkey" PRIMARY KEY (id);
alter table "private"."system_settings" add constraint "system_settings_key_check" CHECK (((length(TRIM(BOTH FROM key)) >= 1) AND (length(TRIM(BOTH FROM key)) <= 100)));
alter table "private"."system_settings" add constraint "system_settings_pkey" PRIMARY KEY (key);
alter table "public"."administrative_audit_logs" add constraint "administrative_audit_logs_action_check" CHECK (((length(TRIM(BOTH FROM action)) >= 1) AND (length(TRIM(BOTH FROM action)) <= 120)));
alter table "public"."administrative_audit_logs" add constraint "administrative_audit_logs_pkey" PRIMARY KEY (id);
alter table "public"."administrative_audit_logs" add constraint "administrative_audit_logs_reason_check" CHECK (((length(TRIM(BOTH FROM reason)) >= 3) AND (length(TRIM(BOTH FROM reason)) <= 500)));
alter table "public"."administrative_audit_logs" add constraint "administrative_audit_logs_target_type_check" CHECK (((length(TRIM(BOTH FROM target_type)) >= 1) AND (length(TRIM(BOTH FROM target_type)) <= 80)));
alter table "public"."audit_logs" add constraint "audit_logs_pkey" PRIMARY KEY (id);
alter table "public"."countries" add constraint "countries_iso_alpha2_check" CHECK ((char_length(iso_alpha2) = 2));
alter table "public"."countries" add constraint "countries_pkey" PRIMARY KEY (iso_alpha2);
alter table "public"."expenses" add constraint "expenses_amount_check" CHECK ((amount > 0));
alter table "public"."expenses" add constraint "expenses_category_check" CHECK (((length(TRIM(BOTH FROM category)) >= 1) AND (length(TRIM(BOTH FROM category)) <= 80)));
alter table "public"."expenses" add constraint "expenses_description_check" CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 500)));
alter table "public"."expenses" add constraint "expenses_pkey" PRIMARY KEY (id);
alter table "public"."expenses" add constraint "expenses_request_id_key" UNIQUE (request_id);
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_code_key" UNIQUE (code);
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_level_check" CHECK ((level = ANY (ARRAY['REGION'::text, 'DISTRICT'::text, 'COUNCIL'::text, 'WARD'::text])));
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_name_check" CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 120)));
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_parent_id_level_name_key" UNIQUE (parent_id, level, name);
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_pkey" PRIMARY KEY (id);
alter table "public"."guests" add constraint "guests_id_lodge_id_key" UNIQUE (id, lodge_id);
alter table "public"."guests" add constraint "guests_id_type_check" CHECK ((id_type = ANY (ARRAY['NIDA'::text, 'Voter ID'::text, 'Passport'::text, 'Driving License'::text])));
alter table "public"."guests" add constraint "guests_pkey" PRIMARY KEY (id);
alter table "public"."integration_events" add constraint "integration_events_pkey" PRIMARY KEY (id);
alter table "public"."lodge_documents" add constraint "lodge_documents_bucket_id_check" CHECK ((bucket_id = ANY (ARRAY['lodge-documents'::text, 'inspection-documents'::text, 'compliance-reports'::text, 'receipts'::text, 'guest-documents'::text])));
alter table "public"."lodge_documents" add constraint "lodge_documents_bucket_id_object_name_key" UNIQUE (bucket_id, object_name);
alter table "public"."lodge_documents" add constraint "lodge_documents_document_kind_check" CHECK (((length(TRIM(BOTH FROM document_kind)) >= 1) AND (length(TRIM(BOTH FROM document_kind)) <= 80)));
alter table "public"."lodge_documents" add constraint "lodge_documents_pkey" PRIMARY KEY (id);
alter table "public"."lodge_memberships" add constraint "lodge_memberships_membership_role_check" CHECK ((membership_role = ANY (ARRAY['LODGE_OWNER'::text, 'RECEPTIONIST'::text])));
alter table "public"."lodge_memberships" add constraint "lodge_memberships_pkey" PRIMARY KEY (lodge_id, user_id);
alter table "public"."lodge_memberships" add constraint "lodge_memberships_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'REVOKED'::text])));
alter table "public"."lodge_ownership" add constraint "lodge_ownership_pkey" PRIMARY KEY (lodge_id, owner_user_id);
alter table "public"."lodge_ownership" add constraint "lodge_ownership_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'REVOKED'::text])));
alter table "public"."lodges" add constraint "lodges_guest_payment_instructions_check" CHECK ((length(guest_payment_instructions) <= 500));
alter table "public"."lodges" add constraint "lodges_license_no_key" UNIQUE (license_no);
alter table "public"."lodges" add constraint "lodges_pkey" PRIMARY KEY (id);
alter table "public"."lodges" add constraint "lodges_status_check" CHECK ((status = ANY (ARRAY['PENDING_APPROVAL'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'REJECTED'::text, 'DISABLED'::text])));
alter table "public"."lodges" add constraint "lodges_tin_check" CHECK ((tin ~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}$'::text));
alter table "public"."lodges" add constraint "lodges_tin_key" UNIQUE (tin);
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_booked_turnover_check" CHECK ((booked_turnover >= 0));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_collected_check" CHECK ((collected >= 0));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_expenses_check" CHECK ((expenses >= 0));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_lodge_id_period_key" UNIQUE (lodge_id, period);
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_occupied_nights_check" CHECK ((occupied_nights >= 0));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_period_check" CHECK ((EXTRACT(day FROM period) = (1)::numeric));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_pkey" PRIMARY KEY (id);
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_refunded_check" CHECK ((refunded >= 0));
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_rooms_check" CHECK ((rooms >= 0));
alter table "public"."notifications" add constraint "notifications_body_check" CHECK (((length(TRIM(BOTH FROM body)) >= 1) AND (length(TRIM(BOTH FROM body)) <= 2000)));
alter table "public"."notifications" add constraint "notifications_pkey" PRIMARY KEY (id);
alter table "public"."notifications" add constraint "notifications_title_check" CHECK (((length(TRIM(BOTH FROM title)) >= 1) AND (length(TRIM(BOTH FROM title)) <= 160)));
alter table "public"."payment_adjustments" add constraint "payment_adjustments_amount_delta_check" CHECK ((amount_delta <> 0));
alter table "public"."payment_adjustments" add constraint "payment_adjustments_pkey" PRIMARY KEY (id);
alter table "public"."payment_adjustments" add constraint "payment_adjustments_reason_code_check" CHECK ((reason_code ~ '^[A-Z0-9_]{1,80}$'::text));
alter table "public"."payment_adjustments" add constraint "payment_adjustments_request_id_key" UNIQUE (request_id);
alter table "public"."payment_adjustments" add constraint "payment_adjustments_status_check" CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'APPROVED'::text, 'REJECTED'::text])));
alter table "public"."payment_attempts" add constraint "payment_attempts_amount_check" CHECK ((amount >= 0));
alter table "public"."payment_attempts" add constraint "payment_attempts_pkey" PRIMARY KEY (request_id);
alter table "public"."payment_attempts" add constraint "payment_attempts_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'SETTLED'::text, 'REJECTED'::text])));
alter table "public"."payments" add constraint "payments_amount_check" CHECK ((amount > 0));
alter table "public"."payments" add constraint "payments_id_lodge_unique" UNIQUE (id, lodge_id);
alter table "public"."payments" add constraint "payments_method_check" CHECK ((method = ANY (ARRAY['Cash'::text, 'M-Pesa'::text, 'Mixx by Yas'::text, 'Airtel Money'::text, 'HaloPesa'::text, 'Card'::text, 'Bank transfer'::text])));
alter table "public"."payments" add constraint "payments_pkey" PRIMARY KEY (id);
alter table "public"."payments" add constraint "payments_request_id_key" UNIQUE (request_id);
alter table "public"."profiles" add constraint "profiles_account_status_check" CHECK ((account_status = ANY (ARRAY['PENDING_VERIFICATION'::text, 'PENDING_APPROVAL'::text, 'ACTIVE'::text, 'SUSPENDED'::text, 'REJECTED'::text, 'DISABLED'::text])));
alter table "public"."profiles" add constraint "profiles_pkey" PRIMARY KEY (user_id);
alter table "public"."profiles" add constraint "profiles_role_scope_check" CHECK (role = 'LODGE_OWNER'::portal_role OR (role = 'RECEPTIONIST'::portal_role AND lodge_id IS NOT NULL));
alter table "public"."profiles" add constraint "supported_active_portal_roles" CHECK (((role = ANY (ARRAY['LODGE_OWNER'::portal_role, 'RECEPTIONIST'::portal_role])) OR (account_status = 'DISABLED'::text)));
alter table "public"."receipts" add constraint "receipts_lodge_id_payment_id_key" UNIQUE (lodge_id, payment_id);
alter table "public"."receipts" add constraint "receipts_pkey" PRIMARY KEY (id);
alter table "public"."receipts" add constraint "receipts_receipt_code_key" UNIQUE (receipt_code);
alter table "public"."receipts" add constraint "receipts_request_id_key" UNIQUE (request_id);
alter table "public"."receipts" add constraint "receipts_status_check" CHECK ((status = 'INTERNAL_ONLY'::text));
alter table "public"."reference_datasets" add constraint "reference_datasets_dataset_key_key" UNIQUE (dataset_key);
alter table "public"."reference_datasets" add constraint "reference_datasets_pkey" PRIMARY KEY (id);
alter table "public"."refunds" add constraint "refunds_amount_check" CHECK ((amount > 0));
alter table "public"."refunds" add constraint "refunds_pkey" PRIMARY KEY (id);
alter table "public"."refunds" add constraint "refunds_reason_check" CHECK ((reason = ANY (ARRAY['DUPLICATE_PAYMENT'::text, 'SERVICE_NOT_PROVIDED'::text, 'GOODWILL'::text, 'OTHER'::text])));
alter table "public"."refunds" add constraint "refunds_request_id_key" UNIQUE (request_id);
alter table "public"."refunds" add constraint "refunds_status_check" CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'AUTHORIZED'::text, 'REJECTED'::text, 'SETTLED'::text])));
alter table "public"."reservation_contacts" add constraint "reservation_contacts_guest_name_check" CHECK (((length(TRIM(BOTH FROM guest_name)) >= 1) AND (length(TRIM(BOTH FROM guest_name)) <= 200)));
alter table "public"."reservation_contacts" add constraint "reservation_contacts_pkey" PRIMARY KEY (reservation_id);
alter table "public"."reservations" add constraint "reservations_check" CHECK (((expected_out > check_in) AND (expected_out <= (check_in + '365 days'::interval))));
alter table "public"."reservations" add constraint "reservations_id_lodge_id_key" UNIQUE (id, lodge_id);
alter table "public"."reservations" add constraint "reservations_pkey" PRIMARY KEY (id);
alter table "public"."reservations" add constraint "reservations_rate_check" CHECK ((rate > 0));
alter table "public"."reservations" add constraint "reservations_request_id_key" UNIQUE (request_id);
alter table "public"."reservations" add constraint "reservations_status_check" CHECK ((status = ANY (ARRAY['CONFIRMED'::text, 'CANCELLED'::text, 'EXPIRED'::text])));
alter table "public"."revenue_ledger" add constraint "revenue_ledger_amount_check" CHECK ((amount <> 0));
alter table "public"."revenue_ledger" add constraint "revenue_ledger_entry_type_check" CHECK ((entry_type = ANY (ARRAY['PAYMENT'::text, 'EXPENSE'::text])));
alter table "public"."revenue_ledger" add constraint "revenue_ledger_entry_type_source_id_key" UNIQUE (entry_type, source_id);
alter table "public"."revenue_ledger" add constraint "revenue_ledger_pkey" PRIMARY KEY (id);
alter table "public"."room_categories" add constraint "room_categories_additional_guest_charge_check" CHECK ((additional_guest_charge >= 0));
alter table "public"."room_categories" add constraint "room_categories_default_rate_check" CHECK ((default_rate > 0));
alter table "public"."room_categories" add constraint "room_categories_lodge_id_name_key" UNIQUE (lodge_id, name);
alter table "public"."room_categories" add constraint "room_categories_max_occupancy_check" CHECK (((max_occupancy >= 1) AND (max_occupancy <= 20)));
alter table "public"."room_categories" add constraint "room_categories_name_check" CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 80)));
alter table "public"."room_categories" add constraint "room_categories_pkey" PRIMARY KEY (id);
alter table "public"."room_tasks" add constraint "room_tasks_description_check" CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 1000)));
alter table "public"."room_tasks" add constraint "room_tasks_pkey" PRIMARY KEY (id);
alter table "public"."room_tasks" add constraint "room_tasks_request_id_key" UNIQUE (request_id);
alter table "public"."room_tasks" add constraint "room_tasks_status_check" CHECK ((status = ANY (ARRAY['OPEN'::text, 'IN_PROGRESS'::text, 'COMPLETED'::text, 'CANCELLED'::text])));
alter table "public"."room_tasks" add constraint "room_tasks_task_type_check" CHECK ((task_type = ANY (ARRAY['HOUSEKEEPING'::text, 'MAINTENANCE'::text])));
alter table "public"."rooms" add constraint "rooms_additional_guest_charge_check" CHECK ((additional_guest_charge >= 0));
alter table "public"."rooms" add constraint "rooms_id_lodge_id_key" UNIQUE (id, lodge_id);
alter table "public"."rooms" add constraint "rooms_lodge_id_number_key" UNIQUE (lodge_id, number);
alter table "public"."rooms" add constraint "rooms_max_occupancy_check" CHECK (((max_occupancy >= 1) AND (max_occupancy <= 20)));
alter table "public"."rooms" add constraint "rooms_pkey" PRIMARY KEY (id);
alter table "public"."rooms" add constraint "rooms_rate_check" CHECK ((rate > 0));
alter table "public"."rooms" add constraint "rooms_status_check" CHECK ((status = ANY (ARRAY['Available'::text, 'Occupied'::text, 'Needs Cleaning'::text, 'Maintenance'::text])));
alter table "public"."staff_members" add constraint "staff_members_lodge_id_user_id_key" UNIQUE (lodge_id, user_id);
alter table "public"."staff_members" add constraint "staff_members_pkey" PRIMARY KEY (id);
alter table "public"."staff_shifts" add constraint "staff_shifts_counted_cash_check" CHECK ((counted_cash >= 0));
alter table "public"."staff_shifts" add constraint "staff_shifts_expected_cash_check" CHECK ((expected_cash >= 0));
alter table "public"."staff_shifts" add constraint "staff_shifts_id_lodge_id_key" UNIQUE (id, lodge_id);
alter table "public"."staff_shifts" add constraint "staff_shifts_opening_cash_check" CHECK ((opening_cash >= 0));
alter table "public"."staff_shifts" add constraint "staff_shifts_pkey" PRIMARY KEY (id);
alter table "public"."staff_shifts" add constraint "staff_shifts_request_id_key" UNIQUE (request_id);
alter table "public"."stay_extensions" add constraint "stay_extensions_added_nights_check" CHECK ((added_nights > 0));
alter table "public"."stay_extensions" add constraint "stay_extensions_check" CHECK ((new_expected_out > previous_expected_out));
alter table "public"."stay_extensions" add constraint "stay_extensions_pkey" PRIMARY KEY (id);
alter table "public"."stay_extensions" add constraint "stay_extensions_request_id_key" UNIQUE (request_id);
alter table "public"."stay_guests" add constraint "stay_guests_id_lodge_unique" UNIQUE (id, lodge_id);
alter table "public"."stay_guests" add constraint "stay_guests_pkey" PRIMARY KEY (id);
alter table "public"."stay_transfers" add constraint "stay_transfers_pkey" PRIMARY KEY (id);
alter table "public"."stay_transfers" add constraint "stay_transfers_request_id_key" UNIQUE (request_id);
alter table "public"."stays" add constraint "stays_additional_guest_charge_total_check" CHECK ((additional_guest_charge_total >= 0));
alter table "public"."stays" add constraint "stays_guest_count_at_checkin_check" CHECK ((guest_count_at_checkin > 0));
alter table "public"."stays" add constraint "stays_id_lodge_id_key" UNIQUE (id, lodge_id);
alter table "public"."stays" add constraint "stays_nights_check" CHECK (((nights >= 1) AND (nights <= 365)));
alter table "public"."stays" add constraint "stays_pkey" PRIMARY KEY (id);
alter table "public"."stays" add constraint "stays_rate_check" CHECK ((rate > 0));
alter table "public"."stays" add constraint "stays_request_id_key" UNIQUE (request_id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_payment_id_fkey" FOREIGN KEY (payment_id) REFERENCES payments(id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES receipts(id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_request_id_fkey" FOREIGN KEY (request_id) REFERENCES private.guest_self_requests(id);
alter table "private"."guest_payment_claims" add constraint "guest_payment_claims_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_room_id_fkey" FOREIGN KEY (room_id) REFERENCES rooms(id);
alter table "private"."guest_self_requests" add constraint "guest_self_requests_stay_id_fkey" FOREIGN KEY (stay_id) REFERENCES stays(id);
alter table "public"."administrative_audit_logs" add constraint "administrative_audit_logs_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES profiles(user_id);
alter table "public"."audit_logs" add constraint "audit_logs_actor_fkey" FOREIGN KEY (actor) REFERENCES auth.users(id);
alter table "public"."audit_logs" add constraint "audit_logs_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."expenses" add constraint "expenses_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."expenses" add constraint "expenses_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."geographic_jurisdictions" add constraint "geographic_jurisdictions_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES geographic_jurisdictions(id);
alter table "public"."guests" add constraint "guests_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."integration_events" add constraint "integration_events_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."lodge_documents" add constraint "lodge_documents_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."lodge_documents" add constraint "lodge_documents_uploaded_by_fkey" FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);
alter table "public"."lodge_memberships" add constraint "lodge_memberships_assigned_by_fkey" FOREIGN KEY (assigned_by) REFERENCES auth.users(id);
alter table "public"."lodge_memberships" add constraint "lodge_memberships_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id) ON DELETE CASCADE;
alter table "public"."lodge_memberships" add constraint "lodge_memberships_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(user_id) ON DELETE CASCADE;
alter table "public"."lodge_ownership" add constraint "lodge_ownership_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id) ON DELETE CASCADE;
alter table "public"."lodge_ownership" add constraint "lodge_ownership_owner_user_id_fkey" FOREIGN KEY (owner_user_id) REFERENCES profiles(user_id) ON DELETE CASCADE;
alter table "public"."lodge_ownership" add constraint "lodge_ownership_verified_by_fkey" FOREIGN KEY (verified_by) REFERENCES auth.users(id);
alter table "public"."lodges" add constraint "lodges_jurisdiction_fk" FOREIGN KEY (jurisdiction_id) REFERENCES geographic_jurisdictions(id);
alter table "public"."monthly_lodge_summaries" add constraint "monthly_lodge_summaries_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."notifications" add constraint "notifications_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."notifications" add constraint "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."payment_adjustments" add constraint "payment_adjustments_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."payment_adjustments" add constraint "payment_adjustments_payment_id_lodge_id_fkey" FOREIGN KEY (payment_id, lodge_id) REFERENCES payments(id, lodge_id);
alter table "public"."payment_adjustments" add constraint "payment_adjustments_requested_by_fkey" FOREIGN KEY (requested_by) REFERENCES auth.users(id);
alter table "public"."payment_adjustments" add constraint "payment_adjustments_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
alter table "public"."payment_attempts" add constraint "payment_attempts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."payment_attempts" add constraint "payment_attempts_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."payment_attempts" add constraint "payment_attempts_payment_fk" FOREIGN KEY (payment_id, lodge_id) REFERENCES payments(id, lodge_id) ON DELETE SET NULL;
alter table "public"."payment_attempts" add constraint "payment_attempts_stay_fk" FOREIGN KEY (stay_id, lodge_id) REFERENCES stays(id, lodge_id) ON DELETE CASCADE;
alter table "public"."payments" add constraint "payments_received_by_fkey" FOREIGN KEY (received_by) REFERENCES auth.users(id);
alter table "public"."payments" add constraint "payments_stay_id_lodge_id_fkey" FOREIGN KEY (stay_id, lodge_id) REFERENCES stays(id, lodge_id);
alter table "public"."profiles" add constraint "profiles_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."profiles" add constraint "profiles_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."profiles" add constraint "profiles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."receipts" add constraint "receipts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."receipts" add constraint "receipts_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."receipts" add constraint "receipts_payment_id_lodge_id_fkey" FOREIGN KEY (payment_id, lodge_id) REFERENCES payments(id, lodge_id);
alter table "public"."refunds" add constraint "refunds_authorized_by_fkey" FOREIGN KEY (authorized_by) REFERENCES auth.users(id);
alter table "public"."refunds" add constraint "refunds_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."refunds" add constraint "refunds_payment_id_lodge_id_fkey" FOREIGN KEY (payment_id, lodge_id) REFERENCES payments(id, lodge_id);
alter table "public"."refunds" add constraint "refunds_requested_by_fkey" FOREIGN KEY (requested_by) REFERENCES auth.users(id);
alter table "public"."reservation_contacts" add constraint "reservation_contacts_reservation_id_lodge_id_fkey" FOREIGN KEY (reservation_id, lodge_id) REFERENCES reservations(id, lodge_id) ON DELETE CASCADE;
alter table "public"."reservations" add constraint "reservations_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."reservations" add constraint "reservations_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."reservations" add constraint "reservations_room_id_lodge_id_fkey" FOREIGN KEY (room_id, lodge_id) REFERENCES rooms(id, lodge_id);
alter table "public"."revenue_ledger" add constraint "revenue_ledger_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."room_categories" add constraint "room_categories_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."room_tasks" add constraint "room_tasks_assigned_to_fkey" FOREIGN KEY (assigned_to) REFERENCES auth.users(id);
alter table "public"."room_tasks" add constraint "room_tasks_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."room_tasks" add constraint "room_tasks_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."room_tasks" add constraint "room_tasks_room_id_lodge_id_fkey" FOREIGN KEY (room_id, lodge_id) REFERENCES rooms(id, lodge_id);
alter table "public"."rooms" add constraint "rooms_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."staff_members" add constraint "staff_members_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."staff_members" add constraint "staff_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table "public"."staff_shifts" add constraint "staff_shifts_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."staff_shifts" add constraint "staff_shifts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table "public"."stay_extensions" add constraint "stay_extensions_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."stay_extensions" add constraint "stay_extensions_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."stay_extensions" add constraint "stay_extensions_stay_id_lodge_id_fkey" FOREIGN KEY (stay_id, lodge_id) REFERENCES stays(id, lodge_id);
alter table "public"."stay_guests" add constraint "stay_guests_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."stay_guests" add constraint "stay_guests_guest_fk" FOREIGN KEY (guest_id, lodge_id) REFERENCES guests(id, lodge_id) ON DELETE CASCADE;
alter table "public"."stay_guests" add constraint "stay_guests_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."stay_guests" add constraint "stay_guests_stay_fk" FOREIGN KEY (stay_id, lodge_id) REFERENCES stays(id, lodge_id) ON DELETE CASCADE;
alter table "public"."stay_transfers" add constraint "stay_transfers_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."stay_transfers" add constraint "stay_transfers_from_room_fk" FOREIGN KEY (from_room_id, lodge_id) REFERENCES rooms(id, lodge_id);
alter table "public"."stay_transfers" add constraint "stay_transfers_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."stay_transfers" add constraint "stay_transfers_stay_fk" FOREIGN KEY (stay_id, lodge_id) REFERENCES stays(id, lodge_id) ON DELETE CASCADE;
alter table "public"."stay_transfers" add constraint "stay_transfers_to_room_fk" FOREIGN KEY (to_room_id, lodge_id) REFERENCES rooms(id, lodge_id);
alter table "public"."stays" add constraint "stays_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table "public"."stays" add constraint "stays_guest_id_lodge_id_fkey" FOREIGN KEY (guest_id, lodge_id) REFERENCES guests(id, lodge_id);
alter table "public"."stays" add constraint "stays_lodge_id_fkey" FOREIGN KEY (lodge_id) REFERENCES lodges(id);
alter table "public"."stays" add constraint "stays_room_id_lodge_id_fkey" FOREIGN KEY (room_id, lodge_id) REFERENCES rooms(id, lodge_id);
CREATE UNIQUE INDEX guest_one_pending_claim ON private.guest_payment_claims USING btree (request_id) WHERE (status = 'PENDING'::text);
CREATE UNIQUE INDEX guest_unique_accepted_reference ON private.guest_payment_claims USING btree (lodge_id, lower(method), lower(reference)) WHERE ((reference IS NOT NULL) AND (status = 'APPROVED'::text));
CREATE INDEX guest_self_pending ON private.guest_self_requests USING btree (lodge_id, status, created_at);
CREATE INDEX guest_self_phone ON private.guest_self_requests USING btree (lodge_id, phone_hash, created_at);
CREATE INDEX owner_registration_attempts_email_time_idx ON private.owner_registration_attempts USING btree (email_hash, attempted_at DESC);
CREATE INDEX owner_registration_attempts_network_time_idx ON private.owner_registration_attempts USING btree (network_hash, attempted_at DESC);
CREATE INDEX owner_registration_attempts_time_idx ON private.owner_registration_attempts USING btree (attempted_at);
CREATE INDEX administrative_audit_logs_created_idx ON public.administrative_audit_logs USING btree (created_at DESC);
CREATE INDEX administrative_audit_logs_target_idx ON public.administrative_audit_logs USING btree (target_type, target_id, created_at DESC);
CREATE UNIQUE INDEX geographic_child_level_name_unique ON public.geographic_jurisdictions USING btree (parent_id, level, lower(name)) WHERE (parent_id IS NOT NULL);
CREATE INDEX geographic_jurisdictions_parent_idx ON public.geographic_jurisdictions USING btree (parent_id, level);
CREATE UNIQUE INDEX geographic_root_level_name_unique ON public.geographic_jurisdictions USING btree (level, lower(name)) WHERE (parent_id IS NULL);
CREATE INDEX lodge_memberships_user_status_idx ON public.lodge_memberships USING btree (user_id, status);
CREATE INDEX payment_attempts_stay_idx ON public.payment_attempts USING btree (stay_id);
CREATE INDEX payments_lodge_idx ON public.payments USING btree (lodge_id, received_at);
CREATE UNIQUE INDEX profiles_email_lower_unique ON public.profiles USING btree (lower(email)) WHERE (email IS NOT NULL);
CREATE INDEX profiles_role_status_idx ON public.profiles USING btree (role, account_status, created_at DESC);
CREATE INDEX reservations_room_period_idx ON public.reservations USING btree (room_id, check_in, expected_out) WHERE (status = 'CONFIRMED'::text);
CREATE INDEX revenue_ledger_lodge_date_idx ON public.revenue_ledger USING btree (lodge_id, recorded_at);
CREATE UNIQUE INDEX one_open_staff_shift ON public.staff_shifts USING btree (lodge_id, user_id) WHERE (closed_at IS NULL);
CREATE UNIQUE INDEX one_active_guest_stay ON public.stay_guests USING btree (guest_id, lodge_id) WHERE (checked_out_at IS NULL);
CREATE UNIQUE INDEX one_active_primary_per_stay ON public.stay_guests USING btree (stay_id) WHERE (is_primary AND (checked_out_at IS NULL));
CREATE INDEX stay_guests_lodge_idx ON public.stay_guests USING btree (lodge_id, created_at DESC);
CREATE INDEX stay_guests_stay_idx ON public.stay_guests USING btree (stay_id);
CREATE INDEX stay_transfers_stay_idx ON public.stay_transfers USING btree (stay_id);
CREATE UNIQUE INDEX one_active_room ON public.stays USING btree (room_id) WHERE (check_out IS NULL);
CREATE INDEX stays_lodge_idx ON public.stays USING btree (lodge_id, check_in);
CREATE OR REPLACE FUNCTION private.allowed(p_lodge uuid, p_roles portal_role[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p
    join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p_lodge
    join public.lodges l on l.id=m.lodge_id
    where p.user_id=auth.uid() and p.role in ('LODGE_OWNER','RECEPTIONIST')
      and p.role=any(p_roles) and p.account_status='ACTIVE'
      and m.membership_role=p.role::text and m.status='ACTIVE' and l.status='ACTIVE'
  )
$function$;
revoke all on function "private"."allowed"(p_lodge uuid, p_roles portal_role[]) from public, anon, authenticated, service_role;
grant execute on function "private"."allowed"(p_lodge uuid, p_roles portal_role[]) to authenticated;
CREATE OR REPLACE FUNCTION private.expire_guest_intake()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update private.guest_self_requests set status='EXPIRED',details=null where status='PENDING' and expires_at<=now()
$function$;
revoke all on function "private"."expire_guest_intake"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.expire_stale_reservations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_expired integer;
begin
  drop table if exists pg_temp._expired_reservations;
  create temporary table _expired_reservations(lodge_id uuid, reservation_id uuid) on commit drop;

  insert into pg_temp._expired_reservations(lodge_id, reservation_id)
  select r.lodge_id, r.id
  from public.reservations r
  where r.status = 'CONFIRMED' and r.expected_out <= now();

  update public.reservations r
  set status = 'EXPIRED', updated_at = now()
  where r.id in (select reservation_id from pg_temp._expired_reservations);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'RESERVATION_EXPIRED', reservation_id
  from pg_temp._expired_reservations;

  select count(*) into v_expired from pg_temp._expired_reservations;
  return v_expired;
end
$function$;
revoke all on function "private"."expire_stale_reservations"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.flag_overdue_checkouts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_flagged integer;
begin
  drop table if exists pg_temp._overdue_stays;
  create temporary table _overdue_stays(lodge_id uuid, stay_id uuid, room_id uuid) on commit drop;

  insert into pg_temp._overdue_stays(lodge_id, stay_id, room_id)
  select s.lodge_id, s.id, s.room_id
  from public.stays s
  where s.check_out is null
    and s.expected_out < now() - interval '12 hours'
    and s.overdue_flagged_at is null;

  update public.stays s
  set overdue_flagged_at = now()
  where s.id in (select stay_id from pg_temp._overdue_stays);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'OVERDUE_CHECKOUT_FLAGGED', stay_id
  from pg_temp._overdue_stays;

  insert into public.notifications(user_id, lodge_id, title, body)
  select m.user_id, o.lodge_id,
         'Overdue checkout',
         'Stay ' || o.stay_id || ' in room ' || o.room_id ||
         ' has passed its expected checkout time. Follow up with the guest.'
  from pg_temp._overdue_stays o
  join public.lodge_memberships m
    on m.lodge_id = o.lodge_id and m.status = 'ACTIVE'
  join public.profiles p
    on p.user_id = m.user_id and p.account_status = 'ACTIVE';

  select count(*) into v_flagged from pg_temp._overdue_stays;
  return v_flagged;
end
$function$;
revoke all on function "private"."flag_overdue_checkouts"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.guest_code_hash(p_code uuid)
 RETURNS bytea
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$ select sha256(convert_to(p_code::text,'UTF8')) $function$;
revoke all on function "private"."guest_code_hash"(p_code uuid) from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.guest_request_for_code(p_lodge uuid, p_code uuid)
 RETURNS private.guest_self_requests
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; closed timestamptz;
begin
  select * into r from private.guest_self_requests where lodge_id=p_lodge and code_hash=private.guest_code_hash(p_code);
  if not found then raise exception 'Guest ID not found for this lodge' using errcode='22023'; end if;
  if r.stay_id is not null then
    select check_out into closed from public.stays where id=r.stay_id;
    if closed is not null and closed < now()-interval '90 days' then raise exception 'Guest ID expired; contact reception' using errcode='22023'; end if;
  elsif r.created_at < now()-interval '7 days' then
    raise exception 'Guest ID expired; contact reception' using errcode='22023';
  end if;
  return r;
end $function$;
revoke all on function "private"."guest_request_for_code"(p_lodge uuid, p_code uuid) from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.has_permission(p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_permission='lodge.staff.manage' and exists (
    select 1 from public.profiles p where p.user_id=auth.uid()
      and p.role='LODGE_OWNER' and p.account_status='ACTIVE'
  )
$function$;
revoke all on function "private"."has_permission"(p_permission text) from public, anon, authenticated, service_role;
grant execute on function "private"."has_permission"(p_permission text) to authenticated;
CREATE OR REPLACE FUNCTION private.is_lodge_portal_account()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p where p.user_id=auth.uid() and (
      (p.role='LODGE_OWNER' and p.account_status in ('ACTIVE','PENDING_APPROVAL','PENDING_VERIFICATION'))
      or (p.role='RECEPTIONIST' and p.account_status='ACTIVE' and private.allowed(p.lodge_id, array['RECEPTIONIST']::public.portal_role[]))
    )
  )
$function$;
revoke all on function "private"."is_lodge_portal_account"() from public, anon, authenticated, service_role;
grant execute on function "private"."is_lodge_portal_account"() to authenticated;
CREATE OR REPLACE FUNCTION private.jurisdiction_contains(p_target uuid, p_assigned uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with recursive ancestors(id, parent_id) as (
    select j.id, j.parent_id
    from public.geographic_jurisdictions j
    where j.id = p_target and j.active
    union
    select parent.id, parent.parent_id
    from public.geographic_jurisdictions parent
    join ancestors child on child.parent_id = parent.id
    where parent.active
  )
  select exists (select 1 from ancestors where id = p_assigned)
$function$;
revoke all on function "private"."jurisdiction_contains"(p_target uuid, p_assigned uuid) from public, anon, authenticated, service_role;
grant execute on function "private"."jurisdiction_contains"(p_target uuid, p_assigned uuid) to authenticated;
CREATE OR REPLACE FUNCTION private.lodge_registration_location(p_ward uuid)
 RETURNS TABLE(region text, district text, council text, ward text, region_id uuid, district_id uuid, council_id uuid)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select r.name, d.name, c.name, w.name, r.id, d.id, c.id
  from public.geographic_jurisdictions w
  join public.geographic_jurisdictions c on c.id = w.parent_id and c.level = 'COUNCIL' and c.active
  join public.geographic_jurisdictions d on d.id = c.parent_id and d.level = 'DISTRICT' and d.active
  join public.geographic_jurisdictions r on r.id = d.parent_id and r.level = 'REGION' and r.active
  where w.id = p_ward and w.level = 'WARD' and w.active and r.parent_id is null
  for share of r, d, c, w
$function$;
revoke all on function "private"."lodge_registration_location"(p_ward uuid) from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.prepare_monthly_summaries(p_period date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_period date := coalesce(p_period, (date_trunc('month', now()) - interval '1 month')::date);
  v_rows integer;
begin
  insert into public.monthly_lodge_summaries(
    lodge_id, period, rooms, booked_turnover, collected, refunded, expenses,
    occupied_nights, declared_turnover, generated_at, updated_at
  )
  select l.id,
         v_period,
         (select count(*) from public.rooms r where r.lodge_id = l.id),
         coalesce((
           select sum(s.rate::numeric * s.nights + coalesce(s.additional_guest_charge_total,0))::bigint from public.stays s
           where s.lodge_id = l.id
             and s.check_in >= v_period and s.check_in < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(pay.amount) from public.payments pay
           where pay.lodge_id = l.id
             and pay.received_at >= v_period and pay.received_at < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(rf.amount) from public.refunds rf
           where rf.lodge_id = l.id and rf.status in ('AUTHORIZED', 'SETTLED')
             and rf.authorized_at >= v_period and rf.authorized_at < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(e.amount) from public.expenses e
           where e.lodge_id = l.id
             and e.incurred_on >= v_period and e.incurred_on < (v_period + interval '1 month')::date
         ), 0),
         coalesce((
           select sum(s.nights) from public.stays s
           where s.lodge_id = l.id
             and s.check_in >= v_period and s.check_in < v_period + interval '1 month'
         ), 0),
         null::bigint,
         now(),
         now()
  from public.lodges l
  where l.status = 'ACTIVE'
  on conflict (lodge_id, period) do update
  set rooms = excluded.rooms,
      booked_turnover = excluded.booked_turnover,
      collected = excluded.collected,
      refunded = excluded.refunded,
      expenses = excluded.expenses,
      occupied_nights = excluded.occupied_nights,
      declared_turnover = excluded.declared_turnover,
      generated_at = now(),
      updated_at = now();

  select count(*) into v_rows from public.monthly_lodge_summaries where period = v_period;
  return v_rows;
end
$function$;
revoke all on function "private"."prepare_monthly_summaries"(p_period date) from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.prevent_admin_audit_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'Administrative audit records are immutable';
end
$function$;
revoke all on function "private"."prevent_admin_audit_mutation"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.prune_read_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_pruned integer;
begin
  delete from public.notifications
  where read_at is not null and read_at < now() - interval '90 days';
  get diagnostics v_pruned = row_count;
  return v_pruned;
end
$function$;
revoke all on function "private"."prune_read_notifications"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.recover_failed_integrations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_recovered integer;
begin
  drop table if exists pg_temp._retry_events;
  create temporary table _retry_events(lodge_id uuid, event_id uuid, provider text) on commit drop;

  insert into pg_temp._retry_events(lodge_id, event_id, provider)
  select e.lodge_id, e.id, e.provider
  from public.integration_events e
  where e.status = 'Failed' and e.created_at < now() - interval '1 hour';

  update public.integration_events e
  set status = 'Retry Scheduled'
  where e.id in (select event_id from pg_temp._retry_events);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'INTEGRATION_RETRY_SCHEDULED', event_id
  from pg_temp._retry_events;

  insert into public.notifications(user_id, lodge_id, title, body)
  select distinct m.user_id, e.lodge_id,
         'Integration retry scheduled',
         'The ' || e.provider || ' integration event ' || e.event_id ||
         ' failed and has been scheduled for retry.'
  from pg_temp._retry_events e
  join public.lodge_memberships m
    on m.lodge_id = e.lodge_id and m.membership_role = 'LODGE_OWNER' and m.status = 'ACTIVE'
  join public.profiles p
    on p.user_id = m.user_id and p.account_status = 'ACTIVE';

  select count(*) into v_recovered from pg_temp._retry_events;
  return v_recovered;
end
$function$;
revoke all on function "private"."recover_failed_integrations"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.storage_lodge_id(p_name text)
 RETURNS uuid
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when (storage.foldername(p_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(p_name))[1])::uuid
  end
$function$;
revoke all on function "private"."storage_lodge_id"(p_name text) from public, anon, authenticated, service_role;
grant execute on function "private"."storage_lodge_id"(p_name text) to authenticated;
CREATE OR REPLACE FUNCTION private.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$function$;
revoke all on function "private"."touch_updated_at"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.validate_guest_payload(p_full_name text, p_phone text, p_id_type text, p_id_number text, p_citizenship_iso text, p_residence_iso text, p_region text, p_district text, p_council text, p_ward text, p_email text, p_guardian_contact text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "private"."validate_guest_payload"(p_full_name text, p_phone text, p_id_type text, p_id_number text, p_citizenship_iso text, p_residence_iso text, p_region text, p_district text, p_council text, p_ward text, p_email text, p_guardian_contact text) from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION private.write_payment_ledger_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.revenue_ledger(lodge_id, entry_type, source_id, amount, recorded_at)
  values (new.lodge_id, 'PAYMENT', new.id, new.amount, new.received_at)
  on conflict (entry_type, source_id) do nothing;
  return new;
end
$function$;
revoke all on function "private"."write_payment_ledger_entry"() from public, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.add_guest_to_stay(p_stay uuid, p_guest jsonb, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."add_guest_to_stay"(p_stay uuid, p_guest jsonb, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."add_guest_to_stay"(p_stay uuid, p_guest jsonb, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.adjust_payment(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.payments;
  v_existing public.payment_adjustments;
  v_stay public.stays;
  v_open_deltas bigint;
  v_adjustment_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount_delta is null or p_amount_delta = 0 or p_request is null
     or nullif(trim(p_reason_code), '') is null
     or p_reason_code !~ '^[A-Z0-9_]{1,80}$' then
    raise exception 'Invalid adjustment request';
  end if;

  select * into v_existing from public.payment_adjustments where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.amount_delta = p_amount_delta
       and v_existing.requested_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select * into v_stay from public.stays where id = v_payment.stay_id for update;
  select coalesce(sum(amount_delta), 0) into v_open_deltas
  from public.payment_adjustments
  where payment_id = v_payment.id and status in ('REQUESTED', 'APPROVED');

  if v_payment.amount + v_open_deltas + p_amount_delta <= 0 then
    raise exception 'Adjustment would invalidate the payment amount';
  end if;
  if v_payment.amount + v_open_deltas + p_amount_delta
     > v_stay.rate * v_stay.nights - (
       select coalesce(sum(p.amount), 0) from public.payments p
       where p.stay_id = v_stay.id and p.id <> v_payment.id
     ) then
    raise exception 'Adjustment would exceed the stay balance';
  end if;

  insert into public.payment_adjustments(lodge_id, payment_id, amount_delta, reason_code, requested_by, request_id)
  values (v_payment.lodge_id, v_payment.id, p_amount_delta, trim(p_reason_code), auth.uid(), p_request)
  returning id into v_adjustment_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_payment.lodge_id, auth.uid(), 'PAYMENT_ADJUSTMENT_REQUESTED', v_adjustment_id);
  return v_adjustment_id;
end
$function$;
revoke all on function "public"."adjust_payment"(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."adjust_payment"(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.assert_lodge_owner(p_lodge uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Active lodge owner membership is required' using errcode = '42501';
  end if;
  return true;
end
$function$;
revoke all on function "public"."assert_lodge_owner"(p_lodge uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."assert_lodge_owner"(p_lodge uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.assign_staff(p_lodge uuid, p_user uuid, p_job_title text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_is_receptionist boolean;
begin
  if auth.uid() is null
     or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[])
     or not private.has_permission('lodge.staff.manage') then
    raise exception 'Authorized lodge-owner permission is required' using errcode = '42501';
  end if;
  if nullif(trim(p_job_title), '') is null or length(trim(p_job_title)) > 120
     or nullif(trim(p_reason), '') is null then
    raise exception 'A job title and audit reason are required';
  end if;
  select p.role = 'RECEPTIONIST' and p.account_status = 'ACTIVE' into v_is_receptionist
  from public.profiles p where p.user_id = p_user;
  if not coalesce(v_is_receptionist, false) then
    raise exception 'Only active receptionist accounts can be assigned to a lodge';
  end if;

  insert into public.lodge_memberships(lodge_id, user_id, membership_role, status, assigned_by)
  values (p_lodge, p_user, 'RECEPTIONIST', 'ACTIVE', auth.uid())
  on conflict (lodge_id, user_id) do update
  set status = 'ACTIVE', assigned_by = auth.uid(), updated_at = now();

  insert into public.staff_members(lodge_id, user_id, job_title, active)
  values (p_lodge, p_user, trim(p_job_title), true)
  on conflict (lodge_id, user_id) do update
  set job_title = trim(p_job_title), active = true, updated_at = now();

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'OWNER_STAFF_ASSIGNED', 'profile', p_user::text, trim(p_reason),
    jsonb_build_object('lodge_id', p_lodge, 'job_title', trim(p_job_title))
  );
end
$function$;
revoke all on function "public"."assign_staff"(p_lodge uuid, p_user uuid, p_job_title text, p_reason text) from public, anon, authenticated, service_role;
grant execute on function "public"."assign_staff"(p_lodge uuid, p_user uuid, p_job_title text, p_reason text) to authenticated;
CREATE OR REPLACE FUNCTION public.authorize_refund(p_refund uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_refund public.refunds;
begin
  select * into v_refund from public.refunds where id = p_refund for update;
  if not found or not private.allowed(v_refund.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_refund.status = 'AUTHORIZED' then
    return;
  end if;
  if v_refund.status <> 'REQUESTED' then
    raise exception 'Refund is not awaiting authorization';
  end if;

  update public.refunds
  set status = 'AUTHORIZED', authorized_by = auth.uid(), authorized_at = now()
  where id = v_refund.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_refund.lodge_id, auth.uid(), 'REFUND_AUTHORIZED_INTERNAL', v_refund.id);
end
$function$;
revoke all on function "public"."authorize_refund"(p_refund uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."authorize_refund"(p_refund uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.calculate_daily_revenue(p_lodge uuid, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if not private.allowed(p_lodge, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'date', p_date,
    'payments_by_method', coalesce((
      select jsonb_object_agg(method, total)
      from (
        select method, sum(amount) as total
        from public.payments
        where lodge_id = p_lodge and received_at::date = p_date
        group by method
      ) m
    ), '{}'::jsonb),
    'collected_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge and received_at::date = p_date
    ), 0),
    'refunds_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at::date = p_date
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge and incurred_on = p_date
    ), 0),
    'stays_checked_in', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_in::date = p_date
    ),
    'stays_checked_out', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_out::date = p_date
    )
  );
end
$function$;
revoke all on function "public"."calculate_daily_revenue"(p_lodge uuid, p_date date) from public, anon, authenticated, service_role;
grant execute on function "public"."calculate_daily_revenue"(p_lodge uuid, p_date date) to authenticated;
CREATE OR REPLACE FUNCTION public.calculate_monthly_revenue(p_lodge uuid, p_period date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_period is null or extract(day from p_period) <> 1 then
    raise exception 'Provide the first day of the month';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'period', p_period,
    'rooms', (select count(*) from public.rooms where lodge_id = p_lodge),
    'booked_turnover', coalesce((
      select sum(rate::numeric * nights + coalesce(additional_guest_charge_total,0)) from public.stays
      where lodge_id = p_lodge
        and check_in >= p_period and check_in < p_period + interval '1 month'
    ), 0),
    'collected_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge
        and received_at >= p_period and received_at < p_period + interval '1 month'
    ), 0),
    'refunds_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_period and authorized_at < p_period + interval '1 month'
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge
        and incurred_on >= p_period and incurred_on < (p_period + interval '1 month')::date
    ), 0),
    'occupied_nights', coalesce((
      select sum(nights) from public.stays
      where lodge_id = p_lodge
        and check_in >= p_period and check_in < p_period + interval '1 month'
    ), 0),
    'declared_turnover', null
  );
end
$function$;
revoke all on function "public"."calculate_monthly_revenue"(p_lodge uuid, p_period date) from public, anon, authenticated, service_role;
grant execute on function "public"."calculate_monthly_revenue"(p_lodge uuid, p_period date) to authenticated;
CREATE OR REPLACE FUNCTION public.calculate_occupancy(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_occupied_nights numeric;
  v_rooms bigint;
  v_capacity numeric;
  v_window_end timestamptz;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid occupancy window is required';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  v_window_end := least(p_to, now());
  select count(*) into v_rooms from public.rooms where lodge_id = p_lodge;
  v_capacity := v_rooms * greatest(0, extract(epoch from (v_window_end - p_from)) / 86400);

  select coalesce(sum(
    greatest(0, extract(epoch from (
      least(coalesce(s.check_out, v_window_end), v_window_end) - greatest(s.check_in, p_from)
    )) / 86400)
  ), 0) into v_occupied_nights
  from public.stays s
  where s.lodge_id = p_lodge
    and s.check_in < v_window_end
    and coalesce(s.check_out, v_window_end) > p_from;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'window_from', p_from,
    'window_to', p_to,
    'rooms', v_rooms,
    'occupied_room_nights', round(v_occupied_nights, 2),
    'capacity_room_nights', round(v_capacity, 2),
    'occupancy_rate', case when v_capacity > 0 then round(100 * v_occupied_nights / v_capacity, 2) else 0 end,
    'occupied_rooms_now', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_out is null
    )
  );
end
$function$;
revoke all on function "public"."calculate_occupancy"(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."calculate_occupancy"(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.calculate_outstanding_balance(p_stay uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."calculate_outstanding_balance"(p_stay uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."calculate_outstanding_balance"(p_stay uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.cancel_reservation(p_reservation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reservation public.reservations;
begin
  select * into v_reservation from public.reservations where id = p_reservation for update;
  if not found or not private.allowed(v_reservation.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_reservation.status = 'CANCELLED' then
    return;
  end if;
  if v_reservation.status <> 'CONFIRMED' then
    raise exception 'Reservation cannot be cancelled in its current state';
  end if;

  perform 1 from public.rooms where id = v_reservation.room_id for update;
  update public.reservations set status = 'CANCELLED' where id = v_reservation.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_reservation.lodge_id, auth.uid(), 'RESERVATION_CANCELLED', v_reservation.id);
end
$function$;
revoke all on function "public"."cancel_reservation"(p_reservation uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."cancel_reservation"(p_reservation uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.check_in(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room public.rooms;
  v_guest_id uuid;
  v_stay_id uuid;
  v_existing public.stays;
  v_guest_matches boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into v_existing from public.stays where request_id = p_request;
  if found then
    select exists (
      select 1
      from public.guests g
      where g.id = v_existing.guest_id
        and g.lodge_id = v_existing.lodge_id
        and g.full_name = trim(p_name)
        and g.phone is not distinct from nullif(trim(p_phone), '')
        and g.id_type = p_id_type
        and g.id_number = trim(p_id_number)
        and g.residence is not distinct from p_residence
        and g.nationality is not distinct from p_nationality
        and g.purpose is not distinct from p_purpose
    ) into v_guest_matches;
    if v_existing.room_id = p_room and v_existing.created_by = auth.uid()
       and v_existing.nights = p_nights and v_guest_matches then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  if v_room.status <> 'Available' or p_nights not between 1 and 365
     or nullif(trim(p_name), '') is null or nullif(trim(p_id_number), '') is null
     or p_request is null then
    raise exception 'Invalid check-in';
  end if;

  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room.id and r.status = 'CONFIRMED'
      and r.check_in < now() + make_interval(days => p_nights)
      and r.expected_out > now()
  ) then
    raise exception 'Room is reserved during the requested stay';
  end if;

  insert into public.guests(lodge_id, full_name, phone, id_type, id_number, residence, nationality, purpose)
  values (v_room.lodge_id, trim(p_name), nullif(trim(p_phone), ''), p_id_type,
    trim(p_id_number), p_residence, p_nationality, p_purpose)
  returning id into v_guest_id;

  insert into public.stays(lodge_id, room_id, guest_id, expected_out, rate, nights, created_by, request_id)
  values (v_room.lodge_id, v_room.id, v_guest_id, now() + make_interval(days => p_nights),
    v_room.rate, p_nights, auth.uid(), p_request)
  returning id into v_stay_id;

  update public.rooms set status = 'Occupied' where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'CHECK_IN', v_stay_id);
  return v_stay_id;
end
$function$;
revoke all on function "public"."check_in"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."check_in"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.check_in_multi_guest(p_room uuid, p_nights integer, p_guests jsonb, p_amount bigint, p_method text, p_checkin_request uuid, p_payment_request uuid)
 RETURNS TABLE(stay_id uuid, payment_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."check_in_multi_guest"(p_room uuid, p_nights integer, p_guests jsonb, p_amount bigint, p_method text, p_checkin_request uuid, p_payment_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."check_in_multi_guest"(p_room uuid, p_nights integer, p_guests jsonb, p_amount bigint, p_method text, p_checkin_request uuid, p_payment_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.check_in_with_payment(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_checkin_request uuid, p_amount bigint, p_method text, p_payment_request uuid)
 RETURNS TABLE(stay_id uuid, payment_id uuid)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_stay_id uuid;
  v_payment_id uuid;
begin
  if p_amount is null or p_amount < 0 then
    raise exception 'Payment amount must be nonnegative';
  end if;

  v_stay_id := public.check_in(
    p_room, p_name, p_phone, p_id_type, p_id_number, p_residence,
    p_nationality, p_purpose, p_nights, p_checkin_request
  );

  if p_amount > 0 then
    if p_method is null or p_payment_request is null then
      raise exception 'Payment method and request id are required when recording a payment';
    end if;
    v_payment_id := public.record_payment(v_stay_id, p_amount, p_method, p_payment_request);
  end if;

  return query select v_stay_id, v_payment_id;
end
$function$;
revoke all on function "public"."check_in_with_payment"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_checkin_request uuid, p_amount bigint, p_method text, p_payment_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."check_in_with_payment"(p_room uuid, p_name text, p_phone text, p_id_type text, p_id_number text, p_residence text, p_nationality text, p_purpose text, p_nights integer, p_checkin_request uuid, p_amount bigint, p_method text, p_payment_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.check_out(p_stay uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.stays; r private.guest_self_requests; balance bigint;
begin
  select * into s from public.stays where id=p_stay for update;
  if not found or not private.allowed(s.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if s.check_out is not null then return; end if;
  select * into r from private.guest_self_requests where stay_id=s.id;
  if found then
    balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
    if balance>0 or exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'Guest balance and payment verification must be settled before checkout'; end if;
  end if;
  update public.stay_guests set checked_out_at=now() where stay_id=s.id and checked_out_at is null;
  update public.stays set check_out=now() where id=s.id;
  update public.rooms set status='Needs Cleaning' where id=s.room_id;
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(s.lodge_id,auth.uid(),'CHECK_OUT',s.id);
end $function$;
revoke all on function "public"."check_out"(p_stay uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."check_out"(p_stay uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.checkout_guest(p_stay_guest uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."checkout_guest"(p_stay_guest uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."checkout_guest"(p_stay_guest uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.close_staff_shift(p_shift uuid, p_counted_cash bigint)
 RETURNS TABLE(shift_id uuid, expected_cash bigint, counted_cash bigint, difference bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift public.staff_shifts;
  v_expected_cash bigint;
begin
  select * into v_shift from public.staff_shifts where id = p_shift for update;
  if not found or v_shift.user_id <> auth.uid()
     or not private.allowed(v_shift.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Counted cash cannot be negative';
  end if;
  if v_shift.closed_at is null then
    select v_shift.opening_cash + coalesce(sum(p.amount), 0) into v_expected_cash
    from public.payments p
    where p.lodge_id = v_shift.lodge_id and p.received_by = v_shift.user_id
      and p.method = 'Cash' and p.received_at >= v_shift.opened_at
      and p.received_at <= now();

    update public.staff_shifts
    set closed_at = now(), expected_cash = v_expected_cash,
        counted_cash = p_counted_cash, difference = p_counted_cash - v_expected_cash
    where id = v_shift.id
    returning * into v_shift;
    insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_shift.lodge_id, auth.uid(), 'STAFF_SHIFT_CLOSED', v_shift.id);
  elsif v_shift.counted_cash <> p_counted_cash then
    raise exception 'Shift is already closed with a different cash count';
  end if;

  return query select v_shift.id, v_shift.expected_cash, v_shift.counted_cash, v_shift.difference;
end
$function$;
revoke all on function "public"."close_staff_shift"(p_shift uuid, p_counted_cash bigint) from public, anon, authenticated, service_role;
grant execute on function "public"."close_staff_shift"(p_shift uuid, p_counted_cash bigint) to authenticated;
CREATE OR REPLACE FUNCTION public.configure_room_capacity(p_room uuid, p_max_occupancy integer, p_additional_guest_charge bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."configure_room_capacity"(p_room uuid, p_max_occupancy integer, p_additional_guest_charge bigint) from public, anon, authenticated, service_role;
grant execute on function "public"."configure_room_capacity"(p_room uuid, p_max_occupancy integer, p_additional_guest_charge bigint) to authenticated;
CREATE OR REPLACE FUNCTION public.consume_owner_registration_limit(p_email_hash text, p_network_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email_count integer;
  v_network_count integer;
begin
  if p_email_hash !~ '^[0-9a-f]{64}$' or p_network_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate limit subject';
  end if;
  perform pg_advisory_xact_lock(hashtext('email:' || p_email_hash));
  perform pg_advisory_xact_lock(hashtext('network:' || p_network_hash));
  delete from private.owner_registration_attempts
  where attempted_at < now() - interval '24 hours';
  select count(*) into v_email_count
  from private.owner_registration_attempts
  where email_hash = p_email_hash and attempted_at > now() - interval '24 hours';
  select count(*) into v_network_count
  from private.owner_registration_attempts
  where network_hash = p_network_hash and attempted_at > now() - interval '1 hour';
  insert into private.owner_registration_attempts(email_hash, network_hash)
  values (p_email_hash, p_network_hash);
  return v_email_count < 3 and v_network_count < 10;
end
$function$;
revoke all on function "public"."consume_owner_registration_limit"(p_email_hash text, p_network_hash text) from public, anon, authenticated, service_role;
grant execute on function "public"."consume_owner_registration_limit"(p_email_hash text, p_network_hash text) to service_role;
CREATE OR REPLACE FUNCTION public.create_internal_receipt(p_payment uuid, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.payments;
  v_receipt_id uuid;
  v_existing public.receipts;
  v_stay public.stays;
  v_guest public.guests;
  v_room public.rooms;
  v_total_paid bigint;
  v_outstanding bigint;
  v_code text;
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

  loop
    v_code := 'INTERNAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.receipts where receipt_code = v_code);
  end loop;
  insert into public.receipts(lodge_id, payment_id, receipt_code, created_by, request_id,
      guest_name_snapshot, room_number_snapshot, amount_snapshot, method_snapshot,
      rate_snapshot, nights_snapshot, check_in_snapshot, expected_out_snapshot,
      total_paid_at_issuance, outstanding_at_issuance, classification)
    values (v_payment.lodge_id, v_payment.id, v_code, auth.uid(), p_request,
      v_guest.full_name, v_room.number, v_payment.amount, v_payment.method,
      v_stay.rate, v_stay.nights, v_stay.check_in, v_stay.expected_out,
      v_total_paid, v_outstanding, 'INTERNAL_ONLY')
    returning id into v_receipt_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_payment.lodge_id, auth.uid(), 'INTERNAL_RECEIPT_CREATED', v_receipt_id);
  return v_receipt_id;
end $function$;
revoke all on function "public"."create_internal_receipt"(p_payment uuid, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."create_internal_receipt"(p_payment uuid, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.create_reservation(p_room uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room public.rooms;
  v_reservation_id uuid;
  v_existing public.reservations;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null or nullif(trim(p_guest_name), '') is null or
     p_check_in is null or p_expected_out is null or
     p_expected_out <= p_check_in or p_expected_out > p_check_in + interval '365 days' or
     v_room.status = 'Maintenance' then
    raise exception 'Invalid reservation details';
  end if;

  select * into v_existing from public.reservations where request_id = p_request;
  if found then
    if v_existing.created_by = auth.uid() and v_existing.room_id = p_room
       and v_existing.check_in = p_check_in and v_existing.expected_out = p_expected_out
       and exists (
         select 1 from public.reservation_contacts c
         where c.reservation_id = v_existing.id
           and c.guest_name = trim(p_guest_name)
           and c.phone is not distinct from nullif(trim(p_guest_phone), '')
       ) then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  if exists (
    select 1 from public.stays s
    where s.room_id = p_room and s.check_in < p_expected_out
      and coalesce(s.check_out, s.expected_out) > p_check_in
  ) or exists (
    select 1 from public.reservations r
    where r.room_id = p_room and r.status = 'CONFIRMED'
      and r.check_in < p_expected_out and r.expected_out > p_check_in
  ) then
    raise exception 'Room is already reserved for the requested period';
  end if;

  insert into public.reservations(lodge_id, room_id, check_in, expected_out, rate, created_by, request_id)
  values (v_room.lodge_id, v_room.id, p_check_in, p_expected_out, v_room.rate, auth.uid(), p_request)
  returning id into v_reservation_id;

  insert into public.reservation_contacts(reservation_id, lodge_id, guest_name, phone)
  values (v_reservation_id, v_room.lodge_id, trim(p_guest_name), nullif(trim(p_guest_phone), ''));

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'RESERVATION_CREATED', v_reservation_id);

  return v_reservation_id;
end
$function$;
revoke all on function "public"."create_reservation"(p_room uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."create_reservation"(p_room uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.create_room(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room_id uuid;
  v_categories_exist boolean;
begin
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 or p_request is null then
    raise exception 'Invalid room details';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  select id into v_room_id from public.rooms
  where lodge_id = p_lodge and number = trim(p_number);
  if found then
    select id into v_room_id from public.rooms
    where lodge_id = p_lodge and number = trim(p_number)
      and room_type = trim(p_room_type) and rate = p_rate;
    if found then
      return v_room_id;
    end if;
    raise exception 'Room number already exists with different details';
  end if;

  insert into public.rooms(lodge_id, number, room_type, rate)
  values (p_lodge, trim(p_number), trim(p_room_type), p_rate)
  returning id into v_room_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'ROOM_CREATED', v_room_id);
  return v_room_id;
end
$function$;
revoke all on function "public"."create_room"(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."create_room"(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.dashboard(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(lodge_id uuid, lodge_name text, rooms bigint, occupied bigint, booked_turnover numeric, cash_collected numeric, booked_nights bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.id,l.name,
    (select count(*) from public.rooms r where r.lodge_id=l.id),
    (select count(*) from public.stays s where s.lodge_id=l.id and s.check_out is null),
    coalesce((select sum(s.rate::numeric*s.nights + coalesce(s.additional_guest_charge_total,0)) from public.stays s where s.lodge_id=l.id and s.check_in>=p_from and s.check_in<p_to),0),
    coalesce((select sum(p.amount) from public.payments p where p.lodge_id=l.id and p.received_at>=p_from and p.received_at<p_to),0),
    (select coalesce(sum(s.nights),0) from public.stays s where s.lodge_id=l.id and s.check_in>=p_from and s.check_in<p_to)
  from public.lodges l where private.allowed(l.id,array['LODGE_OWNER']::public.portal_role[]) and p_from<p_to
$function$;
revoke all on function "public"."dashboard"(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."dashboard"(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.extend_stay(p_stay uuid, p_new_expected_out timestamp with time zone, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_stay public.stays;
  v_existing public.stay_extensions;
  v_new_nights integer;
  v_added_nights integer;
  v_extension_id uuid;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'Request id is required';
  end if;

  select * into v_existing from public.stay_extensions where request_id = p_request;
  if found then
    if v_existing.stay_id = v_stay.id and v_existing.new_expected_out = p_new_expected_out
       and v_existing.created_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;
  if v_stay.check_out is not null or p_new_expected_out is null
     or p_new_expected_out <= v_stay.expected_out then
    raise exception 'Stay cannot be extended in its current state';
  end if;

  perform 1 from public.rooms where id = v_stay.room_id for update;
  v_added_nights := greatest(1, ceil(extract(epoch from (p_new_expected_out - v_stay.expected_out)) / 86400)::integer);
  v_new_nights := v_stay.nights + v_added_nights;
  if v_new_nights > 365 or exists (
    select 1 from public.stays s
    where s.room_id = v_stay.room_id and s.id <> v_stay.id
      and s.check_in < p_new_expected_out
      and coalesce(s.check_out, s.expected_out) > v_stay.expected_out
  ) or exists (
    select 1 from public.reservations r
    where r.room_id = v_stay.room_id and r.status = 'CONFIRMED'
      and r.check_in < p_new_expected_out and r.expected_out > v_stay.expected_out
  ) then
    raise exception 'Stay extension conflicts with room availability';
  end if;

  insert into public.stay_extensions(
    lodge_id, stay_id, previous_expected_out, new_expected_out, added_nights, created_by, request_id
  ) values (
    v_stay.lodge_id, v_stay.id, v_stay.expected_out, p_new_expected_out,
    v_added_nights, auth.uid(), p_request
  ) returning id into v_extension_id;

  update public.stays set expected_out = p_new_expected_out, nights = v_new_nights where id = v_stay.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_stay.lodge_id, auth.uid(), 'STAY_EXTENDED', v_stay.id);
  return v_extension_id;
end
$function$;
revoke all on function "public"."extend_stay"(p_stay uuid, p_new_expected_out timestamp with time zone, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."extend_stay"(p_stay uuid, p_new_expected_out timestamp with time zone, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.finish_owner_receptionist_account(p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text, p_full_name text, p_job_title text, p_employee_number text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user auth.users%rowtype;
begin
  perform 1 from public.profiles p
  join public.lodge_memberships m on m.user_id = p.user_id
  join public.lodges l on l.id = m.lodge_id
  where p.user_id = p_actor and p.role = 'LODGE_OWNER' and p.account_status = 'ACTIVE'
    and m.lodge_id = p_lodge and m.membership_role = 'LODGE_OWNER' and m.status = 'ACTIVE'
    and l.status = 'ACTIVE'
  for share of p, m, l;
  if not found then
    raise exception 'Active lodge owner membership is required' using errcode = '42501';
  end if;
  if coalesce(p_login, '') !~ '^reception-[0-9a-f]{32}@lodgeledger[.]invalid$'
     or coalesce(p_fingerprint, '') !~ '^[0-9a-f]{64}$'
     or coalesce(length(trim(p_full_name)), 0) not between 2 and 120
     or coalesce(length(trim(p_job_title)), 0) not between 1 and 120
     or length(trim(p_employee_number)) > 80 then
    raise exception 'Invalid receptionist account details' using errcode = '22023';
  end if;

  select * into v_user from auth.users where email = p_login for update;
  if not found then return null; end if;
  if v_user.email_confirmed_at is null
     or (v_user.raw_app_meta_data ->> 'owner_receptionist_fingerprint') is distinct from p_fingerprint then
    raise exception 'Login belongs to another account or request' using errcode = '23505';
  end if;

  if exists (select 1 from public.administrative_audit_logs
    where actor_id = p_actor and action = 'RECEPTIONIST_ACCOUNT_CREATED'
      and target_type = 'profile' and target_id = v_user.id::text) then
    return v_user.id;
  end if;

  insert into public.profiles (user_id, role, lodge_id, email, full_name, account_status,
    email_verified, employee_number, created_by)
  values (v_user.id, 'RECEPTIONIST', p_lodge, p_login, trim(p_full_name), 'ACTIVE',
    true, nullif(trim(p_employee_number), ''), p_actor);
  insert into public.lodge_memberships (lodge_id, user_id, membership_role, assigned_by)
  values (p_lodge, v_user.id, 'RECEPTIONIST', p_actor);
  insert into public.staff_members (lodge_id, user_id, job_title)
  values (p_lodge, v_user.id, trim(p_job_title));
  insert into public.administrative_audit_logs (actor_id, action, target_type, target_id, reason, details)
  values (p_actor, 'RECEPTIONIST_ACCOUNT_CREATED', 'profile', v_user.id::text,
    'Owner created receptionist login', jsonb_build_object('lodge_id', p_lodge));
  return v_user.id;
end
$function$;
revoke all on function "public"."finish_owner_receptionist_account"(p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text, p_full_name text, p_job_title text, p_employee_number text) from public, anon, authenticated, service_role;
grant execute on function "public"."finish_owner_receptionist_account"(p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text, p_full_name text, p_job_title text, p_employee_number text) to service_role;
CREATE OR REPLACE FUNCTION public.get_lodge_dashboard(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'LODGE_OWNER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'occupied', d.occupied,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'booked_nights', d.booked_nights,
    'outstanding_balance', (
      select coalesce(sum(x.due - x.paid), 0) from (
        select s.rate * s.nights as due,
          (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id) as paid
        from public.stays s
        where s.lodge_id = d.lodge_id and s.check_out is null
      ) x
    ),
    'pending_adjustments', (
      select count(*) from public.payment_adjustments a
      where a.lodge_id = d.lodge_id and a.status = 'REQUESTED'
    ),
    'requested_refunds', (
      select count(*) from public.refunds r
      where r.lodge_id = d.lodge_id and r.status = 'REQUESTED'
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal management dashboard; not an official financial statement.'
  );
end
$function$;
revoke all on function "public"."get_lodge_dashboard"(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."get_lodge_dashboard"(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.get_payment_collection(p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."get_payment_collection"(p_limit integer, p_offset integer) from public, anon, authenticated, service_role;
grant execute on function "public"."get_payment_collection"(p_limit integer, p_offset integer) to authenticated;
CREATE OR REPLACE FUNCTION public.get_payment_history(p_stay uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."get_payment_history"(p_stay uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."get_payment_history"(p_stay uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.get_receipt_detail(p_receipt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."get_receipt_detail"(p_receipt uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."get_receipt_detail"(p_receipt uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.get_reception_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."get_reception_dashboard"() from public, anon, authenticated, service_role;
grant execute on function "public"."get_reception_dashboard"() to authenticated;
CREATE OR REPLACE FUNCTION public.get_stay_guests(p_stay uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."get_stay_guests"(p_stay uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."get_stay_guests"(p_stay uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.guest_access_settings(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER','RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  return (select jsonb_build_object('enabled',guest_self_service_enabled,'name',name,'payment_instructions',guest_payment_instructions) from public.lodges where id=p_lodge);
end $function$;
revoke all on function "public"."guest_access_settings"(p_lodge uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_access_settings"(p_lodge uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.guest_claim_payment(p_lodge uuid, p_code uuid, p_client_request uuid, p_amount bigint, p_method text, p_reference text, p_checkout boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; s public.stays; c private.guest_payment_claims; v_balance bigint; v_ref text; v_id uuid;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  select * into r from private.guest_self_requests where id=r.id for update;
  if r.status<>'APPROVED' or r.stay_id is null then raise exception 'Reception must approve your check-in first'; end if;
  if p_client_request is null or p_amount is null or p_amount<=0 or p_method not in ('Cash','M-Pesa','Mixx by Yas','Airtel Money','HaloPesa','Bank transfer','Card') or p_method is null or p_checkout is null then raise exception 'Invalid payment details'; end if;
  v_ref:=nullif(trim(p_reference),'');
  if p_method<>'Cash' and (v_ref is null or length(v_ref)<3 or length(v_ref)>120) then raise exception 'Enter the actual transaction reference'; end if;
  if p_method='Cash' then v_ref:=null; end if;
  select * into c from private.guest_payment_claims where request_id=r.id and client_request=p_client_request;
  if found then
    if c.amount=p_amount and c.method=p_method and c.reference is not distinct from v_ref then
      if p_checkout then update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id; end if;
      return c.id;
    end if;
    raise exception 'Payment request already used';
  end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then raise exception 'Stay already checked out'; end if;
  v_balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
  if p_amount>v_balance then raise exception 'Amount exceeds the outstanding balance'; end if;
  if exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'A payment is already waiting for reception'; end if;
  if v_ref is not null and exists(select 1 from private.guest_payment_claims where lodge_id=p_lodge and lower(method)=lower(p_method) and lower(reference)=lower(v_ref) and status in ('PENDING','APPROVED')) then raise exception 'Transaction reference is already submitted'; end if;
  insert into private.guest_payment_claims(request_id,client_request,lodge_id,amount,method,reference)
    values(r.id,p_client_request,p_lodge,p_amount,p_method,v_ref) returning id into v_id;
  if p_checkout then update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id; end if;
  return v_id;
end $function$;
revoke all on function "public"."guest_claim_payment"(p_lodge uuid, p_code uuid, p_client_request uuid, p_amount bigint, p_method text, p_reference text, p_checkout boolean) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_claim_payment"(p_lodge uuid, p_code uuid, p_client_request uuid, p_amount bigint, p_method text, p_reference text, p_checkout boolean) to authenticated;
grant execute on function "public"."guest_claim_payment"(p_lodge uuid, p_code uuid, p_client_request uuid, p_amount bigint, p_method text, p_reference text, p_checkout boolean) to anon;
CREATE OR REPLACE FUNCTION public.guest_location_options(p_parent uuid, p_level text)
 RETURNS TABLE(id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select j.id,j.name from public.geographic_jurisdictions j
  where j.active and j.level=p_level and p_level in ('REGION','DISTRICT','COUNCIL','WARD')
    and j.parent_id is not distinct from p_parent order by j.name limit 1000
$function$;
revoke all on function "public"."guest_location_options"(p_parent uuid, p_level text) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_location_options"(p_parent uuid, p_level text) to authenticated;
grant execute on function "public"."guest_location_options"(p_parent uuid, p_level text) to anon;
CREATE OR REPLACE FUNCTION public.guest_lodge_catalog(p_lodge uuid, p_nights integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare name text; enabled boolean; result jsonb;
begin
  select l.name,l.guest_self_service_enabled into name,enabled from public.lodges l where l.id=p_lodge and l.status='ACTIVE';
  if not found then raise exception 'Guest service unavailable for this lodge' using errcode='22023'; end if;
  if p_nights is null or p_nights not between 1 and 365 then raise exception 'Choose a valid stay duration'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate) order by r.number),'[]'::jsonb) into result
  from (select * from public.rooms rm where rm.lodge_id=p_lodge and rm.status='Available'
    and not exists(select 1 from public.stays s where s.room_id=rm.id and s.check_out is null)
    and not exists(select 1 from public.reservations b where b.room_id=rm.id and b.status='CONFIRMED' and b.check_in<now()+make_interval(days=>p_nights) and b.expected_out>now())
    order by rm.number limit 250) r where enabled;
  return jsonb_build_object('name',name,'enabled',enabled,'rooms',result);
end $function$;
revoke all on function "public"."guest_lodge_catalog"(p_lodge uuid, p_nights integer) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_lodge_catalog"(p_lodge uuid, p_nights integer) to authenticated;
grant execute on function "public"."guest_lodge_catalog"(p_lodge uuid, p_nights integer) to anon;
CREATE OR REPLACE FUNCTION public.guest_request_checkout(p_lodge uuid, p_code uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; s public.stays;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  select * into r from private.guest_self_requests where id=r.id for update;
  if r.status<>'APPROVED' then raise exception 'Reception must approve your check-in first'; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then return; end if;
  update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id;
end $function$;
revoke all on function "public"."guest_request_checkout"(p_lodge uuid, p_code uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_request_checkout"(p_lodge uuid, p_code uuid) to authenticated;
grant execute on function "public"."guest_request_checkout"(p_lodge uuid, p_code uuid) to anon;
CREATE OR REPLACE FUNCTION public.guest_stay_status(p_lodge uuid, p_code uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; s public.stays; v_paid bigint; v_booked bigint; v_status text; result jsonb;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  v_status:=case when r.status='PENDING' and r.expires_at<=now() then 'EXPIRED' else r.status end;
  if r.stay_id is null then return jsonb_build_object('status',v_status,'nights',r.nights,'booked',r.quoted_rate*r.nights,'paid',0,'balance',r.quoted_rate*r.nights,'checkout_requested',false,'payment_pending',false,'receipts','[]'::jsonb); end if;
  select * into s from public.stays where id=r.stay_id and lodge_id=p_lodge;
  if s.check_out is not null then v_status:='CHECKED_OUT'; end if;
  select coalesce(sum(amount),0) into v_paid from public.payments where stay_id=s.id;
  v_booked:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0);
  select coalesce(jsonb_agg(jsonb_build_object('code',rec.receipt_code,'date',rec.created_at,'amount',rec.amount_snapshot,'method',rec.method_snapshot,
      'guest',rec.guest_name_snapshot,'room',rec.room_number_snapshot,'paid',rec.total_paid_at_issuance,'balance',rec.outstanding_at_issuance) order by rec.created_at),'[]'::jsonb) into result
    from public.receipts rec join public.payments p on p.id=rec.payment_id where p.stay_id=s.id and rec.lodge_id=p_lodge and rec.classification='INTERNAL_ONLY' and rec.amount_snapshot is not null;
  return jsonb_build_object('status',v_status,'room',(select number from public.rooms where id=s.room_id),'nights',s.nights,'booked',v_booked,
    'paid',v_paid,'balance',greatest(v_booked-v_paid,0),'checkout_requested',r.checkout_requested_at is not null and s.check_out is null,
    'payment_pending',exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING'),'receipts',result, 'payment_instructions',(select guest_payment_instructions from public.lodges where id=p_lodge));
end $function$;
revoke all on function "public"."guest_stay_status"(p_lodge uuid, p_code uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_stay_status"(p_lodge uuid, p_code uuid) to authenticated;
grant execute on function "public"."guest_stay_status"(p_lodge uuid, p_code uuid) to anon;
CREATE OR REPLACE FUNCTION public.guest_submit_checkin(p_lodge uuid, p_code uuid, p_room uuid, p_nights integer, p_rate bigint, p_details jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_room public.rooms; v_existing private.guest_self_requests; v_id uuid; v_phone bytea;
begin
  if p_code is null or substring(p_code::text,15,1)<>'4' or substring(p_code::text,20,1) not in ('8','9','a','b') then
    raise exception 'Invalid guest ID';
  end if;
  -- Serialize submissions per lodge: limits and retry check are atomic.
  perform pg_advisory_xact_lock(hashtextextended(p_lodge::text,0));
  select * into v_existing from private.guest_self_requests where code_hash=private.guest_code_hash(p_code);
  if found then
    if v_existing.lodge_id=p_lodge and v_existing.room_id=p_room and v_existing.nights=p_nights and v_existing.quoted_rate=p_rate
       and (v_existing.details is null or v_existing.details=p_details) then return v_existing.id; end if;
    raise exception 'Guest ID already used';
  end if;
  if not exists(select 1 from public.lodges where id=p_lodge and status='ACTIVE' and guest_self_service_enabled) then raise exception 'Guest check-in is unavailable'; end if;
  if p_nights is null or p_nights not between 1 and 365 or p_details is null or jsonb_typeof(p_details)<>'object' or pg_column_size(p_details)>8192
     or coalesce(p_details->>'id_type','') not in ('NIDA','Voter ID','Passport','Driving License') then raise exception 'Invalid guest details'; end if;
  if coalesce(p_details->>'phone','') !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'A valid mobile number is required'; end if;
  perform private.validate_guest_payload(p_details->>'full_name',p_details->>'phone',p_details->>'id_type',p_details->>'id_number',
    p_details->>'citizenship_iso',p_details->>'residence_iso',p_details->>'region',p_details->>'district',p_details->>'council',p_details->>'ward',
    p_details->>'email',null);
  v_phone := sha256(convert_to(p_details->>'phone','UTF8'));
  if (select count(*) from private.guest_self_requests where lodge_id=p_lodge and created_at>now()-interval '1 hour')>=60
    or (select count(*) from private.guest_self_requests where lodge_id=p_lodge and phone_hash=v_phone and created_at>now()-interval '1 hour')>=5 then
    raise exception 'Too many requests. Please contact reception.';
  end if;
  select * into v_room from public.rooms where id=p_room and lodge_id=p_lodge;
  if not found or v_room.status<>'Available' or v_room.rate is distinct from p_rate
    or exists(select 1 from public.stays where room_id=p_room and check_out is null)
    or exists(select 1 from public.reservations where room_id=p_room and status='CONFIRMED' and check_in<now()+make_interval(days=>p_nights) and expected_out>now()) then
    raise exception 'Room availability or price has changed. Select a room again.';
  end if;
  insert into private.guest_self_requests(lodge_id,room_id,code_hash,phone_hash,details,nights,quoted_rate)
    values(p_lodge,p_room,private.guest_code_hash(p_code),v_phone,p_details,p_nights,p_rate) returning id into v_id;
  return v_id;
end $function$;
revoke all on function "public"."guest_submit_checkin"(p_lodge uuid, p_code uuid, p_room uuid, p_nights integer, p_rate bigint, p_details jsonb) from public, anon, authenticated, service_role;
grant execute on function "public"."guest_submit_checkin"(p_lodge uuid, p_code uuid, p_room uuid, p_nights integer, p_rate bigint, p_details jsonb) to authenticated;
grant execute on function "public"."guest_submit_checkin"(p_lodge uuid, p_code uuid, p_room uuid, p_nights integer, p_rate bigint, p_details jsonb) to anon;
CREATE OR REPLACE FUNCTION public.initialize_owner_profile()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u auth.users%rowtype;
begin
  select * into u from auth.users where id=auth.uid() for update;
  if not found or u.email_confirmed_at is null or u.email is null
     or lower(u.email) like '%@lodgeledger.invalid'
     or (u.raw_user_meta_data ->> 'lodgeledger_owner_signup') is distinct from 'true' then
    raise exception 'A confirmed owner registration is required' using errcode='42501';
  end if;
  if exists (select 1 from public.profiles where user_id=u.id) then
    if exists (select 1 from public.profiles where user_id=u.id and role='LODGE_OWNER' and account_status in ('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE')) then return u.id; end if;
    raise exception 'This account does not have owner access' using errcode='42501';
  end if;
  insert into public.profiles(user_id, role, email, email_verified, account_status)
    values(u.id, 'LODGE_OWNER', lower(u.email), true, 'PENDING_APPROVAL');
  return u.id;
end $function$;
revoke all on function "public"."initialize_owner_profile"() from public, anon, authenticated, service_role;
grant execute on function "public"."initialize_owner_profile"() to authenticated;
CREATE OR REPLACE FUNCTION public.mark_clean(p_room uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.rooms;
begin select * into r from public.rooms where id=p_room for update;
 if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
 if r.status<>'Needs Cleaning' then raise exception 'Invalid room state'; end if;
 update public.rooms set status='Available' where id=r.id;
 insert into public.audit_logs(lodge_id,actor,action,entity_id) values(r.lodge_id,auth.uid(),'ROOM_CLEAN',r.id);
end $function$;
revoke all on function "public"."mark_clean"(p_room uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."mark_clean"(p_room uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification and user_id = auth.uid();
  if not found then
    raise exception 'Notification not found' using errcode = '42501';
  end if;
end
$function$;
revoke all on function "public"."mark_notification_read"(p_notification uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."mark_notification_read"(p_notification uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.open_staff_shift(p_opening_cash bigint, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge_id uuid;
  v_shift_id uuid;
  v_existing public.staff_shifts;
begin
  select lodge_id into v_lodge_id
  from public.profiles
  where user_id = auth.uid() and role = 'RECEPTIONIST';
  if v_lodge_id is null or not private.allowed(v_lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_request is null then
    raise exception 'Invalid shift details';
  end if;

  select * into v_existing from public.staff_shifts where request_id = p_request;
  if found then
    if v_existing.user_id = auth.uid() and v_existing.lodge_id = v_lodge_id
       and v_existing.opening_cash = p_opening_cash then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  insert into public.staff_shifts(lodge_id, user_id, opening_cash, request_id)
  values (v_lodge_id, auth.uid(), p_opening_cash, p_request)
  returning id into v_shift_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_lodge_id, auth.uid(), 'STAFF_SHIFT_OPENED', v_shift_id);
  return v_shift_id;
end
$function$;
revoke all on function "public"."open_staff_shift"(p_opening_cash bigint, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."open_staff_shift"(p_opening_cash bigint, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.owner_set_staff_access(p_lodge uuid, p_user uuid, p_active boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
     or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[])
     or not private.has_permission('lodge.staff.manage') then
    raise exception 'Authorized lodge-owner permission is required' using errcode = '42501';
  end if;
  if p_active is null or nullif(trim(p_reason), '') is null then
    raise exception 'Staff access status and audit reason are required';
  end if;
  update public.lodge_memberships m
  set status = case when p_active then 'ACTIVE' else 'SUSPENDED' end,
      updated_at = now()
  where m.lodge_id = p_lodge and m.user_id = p_user
    and m.membership_role = 'RECEPTIONIST'
    and exists (
      select 1 from public.profiles p
      where p.user_id = p_user and p.role = 'RECEPTIONIST'
    );
  if not found then raise exception 'Receptionist membership not found'; end if;
  update public.staff_members
  set active = p_active, updated_at = now()
  where lodge_id = p_lodge and user_id = p_user;
  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'OWNER_STAFF_ACCESS_CHANGED', 'profile', p_user::text, trim(p_reason),
    jsonb_build_object('lodge_id', p_lodge, 'active', p_active)
  );
end
$function$;
revoke all on function "public"."owner_set_staff_access"(p_lodge uuid, p_user uuid, p_active boolean, p_reason text) from public, anon, authenticated, service_role;
grant execute on function "public"."owner_set_staff_access"(p_lodge uuid, p_user uuid, p_active boolean, p_reason text) to authenticated;
CREATE OR REPLACE FUNCTION public.owner_setup_lodge(p_name text, p_owner_name text, p_phone text, p_ward uuid, p_street text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.profiles%rowtype; location record; lodge uuid;
begin
  select * into p from public.profiles where user_id=auth.uid() for update;
  if not found or p.role<>'LODGE_OWNER' or p.account_status not in ('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE')
    or not exists(select 1 from auth.users u where u.id=p.user_id and u.email_confirmed_at is not null)
    then raise exception 'Confirmed owner access is required' using errcode='42501'; end if;
  if p.lodge_id is not null then
    if private.allowed(p.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then return p.lodge_id; end if;
    raise exception 'Existing lodge access is not active' using errcode='42501';
  end if;
  if coalesce(length(trim(p_name)),0) not between 2 and 200
     or coalesce(length(trim(p_owner_name)),0) not between 2 and 120
     or coalesce(length(trim(p_phone)),0) not between 5 and 32
     or length(trim(p_street))>200 then
    raise exception 'Valid lodge name, owner name and contact phone are required' using errcode='22023';
  end if;
  select * into location from private.lodge_registration_location(p_ward);
  if not found then raise exception 'Choose a valid lodge location' using errcode='22023'; end if;
  insert into public.lodges(name,owner_name,phone,region,district,council,ward,street,jurisdiction_id,status)
  values(trim(p_name),trim(p_owner_name),trim(p_phone),location.region,location.district,location.council,location.ward,
    nullif(trim(p_street),''),p_ward,'ACTIVE') returning id into lodge;
  update public.profiles set lodge_id=lodge, account_status='ACTIVE', email_verified=true,
    full_name=trim(p_owner_name), phone=trim(p_phone), updated_at=now() where user_id=p.user_id;
  insert into public.lodge_ownership(lodge_id,owner_user_id,status) values(lodge,p.user_id,'ACTIVE');
  insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values(lodge,p.user_id,'LODGE_OWNER',p.user_id);
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(lodge,p.user_id,'OWNER_LODGE_CREATED',lodge);
  return lodge;
end $function$;
revoke all on function "public"."owner_setup_lodge"(p_name text, p_owner_name text, p_phone text, p_ward uuid, p_street text) from public, anon, authenticated, service_role;
grant execute on function "public"."owner_setup_lodge"(p_name text, p_owner_name text, p_phone text, p_ward uuid, p_street text) to authenticated;
CREATE OR REPLACE FUNCTION public.owner_staff_directory(p_lodge uuid)
 RETURNS TABLE(id uuid, user_id uuid, full_name text, email text, job_title text, active boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,s.user_id,p.full_name,p.email,s.job_title,
    (s.active and m.status='ACTIVE' and p.account_status='ACTIVE')
    from public.staff_members s
    join public.profiles p on p.user_id=s.user_id and p.role='RECEPTIONIST'
    join public.lodge_memberships m on m.lodge_id=s.lodge_id and m.user_id=s.user_id
    where s.lodge_id=p_lodge order by s.created_at desc;
end $function$;
revoke all on function "public"."owner_staff_directory"(p_lodge uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."owner_staff_directory"(p_lodge uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.owner_stay_ledger(p_lodge uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(stay_id uuid, room text, check_in timestamp with time zone, check_out timestamp with time zone, booked numeric, paid numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,r.number,s.check_in,s.check_out,
    s.rate::numeric*s.nights + coalesce(s.additional_guest_charge_total,0),
    coalesce((select sum(p.amount) from public.payments p where p.stay_id=s.id),0)
    from public.stays s join public.rooms r on r.id=s.room_id and r.lodge_id=s.lodge_id
    where s.lodge_id=p_lodge order by s.check_in desc,s.id limit greatest(1,least(coalesce(p_limit,100),100));
end $function$;
revoke all on function "public"."owner_stay_ledger"(p_lodge uuid, p_limit integer) from public, anon, authenticated, service_role;
grant execute on function "public"."owner_stay_ledger"(p_lodge uuid, p_limit integer) to authenticated;
CREATE OR REPLACE FUNCTION public.reassign_primary_guest(p_stay uuid, p_new_guest_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."reassign_primary_guest"(p_stay uuid, p_new_guest_id uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."reassign_primary_guest"(p_stay uuid, p_new_guest_id uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.reception_approve_guest_checkout(p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; s public.stays; balance bigint;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if r.checkout_requested_at is null or r.stay_id is null then raise exception 'No checkout requested'; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then return; end if;
  balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
  if balance>0 or exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'Verify all payments and settle the outstanding balance first'; end if;
  perform public.check_out(s.id);
  update private.guest_self_requests set checkout_reviewed_at=now() where id=r.id;
end $function$;
revoke all on function "public"."reception_approve_guest_checkout"(p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."reception_approve_guest_checkout"(p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.reception_guest_queue(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare checks jsonb; claims jsonb; outs jsonb;
begin
  if not private.allowed(p_lodge,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'created_at',q.created_at,'room',rm.number,'rate',q.quoted_rate,'nights',q.nights,'details',q.details) order by q.created_at),'[]'::jsonb) into checks
  from private.guest_self_requests q join public.rooms rm on rm.id=q.room_id where q.lodge_id=p_lodge and q.status='PENDING' and q.expires_at>now();
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'created_at',c.created_at,'guest',g.full_name,'room',rm.number,'amount',c.amount,'method',c.method,'reference',c.reference) order by c.created_at),'[]'::jsonb) into claims
  from private.guest_payment_claims c join private.guest_self_requests q on q.id=c.request_id join public.stays s on s.id=q.stay_id join public.guests g on g.id=s.guest_id join public.rooms rm on rm.id=s.room_id
  where c.lodge_id=p_lodge and c.status='PENDING';
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'created_at',q.checkout_requested_at,'guest',g.full_name,'room',rm.number,'balance',
    greatest(s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id),0),
    'payment_pending',exists(select 1 from private.guest_payment_claims c where c.request_id=q.id and c.status='PENDING')) order by q.checkout_requested_at),'[]'::jsonb) into outs
  from private.guest_self_requests q join public.stays s on s.id=q.stay_id join public.guests g on g.id=s.guest_id join public.rooms rm on rm.id=s.room_id
  where q.lodge_id=p_lodge and q.checkout_requested_at is not null and s.check_out is null;
  return jsonb_build_object('checkins',checks,'payments',claims,'checkouts',outs);
end $function$;
revoke all on function "public"."reception_guest_queue"(p_lodge uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."reception_guest_queue"(p_lodge uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.reception_review_guest_checkin(p_request uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.guest_self_requests; v_stay uuid; room public.rooms;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  if r.status<>'PENDING' then return; end if;
  if not p_approve then update private.guest_self_requests set status='DECLINED',details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id; return; end if;
  if r.expires_at<=now() then raise exception 'Request expired'; end if;
  select * into room from public.rooms where id=r.room_id and lodge_id=r.lodge_id for update;
  if not found or room.rate<>r.quoted_rate then raise exception 'Room rate changed; ask guest to submit again'; end if;
  select stay_id into v_stay from public.check_in_multi_guest(r.room_id,r.nights,jsonb_build_array(r.details),0,null,r.id,null);
  if v_stay is null then raise exception 'Check-in not completed'; end if;
  update private.guest_self_requests set status='APPROVED',stay_id=v_stay,details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
end $function$;
revoke all on function "public"."reception_review_guest_checkin"(p_request uuid, p_approve boolean) from public, anon, authenticated, service_role;
grant execute on function "public"."reception_review_guest_checkin"(p_request uuid, p_approve boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.reception_review_guest_payment(p_claim uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c private.guest_payment_claims; r private.guest_self_requests; s public.stays; p uuid; receipt uuid;
begin
  select * into c from private.guest_payment_claims where id=p_claim;
  if not found or not private.allowed(c.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into r from private.guest_self_requests where id=c.request_id for update;
  select * into c from private.guest_payment_claims where id=p_claim for update;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  if c.status<>'PENDING' then return; end if;
  if not p_approve then update private.guest_payment_claims set status='DECLINED',reviewed_by=auth.uid(),reviewed_at=now() where id=c.id; return; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then raise exception 'Stay already checked out'; end if;
  p:=public.record_payment(s.id,c.amount,c.method,c.id);
  receipt:=public.create_internal_receipt(p,c.id);
  update private.guest_payment_claims set status='APPROVED',payment_id=p,receipt_id=receipt,reviewed_by=auth.uid(),reviewed_at=now() where id=c.id;
end $function$;
revoke all on function "public"."reception_review_guest_payment"(p_claim uuid, p_approve boolean) from public, anon, authenticated, service_role;
grant execute on function "public"."reception_review_guest_payment"(p_claim uuid, p_approve boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.reconcile_payments(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_report jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reconciliation window is required';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'lodge_id', p_lodge,
    'window_from', p_from,
    'window_to', p_to,
    'payments_by_method', coalesce((
      select jsonb_object_agg(method, total)
      from (
        select method, sum(amount) as total
        from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
        group by method
      ) m
    ), '{}'::jsonb),
    'payments_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
    ), 0),
    'refunds_authorized_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_from and authorized_at < p_to
    ), 0),
    'adjustments_net', coalesce((
      select sum(a.amount_delta)
      from public.payment_adjustments a
      join public.payments p on p.id = a.payment_id
      where a.lodge_id = p_lodge and a.status = 'APPROVED'
        and a.reviewed_at >= p_from and a.reviewed_at < p_to
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge and created_at >= p_from and created_at < p_to
    ), 0),
    'ledger_payment_entries', coalesce((
      select sum(amount) from public.revenue_ledger
      where lodge_id = p_lodge and entry_type = 'PAYMENT'
        and recorded_at >= p_from and recorded_at < p_to
    ), 0),
    'ledger_expense_entries', coalesce((
      select sum(amount) from public.revenue_ledger
      where lodge_id = p_lodge and entry_type = 'EXPENSE'
        and recorded_at >= p_from and recorded_at < p_to
    ), 0),
    'closed_shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'shift_id', s.id, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
        'opening_cash', s.opening_cash, 'expected_cash', s.expected_cash,
        'counted_cash', s.counted_cash, 'difference', s.difference
      ) order by s.closed_at)
      from public.staff_shifts s
      where s.lodge_id = p_lodge and s.closed_at >= p_from and s.closed_at < p_to
    ), '[]'::jsonb),
    'shift_cash_variance_total', coalesce((
      select sum(difference) from public.staff_shifts
      where lodge_id = p_lodge and closed_at >= p_from and closed_at < p_to
    ), 0)
  ) into v_report;

  return v_report || jsonb_build_object(
    'ledger_matches_payments', (v_report->>'payments_total')::bigint = (v_report->>'ledger_payment_entries')::bigint,
    'disclaimer', 'Internal reconciliation report; not an official financial statement.'
  );
end
$function$;
revoke all on function "public"."reconcile_payments"(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."reconcile_payments"(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.record_expense(p_amount bigint, p_category text, p_description text, p_incurred_on date, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge_id uuid;
  v_expense_id uuid;
  v_existing public.expenses;
begin
  select lodge_id into v_lodge_id
  from public.profiles
  where user_id = auth.uid() and role = 'LODGE_OWNER';
  if v_lodge_id is null or not private.allowed(v_lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or nullif(trim(p_category), '') is null
     or nullif(trim(p_description), '') is null or p_incurred_on is null or p_request is null then
    raise exception 'Invalid expense details';
  end if;

  select * into v_existing from public.expenses where request_id = p_request;
  if found then
    if v_existing.lodge_id = v_lodge_id and v_existing.amount = p_amount
       and v_existing.created_by = auth.uid() and v_existing.category = trim(p_category)
       and v_existing.description = trim(p_description) and v_existing.incurred_on = p_incurred_on then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  insert into public.expenses(lodge_id, amount, category, description, incurred_on, created_by, request_id)
  values (v_lodge_id, p_amount, trim(p_category), trim(p_description), p_incurred_on, auth.uid(), p_request)
  returning id into v_expense_id;
  insert into public.revenue_ledger(lodge_id, entry_type, source_id, amount)
  values (v_lodge_id, 'EXPENSE', v_expense_id, -p_amount);
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_lodge_id, auth.uid(), 'EXPENSE_RECORDED', v_expense_id);
  return v_expense_id;
end
$function$;
revoke all on function "public"."record_expense"(p_amount bigint, p_category text, p_description text, p_incurred_on date, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."record_expense"(p_amount bigint, p_category text, p_description text, p_incurred_on date, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_stay public.stays;
  v_existing public.payments;
  v_paid bigint;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'Request id is required';
  end if;

  select * into v_existing from public.payments where request_id = p_request;
  if found then
    if v_existing.stay_id = p_stay and v_existing.amount = p_amount and v_existing.method = p_method then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be positive';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  if v_paid >= (v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total,0)) then
    raise exception 'The stay has no outstanding balance';
  end if;
  if p_amount > (v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total,0)) - v_paid then
    raise exception 'Payment exceeds the outstanding balance';
  end if;
  return public.record_payment(p_stay, p_amount, p_method, p_request);
end
$function$;
revoke all on function "public"."record_partial_payment"(p_stay uuid, p_amount bigint, p_method text, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."record_partial_payment"(p_stay uuid, p_amount bigint, p_method text, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.record_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."record_payment"(p_stay uuid, p_amount bigint, p_method text, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."record_payment"(p_stay uuid, p_amount bigint, p_method text, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.recover_payment(p_request uuid)
 RETURNS TABLE(request_id uuid, status text, payment_id uuid, amount bigint, method text, stay_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."recover_payment"(p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."recover_payment"(p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.recover_receipt(p_payment uuid, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return public.create_internal_receipt(p_payment, p_request);
end $function$;
revoke all on function "public"."recover_receipt"(p_payment uuid, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."recover_receipt"(p_payment uuid, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.reject_refund(p_refund uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."reject_refund"(p_refund uuid, p_reason text) from public, anon, authenticated, service_role;
grant execute on function "public"."reject_refund"(p_refund uuid, p_reason text) to authenticated;
CREATE OR REPLACE FUNCTION public.request_refund(p_payment uuid, p_amount bigint, p_reason text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.payments;
  v_refund_id uuid;
  v_existing public.refunds;
  v_reserved bigint;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_request is null or p_reason is null
     or p_reason not in ('DUPLICATE_PAYMENT', 'SERVICE_NOT_PROVIDED', 'GOODWILL', 'OTHER') then
    raise exception 'Invalid refund request';
  end if;

  select * into v_existing from public.refunds where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.amount = p_amount
       and v_existing.requested_by = auth.uid() and v_existing.reason = trim(p_reason) then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select coalesce(sum(amount), 0) into v_reserved
  from public.refunds
  where payment_id = v_payment.id and status in ('REQUESTED', 'AUTHORIZED', 'SETTLED');
  if p_amount > v_payment.amount - v_reserved then
    raise exception 'Refund amount exceeds the refundable balance';
  end if;

  insert into public.refunds(lodge_id, payment_id, amount, reason, requested_by, request_id)
  values (v_payment.lodge_id, v_payment.id, p_amount, trim(p_reason), auth.uid(), p_request)
  returning id into v_refund_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_payment.lodge_id, auth.uid(), 'REFUND_REQUESTED', v_refund_id);
  return v_refund_id;
end
$function$;
revoke all on function "public"."request_refund"(p_payment uuid, p_amount bigint, p_reason text, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."request_refund"(p_payment uuid, p_amount bigint, p_reason text, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.review_payment_adjustment(p_adjustment uuid, p_approve boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_adjustment public.payment_adjustments;
  v_payment public.payments;
  v_stay public.stays;
begin
  select * into v_adjustment from public.payment_adjustments where id = p_adjustment for update;
  if not found or not private.allowed(v_adjustment.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_approve is null or nullif(trim(p_reason), '') is null then
    raise exception 'A review decision and reason are required';
  end if;
  if v_adjustment.status = 'APPROVED' and p_approve then return; end if;
  if v_adjustment.status = 'REJECTED' and not p_approve then return; end if;
  if v_adjustment.status <> 'REQUESTED' then
    raise exception 'Adjustment was already reviewed';
  end if;

  if p_approve then
    select * into v_payment from public.payments where id = v_adjustment.payment_id for update;
    select * into v_stay from public.stays where id = v_payment.stay_id for update;
    if v_payment.amount + v_adjustment.amount_delta <= 0 then
      raise exception 'Payment amount would become invalid';
    end if;
    if (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = v_stay.id)
         + v_adjustment.amount_delta > v_stay.rate * v_stay.nights then
      raise exception 'Adjusted payments would exceed the stay balance';
    end if;

    update public.payments set amount = amount + v_adjustment.amount_delta where id = v_payment.id;
    update public.revenue_ledger set amount = amount + v_adjustment.amount_delta
    where entry_type = 'PAYMENT' and source_id = v_payment.id;
  end if;

  update public.payment_adjustments
  set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
      reviewed_by = auth.uid(), reviewed_at = now()
  where id = v_adjustment.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (
    v_adjustment.lodge_id, auth.uid(),
    case when p_approve then 'PAYMENT_ADJUSTMENT_APPROVED' else 'PAYMENT_ADJUSTMENT_REJECTED' end,
    v_adjustment.id
  );
end
$function$;
revoke all on function "public"."review_payment_adjustment"(p_adjustment uuid, p_approve boolean, p_reason text) from public, anon, authenticated, service_role;
grant execute on function "public"."review_payment_adjustment"(p_adjustment uuid, p_approve boolean, p_reason text) to authenticated;
CREATE OR REPLACE FUNCTION public.search_guests(p_query text, p_filters jsonb, p_limit integer, p_offset integer)
 RETURNS TABLE(id uuid, lodge_id uuid, full_name text, phone text, citizenship text, residence_country text, id_type text, id_number text, stay_id uuid, room_number text, is_primary boolean, is_active boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."search_guests"(p_query text, p_filters jsonb, p_limit integer, p_offset integer) from public, anon, authenticated, service_role;
grant execute on function "public"."search_guests"(p_query text, p_filters jsonb, p_limit integer, p_offset integer) to authenticated;
CREATE OR REPLACE FUNCTION public.set_guest_access(p_lodge uuid, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  update public.lodges set guest_self_service_enabled=p_enabled where id=p_lodge;
end $function$;
revoke all on function "public"."set_guest_access"(p_lodge uuid, p_enabled boolean) from public, anon, authenticated, service_role;
grant execute on function "public"."set_guest_access"(p_lodge uuid, p_enabled boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.set_guest_payment_instructions(p_lodge uuid, p_instructions text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if length(trim(p_instructions))>500 then raise exception 'Payment instructions must be at most 500 characters'; end if;
  update public.lodges set guest_payment_instructions=nullif(trim(p_instructions),'') where id=p_lodge;
end $function$;
revoke all on function "public"."set_guest_payment_instructions"(p_lodge uuid, p_instructions text) from public, anon, authenticated, service_role;
grant execute on function "public"."set_guest_payment_instructions"(p_lodge uuid, p_instructions text) to authenticated;
CREATE OR REPLACE FUNCTION public.settle_refund(p_refund uuid, p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."settle_refund"(p_refund uuid, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."settle_refund"(p_refund uuid, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.suspend_staff(p_lodge uuid, p_user uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform public.owner_set_staff_access(p_lodge, p_user, false, p_reason);
  update public.staff_members set active = false, updated_at = now()
  where lodge_id = p_lodge and user_id = p_user;
end
$function$;
revoke all on function "public"."suspend_staff"(p_lodge uuid, p_user uuid, p_reason text) from public, anon, authenticated, service_role;
grant execute on function "public"."suspend_staff"(p_lodge uuid, p_user uuid, p_reason text) to authenticated;
CREATE OR REPLACE FUNCTION public.transfer_room(p_stay uuid, p_to_room uuid, p_new_rate bigint, p_reason text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
revoke all on function "public"."transfer_room"(p_stay uuid, p_to_room uuid, p_new_rate bigint, p_reason text, p_request uuid) from public, anon, authenticated, service_role;
grant execute on function "public"."transfer_room"(p_stay uuid, p_to_room uuid, p_new_rate bigint, p_reason text, p_request uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.update_lodge(p_lodge uuid, p_name text, p_phone text, p_street text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge public.lodges;
begin
  select * into v_lodge from public.lodges where id = p_lodge for update;
  if not found or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 200
     or (p_phone is not null and length(trim(p_phone)) > 32)
     or (p_street is not null and length(trim(p_street)) > 200) then
    raise exception 'Invalid lodge details';
  end if;

  update public.lodges
  set name = trim(p_name),
      phone = nullif(trim(p_phone), ''),
      street = nullif(trim(p_street), '')
  where id = p_lodge;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'LODGE_UPDATED', p_lodge);
end
$function$;
revoke all on function "public"."update_lodge"(p_lodge uuid, p_name text, p_phone text, p_street text) from public, anon, authenticated, service_role;
grant execute on function "public"."update_lodge"(p_lodge uuid, p_name text, p_phone text, p_street text) to authenticated;
CREATE OR REPLACE FUNCTION public.update_reservation(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reservation public.reservations;
  v_room public.rooms;
begin
  select * into v_reservation from public.reservations where id = p_reservation for update;
  if not found or not private.allowed(v_reservation.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_reservation.status <> 'CONFIRMED' then
    raise exception 'Only confirmed reservations can be updated';
  end if;
  if nullif(trim(p_guest_name), '') is null or p_check_in is null or p_expected_out is null
     or p_expected_out <= p_check_in
     or p_expected_out > p_check_in + interval '365 days' then
    raise exception 'Invalid reservation details';
  end if;

  select * into v_room from public.rooms where id = v_reservation.room_id for update;
  if v_room.status = 'Maintenance' and v_reservation.check_in <= now() then
    raise exception 'Room is under maintenance';
  end if;

  if exists (
    select 1 from public.stays s
    where s.room_id = v_reservation.room_id
      and s.check_in < p_expected_out
      and coalesce(s.check_out, s.expected_out) > p_check_in
  ) or exists (
    select 1 from public.reservations r
    where r.room_id = v_reservation.room_id and r.status = 'CONFIRMED'
      and r.id <> v_reservation.id
      and r.check_in < p_expected_out and r.expected_out > p_check_in
  ) then
    raise exception 'Room is already reserved for the requested period';
  end if;

  update public.reservations
  set check_in = p_check_in, expected_out = p_expected_out, updated_at = now()
  where id = v_reservation.id;

  update public.reservation_contacts
  set guest_name = trim(p_guest_name), phone = nullif(trim(p_guest_phone), '')
  where reservation_id = v_reservation.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_reservation.lodge_id, auth.uid(), 'RESERVATION_UPDATED', v_reservation.id);
end
$function$;
revoke all on function "public"."update_reservation"(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function "public"."update_reservation"(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.update_room(p_room uuid, p_number text, p_room_type text, p_rate bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room public.rooms;
  v_categories_exist boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 then
    raise exception 'Invalid room details';
  end if;

  if exists (
    select 1 from public.rooms r
    where r.lodge_id = v_room.lodge_id and r.number = trim(p_number) and r.id <> v_room.id
  ) then
    raise exception 'Room number already exists';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  update public.rooms
  set number = trim(p_number), room_type = trim(p_room_type), rate = p_rate
  where id = v_room.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'ROOM_UPDATED', v_room.id);
end
$function$;
revoke all on function "public"."update_room"(p_room uuid, p_number text, p_room_type text, p_rate bigint) from public, anon, authenticated, service_role;
grant execute on function "public"."update_room"(p_room uuid, p_number text, p_room_type text, p_rate bigint) to authenticated;
CREATE OR REPLACE FUNCTION public.update_room_status(p_room uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room public.rooms;
  v_has_active_stay boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('Available', 'Needs Cleaning', 'Maintenance') then
    raise exception 'Rooms become Occupied only through check-in';
  end if;

  select exists (
    select 1 from public.stays s where s.room_id = v_room.id and s.check_out is null
  ) into v_has_active_stay;

  if (p_status = 'Available' and v_room.status <> 'Needs Cleaning' and v_room.status <> 'Maintenance')
     or (p_status = 'Available' and v_has_active_stay)
     or (p_status = 'Maintenance' and v_has_active_stay) then
    raise exception 'Invalid room status transition from % to %', v_room.status, p_status;
  end if;

  update public.rooms set status = p_status where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'ROOM_STATUS_UPDATED', v_room.id);
end
$function$;
revoke all on function "public"."update_room_status"(p_room uuid, p_status text) from public, anon, authenticated, service_role;
grant execute on function "public"."update_room_status"(p_room uuid, p_status text) to authenticated;
create policy "self_profile" on "public"."profiles" as PERMISSIVE for SELECT to authenticated using ((user_id = auth.uid()));
create policy "scoped_read" on "public"."lodges" as PERMISSIVE for SELECT to authenticated using (private.allowed(id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "scoped_read" on "public"."rooms" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "scoped_read" on "public"."guests" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role]));
create policy "scoped_read" on "public"."stays" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "scoped_read" on "public"."payments" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "scoped_read" on "public"."audit_logs" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]));
create policy "scoped_read" on "public"."integration_events" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]));
create policy "staff_members_scoped_read" on "public"."staff_members" as PERMISSIVE for SELECT to authenticated using ((private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]) OR ((user_id = auth.uid()) AND private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role]))));
create policy "reservations_scoped_read" on "public"."reservations" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "reservation_contacts_reception_read" on "public"."reservation_contacts" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role]));
create policy "stay_extensions_scoped_read" on "public"."stay_extensions" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "room_tasks_scoped_read" on "public"."room_tasks" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "payment_adjustments_scoped_read" on "public"."payment_adjustments" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "refunds_scoped_read" on "public"."refunds" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "receipts_scoped_read" on "public"."receipts" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "staff_shifts_scoped_read" on "public"."staff_shifts" as PERMISSIVE for SELECT to authenticated using ((private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]) OR ((user_id = auth.uid()) AND private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role]))));
create policy "expenses_owner_read" on "public"."expenses" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]));
create policy "revenue_ledger_owner_read" on "public"."revenue_ledger" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]));
create policy "notifications_self_read" on "public"."notifications" as PERMISSIVE for SELECT to authenticated using ((user_id = auth.uid()));
create policy "lodge_documents_scoped_read" on "public"."lodge_documents" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
drop policy if exists "lodge_documents_read" on storage.objects;
create policy "lodge_documents_read" on "storage"."objects" as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'lodge-documents'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role])));
drop policy if exists "lodge_documents_upload" on storage.objects;
create policy "lodge_documents_upload" on "storage"."objects" as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'lodge-documents'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role])));
drop policy if exists "receipts_read" on storage.objects;
create policy "receipts_read" on "storage"."objects" as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'receipts'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role])));
drop policy if exists "receipts_upload" on storage.objects;
create policy "receipts_upload" on "storage"."objects" as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'receipts'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role])));
drop policy if exists "guest_documents_read" on storage.objects;
create policy "guest_documents_read" on "storage"."objects" as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'guest-documents'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role])));
create policy "lodge_portal_role_only" on "public"."geographic_jurisdictions" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
drop policy if exists "guest_documents_upload" on storage.objects;
create policy "guest_documents_upload" on "storage"."objects" as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'guest-documents'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['RECEPTIONIST'::portal_role])));
create policy "jurisdictions_active_authenticated_read" on "public"."geographic_jurisdictions" as PERMISSIVE for SELECT to authenticated using (active);
create policy "room_categories_scoped_read" on "public"."room_categories" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "monthly_summaries_scoped_read" on "public"."monthly_lodge_summaries" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role]));
create policy "payment_attempts_select" on "public"."payment_attempts" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "lodge_portal_role_only" on "public"."integration_events" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "countries_select" on "public"."countries" as PERMISSIVE for SELECT to authenticated using (true);
create policy "stay_guests_select" on "public"."stay_guests" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "stay_transfers_select" on "public"."stay_transfers" as PERMISSIVE for SELECT to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy "lodge_portal_role_only" on "public"."audit_logs" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."stay_transfers" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."payment_attempts" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."expenses" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."lodge_documents" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."lodge_memberships" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."guests" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."lodge_ownership" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."lodges" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."monthly_lodge_summaries" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."notifications" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."payment_adjustments" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."payments" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."refunds" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."reservation_contacts" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."reservations" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."revenue_ledger" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."room_tasks" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."staff_members" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."staff_shifts" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."stay_extensions" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."profiles" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."countries" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."rooms" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."room_categories" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."stays" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."stay_guests" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."receipts" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
create policy "lodge_portal_role_only" on "public"."reference_datasets" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
drop policy if exists "lodge_portal_storage_role_only" on storage.objects;
create policy "lodge_portal_storage_role_only" on "storage"."objects" as RESTRICTIVE for ALL to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());
grant SELECT on table "public"."audit_logs" to authenticated;
grant TRUNCATE on table "public"."audit_logs" to service_role;
grant REFERENCES on table "public"."audit_logs" to service_role;
grant TRIGGER on table "public"."audit_logs" to service_role;
grant SELECT on table "public"."stay_transfers" to authenticated;
grant SELECT on table "public"."payment_attempts" to authenticated;
grant TRUNCATE on table "public"."administrative_audit_logs" to service_role;
grant REFERENCES on table "public"."administrative_audit_logs" to service_role;
grant TRIGGER on table "public"."administrative_audit_logs" to service_role;
grant SELECT on table "public"."expenses" to authenticated;
grant TRUNCATE on table "public"."expenses" to service_role;
grant REFERENCES on table "public"."expenses" to service_role;
grant TRIGGER on table "public"."expenses" to service_role;
grant SELECT on table "public"."geographic_jurisdictions" to authenticated;
grant TRUNCATE on table "public"."geographic_jurisdictions" to service_role;
grant REFERENCES on table "public"."geographic_jurisdictions" to service_role;
grant TRIGGER on table "public"."geographic_jurisdictions" to service_role;
grant SELECT on table "public"."integration_events" to authenticated;
grant TRUNCATE on table "public"."integration_events" to service_role;
grant REFERENCES on table "public"."integration_events" to service_role;
grant TRIGGER on table "public"."integration_events" to service_role;
grant SELECT on table "public"."lodge_documents" to authenticated;
grant TRUNCATE on table "public"."lodge_documents" to service_role;
grant REFERENCES on table "public"."lodge_documents" to service_role;
grant TRIGGER on table "public"."lodge_documents" to service_role;
grant SELECT on table "public"."lodge_memberships" to authenticated;
grant TRUNCATE on table "public"."lodge_memberships" to service_role;
grant REFERENCES on table "public"."lodge_memberships" to service_role;
grant TRIGGER on table "public"."lodge_memberships" to service_role;
grant SELECT on table "public"."guests" to authenticated;
grant TRUNCATE on table "public"."guests" to service_role;
grant REFERENCES on table "public"."guests" to service_role;
grant TRIGGER on table "public"."guests" to service_role;
grant SELECT on table "public"."lodge_ownership" to authenticated;
grant TRUNCATE on table "public"."lodge_ownership" to service_role;
grant REFERENCES on table "public"."lodge_ownership" to service_role;
grant TRIGGER on table "public"."lodge_ownership" to service_role;
grant SELECT on table "public"."monthly_lodge_summaries" to authenticated;
grant TRUNCATE on table "public"."monthly_lodge_summaries" to service_role;
grant REFERENCES on table "public"."monthly_lodge_summaries" to service_role;
grant TRIGGER on table "public"."monthly_lodge_summaries" to service_role;
grant SELECT on table "public"."notifications" to authenticated;
grant TRUNCATE on table "public"."notifications" to service_role;
grant REFERENCES on table "public"."notifications" to service_role;
grant TRIGGER on table "public"."notifications" to service_role;
grant SELECT on table "public"."payment_adjustments" to authenticated;
grant TRUNCATE on table "public"."payment_adjustments" to service_role;
grant REFERENCES on table "public"."payment_adjustments" to service_role;
grant TRIGGER on table "public"."payment_adjustments" to service_role;
grant SELECT on table "public"."payments" to authenticated;
grant TRUNCATE on table "public"."payments" to service_role;
grant REFERENCES on table "public"."payments" to service_role;
grant TRIGGER on table "public"."payments" to service_role;
grant SELECT on table "public"."refunds" to authenticated;
grant TRUNCATE on table "public"."refunds" to service_role;
grant REFERENCES on table "public"."refunds" to service_role;
grant TRIGGER on table "public"."refunds" to service_role;
grant SELECT on table "public"."reservation_contacts" to authenticated;
grant TRUNCATE on table "public"."reservation_contacts" to service_role;
grant REFERENCES on table "public"."reservation_contacts" to service_role;
grant TRIGGER on table "public"."reservation_contacts" to service_role;
grant SELECT on table "public"."reservations" to authenticated;
grant TRUNCATE on table "public"."reservations" to service_role;
grant REFERENCES on table "public"."reservations" to service_role;
grant TRIGGER on table "public"."reservations" to service_role;
grant SELECT on table "public"."revenue_ledger" to authenticated;
grant TRUNCATE on table "public"."revenue_ledger" to service_role;
grant REFERENCES on table "public"."revenue_ledger" to service_role;
grant TRIGGER on table "public"."revenue_ledger" to service_role;
grant SELECT on table "public"."room_tasks" to authenticated;
grant TRUNCATE on table "public"."room_tasks" to service_role;
grant REFERENCES on table "public"."room_tasks" to service_role;
grant TRIGGER on table "public"."room_tasks" to service_role;
grant SELECT on table "public"."staff_members" to authenticated;
grant TRUNCATE on table "public"."staff_members" to service_role;
grant REFERENCES on table "public"."staff_members" to service_role;
grant TRIGGER on table "public"."staff_members" to service_role;
grant SELECT on table "public"."staff_shifts" to authenticated;
grant TRUNCATE on table "public"."staff_shifts" to service_role;
grant REFERENCES on table "public"."staff_shifts" to service_role;
grant TRIGGER on table "public"."staff_shifts" to service_role;
grant SELECT on table "public"."stay_extensions" to authenticated;
grant TRUNCATE on table "public"."stay_extensions" to service_role;
grant REFERENCES on table "public"."stay_extensions" to service_role;
grant TRIGGER on table "public"."stay_extensions" to service_role;
grant SELECT on table "public"."profiles" to authenticated;
grant TRUNCATE on table "public"."profiles" to service_role;
grant REFERENCES on table "public"."profiles" to service_role;
grant TRIGGER on table "public"."profiles" to service_role;
grant TRUNCATE on table "public"."lodges" to service_role;
grant REFERENCES on table "public"."lodges" to service_role;
grant TRIGGER on table "public"."lodges" to service_role;
grant SELECT on table "public"."countries" to authenticated;
grant SELECT on table "public"."rooms" to authenticated;
grant TRUNCATE on table "public"."rooms" to service_role;
grant REFERENCES on table "public"."rooms" to service_role;
grant TRIGGER on table "public"."rooms" to service_role;
grant SELECT on table "public"."room_categories" to authenticated;
grant TRUNCATE on table "public"."room_categories" to service_role;
grant REFERENCES on table "public"."room_categories" to service_role;
grant TRIGGER on table "public"."room_categories" to service_role;
grant SELECT on table "public"."stays" to authenticated;
grant TRUNCATE on table "public"."stays" to service_role;
grant REFERENCES on table "public"."stays" to service_role;
grant TRIGGER on table "public"."stays" to service_role;
grant SELECT on table "public"."stay_guests" to authenticated;
grant SELECT on table "public"."receipts" to authenticated;
grant TRUNCATE on table "public"."receipts" to service_role;
grant REFERENCES on table "public"."receipts" to service_role;
grant TRIGGER on table "public"."receipts" to service_role;
grant SELECT on table "public"."reference_datasets" to authenticated;
grant SELECT ("council") on table "public"."lodges" to authenticated;
grant SELECT ("district") on table "public"."lodges" to authenticated;
grant SELECT ("id") on table "public"."lodges" to authenticated;
grant SELECT ("jurisdiction_id") on table "public"."lodges" to authenticated;
grant SELECT ("license_no") on table "public"."lodges" to authenticated;
grant SELECT ("name") on table "public"."lodges" to authenticated;
grant SELECT ("owner_name") on table "public"."lodges" to authenticated;
grant SELECT ("phone") on table "public"."lodges" to authenticated;
grant SELECT ("region") on table "public"."lodges" to authenticated;
grant SELECT ("status") on table "public"."lodges" to authenticated;
grant SELECT ("street") on table "public"."lodges" to authenticated;
grant SELECT ("tin") on table "public"."lodges" to authenticated;
grant SELECT ("vrn") on table "public"."lodges" to authenticated;
grant SELECT ("ward") on table "public"."lodges" to authenticated;
CREATE TRIGGER administrative_audit_immutable BEFORE DELETE OR UPDATE ON public.administrative_audit_logs FOR EACH ROW EXECUTE FUNCTION private.prevent_admin_audit_mutation();
CREATE TRIGGER monthly_summaries_touch_updated_at BEFORE UPDATE ON public.monthly_lodge_summaries FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER notifications_touch_updated_at BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER payment_ledger_entry AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION private.write_payment_ledger_entry();
CREATE TRIGGER refunds_touch_updated_at BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER reservations_touch_updated_at BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER room_categories_touch_updated_at BEFORE UPDATE ON public.room_categories FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER room_tasks_touch_updated_at BEFORE UPDATE ON public.room_tasks FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER staff_members_touch_updated_at BEFORE UPDATE ON public.staff_members FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
CREATE TRIGGER staff_shifts_touch_updated_at BEFORE UPDATE ON public.staff_shifts FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('lodge-documents','lodge-documents',false,null,null) on conflict(id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('receipts','receipts',false,null,null) on conflict(id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('guest-documents','guest-documents',false,null,null) on conflict(id) do nothing;
select cron.schedule('lodgeledger-maintenance','*/5 * * * *',$job$ select private.expire_stale_reservations(); select private.flag_overdue_checkouts(); $job$);
select cron.schedule('lodgeledger-monthly-summaries','30 1 1 * *',$job$ select private.prepare_monthly_summaries(); $job$);
select cron.schedule('lodgeledger-notification-pruning','20 3 * * *',$job$ select private.prune_read_notifications(); $job$);
select cron.schedule('lodgeledger-guest-intake-expiry','*/10 * * * *',$job$select private.expire_guest_intake()$job$);
set local check_function_bodies = on;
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
