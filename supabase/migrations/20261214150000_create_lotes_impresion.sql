-- Print tracking for certificate and carnet batches + lightweight calculator RPCs.
-- Strictly additive: does not modify any existing tables or historical data.

CREATE TABLE IF NOT EXISTS public.capacitacion_lotes_impresion (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nro_osi INTEGER NOT NULL,
  id_curso INTEGER NOT NULL,
  id_empresa INTEGER,
  fecha_emision DATE,
  certificados_impresos BOOLEAN NOT NULL DEFAULT FALSE,
  certificados_impresos_at TIMESTAMPTZ,
  certificados_impresos_by UUID,
  carnets_impresos BOOLEAN NOT NULL DEFAULT FALSE,
  carnets_impresos_at TIMESTAMPTZ,
  carnets_impresos_by UUID,
  notas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lotes_impresion_batch
    UNIQUE NULLS NOT DISTINCT (nro_osi, id_curso, id_empresa, fecha_emision)
);

CREATE INDEX IF NOT EXISTS idx_lotes_impresion_nro_osi
  ON public.capacitacion_lotes_impresion (nro_osi);

CREATE INDEX IF NOT EXISTS idx_lotes_impresion_fecha_emision
  ON public.capacitacion_lotes_impresion (fecha_emision DESC);

ALTER TABLE public.capacitacion_lotes_impresion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read lotes impresion" ON public.capacitacion_lotes_impresion;
CREATE POLICY "Authenticated users can read lotes impresion"
  ON public.capacitacion_lotes_impresion
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert lotes impresion" ON public.capacitacion_lotes_impresion;
CREATE POLICY "Authenticated users can insert lotes impresion"
  ON public.capacitacion_lotes_impresion
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update lotes impresion" ON public.capacitacion_lotes_impresion;
CREATE POLICY "Authenticated users can update lotes impresion"
  ON public.capacitacion_lotes_impresion
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ─── RPC 1: Aggregated batch summary from cutoff timestamp onward ────────────
-- Avoids fetching snapshot_contenido (~32MB) or individual certificate rows.
CREATE OR REPLACE FUNCTION public.get_lotes_impresion_summary(
  p_created_since TIMESTAMPTZ
)
RETURNS TABLE (
  nro_osi INTEGER,
  id_curso INTEGER,
  id_empresa INTEGER,
  fecha_emision DATE,
  company_name TEXT,
  course_name TEXT,
  emite_carnet BOOLEAN,
  certificados_count INTEGER,
  carnets_count INTEGER,
  ultima_creacion TIMESTAMP WITHOUT TIME ZONE,
  certificados_impresos BOOLEAN,
  certificados_impresos_at TIMESTAMPTZ,
  certificados_impresos_by UUID,
  carnets_impresos BOOLEAN,
  carnets_impresos_at TIMESTAMPTZ,
  carnets_impresos_by UUID,
  notas TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH batch_certs AS (
    SELECT
      c.nro_osi,
      c.id_curso,
      c.id_empresa,
      c.fecha_emision,
      COUNT(c.id)::INTEGER AS certificados_count,
      COUNT(car.id)::INTEGER AS carnets_count,
      MAX(c.created_at) AS ultima_creacion
    FROM public.certificados c
    LEFT JOIN public.carnets car
      ON car.id_certificado = c.id
     AND car.is_active = TRUE
    WHERE c.is_active = TRUE
      AND c.nro_osi IS NOT NULL
      AND c.id_curso IS NOT NULL
    GROUP BY c.nro_osi, c.id_curso, c.id_empresa, c.fecha_emision
    HAVING MAX(c.created_at) >= (p_created_since AT TIME ZONE 'UTC')
  )
  SELECT
    bc.nro_osi,
    bc.id_curso,
    bc.id_empresa,
    bc.fecha_emision,
    COALESCE(NULLIF(TRIM(e.razon_social), ''), 'Sin empresa')::TEXT AS company_name,
    COALESCE(NULLIF(TRIM(cs.nombre), ''), 'Sin curso')::TEXT AS course_name,
    COALESCE(cs.emite_carnet, FALSE) AS emite_carnet,
    bc.certificados_count,
    bc.carnets_count,
    bc.ultima_creacion,
    COALESCE(li.certificados_impresos, FALSE) AS certificados_impresos,
    li.certificados_impresos_at,
    li.certificados_impresos_by,
    COALESCE(li.carnets_impresos, FALSE) AS carnets_impresos,
    li.carnets_impresos_at,
    li.carnets_impresos_by,
    li.notas
  FROM batch_certs bc
  LEFT JOIN public.empresas e
    ON e.id = bc.id_empresa
  LEFT JOIN public.catalogo_servicios cs
    ON cs.id = bc.id_curso
  LEFT JOIN public.capacitacion_lotes_impresion li
    ON li.nro_osi = bc.nro_osi
   AND li.id_curso = bc.id_curso
   AND li.id_empresa IS NOT DISTINCT FROM bc.id_empresa
   AND li.fecha_emision IS NOT DISTINCT FROM bc.fecha_emision
  ORDER BY bc.ultima_creacion DESC, bc.nro_osi DESC;
$$;

-- ─── RPC 2: Lightweight calculator candidates (OSIs + batch/facilitador counts) ─
CREATE OR REPLACE FUNCTION public.get_impresion_calculator_items(
  p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 250
)
RETURNS TABLE (
  osi_id INTEGER,
  nro_osi TEXT,
  nro_osi_int INTEGER,
  company_name TEXT,
  course_name TEXT,
  fecha_servicio DATE,
  id_estatus INTEGER,
  emite_carnet BOOLEAN,
  nota_aprobatoria INTEGER,
  certificados_emitidos INTEGER,
  certificados_pendientes_impresion INTEGER,
  carnets_emitidos INTEGER,
  carnets_pendientes_impresion INTEGER,
  lotes_total INTEGER,
  lotes_cert_impresos INTEGER,
  lotes_carnet_impresos INTEGER,
  participantes_facilitador_total INTEGER,
  participantes_facilitador_aprobados INTEGER,
  participantes_ejecucion INTEGER,
  participantes_max_solped INTEGER
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH target_osis AS (
    SELECT
      v.id_osi,
      v.nro_osi::TEXT AS nro_osi,
      CASE
        WHEN TRIM(v.nro_osi) ~ '^\d+$' THEN TRIM(v.nro_osi)::INTEGER
        ELSE NULL
      END AS nro_osi_int,
      COALESCE(NULLIF(TRIM(v.nombre_empresa), ''), 'Sin empresa')::TEXT AS company_name,
      COALESCE(NULLIF(TRIM(v.servicio), ''), 'Sin curso')::TEXT AS course_name,
      COALESCE(v.fecha_inicio_real, (v.fecha_emision AT TIME ZONE 'America/Caracas')::DATE) AS fecha_servicio,
      v.id_estatus,
      v.id_servicio,
      COALESCE(v.participantes_ejecucion, 0)::INTEGER AS participantes_ejecucion,
      COALESCE(v.participantes_max_solped, 0)::INTEGER AS participantes_max_solped
    FROM public.v_osi_formato_completo v
    LEFT JOIN public.capacitacion_indicadores_ajustes aj
      ON aj.osi_id = v.id_osi
    WHERE v.id_osi IS NOT NULL
      AND v.tipo_servicio ILIKE '%capacitacion%'
      AND v.nro_osi NOT ILIKE '%PEN-%'
      AND COALESCE(v.id_estatus, 0) <> 39
      AND COALESCE(aj.no_emite_certificados, FALSE) = FALSE
      AND (
        p_search IS NULL
        OR TRIM(p_search) = ''
        OR v.nro_osi ILIKE '%' || TRIM(p_search) || '%'
        OR v.nombre_empresa ILIKE '%' || TRIM(p_search) || '%'
        OR v.servicio ILIKE '%' || TRIM(p_search) || '%'
      )
    ORDER BY COALESCE(v.fecha_inicio_real, (v.fecha_emision AT TIME ZONE 'America/Caracas')::DATE) DESC NULLS LAST,
             v.id_osi DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 600), 1000))
  ),
  osi_batches AS (
    SELECT
      c.nro_osi,
      c.id_curso,
      c.id_empresa,
      c.fecha_emision,
      COUNT(c.id)::INTEGER AS cert_cnt,
      COUNT(car.id)::INTEGER AS carnet_cnt,
      COALESCE(li.certificados_impresos, FALSE) AS cert_printed,
      COALESCE(li.carnets_impresos, FALSE) AS carnet_printed
    FROM public.certificados c
    INNER JOIN (SELECT DISTINCT nro_osi_int FROM target_osis WHERE nro_osi_int IS NOT NULL) t
      ON t.nro_osi_int = c.nro_osi
    LEFT JOIN public.carnets car
      ON car.id_certificado = c.id
     AND car.is_active = TRUE
    LEFT JOIN public.capacitacion_lotes_impresion li
      ON li.nro_osi = c.nro_osi
     AND li.id_curso = c.id_curso
     AND li.id_empresa IS NOT DISTINCT FROM c.id_empresa
     AND li.fecha_emision IS NOT DISTINCT FROM c.fecha_emision
    WHERE c.is_active = TRUE
    GROUP BY
      c.nro_osi,
      c.id_curso,
      c.id_empresa,
      c.fecha_emision,
      li.certificados_impresos,
      li.carnets_impresos
  ),
  osi_cert_agg AS (
    SELECT
      nro_osi,
      SUM(cert_cnt)::INTEGER AS certificados_emitidos,
      SUM(CASE WHEN NOT cert_printed THEN cert_cnt ELSE 0 END)::INTEGER AS certificados_pendientes_impresion,
      SUM(carnet_cnt)::INTEGER AS carnets_emitidos,
      SUM(CASE WHEN NOT carnet_printed THEN carnet_cnt ELSE 0 END)::INTEGER AS carnets_pendientes_impresion,
      COUNT(*)::INTEGER AS lotes_total,
      COUNT(*) FILTER (WHERE cert_printed)::INTEGER AS lotes_cert_impresos,
      COUNT(*) FILTER (WHERE carnet_printed)::INTEGER AS lotes_carnet_impresos
    FROM osi_batches
    GROUP BY nro_osi
  ),
  osi_fac_agg AS (
    SELECT
      t.id_osi,
      COUNT(p.id)::INTEGER AS total_participantes,
      COUNT(p.id) FILTER (
        WHERE p.score IS NOT NULL
          AND p.score >= COALESCE(cs.nota_aprobatoria, 14)
      )::INTEGER AS aprobados_participantes
    FROM target_osis t
    INNER JOIN public.ejecucion_osi_participantes p
      ON p.osi_id = t.id_osi
    LEFT JOIN public.catalogo_servicios cs
      ON cs.id = t.id_servicio
    GROUP BY t.id_osi
  )
  SELECT
    t.id_osi AS osi_id,
    t.nro_osi,
    t.nro_osi_int,
    t.company_name,
    t.course_name,
    t.fecha_servicio,
    t.id_estatus,
    COALESCE(cs.emite_carnet, FALSE) AS emite_carnet,
    COALESCE(cs.nota_aprobatoria, 14)::INTEGER AS nota_aprobatoria,
    COALESCE(ca.certificados_emitidos, 0)::INTEGER AS certificados_emitidos,
    COALESCE(ca.certificados_pendientes_impresion, 0)::INTEGER AS certificados_pendientes_impresion,
    COALESCE(ca.carnets_emitidos, 0)::INTEGER AS carnets_emitidos,
    COALESCE(ca.carnets_pendientes_impresion, 0)::INTEGER AS carnets_pendientes_impresion,
    COALESCE(ca.lotes_total, 0)::INTEGER AS lotes_total,
    COALESCE(ca.lotes_cert_impresos, 0)::INTEGER AS lotes_cert_impresos,
    COALESCE(ca.lotes_carnet_impresos, 0)::INTEGER AS lotes_carnet_impresos,
    COALESCE(fa.total_participantes, 0)::INTEGER AS participantes_facilitador_total,
    COALESCE(fa.aprobados_participantes, 0)::INTEGER AS participantes_facilitador_aprobados,
    t.participantes_ejecucion,
    t.participantes_max_solped
  FROM target_osis t
  LEFT JOIN public.catalogo_servicios cs
    ON cs.id = t.id_servicio
  LEFT JOIN osi_cert_agg ca
    ON ca.nro_osi = t.nro_osi_int
  LEFT JOIN osi_fac_agg fa
    ON fa.id_osi = t.id_osi
  ORDER BY t.fecha_servicio DESC NULLS LAST, t.id_osi DESC;
$$;
