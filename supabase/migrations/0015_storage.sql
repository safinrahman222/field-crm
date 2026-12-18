-- 0015_storage.sql
-- Purpose: the private Storage bucket for visit evidence (VIS-08) and its policies.
-- Design reference: section 7.6 (file limits), section 4.6 (visit_evidence),
-- section 4.10 (role data scope). Safe to re-run: bucket insert uses ON CONFLICT,
-- and each policy is dropped before it is created.
--
-- Plain English: photos and PDFs do NOT go into a database table. They go into a
-- private folder in Supabase Storage. The first part of every file path is the
-- uploading user's id, which lets PostgreSQL check ownership without trusting a
-- value sent by the phone.
--
-- THE ONE PATH CONVENTION (use this everywhere):
--     evidence/<auth.uid()>/<generated-uuid-filename>
-- Example: evidence/3f2a...c91/9b7d...123.jpg
--
-- The client only needs auth.uid() to build the path. This exactly matches the
-- first LIKE branch in the visit_evidence INSERT policy from 0014 (line ~424):
--     storage_path LIKE auth.uid()::text || '/%'
-- Store that SAME relative path ('<uid>/<filename>') in visit_evidence.storage_path.

-- 1. Private bucket. public=false means no anonymous URL can read a file.
INSERT INTO storage.buckets (id, name, public)
VALUES ('evidence', 'evidence', false)
ON CONFLICT (id) DO NOTHING;

-- Supabase enables this by default 【需自行验证】; stating it keeps restored or
-- self-hosted projects consistent.
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- 2. READ: the uploader always sees their own files. Managers may see evidence
-- belonging to their direct/indirect reports (same hierarchy rule as 0014),
-- admins and auditors may read everything. Finance has no evidence access.
-- No FOR ALL ... USING(true) shortcut is used.
DROP POLICY IF EXISTS "evidence_select" ON storage.objects;
CREATE POLICY "evidence_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'evidence'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.has_role('admin')
      OR public.has_role('auditor')
      OR (
        public.has_role('manager')
        AND (storage.foldername(name))[1] IN (
          SELECT report_id::text FROM public.get_report_ids(auth.uid()) AS report_id)
      )
    )
  );

-- 3. INSERT: only into your own first path segment. WITH CHECK is the rule for
-- new rows, so a client cannot upload "on behalf of" another employee.
DROP POLICY IF EXISTS "evidence_insert" ON storage.objects;
CREATE POLICY "evidence_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4. UPDATE: both the existing object (USING) and the new object state (WITH CHECK)
-- must stay under the caller's prefix. This prevents moving a file into someone
-- else's folder by renaming it.
DROP POLICY IF EXISTS "evidence_update" ON storage.objects;
CREATE POLICY "evidence_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 5. DELETE: owner path prefix only. No role is given a blanket delete right.
DROP POLICY IF EXISTS "evidence_delete" ON storage.objects;
CREATE POLICY "evidence_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
