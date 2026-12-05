-- Backend gap tables: room categories, tax configurations, monthly summaries,
-- plus review workflow columns on returns, overdue flag on stays, inspection timestamps.
-- Reconstructed 1:1 from the live project catalog (zero-drift alignment).

create table public.room_categories (
  id uuid default gen_random_uuid() not null,
  lodge_id uuid not null,
  name text not null,
  default_rate bigint not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint room_categories_default_rate_check CHECK ((default_rate > 0)),
  constraint room_categories_lodge_id_fkey FOREIGN KEY (lodge_id) REFERENCES lodges(id),
  constraint room_categories_lodge_id_name_key UNIQUE (lodge_id, name),
  constraint room_categories_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 80))),
  constraint room_categories_pkey primary key (id)
);

create table public.tax_configurations (
  id uuid default gen_random_uuid() not null,
  tax_type text not null,
  jurisdiction_id uuid,
  rate numeric(9,6) not null,
  effective_from date not null,
  effective_to date,
  legal_source text not null,
  verified boolean default false not null,
  created_by uuid not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint tax_configurations_check CHECK (((effective_to IS NULL) OR (effective_to >= effective_from))),
  constraint tax_configurations_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  constraint tax_configurations_jurisdiction_id_fkey FOREIGN KEY (jurisdiction_id) REFERENCES geographic_jurisdictions(id),
  constraint tax_configurations_legal_source_check CHECK (((length(TRIM(BOTH FROM legal_source)) >= 3) AND (length(TRIM(BOTH FROM legal_source)) <= 500))),
  constraint tax_configurations_pkey primary key (id),
  constraint tax_configurations_rate_check CHECK (((rate >= (0)::numeric) AND (rate <= (1)::numeric))),
  constraint tax_configurations_tax_type_check CHECK ((tax_type = ANY (ARRAY['SERVICE_LEVY'::text, 'SKILLS_DEVELOPMENT_LEVY'::text, 'VAT'::text, 'CIT'::text, 'PRESUMPTIVE_INCOME_TAX'::text, 'OTHER'::text]))),
  constraint tax_configurations_tax_type_jurisdiction_id_effective_from_key UNIQUE (tax_type, jurisdiction_id, effective_from)
);

create table public.monthly_lodge_summaries (
  id uuid default gen_random_uuid() not null,
  lodge_id uuid not null,
  period date not null,
  rooms bigint not null,
  booked_turnover bigint not null,
  collected bigint not null,
  refunded bigint not null,
  expenses bigint not null,
  occupied_nights bigint not null,
  declared_turnover bigint,
  generated_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint monthly_lodge_summaries_booked_turnover_check CHECK ((booked_turnover >= 0)),
  constraint monthly_lodge_summaries_collected_check CHECK ((collected >= 0)),
  constraint monthly_lodge_summaries_expenses_check CHECK ((expenses >= 0)),
  constraint monthly_lodge_summaries_lodge_id_fkey FOREIGN KEY (lodge_id) REFERENCES lodges(id),
  constraint monthly_lodge_summaries_lodge_id_period_key UNIQUE (lodge_id, period),
  constraint monthly_lodge_summaries_occupied_nights_check CHECK ((occupied_nights >= 0)),
  constraint monthly_lodge_summaries_period_check CHECK ((EXTRACT(day FROM period) = (1)::numeric)),
  constraint monthly_lodge_summaries_pkey primary key (id),
  constraint monthly_lodge_summaries_refunded_check CHECK ((refunded >= 0)),
  constraint monthly_lodge_summaries_rooms_check CHECK ((rooms >= 0))
);

alter table public.room_categories enable row level security;
alter table public.tax_configurations enable row level security;
alter table public.monthly_lodge_summaries enable row level security;

-- Column additions to existing tables
alter table public.inspections
  add column if not exists updated_at timestamptz not null default now();
alter table public.stays
  add column if not exists overdue_flagged_at timestamptz;
alter table public.returns
  add column if not exists review_notes text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid;
alter table public.returns
  add constraint returns_period_reviewed_check check (reviewed_at is null or status <> 'draft'),
  add constraint returns_review_notes_check check (review_notes is null or length(btrim(review_notes)) <= 2000),
  add constraint returns_reviewed_by_fkey foreign key (reviewed_by) references auth.users(id);

-- Jurisdiction helper used by tax configuration policies
CREATE OR REPLACE FUNCTION private.is_tra_officer_for_jurisdiction(p_jurisdiction uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.profiles p
    join public.tra_officer_assignments a on a.user_id = p.user_id and a.active
    join public.tra_offices o on o.id = a.office_id and o.active
    where p.user_id = auth.uid()
      and p.role = 'TRA_OFFICER'
      and p.account_status = 'ACTIVE'
      and (
        p_jurisdiction is null
        or private.jurisdiction_contains(p_jurisdiction, a.jurisdiction_id)
      )
  )
$function$;
revoke all on function private.is_tra_officer_for_jurisdiction(p_jurisdiction uuid) from public, anon;
grant execute on function private.is_tra_officer_for_jurisdiction(p_jurisdiction uuid) to authenticated;

-- Row level security policies for the new tables and statutory rates
create policy room_categories_scoped_read on public.room_categories for select to authenticated using (private.allowed(lodge_id, ARRAY['RECEPTIONIST'::portal_role, 'LODGE_OWNER'::portal_role]));
create policy tax_configurations_admin_read on public.tax_configurations for select to authenticated using (private.is_active_system_admin());
create policy tax_configurations_tra_read on public.tax_configurations for select to authenticated using (private.is_tra_officer_for_jurisdiction(jurisdiction_id));
create policy monthly_summaries_scoped_read on public.monthly_lodge_summaries for select to authenticated using (private.allowed(lodge_id, ARRAY['LODGE_OWNER'::portal_role, 'COUNCIL_OFFICER'::portal_role, 'TRA_OFFICER'::portal_role]));
create policy statutory_rates_admin_read on public.statutory_rates for select to authenticated using (private.is_active_system_admin());
create policy statutory_rates_council_read on public.statutory_rates for select to authenticated using ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = auth.uid()) AND (p.role = 'COUNCIL_OFFICER'::portal_role) AND (p.account_status = 'ACTIVE'::text) AND (p.council = statutory_rates.council)))));

-- updated_at maintenance triggers
create trigger room_categories_touch_updated_at before update on public.room_categories
  for each row execute function private.touch_updated_at();
create trigger tax_configurations_touch_updated_at before update on public.tax_configurations
  for each row execute function private.touch_updated_at();
create trigger monthly_summaries_touch_updated_at before update on public.monthly_lodge_summaries
  for each row execute function private.touch_updated_at();
create trigger inspections_touch_updated_at before update on public.inspections
  for each row execute function private.touch_updated_at();

-- Uniform table-level grants (row access stays governed by RLS policies):
-- authenticated may SELECT, service_role may maintain metadata only.
-- lodges keeps its stricter column-level grant from 20261205000200_security.sql,
-- bootstrap_records keeps its zero-API-grant state from 20261205174719.
grant select on public.account_suspension_history, public.administrative_audit_logs, public.application_settings, public.approval_history, public.audit_logs, public.audit_notices, public.business_verification_documents, public.compliance_records, public.expenses, public.feature_flags, public.geographic_jurisdictions, public.government_institutions, public.government_officer_assignments, public.guests, public.inspections, public.integration_events, public.lodge_documents, public.lodge_memberships, public.lodge_ownership, public.monthly_lodge_summaries, public.municipal_levy_assessments, public.municipal_levy_collections, public.notification_templates, public.notifications, public.owner_registration_applications, public.payment_adjustments, public.payments, public.permissions, public.platform_announcements, public.profiles, public.receipts, public.refunds, public.reservation_contacts, public.reservations, public.returns, public.revenue_ledger, public.role_permissions, public.room_categories, public.room_tasks, public.rooms, public.staff_members, public.staff_shifts, public.statutory_rates, public.stay_extensions, public.stays, public.system_admin_grant_requests, public.system_health_events, public.tax_configurations, public.tra_officer_assignments, public.tra_offices, public.user_invitations, public.user_permissions to authenticated;
grant truncate, references, trigger, maintain on public.account_suspension_history, public.administrative_audit_logs, public.application_settings, public.approval_history, public.audit_logs, public.audit_notices, public.business_verification_documents, public.compliance_records, public.expenses, public.feature_flags, public.geographic_jurisdictions, public.government_institutions, public.government_officer_assignments, public.guests, public.inspections, public.integration_events, public.lodge_documents, public.lodge_memberships, public.lodge_ownership, public.lodges, public.monthly_lodge_summaries, public.municipal_levy_assessments, public.municipal_levy_collections, public.notification_templates, public.notifications, public.owner_registration_applications, public.payment_adjustments, public.payments, public.permissions, public.platform_announcements, public.profiles, public.receipts, public.refunds, public.reservation_contacts, public.reservations, public.returns, public.revenue_ledger, public.role_permissions, public.room_categories, public.room_tasks, public.rooms, public.staff_members, public.staff_shifts, public.statutory_rates, public.stay_extensions, public.stays, public.system_admin_grant_requests, public.system_health_events, public.tax_configurations, public.tra_officer_assignments, public.tra_offices, public.user_invitations, public.user_permissions to service_role;
