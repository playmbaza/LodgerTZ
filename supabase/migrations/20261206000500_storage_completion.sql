-- Storage completion: audit attachment and business license buckets with
-- tenant-scoped read policies. All buckets are private.
-- Reconstructed 1:1 from the live project catalog.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values
  ('audit-attachments', 'audit-attachments', false, 10485760, array['application/pdf','image/png','image/jpeg']::text[]),
  ('business-licenses', 'business-licenses', false, 10485760, array['application/pdf','image/png','image/jpeg']::text[])
on conflict (id) do nothing;

create policy audit_attachments_read on storage.objects for select to authenticated using (((bucket_id = 'audit-attachments'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['LODGE_OWNER'::portal_role, 'TRA_OFFICER'::portal_role])));
create policy audit_attachments_upload on storage.objects for insert to authenticated with check (((bucket_id = 'audit-attachments'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['TRA_OFFICER'::portal_role])));
create policy business_licenses_read on storage.objects for select to authenticated using (((bucket_id = 'business-licenses'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['LODGE_OWNER'::portal_role, 'COUNCIL_OFFICER'::portal_role])));
create policy business_licenses_upload on storage.objects for insert to authenticated with check (((bucket_id = 'business-licenses'::text) AND private.allowed(private.storage_lodge_id(name), ARRAY['LODGE_OWNER'::portal_role])));
