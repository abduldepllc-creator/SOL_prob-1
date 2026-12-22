-- =============================================================================
-- BijliWise · Migration 0010 · OCR extraction metadata
-- =============================================================================
-- What happened when a bill was read from a document: which engine and parser
-- ran, how confident each field was, and whether the detected reference
-- number matched the connection. Raw OCR text is NEVER stored: it contains
-- personal details and the reference number. There is no column for it, and
-- field_confidence is limited to a small object of numbers.

create type public.ocr_engine as enum ('pdf_text', 'tesseract');
create type public.reference_check_result as enum ('match', 'mismatch', 'not_detected');

create table public.ocr_extractions (
  id                           uuid primary key default gen_random_uuid(),
  user_id                      uuid not null,
  bill_id                      uuid not null,
  document_id                  uuid,
  engine                       public.ocr_engine not null,
  parser_id                    text not null constraint ocr_extractions_parser_id check (parser_id ~ '^[a-z0-9-]{1,32}$'),
  parser_tested_on_real_sample boolean not null default false,
  page_count                   smallint not null constraint ocr_extractions_page_count check (page_count between 1 and 50),
  duration_ms                  integer constraint ocr_extractions_duration check (duration_ms is null or duration_ms between 0 and 3600000),
  -- {"<field>": 0.0–1.0}
  field_confidence             jsonb not null default '{}'::jsonb
                               constraint ocr_extractions_field_confidence_shape check (
                                 jsonb_typeof(field_confidence) = 'object'
                                 and octet_length(field_confidence::text) <= 1024
                                 and not jsonb_path_exists(field_confidence, '$.* ? (@.type() != "number" || @ < 0 || @ > 1)')
                               ),
  reference_check              public.reference_check_result not null,
  created_at                   timestamptz not null default now(),

  constraint ocr_extractions_bill_fk
    foreign key (bill_id, user_id)
    references public.bills (id, user_id)
    on delete cascade,
  constraint ocr_extractions_document_fk
    foreign key (document_id, user_id)
    references public.documents (id, user_id)
    on delete set null (document_id),
  constraint ocr_extractions_one_per_bill unique (bill_id)
);

alter table public.ocr_extractions enable row level security;
revoke all on public.ocr_extractions from anon, authenticated;

comment on table public.ocr_extractions is
  'Metadata about reading a bill document (engine, parser, per-field confidence). Never raw OCR text. Protected by RLS.';

create index ocr_extractions_user_idx on public.ocr_extractions (user_id);

grant select on public.ocr_extractions to authenticated;
grant insert (user_id, bill_id, document_id, engine, parser_id, parser_tested_on_real_sample, page_count,
              duration_ms, field_confidence, reference_check)
  on public.ocr_extractions to authenticated;

create policy "ocr_extractions: owner can read" on public.ocr_extractions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "ocr_extractions: owner can insert" on public.ocr_extractions for insert to authenticated
  with check (user_id = (select auth.uid()));
