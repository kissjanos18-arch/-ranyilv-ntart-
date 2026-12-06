-- MYSHIFT 199: céges béradatok csak Cégvezetőnek és Irodai ügyintézőnek
-- A Cégvezető kezeli, az Irodai ügyintéző csak olvassa a teljes céges béradatokat.
-- A dolgozó továbbra is kizárólag a saját bérbeállításait és havi korrekcióit olvassa.

DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját havi béradat olvasás" ON public.organization_payroll_monthly_adjustments;
DROP POLICY IF EXISTS "MYSHIFT: irodai ügyintéző teljes céges havi béradat olvas" ON public.organization_payroll_monthly_adjustments;
DROP POLICY IF EXISTS "MYSHIFT: vezetői havi béradat olvasás" ON public.organization_payroll_monthly_adjustments;

CREATE POLICY "MYSHIFT: dolgozó saját havi béradat olvasás"
ON public.organization_payroll_monthly_adjustments
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_monthly_adjustments.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
  )
);

CREATE POLICY "MYSHIFT: irodai ügyintéző teljes céges havi béradat olvas"
ON public.organization_payroll_monthly_adjustments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_monthly_adjustments.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND m.role = 'office_admin'
  )
);

CREATE POLICY "MYSHIFT: cégvezető teljes céges havi béradat olvas"
ON public.organization_payroll_monthly_adjustments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_monthly_adjustments.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND (
        m.role = 'company_owner'
        OR m.permissions ->> 'company_owner' = 'true'
      )
  )
);

DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját céges bérbeállítás olvasás" ON public.organization_payroll_settings;
DROP POLICY IF EXISTS "MYSHIFT: irodai ügyintéző teljes céges bérbeállítás olv" ON public.organization_payroll_settings;
DROP POLICY IF EXISTS "MYSHIFT: vezetői céges bérbeállítás olvasás" ON public.organization_payroll_settings;

CREATE POLICY "MYSHIFT: dolgozó saját céges bérbeállítás olvasás"
ON public.organization_payroll_settings
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_settings.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
  )
);

CREATE POLICY "MYSHIFT: irodai ügyintéző teljes céges bérbeállítás olvas"
ON public.organization_payroll_settings
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_settings.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND m.role = 'office_admin'
  )
);

CREATE POLICY "MYSHIFT: cégvezető teljes céges bérbeállítás olvasás"
ON public.organization_payroll_settings
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_settings.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND (
        m.role = 'company_owner'
        OR m.permissions ->> 'company_owner' = 'true'
      )
  )
);

CREATE OR REPLACE FUNCTION public.myshift_save_company_payroll_member(
  p_organization_id uuid,
  p_user_id uuid,
  p_payroll_month date,
  p_hourly_rate numeric,
  p_pay_basis text,
  p_overtime_percent numeric,
  p_sick_leave_percent numeric,
  p_holiday_percent numeric,
  p_overtime_hours numeric,
  p_holiday_hours numeric,
  p_other_allowance numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Bejelentkezés szükséges.' USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL OR p_user_id IS NULL OR p_payroll_month IS NULL
     OR p_hourly_rate IS NULL OR p_pay_basis IS NULL OR p_overtime_percent IS NULL
     OR p_sick_leave_percent IS NULL OR p_holiday_percent IS NULL OR p_overtime_hours IS NULL
     OR p_holiday_hours IS NULL OR p_other_allowance IS NULL THEN
    RAISE EXCEPTION 'Hiányzó béradat vagy érvénytelen paraméter.' USING ERRCODE = '22023';
  END IF;

  IF EXTRACT(day FROM p_payroll_month) <> 1
     OR p_pay_basis NOT IN ('net','gross')
     OR p_hourly_rate < 0 OR p_hourly_rate::text = 'NaN'
     OR p_overtime_percent < 100 OR p_overtime_percent > 500 OR p_overtime_percent::text = 'NaN'
     OR p_sick_leave_percent < 0 OR p_sick_leave_percent > 100 OR p_sick_leave_percent::text = 'NaN'
     OR p_holiday_percent < 100 OR p_holiday_percent > 500 OR p_holiday_percent::text = 'NaN'
     OR p_overtime_hours < 0 OR p_overtime_hours > 744 OR p_overtime_hours::text = 'NaN'
     OR p_holiday_hours < 0 OR p_holiday_hours > 744 OR p_holiday_hours::text = 'NaN'
     OR p_other_allowance < 0 OR p_other_allowance::text = 'NaN' THEN
    RAISE EXCEPTION 'A megadott béradatok kívül esnek az engedélyezett tartományon.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = v_actor
      AND m.status = 'active'
      AND (
        m.role = 'company_owner'
        OR m.permissions ->> 'company_owner' = 'true'
      )
  ) THEN
    RAISE EXCEPTION 'A béradatok kezeléséhez aktív Cégvezetői jogosultság szükséges.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.organization_members target
    WHERE target.organization_id = p_organization_id
      AND target.user_id = p_user_id
      AND target.status = 'active'
  ) THEN
    RAISE EXCEPTION 'A kiválasztott dolgozó nem aktív tagja ennek a vállalkozásnak.'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.organization_payroll_settings (
    organization_id, user_id, hourly_rate, pay_basis, overtime_percent,
    sick_leave_percent, holiday_percent, updated_by, updated_at
  )
  VALUES (
    p_organization_id, p_user_id, p_hourly_rate, p_pay_basis, p_overtime_percent,
    p_sick_leave_percent, p_holiday_percent, v_actor, pg_catalog.now()
  )
  ON CONFLICT (organization_id, user_id) DO UPDATE SET
    hourly_rate = EXCLUDED.hourly_rate,
    pay_basis = EXCLUDED.pay_basis,
    overtime_percent = EXCLUDED.overtime_percent,
    sick_leave_percent = EXCLUDED.sick_leave_percent,
    holiday_percent = EXCLUDED.holiday_percent,
    updated_by = v_actor,
    updated_at = pg_catalog.now();

  INSERT INTO public.organization_payroll_monthly_adjustments (
    organization_id, user_id, payroll_month, overtime_hours,
    holiday_hours, other_allowance, updated_by, updated_at
  )
  VALUES (
    p_organization_id, p_user_id, p_payroll_month, p_overtime_hours,
    p_holiday_hours, p_other_allowance, v_actor, pg_catalog.now()
  )
  ON CONFLICT (organization_id, user_id, payroll_month) DO UPDATE SET
    overtime_hours = EXCLUDED.overtime_hours,
    holiday_hours = EXCLUDED.holiday_hours,
    other_allowance = EXCLUDED.other_allowance,
    updated_by = v_actor,
    updated_at = pg_catalog.now();

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'payroll_month', p_payroll_month
  );
END;
$function$;
