-- =============================================================================
-- BijliWise · Migration 0009 · Documents (uploaded files)
-- =============================================================================
-- Metadata for uploaded bill documents and meter photos. The bytes live in
-- the private storage bucket (migration 0012) under "<user_id>/<document_id>.<ext>".
--
-- Files are uploaded by the server after it has checked the real file type
-- (signature) and size and removed photo location metadata. A document starts
-- unattached and is then attached to exactly one bill or meter reading of the
-- same connection; deleting that bill, reading or connection deletes the row
-- (ON DELETE CASCADE). Storage objects are NOT removed by database cascades:
-- the application deletes them, and sweeps orphans (see docs/database.md).

create type public.document_kind as enum ('bill', 'meter_photo');

create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  connection_id  uuid not null,
  kind           public.document_kind not null,
  mime_type      text not null
                 constraint documents_mime_type check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  byte_size      integer not null
                 constraint documents_byte_size check (byte_size between 1 and 10485760),
  storage_path   text not null
                 constraint documents_storage_path_format
                 check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'),
  bill_id        uuid,
  reading_id     uuid,
  created_at     timestamptz not null default now(),

  constraint documents_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  -- Attachments must be records of the same connection (and so the same user).
  constraint documents_bill_fk
    foreign key (bill_id, connection_id)
    references public.bills (id, connection_id)
    on delete cascade,
  constraint documents_reading_fk
    foreign key (reading_id, connection_id)
    references public.meter_readings (id, connection_id)
    on delete cascade,
  -- Files live in the owner's own folder.
  constraint documents_storage_path_owner check (split_part(storage_path, '/', 1) = user_id::text),
  constraint documents_storage_path_unique unique (storage_path),
  constraint documents_single_attachment check (num_nonnulls(bill_id, reading_id) <= 1),
  constraint documents_kind_attachment check (
    (kind = 'bill' and reading_id is null) or (kind = 'meter_photo' and bill_id is null)
  ),
  constraint documents_photo_is_image check (kind = 'bill' or mime_type <> 'application/pdf'),
  constraint documents_id_user_unique unique (id, user_id)
);

alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;

comment on table public.documents is
  'Uploaded bill documents and meter photos (metadata only; bytes in private storage). Protected by RLS.';

create index documents_user_idx on public.documents (user_id);
create index documents_bill_idx on public.documents (bill_id) where bill_id is not null;
create index documents_reading_idx on public.documents (reading_id) where reading_id is not null;
create index documents_unattached_idx on public.documents (created_at) where bill_id is null and reading_id is null;

-- A document is attached once (null -> record) and never moved.
create or replace function public.prevent_document_reattachment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.bill_id is not null and new.bill_id is distinct from old.bill_id)
     or (old.reading_id is not null and new.reading_id is distinct from old.reading_id) then
    raise exception 'a document cannot be moved to another record' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger documents_prevent_reattachment
  before update on public.documents
  for each row execute function public.prevent_document_reattachment();

grant select, delete on public.documents to authenticated;
grant insert (id, user_id, connection_id, kind, mime_type, byte_size, storage_path, bill_id, reading_id)
  on public.documents to authenticated;
grant update (bill_id, reading_id) on public.documents to authenticated;

create policy "documents: owner can read" on public.documents for select to authenticated
  using (user_id = (select auth.uid()));
create policy "documents: owner can insert" on public.documents for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "documents: owner can update" on public.documents for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "documents: owner can delete" on public.documents for delete to authenticated
  using (user_id = (select auth.uid()));
