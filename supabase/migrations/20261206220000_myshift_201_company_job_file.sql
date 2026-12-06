-- MYSHIFT 201: céges JOB FILE – projektmappák, dokumentumok és privát tárhely
-- Storage útvonal: <organization_uuid>/<project_uuid>/<file_uuid>
-- A bináris tartalom privát bucketben van; az adatbázis-metaadat projekt- és cégszinten kötött.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'myshift-job-files', 'myshift-job-files', false, 26214400,
  ARRAY[
    'image/jpeg','image/png','image/webp','image/heic','application/pdf',
    'text/plain','text/csv','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false, file_size_limit = EXCLUDED.file_size_limit,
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
  CONSTRAINT organization_job_folders_parent_fk
    FOREIGN KEY (parent_folder_id, organization_id, project_id)
    REFERENCES public.organization_job_folders(id, organization_id, project_id) ON DELETE CASCADE,
  CONSTRAINT organization_job_folders_id_org_project_unique
    UNIQUE (id, organization_id, project_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS organization_job_folders_sibling_name_unique
  ON public.organization_job_folders (
    organization_id, project_id,
    COALESCE(parent_folder_id, '00000000-0000-0000-0000-000000000000'::uuid),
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
  CONSTRAINT organization_job_files_folder_fk
    FOREIGN KEY (folder_id, organization_id, project_id)
    REFERENCES public.organization_job_folders(id, organization_id, project_id)
    ON DELETE SET NULL (folder_id),
  CONSTRAINT organization_job_files_storage_path_matches_id
    CHECK (storage_path = organization_id::text || '/' || project_id::text || '/' || id::text)
);

CREATE INDEX IF NOT EXISTS organization_job_files_project_created_idx
  ON public.organization_job_files(organization_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS organization_job_files_folder_idx
  ON public.organization_job_files(folder_id, created_at DESC);

ALTER TABLE public.organization_job_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_job_files ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_job_folders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_job_files TO authenticated;

CREATE POLICY "MYSHIFT JOB FILE: project read folders"
ON public.organization_job_folders FOR SELECT TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_project_member(project_id)
);

CREATE POLICY "MYSHIFT JOB FILE: project managers create folders"
ON public.organization_job_folders FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    public.myshift_is_org_manager(organization_id)
    OR EXISTS (
      SELECT 1 FROM public.organization_project_members pm
      JOIN public.organization_members om
        ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
      WHERE pm.organization_id = organization_job_folders.organization_id
        AND pm.project_id = organization_job_folders.project_id
        AND pm.user_id = (SELECT auth.uid())
        AND pm.project_role = 'manager' AND om.status = 'active'
    )
  )
);

CREATE POLICY "MYSHIFT JOB FILE: project managers update folders"
ON public.organization_job_folders FOR UPDATE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
)
WITH CHECK (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
);

CREATE POLICY "MYSHIFT JOB FILE: project managers delete folders"
ON public.organization_job_folders FOR DELETE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_folders.organization_id
      AND pm.project_id = organization_job_folders.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
);

CREATE POLICY "MYSHIFT JOB FILE: project read files"
ON public.organization_job_files FOR SELECT TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_project_member(project_id)
);

CREATE POLICY "MYSHIFT JOB FILE: project members upload files"
ON public.organization_job_files FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by = (SELECT auth.uid())
  AND (public.myshift_is_org_manager(organization_id) OR public.myshift_is_project_member(project_id))
);

CREATE POLICY "MYSHIFT JOB FILE: uploader project manager or company admin delete files"
ON public.organization_job_files FOR DELETE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_files.organization_id
      AND pm.project_id = organization_job_files.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
);

CREATE POLICY "MYSHIFT JOB FILE: uploader project manager or company admin update file notes"
ON public.organization_job_files FOR UPDATE TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_files.organization_id
      AND pm.project_id = organization_job_files.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
)
WITH CHECK (
  public.myshift_is_org_manager(organization_id)
  OR (uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(project_id))
  OR EXISTS (
    SELECT 1 FROM public.organization_project_members pm
    JOIN public.organization_members om
      ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
    WHERE pm.organization_id = organization_job_files.organization_id
      AND pm.project_id = organization_job_files.project_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.project_role = 'manager' AND om.status = 'active'
  )
);

CREATE OR REPLACE FUNCTION public.myshift_guard_job_file_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
     OR (NEW.folder_id IS DISTINCT FROM OLD.folder_id AND NEW.folder_id IS NOT NULL)
     OR NEW.file_name IS DISTINCT FROM OLD.file_name
     OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
     OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes
     OR NEW.file_kind IS DISTINCT FROM OLD.file_kind
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A JOB FILE fájlmetaadatai nem módosíthatók; csak jegyzet szövege szerkeszthető.'
      USING ERRCODE = '42501';
  END IF;
  IF OLD.file_kind <> 'note' OR NEW.file_kind <> 'note' THEN
    RAISE EXCEPTION 'Csak projektjegyzet tartalma módosítható.'
      USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_guard_job_file_identity() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER myshift_guard_job_file_identity
BEFORE UPDATE ON public.organization_job_files
FOR EACH ROW EXECUTE FUNCTION public.myshift_guard_job_file_identity();

-- A tárhelyútvonal három, pontosan UUID formátumú szegmensből áll.
CREATE POLICY "MYSHIFT JOB FILE: private object read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND array_length(string_to_array(name, '/'), 1) = 3
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = storage.objects.name
      AND f.organization_id = split_part(storage.objects.name, '/', 1)::uuid
      AND f.project_id = split_part(storage.objects.name, '/', 2)::uuid
      AND (public.myshift_is_org_manager(f.organization_id) OR public.myshift_is_project_member(f.project_id))
  )
);

CREATE POLICY "MYSHIFT JOB FILE: private object upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'myshift-job-files'
  AND array_length(string_to_array(name, '/'), 1) = 3
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = storage.objects.name
      AND f.organization_id = split_part(storage.objects.name, '/', 1)::uuid
      AND f.project_id = split_part(storage.objects.name, '/', 2)::uuid
      AND f.uploaded_by = (SELECT auth.uid())
      AND (public.myshift_is_org_manager(f.organization_id) OR public.myshift_is_project_member(f.project_id))
  )
);

-- A storage objektumok cseréje tiltott. A feltöltött fájlok csak törölhetők.
CREATE POLICY "MYSHIFT JOB FILE: uploader or company admin delete object"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'myshift-job-files'
  AND EXISTS (
    SELECT 1 FROM public.organization_job_files f
    WHERE f.storage_path = name
      AND (
        public.myshift_is_org_manager(f.organization_id)
        OR (f.uploaded_by = (SELECT auth.uid()) AND public.myshift_is_project_member(f.project_id))
        OR EXISTS (
          SELECT 1 FROM public.organization_project_members pm
          JOIN public.organization_members om
            ON om.organization_id = pm.organization_id AND om.user_id = pm.user_id
          WHERE pm.organization_id = f.organization_id
            AND pm.project_id = f.project_id
            AND pm.user_id = (SELECT auth.uid())
            AND pm.project_role = 'manager' AND om.status = 'active'
        )
      )
  )
);

COMMENT ON TABLE public.organization_job_folders IS
  'Céges JOB FILE projektmappák; egy szervezet egy projektjéhez tartoznak.';
COMMENT ON TABLE public.organization_job_files IS
  'Céges JOB FILE metaadatok és projekthez kötött jegyzetek; a bináris tartalom privát Storage bucketben van.';


-- A személyes MYSHIFT projektek alapórája és bónusza a céges projektekben is szerkeszthető.
ALTER TABLE public.organization_projects
  ADD COLUMN IF NOT EXISTS default_hours numeric NOT NULL DEFAULT 8
    CHECK (default_hours > 0 AND default_hours <= 24),
  ADD COLUMN IF NOT EXISTS bonus_percent numeric NOT NULL DEFAULT 0
    CHECK (bonus_percent >= 0 AND bonus_percent <= 1000);

COMMENT ON COLUMN public.organization_projects.default_hours IS
  'A projekt alapértelmezett napi munkaórája a céges projektkezelőben.';
COMMENT ON COLUMN public.organization_projects.bonus_percent IS
  'A projekthez tartozó alapértelmezett bónusz százalékos értéke.';

-- Minden céges projekt automatikusan megkapja a MYSHIFT JOB FILE alapmappáit.
CREATE OR REPLACE FUNCTION public.myshift_seed_company_job_file_folders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.organization_job_folders
    (organization_id, project_id, name, created_by)
  VALUES
    (NEW.organization_id, NEW.id, 'Fotók', NEW.created_by),
    (NEW.organization_id, NEW.id, 'Munkalapok', NEW.created_by),
    (NEW.organization_id, NEW.id, 'Ajánlatok', NEW.created_by),
    (NEW.organization_id, NEW.id, 'Egyéb dokumentumok', NEW.created_by)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_seed_company_job_file_folders() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS myshift_seed_company_job_file_folders ON public.organization_projects;
CREATE TRIGGER myshift_seed_company_job_file_folders
AFTER INSERT ON public.organization_projects
FOR EACH ROW EXECUTE FUNCTION public.myshift_seed_company_job_file_folders();

INSERT INTO public.organization_job_folders
  (organization_id, project_id, name, created_by)
SELECT p.organization_id, p.id, folder.name, p.created_by
FROM public.organization_projects p
CROSS JOIN (VALUES ('Fotók'), ('Munkalapok'), ('Ajánlatok'), ('Egyéb dokumentumok')) AS folder(name)
ON CONFLICT DO NOTHING;
