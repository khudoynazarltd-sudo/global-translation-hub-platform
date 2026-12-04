-- Manual ordering of documents (final translations and source documents)
-- used when assembling the certified bundle.
alter table public.documents
  add column if not exists sort_order integer;
