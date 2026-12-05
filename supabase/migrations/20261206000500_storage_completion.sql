-- LodgeLedger TZ backend completion: private storage buckets for business
-- licenses and audit attachments, with tenant-scoped policies.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values
  ('business-licenses', 'business-licenses', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg']),
  ('audit-attachments', 'audit-attachments', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Lodge owners manage their own business license documents.
-- Council officers can read license documents within their jurisdiction.
create policy business_licenses_read on storage.objects for select to authenticated
using (
  bucket_id = 'business-licenses'
  and private.allowed(
    private.storage_lodge_id(name),
    array['LODGE_OWNER', 'COUNCIL_OFFICER']::public.portal_role[]
  )
);
create policy business_licenses_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'business-licenses'
  and private.allowed(
    private.storage_lodge_id(name),
    array['LODGE_OWNER']::public.portal_role[]
  )
);

-- TRA officers attach evidence to internal audit notices; lodge owners and
-- TRA officers can read the attachments for lodges they are scoped to.
create policy audit_attachments_read on storage.objects for select to authenticated
using (
  bucket_id = 'audit-attachments'
  and private.allowed(
    private.storage_lodge_id(name),
    array['LODGE_OWNER', 'TRA_OFFICER']::public.portal_role[]
  )
);
create policy audit_attachments_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'audit-attachments'
  and private.allowed(
    private.storage_lodge_id(name),
    array['TRA_OFFICER']::public.portal_role[]
  )
);
