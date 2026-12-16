-- Purely additive: add mes_servicio (YYYY-MM) to st_carpetas for monthly organization of OSI folders
ALTER TABLE public.st_carpetas
  ADD COLUMN IF NOT EXISTS mes_servicio TEXT NULL;

COMMENT ON COLUMN public.st_carpetas.mes_servicio IS
  'Mes del servicio en formato YYYY-MM (ej. 2026-12) para agrupar y filtrar carpetas de OSIs por mes.';

CREATE INDEX IF NOT EXISTS idx_st_carpetas_empresa_mes
  ON public.st_carpetas (id_empresa, mes_servicio DESC)
  WHERE mes_servicio IS NOT NULL;
