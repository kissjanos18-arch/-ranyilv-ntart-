-- MYSHIFT 201: céges JOB FILE – projektmappák, dokumentumok és privát tárhely
-- Minden rekord egy szervezethez és annak egyik projektjéhez kötődik.
-- A Storage bucket privát; a fájlok csak aktív projekt-hozzáféréssel érhetők el.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'myshift-job-files',
  'myshift-job-files',
  false,
  26214400,
  ARRAY[
    'image/jpeg','image/png','image/webp','image/heic',
    'application/pdf',
    'text/plain','text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.organization_job_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  parent_folder_id uuid,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_job_folders_project_org_fk
    FOREIGN KEY (project_id, organization_id)
    REFERENCES public.organization_projects(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT organization_job_folders_parent_same_project_fk
    FOREIGN KEY (parent_folder_id, organization_id, project_id)
    REFERENCES public.organization_job_folders(id, organization_id, project_id) ON DELETE CASCADE,
  CONSTRAINT organization_job_folders_id_org_project_unique
    UNIQUE (id, organization_id, project_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS organization_job_folders_sibling_name_unique
  ON public.organization_job_folders (
    organization_id, project_id, COALESCE(parent_folder_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(name))
  );
CREATE INDEX IF NOT EXISTS organization_job_folders_project_idx
  ON public.organization_job_folders(organization_id, project_id, parent_folder_id);

CREATE TABLE IF NOT EXISTS public.organization_job_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  folder_id uuid,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id),
  storage_path text NOT NULL UNIQUE,
  CONSTRAINT organization_job_files_storage_path_matches_id CHECK (storage_path = organization_id::text || '/' || project_id::text || '/' || id::text),
  file_name text NOT NULL CHECK (char_length(btrim(file_name)) BETWEEN 1 AND 255),
  mime_type text NOT NULL CHECK (char_length(mime_type) BETWEEN 1 AND 160),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 0 AND 26214400),
  file_kind text NOT NULL DEFAULT 'document'
    CHECK (file_kind IN ('photo','pdf','document','worksheet','note','other')),
  note_text text CHECK (note_text IS NULL OR char_length(note_text) <= 20000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_job_files_project_org_fk
    FOREIGN KEY (project_id, organization_id)
    REFERENCES public.organization_projects(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT organization_job_files_folder_same_project_fk
    FOREIGN KEY (folder_id, organization_id, project_id)
    REFERENCES public.organization_job_folders(id, organization_id, project_id) ON DELETE SET NULL (folder_id)
);

CREATE INDEX IF NOT EXISTS organization_job_files_project_created_idx
  ON public.organization_job_files(organization_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS organization_job_files_folder_idx
  ON public.organization_job_files(folder_id, created_at DESC);

ALTER TABLE public.organization_job_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_job_files ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_job_folders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_job_files TO authenticated;

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projekt-hozzáférés mappák olvasásához"
  ON public.organization_job_folders;
CREATE POLICY "MYSHIFT JOB FILE: projekt-hozzáférés mappák olvasásához"
ON public.organization_job_folders FOR SELECT TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_project_member(project_id)
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projektvezető mappát hozhat létre"
  ON public.organization_job_folders;
CREATE POLICY "MYSHIFT JOB FILE: projektvezető mappát hozhat létre"
ON public.organization_job_folders FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    public.myshift_is_org_manager(organization_id)
    OR EXISTS (
      SELECT 1
      FROM public.organization_project_members pm
      JOIN public.organization_members om
        ON om.organization_id = pm.organization_id
       AND om.user_id = pm.user_id
      WHERE pm.organization_id = organization_job_folders.organization_id
        AND pm.project_id = organization_job_folders.project_id
        AND pm.user_id = (SELECT auth.uid())
        AND pm.project_role = 'manager'
        AND om.status = 'active'
    )
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projektvezető módosíthat mappát"
  ON public.organization_job_folders;
CREATE POLICY "MYSHIFT JOB FILE: projektvezető módosíthat mappát"
ON public.organization_job_folders FOR UPDATE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1
    FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id
     AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager'
      AND om.status = 'active'
  )
)
WITH CHECK (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1
    FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id
     AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager'
      AND om.status = 'active'
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projektvezető törölhet mappát"
  ON public.organization_job_folders;
CREATE POLICY "MYSHIFT JOB FILE: projektvezető törölhet mappát"
ON public.organization_job_folders FOR DELETE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1
    FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id
     AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager'
      AND om.status = 'active'
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projekt-hozzáférés fájlok olvasásához"
  ON public.organization_job_files;
CREATE POLICY "MYSHIFT JOB FILE: projekt-hozzáférés fájlok olvasásához"
ON public.organization_job_files FOR SELECT TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_project_member(project_id)
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: projekt-hozzáférés fájl feltöltéséhez"
  ON public.organization_job_files;
CREATE POLICY "MYSHIFT JOB FILE: projekt-hozzáférés fájl feltöltéséhez"
ON public.organization_job_files FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by = (SELECT auth.uid())
  AND (
    public.myshift_is_org_manager(organization_id)
    OR public.myshift_is_project_member(project_id)
  )
  AND storage_path LIKE organization_id::text || '/' || project_id::text || '/%'
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat"
  ON public.organization_job_files;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat"
ON public.organization_job_files FOR UPDATE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
)
WITH CHECK (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet"
  ON public.organization_job_files;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet"
ON public.organization_job_files FOR DELETE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
);

-- A Storage objektum útvonala: <organization_uuid>/<project_uuid>/<file_uuid>.
-- Az objektum csak a megfelelő céges projekt aktív tagjainak érhető el.
DROP POLICY IF EXISTS "MYSHIFT JOB FILE: privát projektfájl olvasása" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: privát projektfájl olvasása"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: privát projektfájl feltöltése" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: privát projektfájl feltöltése"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
)
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák. A mappa mindig egy szervezet egy projektjéhez tartozik.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE fájlmetaadatok és projekthez kötött jegyzetek. A bináris tartalom privát Supabase Storage bucketben van.';

  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: privát projektfájl feltöltése" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: privát projektfájl feltöltése"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
)
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák. A mappa mindig egy szervezet egy projektjéhez tartozik.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE fájlmetaadatok és projekthez kötött jegyzetek. A bináris tartalom privát Supabase Storage bucketben van.';

  AND array_length(string_to_array(name, '/'), 1) = 3
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: privát projektfájl feltöltése" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: privát projektfájl feltöltése"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
)
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák. A mappa mindig egy szervezet egy projektjéhez tartozik.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE fájlmetaadatok és projekthez kötött jegyzetek. A bináris tartalom privát Supabase Storage bucketben van.';

  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
)
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák. A mappa mindig egy szervezet egy projektjéhez tartozik.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE fájlmetaadatok és projekthez kötött jegyzetek. A bináris tartalom privát Supabase Storage bucketben van.';

  AND array_length(string_to_array(name, '/'), 1) = 3
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin módosíthat Storage objektumot"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
)
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_projects p
    WHERE p.id = split_part(name, '/', 2)::uuid
      AND p.organization_id = split_part(name, '/', 1)::uuid
      AND (public.myshift_is_org_manager(p.organization_id) OR public.myshift_is_project_member(p.id))
  )
);

DROP POLICY IF EXISTS "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot" ON storage.objects;
CREATE POLICY "MYSHIFT JOB FILE: feltöltő vagy céges admin törölhet Storage objektumot"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id)))
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák. A mappa mindig egy szervezet egy projektjéhez tartozik.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE fájlmetaadatok és projekthez kötött jegyzetek. A bináris tartalom privát Supabase Storage bucketben van.';
