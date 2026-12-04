-- Enhance lookup_emergency so FamilyDependent QR cards also include emergencyNotes and reviewedAt
CREATE OR REPLACE FUNCTION public.lookup_emergency(link_hash text)
RETURNS TABLE (patient_id uuid, summary jsonb, published_at timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT e."patientId", e.summary, e."publishedAt"
  FROM public."EmergencyProfile" AS e
  WHERE e."tokenHash" = link_hash AND length(link_hash) = 64
  UNION ALL
  SELECT
    d."patientId",
    jsonb_build_object(
      'name', d."fullName",
      'relation', d.relation::text,
      'bloodType', d."bloodType",
      'emergencyNotes', d."emergencyNotes",
      'entries', (
        SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
        FROM (
          SELECT jsonb_build_object(
            'kind', 'ALLERGY',
            'title', d.allergies,
            'dose', null,
            'reviewedAt', coalesce(d."publishedAt", d."updatedAt"),
            'source', 'DEPENDENT_PROFILE'
          ) AS item
          WHERE d.allergies IS NOT NULL AND char_length(trim(d.allergies)) > 0
          UNION ALL
          SELECT jsonb_build_object(
            'kind', 'CONDITION',
            'title', d.conditions,
            'dose', null,
            'reviewedAt', coalesce(d."publishedAt", d."updatedAt"),
            'source', 'DEPENDENT_PROFILE'
          )
          WHERE d.conditions IS NOT NULL AND char_length(trim(d.conditions)) > 0
          UNION ALL
          SELECT jsonb_build_object(
            'kind', 'MEDICATION',
            'title', d.medications,
            'dose', null,
            'reviewedAt', coalesce(d."publishedAt", d."updatedAt"),
            'source', 'DEPENDENT_PROFILE'
          )
          WHERE d.medications IS NOT NULL AND char_length(trim(d.medications)) > 0
        ) AS sub
      )
    ) AS summary,
    coalesce(d."publishedAt"::timestamp, d."updatedAt") AS published_at
  FROM public."FamilyDependent" AS d
  WHERE d."tokenHash" = link_hash AND length(link_hash) = 64
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.lookup_emergency(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_emergency(text) TO medical_runtime;
