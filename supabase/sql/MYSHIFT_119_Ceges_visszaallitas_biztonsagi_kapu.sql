-- MYSHIFT #119 – Céges visszaállítás biztonsági kapuja
-- Supabase SQL Editor mentési név: MYSHIFT_119_Ceges_visszaallitas_biztonsagi_kapu
-- Kizárólag olvasási ellenőrzés. Nem végez INSERT, UPDATE vagy DELETE műveletet.

CREATE OR REPLACE FUNCTION public.myshift_platform_check_organization_restore_readiness(
  p_organization_id uuid,
  p_backup jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_analysis jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_notices jsonb := '[]'::jsonb;
  v_missing_auth integer := 0;
  v_missing_internal integer := 0;
  v_unique_conflicts integer := 0;
  v_unique_manual integer := 0;
  v_composite_fk integer := 0;
  v_trigger_count integer := 0;
  v_ready boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin permission required';
  END IF;

  v_analysis := public.myshift_platform_analyze_organization_backup_restore(
    p_organization_id,
    p_backup
  );

  IF COALESCE((v_analysis ->> 'valid')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Backup analysis did not return a valid result';
  END IF;

  v_missing_auth := COALESCE((v_analysis #>> '{totals,missing_auth_user_references}')::integer, 0);
  v_missing_internal := COALESCE((v_analysis #>> '{totals,missing_internal_references}')::integer, 0);
  v_composite_fk := COALESCE((v_analysis #>> '{totals,composite_foreign_keys_requiring_review}')::integer, 0);
  v_trigger_count := COALESCE((v_analysis #>> '{totals,triggers_requiring_review}')::integer, 0);

  SELECT
    COALESCE(sum(COALESCE((item ->> 'current_conflicts')::integer, 0)
      + COALESCE((item ->> 'backup_duplicate_records')::integer, 0)), 0)::integer,
    count(*) FILTER (WHERE COALESCE((item ->> 'analyzable')::boolean, false) IS NOT TRUE)::integer
  INTO v_unique_conflicts, v_unique_manual
  FROM pg_catalog.jsonb_array_elements(
    COALESCE(v_analysis -> 'unique_key_conflicts', '[]'::jsonb)
  ) AS entry(item);

  IF v_missing_auth > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','missing_auth_references','count',v_missing_auth,
        'message','A mentés nem létező Auth-felhasználókra hivatkozik.')
    );
  END IF;
  IF v_missing_internal > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','missing_company_references','count',v_missing_internal,
        'message','Hiányzó céges idegenkulcs-hivatkozás található.')
    );
  END IF;
  IF v_unique_conflicts > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','unique_key_conflicts','count',v_unique_conflicts,
        'message','Egyedi kulcsütközés vagy a mentésen belüli ismétlődés található.')
    );
  END IF;
  IF v_unique_manual > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','unique_key_manual_review','count',v_unique_manual,
        'message','Nem teljesen elemezhető egyedi index kézi vizsgálatot igényel.')
    );
  END IF;
  IF v_composite_fk > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','composite_foreign_keys','count',v_composite_fk,
        'message','Összetett idegen kulcsok célrekordjait külön ellenőrizni kell.')
    );
  END IF;
  IF v_trigger_count > 0 THEN
    v_blockers := v_blockers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('code','trigger_side_effects','count',v_trigger_count,
        'message','Az adatbázis-triggerek mellékhatásait a visszaállítás előtt kezelni kell.')
    );
  END IF;

  v_notices := pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object('code','invitations_skipped',
      'message','A meghívók kimaradnak, mert a token_hash nem része a mentésnek.'),
    pg_catalog.jsonb_build_object('code','audit_log_append_only',
      'message','A műveleti napló kizárólag hozzáfűzhető; meglévő naplóbejegyzés nem írható felül.'),
    pg_catalog.jsonb_build_object('code','merge_only',
      'message','A terv nem törölhet rekordot; a jelenlegi többletrekordok megmaradnak.')
  );

  v_ready := pg_catalog.jsonb_array_length(v_blockers) = 0;

  RETURN pg_catalog.jsonb_build_object(
    'valid', true,
    'organization_id', p_organization_id,
    'ready_for_restore', v_ready,
    'restore_performed', false,
    'blocker_count', pg_catalog.jsonb_array_length(v_blockers),
    'blockers', v_blockers,
    'notices', v_notices,
    'analysis', v_analysis
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid, jsonb) IS
'M YSHIFT: platformfőadmin számára read-only biztonsági kapu; a visszaállítást nem hajtja végre.';
