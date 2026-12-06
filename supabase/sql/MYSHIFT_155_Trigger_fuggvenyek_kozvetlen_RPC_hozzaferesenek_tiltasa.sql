REVOKE EXECUTE ON FUNCTION public.myshift_block_office_admin_work_approval()
  FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_company_owner_assignment()
  FROM PUBLIC, anon, authenticated;
