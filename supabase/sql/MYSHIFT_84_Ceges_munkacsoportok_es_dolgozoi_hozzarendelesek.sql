-- MYSHIFT #84 – Céges munkacsoportok és dolgozói hozzárendelések
-- Egy aktív cégtag egyszerre legfeljebb egy munkacsoporthoz tartozhat.
-- A csoportvezető a meglévő group_leader céges szerepkörű tag; csoportonként legfeljebb egy lehet.
-- A műveletek SECURITY DEFINER RPC-ken keresztül történnek, közvetlen kliensoldali írás nincs.

CREATE TABLE IF NOT EXISTS public.organization_work_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_work_groups_name_not_empty
    CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  CONSTRAINT organization_work_groups_id_organization_unique
    UNIQUE (id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_organization_work_groups_name
  ON public.organization_work_groups (organization_id, lower(btrim(name)));

ALTER TABLE public.organization_members
  ADD COLUMN IF NOT EXISTS work_group_id uuid;

-- A kompozit idegen kulcs garantálja, hogy a dolgozó csak a saját
-- szervezetéhez tartozó munkacsoporthoz kapcsolható.
ALTER TABLE public.organization_members
  DROP CONSTRAINT IF EXISTS organization_members_work_group_id_fkey;

ALTER TABLE public.organization_members
  ADD CONSTRAINT organization_members_work_group_organization_fkey
  FOREIGN KEY (work_group_id, organization_id)
  REFERENCES public.organization_work_groups(id, organization_id)
  ON DELETE SET NULL (work_group_id);

CREATE INDEX IF NOT EXISTS idx_organization_members_work_group
  ON public.organization_members (organization_id, work_group_id)
  WHERE work_group_id IS NOT NULL;

-- Egy csoportban legfeljebb egy aktív Csoportvezető lehet.
CREATE UNIQUE INDEX IF NOT EXISTS uq_organization_work_groups_one_active_leader
  ON public.organization_members (organization_id, work_group_id)
  WHERE work_group_id IS NOT NULL
    AND status = 'active'
    AND role = 'group_leader';

ALTER TABLE public.organization_work_groups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.organization_work_groups FROM PUBLIC, anon, authenticated;

-- Közös jogosultságellenőrzés: platformfőadmin, Cégvezető vagy céges rendszergazda.
CREATE OR REPLACE FUNCTION public.myshift_can_manage_work_groups(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      public.myshift_is_platform_admin()
      OR public.myshift_is_org_owner(p_organization_id)
      OR EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = p_organization_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
          AND (
            m.role IN ('admin', 'company_admin', 'company_owner')
            OR m.permissions ->> 'company_owner' = 'true'
          )
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_can_manage_work_groups(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_can_manage_work_groups(uuid) TO authenticated;

-- Csoport létrehozása.
CREATE OR REPLACE FUNCTION public.myshift_create_work_group(
  p_organization_id uuid,
  p_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_manage_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'Munkacsoportot csak a Cégvezető vagy a Céges rendszergazda hozhat létre.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL OR length(btrim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'A csoport neve 2–80 karakter legyen.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.organization_work_groups (organization_id, name, created_by)
  VALUES (p_organization_id, btrim(p_name), auth.uid())
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_create_work_group(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_create_work_group(uuid, text) TO authenticated;

-- Munkacsoport átnevezése.
CREATE OR REPLACE FUNCTION public.myshift_rename_work_group(
  p_organization_id uuid,
  p_work_group_id uuid,
  p_name text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_manage_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'Munkacsoportot csak a Cégvezető vagy a Céges rendszergazda nevezhet át.'
      USING ERRCODE = '42501';
  END IF;

  IF length(btrim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'A csoport neve 2–80 karakter legyen.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organization_work_groups
  SET name = btrim(p_name),
      updated_at = now()
  WHERE id = p_work_group_id
    AND organization_id = p_organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkacsoport nem található ebben a vállalkozásban.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_rename_work_group(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_rename_work_group(uuid, uuid, text) TO authenticated;

-- Dolgozó hozzárendelése vagy levétele. A NULL csoportérték levételt jelent.
CREATE OR REPLACE FUNCTION public.myshift_assign_member_to_work_group(
  p_organization_id uuid,
  p_user_id uuid,
  p_work_group_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_member public.organization_members%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_manage_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'A munkacsoport-tagságot csak a Cégvezető vagy a Céges rendszergazda módosíthatja.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_member
  FROM public.organization_members
  WHERE organization_id = p_organization_id
    AND user_id = p_user_id
    AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A dolgozó nem aktív tagja ennek a vállalkozásnak.'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_work_group_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.organization_work_groups g
    WHERE g.id = p_work_group_id
      AND g.organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'A kiválasztott munkacsoport nem ehhez a vállalkozáshoz tartozik.'
      USING ERRCODE = '23503';
  END IF;

  IF v_member.role = 'group_leader' AND p_work_group_id IS NULL THEN
    RAISE EXCEPTION 'A Csoportvezető szerepkörű dolgozót előbb másik csoportvezetővel kell felváltani vagy a szerepkörét módosítani.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organization_members
  SET work_group_id = p_work_group_id
  WHERE id = v_member.id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_assign_member_to_work_group(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_assign_member_to_work_group(uuid, uuid, uuid) TO authenticated;

-- Csoportok és tagjaik biztonságos listája a céges adminisztráció számára.
CREATE OR REPLACE FUNCTION public.myshift_company_work_groups_overview(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_groups jsonb;
  v_members jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_manage_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'Nincs jogosultság a vállalkozás munkacsoportjainak megtekintéséhez.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'created_at', g.created_at,
        'members', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'user_id', m.user_id,
              'name', COALESCE(
                NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
                'Munkatárs'
              ),
              'email', u.email,
              'role', m.role
            )
            ORDER BY lower(COALESCE(u.email, ''))
          )
          FROM public.organization_members m
          LEFT JOIN auth.users u ON u.id = m.user_id
          WHERE m.organization_id = g.organization_id
            AND m.work_group_id = g.id
            AND m.status = 'active'
        ), '[]'::jsonb)
      )
      ORDER BY lower(g.name)
    ),
    '[]'::jsonb
  )
  INTO v_groups
  FROM public.organization_work_groups g
  WHERE g.organization_id = p_organization_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', m.user_id,
        'name', COALESCE(
          NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
          'Munkatárs'
        ),
        'email', u.email,
        'role', m.role,
        'work_group_id', m.work_group_id
      )
      ORDER BY lower(COALESCE(u.email, ''))
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.organization_members m
  LEFT JOIN auth.users u ON u.id = m.user_id
  WHERE m.organization_id = p_organization_id
    AND m.status = 'active';

  RETURN jsonb_build_object('groups', v_groups, 'members', v_members);
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_work_groups_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_company_work_groups_overview(uuid) TO authenticated;

-- Csoport törlése: a hozzárendelt tagok tagsága megmarad, csak a csoportkapcsolat szűnik meg.
CREATE OR REPLACE FUNCTION public.myshift_delete_work_group(
  p_organization_id uuid,
  p_work_group_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_manage_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'Munkacsoportot csak a Cégvezető vagy a Céges rendszergazda törölhet.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = p_organization_id
      AND m.work_group_id = p_work_group_id
      AND m.status = 'active'
      AND m.role = 'group_leader'
  ) THEN
    RAISE EXCEPTION 'A csoport törlése előtt a Csoportvezető szerepkört át kell adni vagy módosítani kell.'
      USING ERRCODE = '23503';
  END IF;

  DELETE FROM public.organization_work_groups
  WHERE id = p_work_group_id
    AND organization_id = p_organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkacsoport nem található ebben a vállalkozásban.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_delete_work_group(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_delete_work_group(uuid, uuid) TO authenticated;

-- A munkacsoportok auditnapló-integrációját külön lépésben kötjük be,
-- miután a jelenlegi audit trigger-függvény teljes definícióját ellenőriztük.
-- Ismeretlen vagy nem igazolt trigger-függvényre itt nem hivatkozunk.

COMMENT ON TABLE public.organization_work_groups IS
  'MYSHIFT céges munkacsoportok; szervezetenként külön kezelve.';
COMMENT ON COLUMN public.organization_members.work_group_id IS
  'A dolgozó egyetlen céges munkacsoportja; NULL esetén nincs csoporthoz rendelve.';
