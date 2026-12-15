-- Track who creates, updates, annuls, reactivates, or deletes certificates.
-- Adds created_by, updated_by, updated_at to certificados (and carnets),
-- plus an append-only certificados_audit_log table populated automatically
-- via trigger so even hard deletes leave an audit trail.

ALTER TABLE public.certificados
  ADD COLUMN IF NOT EXISTS created_by UUID NULL,
  ADD COLUMN IF NOT EXISTS updated_by UUID NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NULL;

ALTER TABLE public.carnets
  ADD COLUMN IF NOT EXISTS created_by UUID NULL,
  ADD COLUMN IF NOT EXISTS updated_by UUID NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NULL;

COMMENT ON COLUMN public.certificados.created_by IS
  'ID del usuario (auth.users) que creó/cargó el certificado. NULL para registros anteriores a esta auditoría o importaciones legacy.';
COMMENT ON COLUMN public.certificados.updated_by IS
  'ID del último usuario (auth.users) que editó o reactivó el certificado.';
COMMENT ON COLUMN public.certificados.updated_at IS
  'Fecha y hora de la última edición o cambio de estado del certificado.';

CREATE INDEX IF NOT EXISTS idx_certificados_created_by
  ON public.certificados (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_certificados_updated_by
  ON public.certificados (updated_by)
  WHERE updated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.certificados_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  certificate_id INTEGER NULL,
  nro_osi INTEGER NULL,
  nro_control BIGINT NULL,
  action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'annulled', 'reactivated', 'deleted')),
  actor_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  details JSONB NULL
);

CREATE INDEX IF NOT EXISTS idx_cert_audit_log_cert_id
  ON public.certificados_audit_log (certificate_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cert_audit_log_created_at
  ON public.certificados_audit_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cert_audit_log_actor_id
  ON public.certificados_audit_log (actor_id)
  WHERE actor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cert_audit_log_action
  ON public.certificados_audit_log (action, created_at DESC);

ALTER TABLE public.certificados_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read certificados audit log" ON public.certificados_audit_log;
CREATE POLICY "Authenticated users can read certificados audit log"
  ON public.certificados_audit_log
  FOR SELECT
  TO authenticated
  USING (true);

-- BEFORE INSERT OR UPDATE: stamp created_by / updated_by / updated_at automatically,
-- while avoiding spurious "updated" stamps on immediate post-insert QR/control sync writes.
CREATE OR REPLACE FUNCTION public.certificados_stamp_audit_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_meaningful_change BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by IS NULL THEN
      NEW.created_by := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_meaningful_change :=
      NEW.updated_by IS DISTINCT FROM OLD.updated_by
      OR NEW.is_active IS DISTINCT FROM OLD.is_active
      OR NEW.calificacion IS DISTINCT FROM OLD.calificacion
      OR NEW.id_curso IS DISTINCT FROM OLD.id_curso
      OR NEW.id_empresa IS DISTINCT FROM OLD.id_empresa
      OR NEW.id_sede IS DISTINCT FROM OLD.id_sede
      OR NEW.id_ciudad IS DISTINCT FROM OLD.id_ciudad
      OR NEW.id_estado IS DISTINCT FROM OLD.id_estado
      OR NEW.fecha_emision IS DISTINCT FROM OLD.fecha_emision
      OR NEW.fecha_vencimiento IS DISTINCT FROM OLD.fecha_vencimiento
      OR NEW.nro_osi IS DISTINCT FROM OLD.nro_osi
      OR NEW.id_facilitador IS DISTINCT FROM OLD.id_facilitador
      OR NEW.id_plantilla_certificado IS DISTINCT FROM OLD.id_plantilla_certificado
      OR NEW.id_plantilla_carnet IS DISTINCT FROM OLD.id_plantilla_carnet
      OR NEW.id_participante IS DISTINCT FROM OLD.id_participante;

    -- Also count snapshot-only edits once past the initial 30s post-insert QR write window
    IF NOT v_meaningful_change
       AND NEW.snapshot_contenido IS DISTINCT FROM OLD.snapshot_contenido
       AND (OLD.created_at IS NULL OR OLD.created_at < (NOW() AT TIME ZONE 'UTC') - INTERVAL '30 seconds')
    THEN
      v_meaningful_change := TRUE;
    END IF;

    IF v_meaningful_change THEN
      NEW.updated_by := COALESCE(NEW.updated_by, auth.uid());
      NEW.updated_at := NOW();
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_certificados_stamp_audit ON public.certificados;
CREATE TRIGGER trg_certificados_stamp_audit
  BEFORE INSERT OR UPDATE ON public.certificados
  FOR EACH ROW
  EXECUTE FUNCTION public.certificados_stamp_audit_columns();

-- AFTER INSERT OR UPDATE OR DELETE: append immutable audit entry
CREATE OR REPLACE FUNCTION public.certificados_write_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_changed TEXT[] := ARRAY[]::TEXT[];
  v_details JSONB := NULL;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.certificados_audit_log (
      certificate_id, nro_osi, nro_control, action, actor_id, details
    ) VALUES (
      NEW.id,
      NEW.nro_osi,
      NEW.nro_control,
      'created',
      NEW.created_by,
      jsonb_build_object(
        'id_participante', NEW.id_participante,
        'id_empresa', NEW.id_empresa,
        'id_curso', NEW.id_curso,
        'fecha_emision', NEW.fecha_emision
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_active = TRUE AND NEW.is_active = FALSE THEN
      INSERT INTO public.certificados_audit_log (
        certificate_id, nro_osi, nro_control, action, actor_id, details
      ) VALUES (
        NEW.id,
        NEW.nro_osi,
        NEW.nro_control,
        'annulled',
        COALESCE(NEW.anulado_por, NEW.updated_by, auth.uid()),
        jsonb_build_object('motivo_anulacion', NEW.motivo_anulacion)
      );
    ELSIF OLD.is_active = FALSE AND NEW.is_active = TRUE THEN
      INSERT INTO public.certificados_audit_log (
        certificate_id, nro_osi, nro_control, action, actor_id, details
      ) VALUES (
        NEW.id,
        NEW.nro_osi,
        NEW.nro_control,
        'reactivated',
        COALESCE(NEW.updated_by, auth.uid()),
        NULL
      );
    ELSIF NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
      IF NEW.calificacion IS DISTINCT FROM OLD.calificacion THEN v_changed := array_append(v_changed, 'calificacion'); END IF;
      IF NEW.id_curso IS DISTINCT FROM OLD.id_curso THEN v_changed := array_append(v_changed, 'id_curso'); END IF;
      IF NEW.id_empresa IS DISTINCT FROM OLD.id_empresa THEN v_changed := array_append(v_changed, 'id_empresa'); END IF;
      IF NEW.id_sede IS DISTINCT FROM OLD.id_sede THEN v_changed := array_append(v_changed, 'id_sede'); END IF;
      IF NEW.id_ciudad IS DISTINCT FROM OLD.id_ciudad THEN v_changed := array_append(v_changed, 'id_ciudad'); END IF;
      IF NEW.fecha_emision IS DISTINCT FROM OLD.fecha_emision THEN v_changed := array_append(v_changed, 'fecha_emision'); END IF;
      IF NEW.fecha_vencimiento IS DISTINCT FROM OLD.fecha_vencimiento THEN v_changed := array_append(v_changed, 'fecha_vencimiento'); END IF;
      IF NEW.nro_osi IS DISTINCT FROM OLD.nro_osi THEN v_changed := array_append(v_changed, 'nro_osi'); END IF;
      IF NEW.id_facilitador IS DISTINCT FROM OLD.id_facilitador THEN v_changed := array_append(v_changed, 'id_facilitador'); END IF;
      IF NEW.id_plantilla_certificado IS DISTINCT FROM OLD.id_plantilla_certificado THEN v_changed := array_append(v_changed, 'id_plantilla_certificado'); END IF;
      IF NEW.snapshot_contenido IS DISTINCT FROM OLD.snapshot_contenido THEN v_changed := array_append(v_changed, 'snapshot_contenido'); END IF;

      v_details := jsonb_build_object('changed_fields', to_jsonb(v_changed));
      IF NEW.calificacion IS DISTINCT FROM OLD.calificacion THEN
        v_details := v_details || jsonb_build_object(
          'calificacion_old', OLD.calificacion,
          'calificacion_new', NEW.calificacion
        );
      END IF;

      INSERT INTO public.certificados_audit_log (
        certificate_id, nro_osi, nro_control, action, actor_id, details
      ) VALUES (
        NEW.id,
        NEW.nro_osi,
        NEW.nro_control,
        'updated',
        COALESCE(NEW.updated_by, auth.uid()),
        v_details
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.certificados_audit_log (
      certificate_id, nro_osi, nro_control, action, actor_id, details
    ) VALUES (
      OLD.id,
      OLD.nro_osi,
      OLD.nro_control,
      'deleted',
      auth.uid(),
      jsonb_build_object(
        'id_participante', OLD.id_participante,
        'id_empresa', OLD.id_empresa,
        'id_curso', OLD.id_curso,
        'fecha_emision', OLD.fecha_emision,
        'was_active', OLD.is_active
      )
    );
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_certificados_write_audit_log ON public.certificados;
CREATE TRIGGER trg_certificados_write_audit_log
  AFTER INSERT OR UPDATE OR DELETE ON public.certificados
  FOR EACH ROW
  EXECUTE FUNCTION public.certificados_write_audit_log();
