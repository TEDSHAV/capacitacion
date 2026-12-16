-- Purely additive schema for Servicios Técnicos folder/document sharing
-- Supports:
--   1. Hierarchical folders attached to an evaluation (id_reporte) OR standalone client/OSI folders
--   2. Supporting files (PDF, DOCX, XLSX, PPTX, images, etc.) with SHA-256 deduplication & soft deletes
--   3. Branded share links with optional expiration, optional PIN/password, and instant revocation
-- Does NOT modify st_portal_cliente_reportes or any existing data.

CREATE TABLE IF NOT EXISTS public.st_carpetas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_empresa INTEGER NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  id_sede INTEGER NULL REFERENCES public.empresa_sedes(id) ON DELETE SET NULL,
  id_ciudad INTEGER NULL,
  id_reporte UUID NULL REFERENCES public.st_portal_cliente_reportes(id) ON DELETE SET NULL,
  parent_id UUID NULL REFERENCES public.st_carpetas(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL CHECK (char_length(trim(nombre)) > 0),
  modulo TEXT NULL,
  osi TEXT NULL,
  visible_cliente BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.st_carpetas IS
  'Carpetas jerárquicas para documentos de evaluaciones de Servicios Técnicos y archivos compartidos con clientes.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_st_carpetas_root_name
  ON public.st_carpetas (id_empresa, COALESCE(id_reporte, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(nombre)))
  WHERE parent_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_st_carpetas_child_name
  ON public.st_carpetas (parent_id, lower(trim(nombre)))
  WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_st_carpetas_empresa_visible
  ON public.st_carpetas (id_empresa, visible_cliente, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_st_carpetas_parent
  ON public.st_carpetas (parent_id)
  WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_st_carpetas_reporte
  ON public.st_carpetas (id_reporte)
  WHERE id_reporte IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_st_carpetas_sede
  ON public.st_carpetas (id_sede)
  WHERE id_sede IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.st_archivos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carpeta_id UUID NOT NULL REFERENCES public.st_carpetas(id) ON DELETE CASCADE,
  id_empresa INTEGER NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  nombre TEXT NOT NULL CHECK (char_length(trim(nombre)) > 0),
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 TEXT NULL,
  b2_bucket TEXT NOT NULL,
  b2_key TEXT NOT NULL,
  es_informe_principal BOOLEAN NOT NULL DEFAULT FALSE,
  visible_cliente BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ NULL,
  created_by UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.st_archivos IS
  'Archivos almacenados en Backblaze B2 asociados a carpetas de Servicios Técnicos. Soporta deduplicación por sha256 y borrado lógico.';

CREATE INDEX IF NOT EXISTS idx_st_archivos_carpeta_active
  ON public.st_archivos (carpeta_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_st_archivos_empresa_active
  ON public.st_archivos (id_empresa, visible_cliente)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_st_archivos_sha256_active
  ON public.st_archivos (sha256)
  WHERE sha256 IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_st_archivos_b2_key
  ON public.st_archivos (b2_key);

CREATE TABLE IF NOT EXISTS public.st_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  carpeta_id UUID NULL REFERENCES public.st_carpetas(id) ON DELETE CASCADE,
  archivo_id UUID NULL REFERENCES public.st_archivos(id) ON DELETE CASCADE,
  id_empresa INTEGER NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  titulo TEXT NULL,
  password_hash TEXT NULL,
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  last_accessed_at TIMESTAMPTZ NULL,
  created_by UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT st_share_links_target_check CHECK (
    (carpeta_id IS NOT NULL)::int + (archivo_id IS NOT NULL)::int = 1
  )
);

COMMENT ON TABLE public.st_share_links IS
  'Enlaces compartidos (públicos o protegidos por PIN) con expiración opcional o revocación manual para carpetas/archivos de Servicios Técnicos.';

CREATE INDEX IF NOT EXISTS idx_st_share_links_empresa
  ON public.st_share_links (id_empresa, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_st_share_links_carpeta
  ON public.st_share_links (carpeta_id)
  WHERE carpeta_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_st_share_links_archivo
  ON public.st_share_links (archivo_id)
  WHERE archivo_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.st_documentos_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_st_carpetas_updated_at ON public.st_carpetas;
CREATE TRIGGER trg_st_carpetas_updated_at
  BEFORE UPDATE ON public.st_carpetas
  FOR EACH ROW
  EXECUTE FUNCTION public.st_documentos_touch_updated_at();

DROP TRIGGER IF EXISTS trg_st_archivos_updated_at ON public.st_archivos;
CREATE TRIGGER trg_st_archivos_updated_at
  BEFORE UPDATE ON public.st_archivos
  FOR EACH ROW
  EXECUTE FUNCTION public.st_documentos_touch_updated_at();

ALTER TABLE public.st_carpetas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.st_archivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.st_share_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated staff manage st_carpetas" ON public.st_carpetas;
CREATE POLICY "Authenticated staff manage st_carpetas"
  ON public.st_carpetas
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated staff manage st_archivos" ON public.st_archivos;
CREATE POLICY "Authenticated staff manage st_archivos"
  ON public.st_archivos
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated staff manage st_share_links" ON public.st_share_links;
CREATE POLICY "Authenticated staff manage st_share_links"
  ON public.st_share_links
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
