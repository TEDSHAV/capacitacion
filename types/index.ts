// Global types for OSI system

// SENIAT Verification Types
export type SeniatVerificationStatus =
  | "pending"
  | "verified"
  | "not_found"
  | "error";

export interface ParticipantVerificationResult {
  rif: string;
  ocrName: string;
  seniatName?: string;
  status: SeniatVerificationStatus;
  error?: string;
}

export interface Empresa {
  id: string;
  razon_social: string;
  rif: string;
  direccion_fiscal: string;
  codigo_cliente: string;
  estado?: "active" | "inactive";
}

// Alias for Empresa for consistency
export type Company = Empresa;

// Document generation types
export interface TemplateParticipant {
  index: number;
  nombre_apellido: string;
  cedula: string;
  nacionalidad?: "venezolano" | "extranjero";
  puntuacion?: string;
  condicion?: string;
  numero_control: string;
}

export interface TemplateData {
  fecha: string;
  nombre_cliente: string;
  titulo_curso: string;
  ciudad: string;
  dia: string;
  mes: string;
  anio: string;
  nro_osi: string;
  nombre_firmante: string;
  cargo_firmante: string;
  nombre_recibido?: string;
  cargo_recibido?: string;
  localidad?: string;
  localidad_cliente?: string;
  fecha_ejecucion?: string;
  participantes: TemplateParticipant[];
}

export interface DocumentGenerationOptions {
  includeCertificacionCompetencias?: boolean;
  includeNotaEntrega?: boolean;
  includeValidacionDatos?: boolean;
  recibidoData?: {
    nombre: string;
    cargo: string;
  };
}

export interface Curso {
  id: number;
  nombre: string;
  contenido_curso: string | null;
  carga_horaria_std: number | null;
  created_at: string | null;
  esta_activo: boolean;
  nota_aprobatoria: number | null;
  emite_carnet: boolean | null;
  subtitulo: string | null;
  para_quien: string | null;
  modalidad: string | null;
  objetivo_general: string | null;
  objetivo_especifico: string | null;
  categoria?: string | null;
  mostrar_en_catalogo?: boolean | null;
  evaluacion_teorica_practica?: boolean | null;
  empresas?: { razon_social: string; rif?: string | null } | null;
}

export type { CourseCategoryItem } from "@/lib/course-categories";

export interface Servicio {
  id: number;
  nombre: string;
}

export interface Usuario {
  id: number;
  nombre_apellido: string;
}

export interface CatalogoServicio {
  id: number;
  nombre: string;
}

export interface Contacto {
  id: number;
  nombre: string;
  apellido: string;
  telefono: string;
  email: string;
}

// Facilitator Search Component Types
export interface FacilitatorSearchProps {
  selectedFacilitatorId?: string;
  onFacilitatorChange: (id: string) => void;
  placeholder?: string;
}

export interface FacilitatorOption {
  id: string;
  nombre_apellido: string;
  direccion?: string;
  temas_cursos?: string[];
}

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: FacilitatorOption[];
  placeholder?: string;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}

// Facilitator Form Types
export interface FacilitadorFormData {
  fuente: string;
  fecha_ingreso: string;
  nombre_apellido: string;
  cedula: string;
  rif: string;
  email: string;
  telefono: string;
  direccion: string;
  nivel_educacion: string;
  formacion_docente_certificada: boolean;
  alcance: string;
  notas_observaciones: string;
  id_estado_geografico: number | null;
  id_ciudad: number | null;
  temas_cursos: string[];
  niveles_habilidad: Record<string, "experto" | "intermedio" | "basico">;
  calificacion: number | null;
  firma_id: number | null;
  tiene_curriculum: boolean;
  tiene_certificaciones: boolean;
  tiene_foto_perfil: boolean;
  ano_ingreso: number | null;
  // Ficha Técnica de Facilitador
  formacion_academica: string;
  experiencia_laboral: string;
  competencias_habilidades: string;
  titulo_profesional: string;
  foto_perfil_url: string | null;
  // Banking information
  banco: string;
  nro_cuenta: string;
  tipo_cuenta: "Ahorros" | "Corriente" | "";
  telefono_pago_movil: string;
  cedula_titular: string;
}

export interface Bank {
  id: number;
  nombre: string;
  codigo: string | null;
  is_active: boolean;
}

export interface BankDetailsSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
  banks: Bank[];
  loadingBanks: boolean;
  onAddBank: (bankName: string) => Promise<void>;
}

export interface State {
  id: number;
  nombre_estado: string;
  capital_estado: string | null;
}

export interface City {
  id: number;
  nombre_ciudad: string;
  id_estado: number;
  cat_estados_venezuela?: {
    id: number;
    nombre_estado: string;
  };
}

export interface CourseTopic {
  id: string; // catalogo_servicios.id — used for OSI course matching
  nombre: string;
  name: string; // Alias for nombre for compatibility
  description?: string;
  contenido_curso?: string; // Course content from catalogo_servicios
  created_at?: string;
  nota_aprobatoria?: number; // Passing grade from catalogo_servicios
  horas_estimadas?: number; // Estimated hours from catalogo_servicios
  emite_carnet?: boolean; // Whether course emits card/certificate from catalogo_servicios
  subtitulo?: string; // Subtitle from catalogo_servicios
  id_plantilla_certificado?: number; // Preferred certificate template for this course
  mostrar_en_catalogo?: boolean;
  evaluacion_teorica_practica?: boolean;
}

export interface PersonalInfoSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
}

export interface ProfessionalInfoSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
  states: State[];
  loadingStates: boolean;
}

export interface LocationSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
  states: State[];
  cities: City[];
  loadingStates: boolean;
  loadingCities: boolean;
  onAddCity: (stateId: number, cityName: string) => Promise<void>;
}

export interface CourseTopicsSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
  courseTopics: CourseTopic[];
  loadingCourseTopics: boolean;
}

export interface AdditionalInfoSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
}

export interface FileUploadSectionProps {
  signatureFile: File | null;
  onFileSelect: (
    event: React.ChangeEvent<HTMLInputElement>,
    fileType: "signature",
  ) => void;
}

export interface FichaTecnicaFacilitadorSectionProps {
  formData: FacilitadorFormData;
  handleInputChange: (
    field: keyof FacilitadorFormData,
    value: FacilitadorFormData[keyof FacilitadorFormData],
  ) => void;
  photoFile: File | null;
  onPhotoSelect: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onDownloadFicha: () => Promise<void>;
  generandoPdf: boolean;
  isEdit: boolean;
}

export interface OSI {
  id: number;
  nro_osi: string;
  nro_orden_compra: string | null;
  tipo_servicio: string | null;
  nro_presupuesto: string | null;
  ejecutivo_negocios: number | null;
  executive_name?: string;
  cliente_nombre_empresa: string | null;
  rif: string | null;
  id_curso: number | null;
  fecha_emision: Date | null;
  nro_sesiones: number | null;
  fecha_ejecucion1: Date | null;
  fecha_ejecucion2: Date | null;
  fecha_ejecucion3: Date | null;
  fecha_ejecucion4: Date | null;
  fecha_ejecucion5: Date | null;
  participantes_max: number | null;
  detalle_sesion: string | null;
  certificado_impreso: boolean | null;
  carnet_impreso: boolean | null;
  observaciones_adicionales: string | null;
  detalle_capacitacion: string | null;
  costo_honorarios: number | null;
  nro_horas: number | null;
  costo_total: number | null;
  costo_impresion_material: number | null;
  costo_traslado: number | null;
  costo_logistica_comida: number | null;
  costo_otros: number | null;
  estado: "pendiente" | "active" | "activo" | "inactive" | "cerrado" | null;
  empresa_id: number | null;
  persona_contacto_id: number | null;
  direccion_fiscal: string | null;
  direccion_envio: string | null;
  direccion_ejecucion: string | null;
  codigo_cliente: string | null;
  contacto_id: number | null;
  is_active: boolean;
  tema?: string | null;
  fecha_servicio?: Date | string | null;
  contacto_email?: string | null;
  contacto_telefono?: string | null;
}

export type PaperSize = "letter" | "half-letter-custom";

export interface CertificateRequest {
  participant: CertificateParticipant;
  certificateData: CertificateGeneration;
  templateImage: string;
  sealImage?: string;
  controlNumbers?: ControlNumbers;
  isPreview?: boolean;
  certificateId?: number | string; // Actual certificate database ID or UUID for QR code generation
  singlePage?: boolean; // Whether to generate single-page certificate
  paperSize?: PaperSize; // Preference for paper size
  skipQR?: boolean; // Option to skip QR code generation/rendering
  preloadedAssets?: {
    facilitator?: Facilitador;
    facilitatorSignature?: string;
    shaSignature?: string;
  };
}

export interface ControlNumbers {
  nro_libro: number;
  nro_hoja: number;
  nro_linea: number;
  nro_control: number;
}

export interface CertificateGeneration {
  id?: string;
  osi_id: string;
  osi_data?: CertificateOSI;
  certificate_title: string;
  certificate_subtitle?: string;
  carnet_title?: string; // Optional custom title for carnet (defaults to certificate_title if empty)
  carnet_subtitle?: string; // Optional custom subtitle for carnet (defaults to certificate_subtitle if empty)
  passing_grade?: number; // Minimum score to pass (default 14, editable)
  course_topic_id: string;
  course_topic_data?: CourseTopic;
  course_template_id?: string; // Course content template ID from plantillas_cursos
  course_content?: string; // Prepopulated course content from OSI or template
  participants: CertificateParticipant[];
  location: string;
  date: string;
  created_at?: string;
  horas_estimadas?: number;
  facilitator_id?: string; // ID of selected facilitator (includes signature)
  facilitator_data?: Facilitador; // Full facilitator data
  sha_signature_id?: string; // ID of SHA representative signature (separate from facilitator)
  sha_signature_data?: Signature; // Full SHA signature data
  fecha_vencimiento?: string; // Certificate expiration date
  id_estado?: number; // Venezuelan state ID for certificate record
  id_plantilla_certificado?: number; // Certificate template ID
  id_plantilla_carnet?: number; // Carne template ID
  plantilla_certificado_archivo?: string; // Certificate template file name for generation
  generate_documents?: boolean; // Whether to generate additional documents
  include_previous_participants?: boolean; // Whether to include historical participants in additional documents
  skip_carnets?: boolean; // Skip carnet emission for this batch even if the course emits carnets
  paperSize?: PaperSize; // Preferred paper size for printing
  manual_mode?: boolean; // Whether using manual OSI input mode
  manual_osi_data?: ManualOSIInput; // Manual OSI input data when in manual mode
  is_custom?: boolean; // Whether this is a custom-generated certificate (affects seal, SHA label, duration prefix)
  id_sede?: number | null; // Sede ID for certificate record (from OSI or manual selection)
  uso_verificacion_facilitador?: boolean; // Whether the facilitador used the verification tool in their portal (DB column: uso_portal_facilitador)
}

export interface CertificateParticipant {
  id?: string;
  name: string;
  idType?: string; // V- for Venezuelan ID, E- for foreign ID
  idNumber: string;
  company?: string;
  score?: number;
  score_pre?: number | null;
  score_post?: number | null;
  score_teorica?: number | null;
  score_practica?: number | null;
  score_promedio?: number | null;
  tipo_evaluacion?: "standard" | "pre_post" | "teoria_practica";
  position?: string;
  email?: string;
  phone?: string;
  nationality?: "venezolano" | "extranjero";
  seniatVerification?: ParticipantVerificationResult;
  dbId?: number;
  dbOriginalName?: string;
  dbOriginalIdNumber?: string;
}

export interface Signature {
  id: number;
  nombre: string;
  tipo: string;
  url_imagen?: string; // Legacy field, kept for backward compatibility
  imagen_base64?: string; // New field for base64 storage
  fecha_creacion: string;
  fecha_actualizacion: string;
  is_active: boolean;
  es_representante_sha?: boolean;
}

export enum SignatureType {
  FACILITADOR = "facilitador",
  REPRESENTANTE_SHA = "representante_sha",
}

export interface Facilitador {
  id: number;
  fuente: string | null;
  fecha_ingreso: string | null;
  nombre_apellido: string;
  cedula: string | null;
  rif: string | null;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
  nivel_tecnico: string | null;
  formacion_docente_certificada: boolean | null;
  alcance: string | null;
  notas_observaciones: string | null;
  id_estado_base: number | null;
  id_ciudad_base: number | null;
  id_estado_geografico: number | null;
  id_estatus: number | null;
  temas_cursos: string[];
  niveles_habilidad?: Record<string, string> | null;
  ficha_tecnica: string | null;
  calificacion: number | null;
  url_curriculum: string | null;
  firma_id: number | null;
  fecha_creacion: string | null;
  fecha_actualizacion: string | null;
  is_active: boolean;
  tiene_curriculum: boolean | null;
  tiene_certificaciones: boolean | null;
  tiene_foto_perfil: boolean | null;
  // Ficha Técnica de Facilitador
  formacion_academica?: string | null;
  experiencia_laboral?: string | null;
  competencias_habilidades?: string | null;
  titulo_profesional?: string | null;
  foto_perfil_url?: string | null;
  // Banking information
  banco?: string;
  nro_cuenta?: string;
  tipo_cuenta?: string;
  telefono_pago_movil?: string;
  cedula_titular?: string;
  firmas?: {
    id: number;
    nombre: string;
    url_imagen?: string; // Legacy field, kept for backward compatibility
    imagen_base64?: string; // New field for base64 storage
    tipo: string;
    is_active: boolean;
  } | null;
}

/**
 * One row in a facilitador's course-teaching history (one entry per OSI they
 * were ever assigned to OR were named on a processed requisición for).
 * Sourced from a union of `facilitador_osi_assignments` (operational) and
 * `requisiciones` with `estatus_admin = 'procesada'` (payment record), joined
 * to `v_osi_formato_completo`. The `source` discriminator indicates which
 * source(s) referenced the OSI so the UI can badge requisición-only rows.
 */
export interface FacilitadorHistoryEntry {
  osi_id: number;
  nro_osi: string | null;
  servicio: string | null;
  nombre_empresa: string | null;
  fecha_inicio_real: string | null;
  // `v_osi_formato_completo` exposes these as arrays (or null); kept loose to
  // degrade gracefully if the view shape ever changes.
  sesiones_ejecucion: unknown;
  sesiones_programadas: unknown;
  // Null when the OSI was found only via a processed requisición (no
  // assignment row exists for this facilitador).
  assignment_active: boolean | null;
  assigned_at: string | null;
  // "asignada" = only in facilitador_osi_assignments,
  // "requisicion" = only in processed requisiciones,
  // "ambas" = in both sources.
  source: "asignada" | "requisicion" | "ambas";
}

// Keep the old interface for backward compatibility
export interface Facilitator {
  id: string;
  name: string;
  id_number: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  course_topics: string[]; // Array of course topics they can teach
  technical_knowledge: string; // Text area for technical knowledge
  resume_url?: string; // URL to uploaded resume file
  rating?: number; // Rating for future implementation
  signature_id?: string; // Link to signature if available
  created_at: string;
  updated_at: string;
}

export interface CertificateFormProps {
  certificateData: CertificateGeneration;
  selectedOSI: CertificateOSI | null;
  selectedCourseTopic: CourseTopic | null;
  courseTopics: CourseTopic[];
  initialSignatures?: any[];
  isGenerating?: boolean;
  isEditMode?: boolean;
  generationProgress?: {
    currentPhase: string;
    percentage: number;
    currentCertificate: number;
    totalCertificates: number;
  };
  onDataChange: (
    field: keyof CertificateGeneration,
    value: CertificateGeneration[keyof CertificateGeneration],
  ) => void;
  onParticipantsChange: (participants: CertificateParticipant[]) => void;
  onGenerate: () => void;
  onPreview?: () => Promise<boolean>;
  cities?: City[];
  onSaveDraft?: () => void;
  canSaveDraft?: boolean;
  justSavedDraft?: boolean;
  isRestoringDraftRef?: React.MutableRefObject<boolean>;
}

export interface LocationSearchProps {
  value: string;
  onChange: (value: string) => void;
  highlight?: boolean;
  cities?: City[];
}

export interface PlantillaCertificado {
  id: number;
  nombre: string;
  archivo: string;
  url_imagen?: string;
  created_at: string;
  updated_at?: string;
  is_active: boolean;
}

export interface PlantillaCarnet {
  id: number;
  nombre: string;
  archivo: string;
  url_imagen?: string;
  tipo?: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ParticipantsSectionProps {
  participants: CertificateParticipant[];
  onChange: (participants: CertificateParticipant[]) => void;
  passing_grade?: number;
  isEditMode?: boolean;
  osiId?: number;
  facilitadorId?: number;
}

// Capacitación module interfaces
export interface DashboardStats {
  cursosActivos: number;
  participantes: number;
  certificados: number;
  facilitadores: number;
  certificadosMes: number;
}

export interface CapacitacionClientProps {
  user: User;
  stats?: DashboardStats;
  isAdmin?: boolean;
}

export interface GestionCursosClientProps {
  user: User;
  empresas: Empresa[];
  cursos: Curso[] | undefined;
}

// UI component interfaces
export interface ErrorDialogProps {
  isOpen: boolean;
  title?: string;
  message: string;
  details?: string;
  onClose: () => void;
  variant?: "error" | "warning" | "info";
}

// Utility interfaces
export interface LoadingState {
  isLoading: boolean;
  message?: string;
}

// OSI Component interfaces
export interface OSIActionButtonsProps {
  isNew: boolean;
  isEditing: boolean;
  isLoading: boolean;
  onSave: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export interface OSIFormProps {
  initialData?: OSI;
  isNew: boolean;
  isEditing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onDelete: () => void;
  empresas?: Empresa[];
  usuarios?: Usuario[];
  contactos?: Contacto[];
  servicios?: Servicio[];
  filteredEmpresas?: Empresa[];
  cursos?: Curso[];
  filteredCursos?: Curso[];
  empresaSearchTerm?: string;
  temaSearchTerm?: string;
  setEmpresaSearchTerm?: (term: string) => void;
  setTemaSearchTerm?: (term: string) => void;
  updateFormData?: (field: string, value: unknown) => void;
}

// Common OSI component props
export interface ServiceDetailsProps {
  formData: Record<string, unknown>;
  isEditing: boolean;
  isNew: boolean;
  updateFormData: (field: string, value: unknown) => void;
}

export interface ExecutionDatesProps {
  formData: Record<string, unknown>;
  isEditing: boolean;
  isNew: boolean;
  updateFormData: (field: string, value: unknown) => void;
}

export interface CostCalculationProps {
  formData: Record<string, unknown>;
  isEditing: boolean;
  isNew: boolean;
  updateFormData: (field: string, value: unknown) => void;
}

export interface AdditionalInfoProps {
  formData: Record<string, unknown>;
  isEditing: boolean;
  isNew: boolean;
  updateFormData: (field: string, value: unknown) => void;
}

export interface OSIEmptyStateProps {
  hasFilters: boolean;
  onClearFilters: () => void;
  onCreateNew: () => void;
}

export interface OSIHeaderProps {
  isNew: boolean;
  isEditing: boolean;
  isLoading: boolean;
  osiNumber: string;
  onSave: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

// Dashboard component interfaces
export interface Department {
  id: string;
  nombre: string;
  color?: string;
}

export interface SidebarProps {
  departamentos: Department[];
}

export interface DashboardClientProps {
  user: User;
}

export interface User {
  user_metadata?: {
    name?: string;
  };
  email?: string;
}

export interface StatCard {
  title: string;
  value: string;
  change: number;
  icon: React.ReactNode;
  color: string;
}

export interface ActivityItem {
  id: string;
  type: string;
  description: string;
  time: string;
  user: string;
}

// Certificate Generation Interfaces
export interface CertificateData {
  recipientName: string;
  courseName: string;
  completionDate: string;
  instructorName: string;
  certificateId: string;
}

// Simplified OSI type for certificate generation (sourced from v_osi_formato_completo)
export interface CertificateOSI {
  id: string;
  nro_osi: string;
  tipo_servicio: string;
  nro_presupuesto?: number | null;
  ejecutivo_negocios?: string | null; // Full name from view (ejecutivo.nombre_apellido)
  cliente_nombre_empresa: string;
  id_curso: number | null; // Not in ECC chain; populated via name match fallback
  id_servicio?: number | null; // catalogo_servicios.id from the view
  fecha_servicio?: string;
  empresa_id: number;
  direccion_fiscal?: string;
  direccion_envio?: string;
  direccion_ejecucion?: string;
  nro_sesiones?: number | null;
  fecha_ejecucion1?: string;
  fecha_ejecucion2?: string;
  fecha_emision?: string;
  nro_horas?: number | null;
  id_estado?: number | null;
  id_ciudad?: number | null;
  id_sede?: number | null; // Sede ID from empresa_sedes (via v_osi_formato_completo.id_sede)
  sede?: string | null; // Sede name from v_osi_formato_completo.sede
  id_facilitador?: number | null; // Facilitator ID for certificate generation
  detalle_capacitacion?: string;
  detalle_sesion?: string;
  codigo_cliente?: number | null;
  is_active: boolean;
  curso_nombre?: string; // Mapped from v_osi_formato_completo.servicio (catalogo_servicios.nombre)
  tema?: string | null;
  has_certificates?: boolean;
  original_empresa_id?: number | null;
  original_cliente_nombre_empresa?: string | null;
  is_company_override?: boolean;
}

// Manual OSI input type for certificate generation without database OSI record
export interface ManualOSIInput {
  osi_number?: string; // Manual OSI number (no validation)
  company_id?: string; // Selected from empresas dropdown (string because Empresa.id is string)
  company_name?: string; // Manual company name input
  city_id?: number; // Selected from cat_ciudades dropdown (used for document generation)
  sede_id?: number; // Selected from empresa_sedes dropdown (optional, for portal filtering)
  sede_nombre?: string; // Sede name for display/snapshot
}

export interface CertificateTemplateProps {
  data: CertificateData;
  svgBackgroundPath?: string;
}

// UI Component Interfaces
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "default"
    | "outline"
    | "secondary"
    | "destructive"
    | "ghost"
    | "link";
  size?: "default" | "sm" | "lg" | "icon";
  children: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
}

// Capacitación Component Interfaces
export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}

export interface CreateCourseButtonProps {
  onClick: () => void;
  className?: string;
}

export interface EmpresaSearchProps {
  empresas: Empresa[];
  value: string;
  onChange: (empresaId: string, empresaData: Empresa) => void;
  placeholder?: string;
  disabled?: boolean;
}

export interface CourseActionsProps {
  curso: Curso;
  onEdit: (curso: Curso) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onToggleMostrar?: (id: string, mostrar: boolean) => void;
}


export interface OSISearchProps {
  osis: CertificateOSI[];
  selectedOSI: CertificateOSI | null;
  onSelect: (osi: CertificateOSI | null) => void;
  allCourses?: CourseTopic[];
  disabled?: boolean;
  companies?: Empresa[];
  onCompanyChange?: (companyId: number | null, companyName: string) => void;
}

export interface CourseTopicSearchProps {
  courseTopics: CourseTopic[];
  selectedCourseTopic: CourseTopic | null;
  onSelect: (courseTopic: CourseTopic) => void;
  isAutoPopulated?: boolean;
}

// Participant interfaces
export interface ParticipanteCertificado {
  id: number;
  nombre: string;
  cedula: string;
  nacionalidad: "venezolano" | "extranjero";
}

export interface ParticipantFormData {
  nombre: string;
  cedula: string;
  nacionalidad: "venezolano" | "extranjero";
}

export interface ParticipantsClientProps {
  user: User;
}

// Reportes interfaces
export interface ReportesClientProps {
  user: User;
  states: State[];
  courses?: CourseTopic[];
}

export interface FacilitadorStateStatsProps {
  selectedState: string;
  selectedCourse?: string;
}

export interface FacilitadorHoursStatsProps {
  selectedState: string;
  selectedCourse?: string;
}

export interface CourseStatsProps {
  selectedState?: string;
  selectedCourse?: string;
}

export interface CourseStat {
  id: string;
  nombre: string;
  totalHours: number;
  totalCertificates: number;
  facilitadores: CourseFacilitator[];
  isActive: boolean;
}

export interface CourseFacilitator {
  id: number;
  nombre_apellido: string;
  totalHours: number;
  totalCertificates: number;
  estado_nombre: string;
  is_active: boolean;
  certificates: CertificateInfo[];
}

export interface StateStat {
  id: number;
  nombre_estado: string;
  count: number;
}

export interface FacilitadorReport {
  id: number;
  nombre_apellido: string;
  cedula: string | null;
  email: string | null;
  telefono: string | null;
  is_active: boolean;
  id_estado_geografico: number | null;
  estado_geografico_nombre: string;
}

export interface CertificateInfo {
  nro_osi: number;
  course_name: string;
  hours: number;
}

export interface FacilitadorHoursStat {
  facilitatorId: number;
  nombre_apellido: string;
  is_active: boolean;
  estado_nombre: string;
  estatus_nombre: string;
  totalHours: number;
  totalCertificates: number;
  osiHours: number;
  totalCombinedHours: number;
  certificates: CertificateInfo[];
}

// Performance Optimization Interfaces
export interface OptimizedDataProviderProps {
  children: (props: {
    osis: OSI[];
    filteredOsis: OSI[];
    totalCount: number;
    loading: boolean;
    searchTerm: string;
    selectedMonth: string;
    selectedStatus: string;
    selectedLocation: string;
    recentFilter: string;
    currentPage: number;
    itemsPerPage: number;
    setSearchTerm: (value: string) => void;
    setSelectedMonth: (value: string) => void;
    setSelectedStatus: (value: string) => void;
    setSelectedLocation: (value: string) => void;
    setRecentFilter: (value: string) => void;
    setCurrentPage: (value: number) => void;
    setItemsPerPage: (value: number) => void;
    clearAllFilters: () => void;
    hasActiveFilters: boolean;
    monthOptions: { value: string; label: string }[];
  }) => React.ReactNode;
}

export interface OptimizedOSITableProps {
  osis: OSI[];
  onOSIClick: (osi: OSI) => void;
  getStatusColor: (status: string) => string;
}

export interface LazyImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  fallback?: string;
  threshold?: number;
  rootMargin?: string;
}

export interface VirtualizedListProps<T> {
  items: T[];
  itemHeight: number;
  containerHeight: number;
  renderItem: (item: T, index: number) => React.ReactNode;
  overscan?: number;
  className?: string;
}

export interface DebouncedInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  delay?: number;
  className?: string;
  type?: string;
}

// OSI Management Types
export interface OSIFilters {
  monthIssued?: string;
  companyName?: string;
  nroOsi?: string;
  search?: string;
  tipoServicio?: string;
  servicio?: string;
  status?: string;
  stepKey?: string;
  dateServiceFrom?: string;
  dateServiceTo?: string;
  dateIssuedFrom?: string;
  dateIssuedTo?: string;
  numParticipantsMin?: number;
  numParticipantsMax?: number;
  numSesionesMin?: number;
  numSesionesMax?: number;
  numHoursMin?: number;
  numHoursMax?: number;
  location?: string;
  ciudad?: string;
  ejecutivo?: string;
  includeOsiIds?: number[];
  excludeOsiIds?: number[];
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export type SurveyMode = "unique" | "per_session";

export interface OSIManagement {
  id_osi: number;
  nro_osi: string;
  nombre_empresa: string;
  id_empresa: number;
  id_servicio: number;
  servicio: string;
  tipo_servicio: string;
  ejecutivo_negocios: string;
  fecha_inicio_real: string;
  fecha_fin_real: string;
  fecha_emision: string;
  horas_academicas_ejecucion: number;
  sesiones_ejecucion: number;
  direccion_ejecucion: string;
  sede?: string | null;
  id_ciudad_direccion_ejecucion_efectiva?: number | null;
  ciudad_ejecucion?: string | null;
  contenido_servicio: string;
  codigo_cliente: number;
  nro_presupuesto: number;
  id_estatus: number;
  observaciones_totales?: string | null;
  // Cost fields (capacitacion department only)
  costo_honorarios_instructor?: number | null;
  costo_traslado?: number | null;
  costo_impresion_material?: number | null;
  costo_logistica_comida?: number | null;
  costo_otros?: number | null;
  // Missing fields for complete format
  cliente_rif?: string | null;
  direccion_fiscal?: string | null;
  direccion_envio?: string | null;
  persona_contacto?: string | null;
  contacto_telefono?: string | null;
  contacto_email?: string | null;
  participantes_ejecucion?: number | null;
  horas_honorarios_instructor?: number | null;
  tarifa_hora_honorarios?: number | null;
  costo_hospedaje?: number | null;
  dias_hospedaje_facilitador?: number | null;
  dias_logistica_facilitador?: number | null;
  pretensiones_totales?: string | null;
  certificado_impreso?: boolean | null;
  carnet_impreso?: boolean | null;
  pop_incluido?: boolean | null;
  traslado_externo?: number | null;
  sesiones_programadas?: unknown[] | null;
  sesiones_solped?: number | null;
  desglose_recursos_sesiones?: OSISesion[] | null;
  // Computed fields
  status_name?: string;
  status_color?: string;
  status_order?: number;
  num_participants?: number;
  is_manual_batch?: boolean;
  has_acknowledgment?: boolean;
  is_rescheduled?: boolean;
  fecha_planificada_original?: string | null;
}

// Per-session data from v_osi_formato_completo.desglose_recursos_sesiones
export interface OSISesion {
  id: number;
  id_sesion: number;
  nro_sesion: number | null;
  fecha: string | null;
  fecha_planificada?: string | null;
  fecha_reagendada?: string | null;
  is_rescheduled?: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
  costo_traslado: number | null;
  costo_impresion_material: number | null;
  horas_honorarios_instructor: number | null;
  tarifa_hora_honorarios: number | null;
  costo_honorarios_instructor: number | null;
}

/**
 * Raw rows fetched alongside the OSI list page so the seguimiento pipeline
 * (autoAdvanceEjecucionSteps) can skip its own sequential re-fetch.
 * All rows are scoped to the page's OSI ids and fetched with the admin client.
 */
export interface SeguimientoPrefetchRows {
  sesionRows: Array<Record<string, unknown>>;
  stepRows: Array<Record<string, unknown>>;
  assignmentRows: Array<Record<string, unknown>>;
  ejecRows: Array<{ id: number; nro_osi_secuencial: string | number | null }>;
  /** Certificates matched by the numeric part of each page OSI's nro_osi. */
  certRows: Array<{ nro_osi: number; created_at: string; fecha_emision: string | null }>;
  /** Numeric nro_osi values already covered by certRows. */
  certNros: number[];
}

export interface OSISearchResult {
  osis: OSIManagement[];
  totalCount: number;
  seguimientoPrefetch?: SeguimientoPrefetchRows;
  metrics?: {
    total_hours: number;
    total_sesiones: number;
    unique_companies: number;
  };
}

export interface OSIMetrics {
  total_osis: number;
  by_status: { status: string; count: number }[];
  by_company: { company: string; count: number }[];
  by_month: { month: string; count: number }[];
}

export interface OSIStatus {
  id: number;
  nombre_estado: string;
  color_hex: string;
  orden: number;
  es_estado_final: boolean;
}

export interface OSIAttachment {
  id: string;
  osi_id: number;
  facilitador_id: number | null;
  storage_path: string;
  file_name: string;
  file_type: string;
  file_size: number;
  category?: string | null;
  nro_sesion?: number | null;
  created_at: string;
  updated_at: string;
  publicUrl?: string;
}

export interface OSILifecycleProps {
  currentStatusId: number;
  statuses: OSIStatus[];
  compact?: boolean;
}

export interface UseOptimizedFetchOptions<T> {
  initialData?: T;
  cacheTime?: number;
  retryCount?: number;
  retryDelay?: number;
}

export interface UseOptimizedFetchReturn<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

// Loading Spinner Component Interface
export interface LoadingSpinnerProps {
  message?: string;
  color?: "blue" | "purple" | "indigo" | "green" | "red";
  size?: "sm" | "md" | "lg";
  className?: string;
}

// Participant Lookup Interfaces
export interface ParticipantLookup {
  id: number;
  nombre: string;
  cedula: string;
  nacionalidad: string;
  total_records?: number; // Number of participant records with same ID
}

export interface ParticipantCertificate {
  id: number;
  fecha_emision: string;
  fecha_vencimiento?: string;
  calificacion?: number;
  qr_code?: string;
  nro_libro: number;
  nro_hoja: number;
  nro_linea: number;
  nro_control: number;
  cursos?: {
    id: number;
    nombre: string;
    horas_estimadas?: number;
  };
  empresas?: {
    id: number;
    razon_social: string;
    rif: string;
  };
  facilitadores?: {
    id: number;
    nombre_apellido: string;
  };
  parsed_snapshot?: Record<string, unknown>;
}

export interface ParticipantStatistics {
  totalCertificates: number;
  totalHours: number;
  averageScore: number;
  uniqueCompaniesCount: number;
  uniqueCoursesCount: number;
  uniqueCompanies: string[];
  uniqueCourses: string[];
}

export interface ParticipantLookupResponse {
  participant: ParticipantLookup;
  certificates: ParticipantCertificate[];
  statistics: ParticipantStatistics;
}

export interface BatchMissingCarnetParticipant {
  certificate_id: number;
  nombre: string;
  cedula: string;
  calificacion: number;
  nota_aprobatoria: number;
  approved: boolean;
}

export interface BatchUpdateData {
  certificate_title?: string;
  certificate_subtitle?: string;
  carnet_title?: string; // Optional separate title for carnets (e.g. with hours)
  carnet_subtitle?: string; // Optional separate subtitle for carnets (e.g. (40 hrs))
  date?: string;
  fecha_vencimiento?: string;
  location?: string;
  horas_estimadas?: string;
  id_facilitador?: string;
  course_content?: string;
  generate_missing_carnets?: boolean;
  carnet_certificate_ids?: number[];
  new_nro_osi?: string;
  id_curso?: number;
}

export interface BatchUpdateResult {
  success: boolean;
  message: string;
  updatedCount: number;
  generatedCarnetsCount?: number;
}

// Certificate Management Interfaces
export interface CertificateManagement {
  id: number;
  uuid?: string | null;
  anulado_por: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
  created_by_name?: string | null;
  updated_by_name?: string | null;
  anulado_por_name?: string | null;
  calificacion: number;
  created_at: string | null;
  fecha_anulacion: string | null;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  id_curso: number | null;
  id_empresa: number | null;
  id_estado: number | null;
  id_facilitador: number | null;
  id_participante: number | null;
  id_plantilla_certificado: number | null;
  id_plantilla_carnet: number | null;
  is_active: boolean;
  motivo_anulacion: string | null;
  nro_control: number;
  nro_hoja: number | null;
  nro_libro: number | null;
  nro_linea: number | null;
  nro_osi: number | null;
  qr_code: string | null;
  snapshot_contenido: string | null;
  has_active_carnet?: boolean;
  // Joined fields
  participantes_certificados?: {
    id: number;
    nombre: string;
    cedula: string;
    nacionalidad: string;
  };
  catalogo_servicios?: {
    id: number;
    nombre: string;
    contenido: string | null;
    horas_estimadas: number | null;
    nota_aprobatoria: number | null;
    emite_carnet: boolean | null;
  };
  empresas?: {
    id: number;
    razon_social: string;
    rif: string;
  };
  facilitadores?: {
    id: number;
    nombre_apellido: string;
  };
  cat_estados_venezuela?: {
    id: number;
    nombre_estado: string;
  };
}

export interface CertificateMetrics {
  totalCertificates: number;
  activeCertificates: number;
  expiredCertificates: number;
  certificatesThisMonth: number;
  certificatesThisYear: number;
  totalCompanies: number;
  totalCourses: number;
  totalParticipants: number;
  averageScore: number;
  certificatesByCompany: Array<{
    companyId: number;
    companyName: string;
    count: number;
  }>;
  certificatesByCourse: Array<{
    courseId: number;
    courseName: string;
    count: number;
  }>;
  certificatesByMonth: Array<{
    month: string;
    count: number;
  }>;
}

export interface CertificateFilters {
  searchTerm?: string;
  companyId?: number;
  companyName?: string;
  courseId?: number;
  facilitatorId?: number;
  stateId?: number;
  dateFrom?: string;
  dateTo?: string;
  isActive?: boolean;
  hasExpirationDate?: boolean;
  participantId?: number;
  participantCi?: string;
}

export interface CertificateSearchResult {
  certificates: CertificateManagement[];
  totalCount: number;
  metrics?: CertificateMetrics;
}

export type CertificateAuditAction =
  | "created"
  | "updated"
  | "annulled"
  | "reactivated"
  | "deleted";

export interface CertificateAuditLogEntry {
  id: number;
  certificate_id: number | null;
  nro_osi: number | null;
  nro_control: number | null;
  action: CertificateAuditAction;
  actor_id: string | null;
  actor_name: string | null;
  created_at: string;
  details: Record<string, unknown> | null;
  participant_name?: string | null;
  course_name?: string | null;
}

// Carnet System Types
export interface Carnet {
  id: number;
  id_certificado: number | null;
  id_participante: number | null; // Back to number since we use proper sequential IDs
  id_empresa: number | null;
  id_curso: number | null;
  id_osi: number | null;
  titulo_curso: string;
  subtitulo_curso?: string | null;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  nombre_participante: string;
  cedula_participante: string;
  empresa_participante: string | null;
  qr_code: string | null;
  snapshot_contenido: string | null;
  has_active_carnet?: boolean;
  created_at: string;
  is_active: boolean;

  // Relationship data for comprehensive tracking
  certificado?: CertificateManagement;
  participante?: CertificateParticipant;
  empresa?: Empresa;
  curso?: Curso;
  osi?: CertificateOSI;
}

// Control Sequence Configuration Types
export interface ControlSequenceConfig {
  id: string;
  nro_libro: number;
  nro_hoja: number;
  nro_linea: number;
  nro_control: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  created_by?: string;
  notes?: string;
}

export interface ControlSequenceFormData {
  nro_libro: number;
  nro_hoja: number;
  nro_linea: number;
  nro_control: number;
  notes?: string;
}

export interface CarnetRequest {
  participant: CertificateParticipant;
  carnetData: CarnetGeneration;
  templateImage: string;
  isPreview?: boolean;
  carnetId?: number;
  qrDataURL?: string; // QR code data URL from certificate
}

export interface CarnetGeneration {
  id_certificado: number;
  id_participante: number; // Back to number since we use proper sequential IDs
  id_empresa: number | null;
  id_curso: number | null;
  id_osi: number | null;
  titulo_curso: string;
  subtitulo_curso?: string | null;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  nombre_participante: string;
  cedula_participante: string;
  empresa_participante: string | null;
  nro_control: number;
  qr_code?: string;
  snapshot_contenido?: string;
  id_plantilla_carnet?: number; // Carne template ID used
  uuid?: string;
}

export interface CarnetRelationships {
  certificates: CertificateManagement[];
  carnets: Carnet[];
  osi: CertificateOSI;
  participants: CertificateParticipant[];
  companies: Empresa[];
  courses: Curso[];
}

export interface CarnetFilters {
  searchTerm?: string;
  companyId?: number;
  courseId?: number;
  osiId?: number;
  participantId?: number;
  dateFrom?: string;
  dateTo?: string;
  isActive?: boolean;
  hasExpirationDate?: boolean;
}

export interface CarnetSearchResult {
  carnets: Carnet[];
  totalCount: number;
  relationships?: CarnetRelationships;
}

// OCR Types for Participant Scanning
export interface ExtractedParticipant {
  name: string;
  idNumber: string;
  nationality?: "venezolano" | "extranjero";
  score?: number;
  confidence?: number;
}

// ─── Comprehensive Reportes Module Types ───────────────────────────────────

export interface MonthlyTrendPoint {
  key: string;
  label: string;
  count: number;
  courseCount: number;
}

export interface OverviewMetrics {
  totalCertificates: number;
  activeCertificates: number;
  certificatesThisMonth: number;
  certificatesThisYear: number;
  averageScore: number;
  totalHoursDelivered: number;
  uniqueParticipants: number;
  uniqueFacilitators: number;
  uniqueCourses: number;
  uniqueCompanies: number;
  totalCoursesTaught: number;
  topCourses: Array<{ name: string; count: number; avgScore: number; courseCount: number }>;
  topCompanies: Array<{ name: string; count: number; courseCount: number }>;
  monthlyTrend: MonthlyTrendPoint[];
  // Carnets metrics
  totalCarnets: number;
  activeCarnets: number;
  expiringSoonCarnets: number;
  expiredCarnets: number;
  carnetsThisMonth: number;
}

export interface CursoReportItem {
  id: number;
  nombre: string;
  totalCertificates: number;
  avgScore: number;
  totalHours: number;
  facilitadoresCount: number;
  facilitadores: Array<{ id: number; nombre: string; certs: number; courseCount: number }>;
  lastActivity: string | null;
  courseCount: number;
}

export interface FacilitadorReportItem {
  id: number;
  nombre_apellido: string;
  is_active: boolean;
  estado_nombre: string;
  cedula: string | null;
  email: string | null;
  totalCerts: number;
  totalHours: number;
  totalOsis: number;
  uniqueCourses: number;
  courseNames: string[];
  avgRating: number;
  surveyCount: number;
  lastActivity: string | null;
  /** True when the facilitador has certificates but no processed requisición. */
  sinRequisicion: boolean;
}

export interface FacilitadoresReportData {
  facilitadores: FacilitadorReportItem[];
  stateStats: Array<{ nombre: string; count: number }>;
  warning?: string | null;
}

export interface EmpresaReportItem {
  id: number;
  razon_social: string;
  rif: string;
  totalCerts: number;
  uniqueParticipants: number;
  uniqueCourses: number;
  lastActivity: string | null;
  firstActivity: string | null;
}

export interface TendenciasData {
  monthlyData: Array<{
    key: string;
    label: string;
    year: number;
    month: number;
    count: number;
  }>;
  yearlyTotals: Array<{ year: number; count: number }>;
  stateDistribution: Array<{ nombre: string; count: number }>;
}

// Survey Types
export interface CourseSatisfactionSurvey {
  id?: string;
  id_osi: number;
  nro_sesion?: number;
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  q5: number;
  q6: number;
  q7: number;
  q8: number;
  q9: number;
  q10: number;
  attendance_reasons: string[];
  created_at?: string;
}

export interface SurveyFormData {
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  q5: number;
  q6: number;
  q7: number;
  q8: number;
  q9: number;
  q10: number;
  attendance_reasons: {
    company_requirement: boolean;
    job_growth: boolean;
    personal_development: boolean;
  };
}

export interface SurveyOSIData {
  id_osi: number;
  nro_osi: string;
  nombre_empresa: string;
  servicio: string;
  fecha_inicio_real: string;
  facilitador_nombre?: string;
  nro_sesion?: number;
}

// Survey Tabulation Report ("Resultado de la Actividad") data structure.
// Aggregates all course_satisfaction_surveys for an OSI into the weighted
// section breakdown used by the printable PDF report.
export interface SurveyTabulacionSection {
  label: string;
  weight: number; // e.g. 0.60, 0.40, 0.05
  question_ids: number[]; // q numbers that belong to this section
  distributions: { [level: number]: number }; // {5: 68, 4: 2, 3: 0, 2: 0, 1: 0}
  total: number; // total responses counted in this section
}

export interface SurveyTabulacionData {
  id_osi: number;
  nro_osi: string;
  nombre_empresa: string;
  servicio: string;
  facilitador_nombre: string;
  ejecutivo_negocios: string;
  fecha_inicio_real: string;
  total_participantes: number; // from v_osi_lista.participantes_ejecucion
  total_encuestas: number; // number of survey responses received
  sections: {
    facilitador: SurveyTabulacionSection;
    capacitacion: SurveyTabulacionSection;
    entorno: SurveyTabulacionSection;
  };
  resultados_servicio: { [level: number]: number }; // weighted % per level (sections 1+2)
  attendance_reasons: { [reason: string]: number };
}

// Carnets Metrics Types
export interface CarnetsMetrics {
  totalCarnets: number;
  activeCarnets: number;
  inactiveCarnets: number;
  expiringSoon: number;
  expired: number;
  averageCarnetsPerCertificate: number;
  templateUsage: TemplateUsageStats[];
  monthlyGeneration: MonthlyCarnetData[];
}

export interface TemplateUsageStats {
  templateId: number;
  templateName: string;
  count: number;
  percentage: number;
  lastUsed: string | null;
}

export interface MonthlyCarnetData {
  month: string;
  year: number;
  count: number;
  activeCount: number;
}

export interface CarnetReportItem {
  id: number;
  templateName: string;
  totalGenerated: number;
  activeCount: number;
  averageExpiryDays: number;
  lastGenerated: string;
  expiringSoonCount: number;
  expiredCount: number;
}

// Planificación de Servicios Types
export interface ControlServiciosEjecutados {
  id?: number;
  id_osi?: number | null;

  // Requisition specific fields
  corresponde_a?: string | null;
  fecha_solicitud?: string | null;
  tipo_solicitud?: "Interno" | "Externo" | null;
  nro_correlativo?: string | null;
  tipo_servicio?: "Servicio Técnico" | "Capacitación" | null;
  gerencia_solicitante?: string | null;
  solicitante?: string | null;
  prioridad?: "Alta" | "Media" | "Baja" | null;

  // Auto-populated from OSI
  numero_osi?: string | null;
  nombre_curso?: string | null;
  fecha_osi?: string | null;
  monto_x_traslado_mt?: number | null;
  horas_honorarios_h?: number | null;
  costo_por_hora?: number | null;
  gasto_impresion_i?: number | null;

  // Details Table Data
  dias_traslado?: number | null;
  impresion_total?: number | null;
  honorarios_total?: number | null;
  informe_final_total?: number | null;

  // Facilitator details
  cod_facilitador?: number | null;
  facilitador?: string | null;
  cedula_facilitador?: string | null;
  rif_facilitador?: string | null;
  banco_facilitador?: string | null;
  nro_cuenta_facilitador?: string | null;

  observaciones?: string | null;

  // Metadata
  created_at?: string;
  updated_at?: string;

  // Relationship data
  v_osi_formato_completo?: {
    nro_osi: string | null;
    nombre_empresa: string | null;
    servicio: string | null;
  };
  facilitadores?: {
    nombre_apellido: string;
    cedula: string | null;
    rif: string | null;
  };
}

export interface RequisicionItem {
  id: string;
  cant: number;
  unidad: string;
  descripcion: string;
  costo_unitario: number;
  total: number;
}

export interface ControlServiciosFormData {
  selectedOSI?: OSIFullData | null;
  corresponde_a: string;
  fecha_solicitud: string;
  tipo_solicitud: "Interno" | "Externo" | "";
  nro_correlativo: string;
  tipo_servicio: "Servicio Técnico" | "Capacitación" | "";
  gerencia_solicitante: string;
  solicitante: string;
  prioridad: "Alta" | "Media" | "Baja" | "";

  // Details - Fixed Items Quantities
  cant_traslado: number;
  cant_impresion: number;
  cant_honorarios: number;
  cant_informe_final: number;

  // Details - Values
  dias_traslado: number | null;
  costo_traslado: number | null;
  impresion_total: number | null;
  honorarios_horas: number | null;
  honorarios_costo_hora: number | null;
  honorarios_total: number | null;
  informe_final_total: number | null;

  // Additional dynamic items
  additional_items: RequisicionItem[];

  // Facilitator
  cod_facilitador: string;
  facilitador: string;
  cedula_facilitador: string;
  rif_facilitador: string;
  banco: string;
  nro_cuenta: string;

  observaciones: string;
}

// Full OSI data from v_osi_formato_completo view for control servicios
export interface OSIFullData {
  id_osi: number;
  nro_osi: string | null;
  fecha_emision?: string | null;
  fecha_inicio_real?: string | null;
  codigo_cliente?: number | null;
  participantes_ejecucion?: number | null;
  servicio: string | null;
  costo_traslado: number | null;
  horas_honorarios_instructor: number | null;
  tarifa_hora_honorarios: number | null;
  costo_impresion_material: number | null;
}

// ─── Client Portal Types ───

export interface ClienteCredential {
  id: number;
  empresa_id: number;
  username: string;
  display_name: string | null;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
  id_ciudad?: number | null;
  id_sede?: number[] | null;
  qr_token?: string | null;
  has_saved_password?: boolean;
}

export interface ClienteQrAccessContext {
  valid: boolean;
  username?: string;
  display_name?: string | null;
  empresa_nombre?: string;
  logo_url?: string | null;
}

export interface ClienteSession {
  id: number;
  empresa_id: number;
  empresa_nombre: string;
  username: string;
  display_name: string | null;
  id_ciudad?: number | null;
  id_sede?: number[] | null;
  logo_url?: string | null;
}

export interface EmpresaLogo {
  id: number;
  empresa_id: number;
  logo_url: string;
  storage_path: string;
  uploaded_at: string | null;
}

export interface ClienteCertificateFilters {
  searchTerm?: string;
  courseId?: number;
  stateId?: number;
  cityId?: number;
  sedeId?: number;
  dateFrom?: string;
  dateTo?: string;
  type: "all" | "certificates" | "carnets";
  nroOsi?: number;
}

export interface ClienteMetrics {
  totalCertificates: number;
  totalCarnets: number;
  totalParticipants: number;
  courseWithMostParticipants: {
    courseId: number;
    courseName: string;
    count: number;
  } | null;
  certificatesByCourse: {
    courseId: number;
    courseName: string;
    count: number;
  }[];
}

export interface ClienteBatchSummary {
  nro_osi: number;
  course_name: string;
  fecha_emision: string;
  participant_count: number;
  certificate_ids: number[];
  city_names: string[];
  sede_names: string[];
  carnet_count?: number;
  has_carnets?: boolean;
}

export type ExpirationBucket =
  | "expired_recent"
  | "urgent_30"
  | "soon_60"
  | "upcoming_90";

// Strictly anonymized renewal radar group — never contains participant PII,
// cédulas, certificate/carnet IDs, or nro_osi so clients contact SHA to renew.
export interface ClienteExpirationGroup {
  id: string;
  courseName: string;
  sedeName: string | null;
  monthKey: string;
  monthLabel: string;
  bucket: ExpirationBucket;
  certificadosCount: number;
  carnetsCount: number;
  earliestDaysRemaining: number;
}

export interface ClienteExpirationTimelinePoint {
  monthKey: string;
  monthLabel: string;
  certificados: number;
  carnets: number;
}

export interface ClienteExpirationSummary {
  expiredRecent: { certs: number; carnets: number };
  urgent30: { certs: number; carnets: number };
  soon60: { certs: number; carnets: number };
  upcoming90: { certs: number; carnets: number };
  totalAttentionCerts: number;
  totalAttentionCarnets: number;
  groups: ClienteExpirationGroup[];
  monthlyTimeline: ClienteExpirationTimelinePoint[];
}

export interface ClientePortalQueryResult {
  metrics: ClienteMetrics;
  batches: ClienteBatchSummary[];
  totalCount: number;
}

// Minimal subset of ClienteBatchSummary for OSIs hidden from the cliente portal
// ("Pendiente de pago" cards). Deliberately omits certificate_ids so no
// downloadable cert ids leak to the client.
export interface HiddenBatchSummary {
  nro_osi: number;
  course_name: string;
  fecha_emision: string;
  participant_count: number;
  city_names: string[];
  sede_names: string[];
}

// Orphan certificate batch: certificates with nro_osi values that don't
// correspond to any ejecucion_osi row. Used by the admin page to toggle
// client portal visibility and assign a sede for these batches.
export interface OrphanBatchSummary {
  nro_osi: number;
  course_name: string;
  current_course_id: number | null;
  fecha_emision: string;
  participant_count: number;
  company_name: string;
  id_empresa: number | null;
  current_sede_id: number | null;
  current_sede_name: string | null;
  /** Whether the batch's company has at least one active sede in `empresa_sedes`. */
  empresa_has_sedes?: boolean;
  visible: boolean;
  is_legacy: boolean;
}

export interface LegacyLinkedBatchSummary {
  nro_osi: number;
  course_name: string;
  current_course_id: number | null;
  fecha_emision: string;
  participant_count: number;
  carnet_count: number;
  company_name: string;
  id_empresa: number | null;
  current_sede_name: string | null;
}

export interface LegacyCertificatesOverview {
  linkedBatches: LegacyLinkedBatchSummary[];
  linkedCertsCount: number;
  linkedCarnetsCount: number;
  orphanCertsCount: number;
  orphanCarnetsCount: number;
  totalAllLegacyCerts: number;
  totalAllLegacyCarnets: number;
}

export interface EmpresaSedeOption {
  id: number;
  nombre_sede: string;
}

export interface CatalogoCourseOption {
  id: number;
  nombre: string;
}

export interface ClienteCertificateRow {
  id: number;
  uuid?: string;
  participant_nombre: string;
  participant_cedula: string;
  participant_nacionalidad: string;
  course_nombre: string;
  course_id: number;
  course_emite_carnet: boolean;
  fecha_emision: string;
  fecha_vencimiento: string;
  is_active: boolean;
  nro_osi: number;
  state_nombre_estado: string;
  state_id: number;
  city_nombre_ciudad?: string;
  company_razon_social: string;
  calificacion: number;
  total_count: number;
  carnet_id?: number | null;
}

export interface ClienteCarnetRow {
  id: number;
  nombre_participante: string;
  cedula_participante: string;
  titulo_curso: string;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  is_active: boolean;
  id_empresa: number | null;
  id_certificado: number | null;
  id_osi: number | null;
}

export interface ClienteFilterOptions {
  courses: { id: number; nombre: string }[];
  states: { id: number; nombre_estado: string }[];
  cities: { id: number; nombre_ciudad: string }[];
  sedes: { id: number; nombre_sede: string }[];
}

export type ServicioTecnicoModulo =
  | "iluminacion"
  | "ruido"
  | "monoxido"
  | "vibracion"
  | "ergonomia"
  | "otro";

export interface ClienteServicioTecnicoRow {
  id: string;
  modulo: ServicioTecnicoModulo;
  evaluacion_id: string | null;
  id_empresa: number;
  id_sede: number | null;
  id_ciudad: number | null;
  codigo_evaluacion: string;
  titulo: string;
  osi: string;
  sede_nombre: string;
  fecha_medicion: string | null;
  estado_evaluacion: string;
  is_legacy: boolean;
  pdf_updated_at: string;
}

export interface ClienteServiciosTecnicosFilters {
  searchTerm?: string;
  modulo?: ServicioTecnicoModulo;
  sedeId?: number;
  dateFrom?: string;
  dateTo?: string;
}

export interface StCarpetaRow {
  id: string;
  id_empresa: number;
  id_sede: number | null;
  id_ciudad: number | null;
  id_reporte: string | null;
  parent_id: string | null;
  nombre: string;
  modulo: string | null;
  osi: string | null;
  mes_servicio: string | null;
  visible_cliente: boolean;
  created_at: string;
  updated_at: string;
  sede_nombre?: string | null;
  available_sede_ids?: number[];
  file_count?: number;
  subfolder_count?: number;
  total_size_bytes?: number;
}

export interface StArchivoRow {
  id: string;
  carpeta_id: string;
  id_empresa: number;
  nombre: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  es_informe_principal: boolean;
  visible_cliente: boolean;
  created_at: string;
  updated_at: string;
}

export interface StShareLinkRow {
  id: string;
  token: string;
  carpeta_id: string | null;
  archivo_id: string | null;
  id_empresa: number;
  titulo: string | null;
  has_password: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  download_count: number;
  last_accessed_at: string | null;
  created_at: string;
  target_name?: string;
  target_type?: "carpeta" | "archivo";
}

// ============================================================================
// Indicadores de Certificados — plazo de 72 horas (3 días hábiles)
// Measures whether certificate issuance (certificados.created_at, with
// fecha_emision fallback) happens within 3 business days (inclusive) of the
// last session execution date (MAX(osi_sesion.fecha_ejecutada), with fecha
// fallback, then fecha_fin_real). Business days exclude weekends and
// Venezuelan national holidays (cat_feriados_venezuela).
// ============================================================================

export type IndicadorEstado =
  | "dentro"
  | "fuera"
  | "pendiente"
  | "pendiente_ejecucion"
  | "no_aplica"
  | "programada";

export type IndicadorFuente = "created_at" | "fecha_emision" | "ajuste_manual";

export type IndicadorFuenteEjecucion =
  | "fecha_ejecutada"
  | "sesiones"
  | "fecha_fin_real"
  | "ajuste_manual";

export interface IndicadorOsiRow {
  osiId: number;
  nroOsi: string;
  empresa: string;
  sede: string | null;
  servicio: string;
  fechaEjecucion: string | null;
  fuenteEjecucion: IndicadorFuenteEjecucion | null;
  fechaEmision: string | null;
  fuenteEmision: IndicadorFuente | null;
  diasHabiles: number | null;
  estado: IndicadorEstado;
  brechaDias: number | null;
  facilitadorNombre: string | null;
  // Display string: historically-resolved facilitador(es) who taught this
  // OSI's sessions, joined with ", " when there's more than one (e.g. the
  // OSI had multiple sessions taught by different facilitadores).
  facilitadorSesionNombre: string | null;
  sesiones: number | null;
  sospechoso: boolean;
  isEjecutada?: boolean;
  // Manual SLA date adjustments
  originalFechaEjecucion?: string | null;
  originalFuenteEjecucion?: IndicadorFuenteEjecucion | null;
  originalFechaEmision?: string | null;
  originalFuenteEmision?: IndicadorFuente | null;
  fechaEjecucionAjustada?: boolean;
  fechaEmisionAjustada?: boolean;
  motivoAjuste?: string | null;
  ajusteUpdatedAt?: string | null;
  // Linked OSI for certificates issued under another OSI
  emitidoEnOtraOsi?: boolean;
  osiReferenciaId?: number | null;
  nroOsiReferencia?: string | null;
  // Flag for courses/services that do not issue certificates or carnets (excluded from 72h KPI)
  noEmiteCertificados?: boolean;
  // Service Grouping (multiple OSIs representing 1 actual service)
  isParentService?: boolean;
  isChildService?: boolean;
  parentOsiId?: number | null;
  parentNroOsi?: string | null;
  childOsis?: IndicadorOsiRow[];
  groupOsiCount?: number;
  groupNroOsis?: string[];
  // Facilitator Upload & Bottleneck Tracking
  fechaCargaSoportes?: string | null;
  diasCargaFacilitador?: number | null;
  soportesCompletos?: boolean;
  atribucionDemora?: "demora_facilitador" | "en_gestion" | null;
  atribucionDetalle?: string | null;
  // Multi-OSI same-service detection
  isPotentialDuplicate?: boolean;
  potentialDuplicateWith?: string[];
}

export interface IndicadoresAggregates {
  // Canonical grand total across all estados (evaluadas + pendientes +
  // programadas + noAplica). Every card/table should derive its displayed
  // "total" from this field so numbers reconcile across the page.
  totalOsis: number;
  totalServicios?: number;
  totalEvaluadas: number;
  dentro72: number;
  fuera72: number;
  pendientes: number;
  pendientesEjecucion: number;
  programadas: number;
  noAplica: number;
  pctCumplimiento: number | null;
  avgDias: number | null;
  maxDias: number | null;
  maxDiasOsi: string | null;
  minDias: number | null;
  enRiesgoPendientes: number;
  totalOsisAgrupadas?: number;
  totalGrupos?: number;
  demoraFacilitadorCount?: number;
  potentialDuplicateGroupsCount?: number;
  potentialDuplicateOsisCount?: number;
}

export interface IndicadoresResponse {
  rows: IndicadorOsiRow[];
  aggregates: IndicadoresAggregates;
}

export interface IndicadoresFilters {
  osiIds?: number[];
  fechaFrom?: string;
  fechaTo?: string;
  empresaId?: string;
  facilitadorId?: string;
  estadoId?: string;
  soloIncumplimientos?: boolean;
}

export interface IndicadorOsiOption {
  id: number;
  nro_osi: string;
  nombre_empresa: string | null;
  servicio: string | null;
}

export interface IndicadoresFilterOptions {
  osis: IndicadorOsiOption[];
  empresas: { id: number; razon_social: string }[];
  facilitadores: { id: number; nombre_apellido: string }[];
  estados: State[];
}

// ============================================================================
// Indicadores de Gestión Mensual — flujo mensual de OSIs
//
// Managerial view of the capacitacion pipeline, month by month. Per-OSI
// derived fields feeding these buckets:
//   - mes de recepción  = month of v_osi_formato_completo.fecha_emision
//   - mes planificado   = month of MIN(osi_sesion.fecha), fallback
//                         fecha_inicio_real
//   - fecha de ejecución final = MAX(osi_sesion.fecha_ejecutada) only when
//                         EVERY session has fecha_ejecutada; legacy fallback
//                         fecha_fin_real when id_estatus = 12 (EJECUTADO)
// Certificados and carnets (PVC) are counted by their own issuance month
// (fecha_emision), independently of the OSI's month.
// ============================================================================

export interface GestionMesIndicadores {
  /** "YYYY-MM" for real months, "total" for the year aggregate column. */
  mes: string;
  /** Short display label, e.g. "Ene 26" or "Total". */
  label: string;
  /** OSIs whose fecha_emision falls in this month. */
  osisRecibidas: number;
  /** All OSIs whose execution finished in this month (includes carried-over OSIs). */
  osisEjecutadasMes: number;
  /** OSIs planned in an earlier month that were still unexecuted when this month began. */
  osisArrastradas: number;
  /** OSIs open at the end of this month, pending for next or any upcoming month. */
  osisPendientesProximosMeses: number;
  /** Subset of osisRecibidas whose planned start date is in a subsequent month. */
  osisRecibidasMesesPosteriores: number;
  /** OSIs planned in this month AND executed within this same month. */
  osisEjecutadasEnSuMes: number;
  /** OSIs planned in this month with no execution date yet. */
  osisPendientes: number;
  /** Subset of osisPendientes whose last planned session is already past. */
  osisPendientesVencidas: number;
  /** OSIs planned in this month that were not executed in this month (carry over / pending for next month). */
  osisPendientesProximoMes: number;
  /**
   * OSIs planned in an earlier month whose execution STARTED after that
   * month and finished in this one. Multi-month courses that began on
   * schedule are not counted here.
   */
  osisRezagadasEjecutadas: number;
  /** OSIs planned in this month but fully executed in a different month (subset of osisPendientesProximoMes). */
  osisEjecutadasOtroMes: number;
  /** OSIs planned in this month (denominator for osisEjecutadasEnSuMes). */
  osisPlanificadas: number;
  /** SUM(participantes_ejecucion ?? participantes_max_solped) over OSIs EXECUTED in this month. */
  participantesPlanificados: number;
  /** Active certificates (any issue date) belonging to OSIs EXECUTED in this month. */
  participantesLista: number;
  /** Same population as participantesLista: certificates of OSIs executed in this month. */
  certificados: number;
  /** Active carnets (any issue date) belonging to OSIs EXECUTED in this month. */
  pvc: number;
  /** Active certificates ISSUED during this month (by fecha_emision), regardless of OSI month. */
  certificadosEmitidos: number;
  /** Active carnets ISSUED during this month (by fecha_emision), regardless of OSI month. */
  pvcEmitidos: number;
}

export interface IndicadorOsiItem {
  id: number;
  nroOsi: string;
  empresa: string;
  servicio: string;
  fechaEmision: string | null;
  fechaPlanificada: string | null;
  fechaReagendada?: string | null;
  fechaEjecutada: string | null;
  participantesPlanificados: number;
  participantesCertificados: number;
  certificadosCount: number;
  carnetsCount: number;
  estatus: string;
  /** Total planned sessions (osi_sesion rows). */
  sesionesTotal: number;
  sesionesEjecutadas: number;
  /** First / last planned session date ("YYYY-MM-DD"); spans >1 month for multi-month courses. */
  fechaPrimeraSesion: string | null;
  fechaUltimaSesion: string | null;
  /** Automatic clarifying observation (e.g. partial execution across months, planned multi-month course, missing session execution date). */
  observacion?: string | null;
  observacionTipo?: "multi_mes_pauta" | "parcial_sin_fecha" | "sesiones_en_meses" | "reagendada" | null;
}

export interface GestionMensualResponse {
  year: number;
  /** Always 12 entries, Ene → Dic of `year`. */
  meses: GestionMesIndicadores[];
  /** Year aggregate (mes: "total"). */
  total: GestionMesIndicadores;
  /** Years with data, descending — drives the year selector. */
  yearsDisponibles: number[];
  /**
   * Per-OSI rows used by the carry-over panel. Each entry classifies an OSI
   * by its planned month, execution month (if any), and pending/vencida
   * status, so the client can group OSIs into the three carry populations
   * for the selected month without a second server fetch.
   */
  osisList: OsiCarryRow[];
  /**
   * Drill-down details keyed by `${rowKey}_${mes}` or `${rowKey}_total`.
   * e.g. "recibidas_2026-08", "ejecutadasEnSuMes_2026-08", "recibidas_total".
   */
  metricOsis?: Record<string, IndicadorOsiItem[]>;
}

/**
 * One OSI in the carry-over detail list.
 *
 * Raw facts only: planned month, execution month (if any), and status.
 * The client derives grouping (arrastradas/pasarán/rezagadas) and
 * overdue flags relative to the selected month.
 */
export interface OsiCarryRow {
  id: number;
  nroOsi: string;
  empresa: string | null;
  /** "YYYY-MM" of the planned month (earliest session fecha). */
  mesPlanificado: string;
  /** "YYYY-MM" of the execution month, or null if not fully executed. */
  mesEjecucion: string | null;
  /** "YYYY-MM" of the first executed session, or null if nothing executed yet. */
  mesInicioEjecucion: string | null;
  /** Last planned session date "YYYY-MM-DD", or fallback. */
  ultimaFechaPlanificada: string | null;
  /** First planned session date "YYYY-MM-DD". */
  fechaPrimeraSesion: string | null;
  sesionesTotal: number;
  /** OSI estatus label, e.g. "EJECUTADO", "PENDIENTE". */
  estatus: string;
}

/**
 * One note/observation entry for an OSI.
 * Append-only log: author and timestamp are immutable.
 */
export interface OsiNota {
  id: number;
  osiId: number;
  nota: string;
  createdAt: string;
  autorNombre: string | null;
}

export interface IndicadoresGestionFilters {
  year: number;
  empresaId?: string;
  facilitadorId?: string;
  estadoId?: string;
  /** Optional "YYYY-MM" month filter (used by the facilitadores view). */
  mes?: string;
}

// ============================================================================
// Indicadores de Facilitadores — horas y honorarios por mes
//
// Per-facilitador monthly matrix of instructor hours. Hours come from the
// requisición first (`osi_fixed_items[].honorarios_horas` on non-deleted,
// non-rejected rows with a `cod_facilitador`), falling back to OSI-level
// `horas_honorarios_instructor` split per session/assignee when no
// requisición covers that facilitador+OSI pair. Month attribution uses the
// `osi_sesion.fecha` of `requisiciones.id_sesion` (when it matches the
// item's OSI), else the session's `fecha`, else the OSI's
// `fecha_inicio_real`. Monto = rate × hours first (stored total as
// fallback). `cursosEstimados` counts OSIs credited via the OSI fallback —
// a data-quality signal for missing requisiciones.
// ============================================================================

export interface FacilitadorHorasRow {
  facilitadorId: number;
  nombre: string;
  /** 12 entries, index 0=Ene … 11=Dic. Instructor hours per month. */
  horasPorMes: number[];
  /** Distinct OSIs taught in the year (requisición-covered + fallback-covered). */
  totalCursos: number;
  /** Sum of instructor hours across all sources. */
  totalHoras: number;
  /** Sum of honorarios (rate × hours first, stored total as fallback). */
  totalMonto: number;
  /** Number of OSIs credited via the OSI fallback (no requisición on file). */
  cursosEstimados: number;
}

export interface FacilitadoresHorasResponse {
  year: number;
  facilitadores: FacilitadorHorasRow[];
  yearsDisponibles: number[];
}

// ============================================================================
// Indicadores de Contratación de Facilitadores — crecimiento de plantilla
// ============================================================================

export interface FacilitadorContratadoItem {
  id: number;
  nombreApellido: string;
  cedula: string | null;
  email: string | null;
  telefono: string | null;
  fechaIngreso: string | null;
  anoIngreso: number | null;
  fechaCreacion: string | null;
  fuente: string | null;
  idEstado: number | null;
  estadoNombre: string | null;
  idCiudad: number | null;
  ciudadNombre: string | null;
  isActive: boolean;
  temasCursos: string[];
  tituloProfesional: string | null;
  nivelEducacion: string | null;
  entrevistaId: number | null;
  fechaEntrevista: string | null;
  osisAsignadasCount: number;
}

export interface ContratacionMesBucket {
  /** "YYYY-MM" for real months, "total" for year summary */
  mes: string;
  /** Display label, e.g. "Ago 26" or "Total" */
  label: string;
  /** Number of facilitators hired (fecha_ingreso) in this month */
  contratados: number;
  /** Cumulative active/registered facilitator pool up to the end of this month */
  acumulado: number;
  /** Percentage growth vs prior month's cumulative pool */
  crecimientoPct: number | null;
  /** Interviews conducted in this month */
  entrevistasRealizadas: number;
  /** Approved interviews in this month */
  entrevistasAprobadas: number;
  /** Facilitators hired in this month */
  items: FacilitadorContratadoItem[];
}

export interface ContratacionFacilitadoresFilters {
  year: number;
  estadoId?: string;
  ciudadId?: string;
  fuente?: string;
  soloActivos?: boolean;
}

export interface ContratacionFacilitadoresResponse {
  year: number;
  meses: ContratacionMesBucket[];
  totalAnio: ContratacionMesBucket;
  yearsDisponibles: number[];
  /** All facilitators matching location/source/active filters (for directory & backfill) */
  todosFacilitadores: FacilitadorContratadoItem[];
  /** Summary KPIs */
  kpis: {
    totalPlantilla: number;
    totalActivos: number;
    contratadosAnio: number;
    contratadosTrackeados: number;
    sinFechaIngreso: number;
    crecimientoAnualPct: number | null;
    promedioMensualTrackeado: number;
    tasaConversionEntrevistas: number | null;
    totalEntrevistasAnio: number;
    totalEntrevistasAprobadasAnio: number;
  };
  porEstado: { id: number | null; nombre: string; total: number; contratadosAnio: number }[];
  porCiudad: { id: number | null; nombre: string; estadoNombre: string | null; total: number; contratadosAnio: number }[];
  porFuente: { fuente: string; label: string; total: number; contratadosAnio: number }[];
  ciudadesDisponibles: { id: number; nombre: string; idEstado: number }[];
}

export * from "./entrevistas-facilitadores";
