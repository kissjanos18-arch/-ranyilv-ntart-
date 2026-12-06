-- MYSHIFT_173_Vezetesi_adatok_cegek_kozotti_hivatkozasvedelme.sql
-- A vezetési bejegyzések és munkamenetek projekt-/járműkapcsolatait
-- adatbázisszinten ugyanahhoz a szervezethez kötjük.
-- A meglévő adatok előzetes auditja 0 eltérő szervezeti hivatkozást talált.

-- A járműveknél szükséges összetett hivatkozási kulcs.
ALTER TABLE public.organization_vehicles
  ADD CONSTRAINT organization_vehicles_id_organization_unique
  UNIQUE (id, organization_id);

-- Kézi vezetési bejegyzések: a projekt és a jármű is csak saját cégből
-- hivatkozható. Törléskor csak a kapcsolódó ID nullázódik, a cégazonosító marad.
ALTER TABLE public.organization_drives
  DROP CONSTRAINT organization_drives_project_id_fkey,
  DROP CONSTRAINT organization_drives_vehicle_id_fkey,
  ADD CONSTRAINT organization_drives_project_org_fkey
    FOREIGN KEY (project_id, organization_id)
    REFERENCES public.organization_projects (id, organization_id)
    ON DELETE SET NULL (project_id),
  ADD CONSTRAINT organization_drives_vehicle_org_fkey
    FOREIGN KEY (vehicle_id, organization_id)
    REFERENCES public.organization_vehicles (id, organization_id)
    ON DELETE SET NULL (vehicle_id);

-- GPS-es vezetési munkamenetek ugyanilyen szervezeti védelmet kapnak.
ALTER TABLE public.organization_drive_sessions
  DROP CONSTRAINT organization_drive_sessions_project_id_fkey,
  DROP CONSTRAINT organization_drive_sessions_vehicle_id_fkey,
  ADD CONSTRAINT organization_drive_sessions_project_org_fkey
    FOREIGN KEY (project_id, organization_id)
    REFERENCES public.organization_projects (id, organization_id)
    ON DELETE SET NULL (project_id),
  ADD CONSTRAINT organization_drive_sessions_vehicle_org_fkey
    FOREIGN KEY (vehicle_id, organization_id)
    REFERENCES public.organization_vehicles (id, organization_id)
    ON DELETE SET NULL (vehicle_id);
