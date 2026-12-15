-- Synthetic storage fixture for the isolated workbench only.
-- Owner-scoped access to a private bucket, keyed on the authenticated user id
-- as the first path segment. Never apply this to core-prod.
insert into storage.buckets (id, name, public)
values ('integration-private', 'integration-private', false)
on conflict (id) do nothing;

drop policy if exists "integration owner read" on storage.objects;
create policy "integration owner read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'integration-private'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "integration owner insert" on storage.objects;
create policy "integration owner insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'integration-private'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
