-- Add no_emite_certificados flag to capacitacion_indicadores_ajustes
-- Allows marking specific OSIs (e.g. online courses or talks that do not issue
-- certificates/carnets) so they are excluded from 72h KPIs and pending-cert alerts.

ALTER TABLE IF EXISTS public.capacitacion_indicadores_ajustes
  ADD COLUMN IF NOT EXISTS no_emite_certificados BOOLEAN NOT NULL DEFAULT FALSE;
