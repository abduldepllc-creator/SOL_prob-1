-- =============================================================================
-- BijliWise · Migration 0012 · Private storage bucket for documents
-- =============================================================================
-- Bill documents and meter photos are stored privately under
-- "<user_id>/<document_id>.<ext>". The bucket is NOT public: files are served
-- only through the app's authenticated, ownership-checked route.
--
-- There is deliberately NO insert or update policy for clients. Uploads must
-- go through the app's server route, which checks the real file signature and
-- size and strips photo location metadata; a client insert policy would let a
-- browser upload directly and skip those checks. (Phase 5 uploads from the
-- server with a server-only credential; see docs/database.md.)
--
-- CANNOT BE VERIFIED WITHOUT REAL SUPABASE: the storage schema is owned by
-- Supabase. db:verify checks these statements against a minimal stand-in
-- only (bucket row, policies, folder function); the actual Storage API
-- behaviour, size limits and MIME enforcement must be tested on a real
-- Supabase project.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bijliwise-documents', 'bijliwise-documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "bijliwise-documents: owner can read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'bijliwise-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "bijliwise-documents: owner can delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'bijliwise-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
