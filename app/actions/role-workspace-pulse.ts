"use server";

import { createAdminClient } from "@/utils/supabase/server";
import { toTitleCase } from "@/utils/string-utils";

export interface UpcomingCourseItem {
  osiId: number;
  nroOsi: string;
  nroSesion: number;
  totalSesiones: number;
  fecha: string; // YYYY-MM-DD (effective date)
  horaInicio: string | null;
  nombreEmpresa: string;
  servicio: string;
  ciudad: string | null;
  facilitadorNombre: string | null;
  daysFromToday: number;
}

export interface ActiveDesignRequestItem {
  id: number;
  nombreSugerido: string;
  tipoSolicitud: string | null;
  estatusId: number;
  estatusNombre: string;
  fechaSolicitud: string | null;
  solicitanteNombre: string | null;
}

export interface ContentWorkspacePulse {
  solicitudesPendientes: number;
  solicitudesEnProceso: number;
  solicitudesActivasTotal: number;
  activeRequests: ActiveDesignRequestItem[];
  totalCursos: number;
  totalPlantillasCursos: number;
  totalPlantillasExamenes: number;
}

export interface RoleWorkspacePulseData {
  todayStr: string;
  upcomingCourses: UpcomingCourseItem[];
  upcomingTotal: number;
  contentPulse: ContentWorkspacePulse;
}

function getCaracasDateStr(offsetDays = 0): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split("-").map(Number);
  const [ty, tm, td] = toYmd.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Fetches lightweight operational signals for the Role Selector Gate and
 * role-specific workspaces:
 * - Upcoming training sessions in the next 7 days (tomorrow .. +7d)
 * - Content & instructional design pulse (active design requests, courses,
 *   course templates, and digital evaluation banks)
 */
export async function getRoleWorkspacePulse(): Promise<RoleWorkspacePulseData> {
  const todayStr = getCaracasDateStr(0);
  const tomorrowStr = getCaracasDateStr(1);
  const horizonStr = getCaracasDateStr(7);

  const emptyContent: ContentWorkspacePulse = {
    solicitudesPendientes: 0,
    solicitudesEnProceso: 0,
    solicitudesActivasTotal: 0,
    activeRequests: [],
    totalCursos: 0,
    totalPlantillasCursos: 0,
    totalPlantillasExamenes: 0,
  };

  try {
    const admin = await createAdminClient();

    const [
      upcomingSessionsRes,
      disenoRes,
      cursosCountRes,
      plantillasCountRes,
      examenesCountRes,
    ] = await Promise.all([
      admin
        .from("osi_sesion")
        .select(
          "id, id_osi, nro_sesion, fecha, hora_inicio, fecha_ejecutada, fecha_reagendada, hora_reagendada",
        )
        .is("fecha_ejecutada", null)
        .or(
          `and(fecha.gte.${tomorrowStr},fecha.lte.${horizonStr}),and(fecha_reagendada.gte.${tomorrowStr},fecha_reagendada.lte.${horizonStr})`,
        )
        .limit(120),

      admin
        .from("solicitudes_diseno_servicio")
        .select(
          `
          id,
          nombre_sugerido,
          tipo_solicitud,
          id_estatus,
          fecha_solicitud,
          conf_estatus!solicitudes_diseno_servicio_id_estatus_fkey(nombre_estado),
          usuarios!solicitudes_diseno_servicio_id_solicitante_fkey(nombre_apellido)
        `,
        )
        .eq("bloque_recursos_requisitos->>tipo_naturaleza_servicio", "cap")
        .in("id_estatus", [35, 36])
        .order("id", { ascending: false })
        .limit(30),

      admin
        .from("catalogo_servicios")
        .select("id", { count: "exact", head: true })
        .eq("id_departamento_ejecutante", 3)
        .eq("tipo_servicio", 1)
        .eq("esta_activo", true),

      admin
        .from("plantillas_cursos")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),

      admin
        .from("capacitacion_evaluaciones_plantillas")
        .select("id", { count: "exact", head: true }),
    ]);

    // ── 1. Build Upcoming Courses (next 7 days) ──
    const rawSessions = (upcomingSessionsRes.data || []) as Array<{
      id: number;
      id_osi: number;
      nro_sesion: number;
      fecha: string | null;
      hora_inicio: string | null;
      fecha_ejecutada: string | null;
      fecha_reagendada: string | null;
      hora_reagendada: string | null;
    }>;

    const upcomingItems: UpcomingCourseItem[] = [];

    if (rawSessions.length > 0) {
      const osiIds = Array.from(
        new Set(rawSessions.map((s) => s.id_osi).filter(Boolean)),
      );

      const [osisRes, allSessRes, assignRes, ciudadesRes] = await Promise.all([
        admin
          .from("v_osi_lista")
          .select(
            "id_osi, nro_osi, nombre_empresa, servicio, tipo_servicio, id_ciudad_direccion_ejecucion_efectiva",
          )
          .in("id_osi", osiIds),
        admin
          .from("osi_sesion")
          .select("id_osi, nro_sesion")
          .in("id_osi", osiIds),
        admin
          .from("facilitador_osi_assignments")
          .select("osi_id, nro_sesion, facilitadores(nombre_apellido)")
          .in("osi_id", osiIds)
          .eq("is_active", true),
        admin.from("cat_ciudades").select("id, nombre_ciudad"),
      ]);

      const cityMap = new Map<number, string>(
        ((ciudadesRes.data || []) as Array<{ id: number; nombre_ciudad: string }>).map(
          (c) => [c.id, c.nombre_ciudad],
        ),
      );

      const osiMap = new Map<
        number,
        {
          id_osi: number;
          nro_osi: string;
          nombre_empresa: string;
          servicio: string;
          id_ciudad_direccion_ejecucion_efectiva: number | null;
        }
      >();

      for (const o of (osisRes.data || []) as Array<{
        id_osi: number;
        nro_osi: string | null;
        nombre_empresa: string | null;
        servicio: string | null;
        tipo_servicio: string | null;
        id_ciudad_direccion_ejecucion_efectiva: number | null;
      }>) {
        const tipo = (o.tipo_servicio || "").toLowerCase();
        const nro = (o.nro_osi || "").toUpperCase();
        if (tipo.includes("capacitacion") && !nro.includes("PEN-")) {
          osiMap.set(o.id_osi, {
            id_osi: o.id_osi,
            nro_osi: o.nro_osi || String(o.id_osi),
            nombre_empresa: o.nombre_empresa || "Cliente",
            servicio: o.servicio || "Servicio de Capacitación",
            id_ciudad_direccion_ejecucion_efectiva:
              o.id_ciudad_direccion_ejecucion_efectiva,
          });
        }
      }

      const totalSessionsByOsi = new Map<number, number>();
      for (const s of (allSessRes.data || []) as Array<{ id_osi: number }>) {
        totalSessionsByOsi.set(
          s.id_osi,
          (totalSessionsByOsi.get(s.id_osi) || 0) + 1,
        );
      }

      const assignments = (assignRes.data || []) as Array<{
        osi_id: number;
        nro_sesion: number | null;
        facilitadores:
          | { nombre_apellido: string | null }
          | Array<{ nombre_apellido: string | null }>
          | null;
      }>;

      const seen = new Set<string>();
      for (const sess of rawSessions) {
        const osi = osiMap.get(sess.id_osi);
        if (!osi) continue;

        const effectiveDate = (
          sess.fecha_reagendada ||
          sess.fecha ||
          ""
        ).slice(0, 10);
        if (
          !effectiveDate ||
          effectiveDate < tomorrowStr ||
          effectiveDate > horizonStr
        ) {
          continue;
        }

        const dedupeKey = `${sess.id_osi}:${sess.nro_sesion}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const osiAssignments = assignments.filter(
          (a) => a.osi_id === sess.id_osi,
        );
        const matched =
          osiAssignments.find((a) => a.nro_sesion === sess.nro_sesion) ||
          osiAssignments.find((a) => a.nro_sesion === null) ||
          osiAssignments[0];

        const facRel = matched?.facilitadores;
        const facObj = Array.isArray(facRel) ? facRel[0] : facRel;
        const facilitadorNombre = facObj?.nombre_apellido
          ? toTitleCase(facObj.nombre_apellido)
          : null;

        const city = osi.id_ciudad_direccion_ejecucion_efectiva
          ? cityMap.get(osi.id_ciudad_direccion_ejecucion_efectiva) || null
          : null;

        upcomingItems.push({
          osiId: osi.id_osi,
          nroOsi: osi.nro_osi,
          nroSesion: sess.nro_sesion,
          totalSesiones: totalSessionsByOsi.get(osi.id_osi) || 1,
          fecha: effectiveDate,
          horaInicio: sess.hora_reagendada || sess.hora_inicio || null,
          nombreEmpresa: osi.nombre_empresa,
          servicio: osi.servicio,
          ciudad: city,
          facilitadorNombre,
          daysFromToday: diffDaysYmd(todayStr, effectiveDate),
        });
      }

      upcomingItems.sort((a, b) => {
        if (a.fecha !== b.fecha) return a.fecha.localeCompare(b.fecha);
        return (a.horaInicio || "").localeCompare(b.horaInicio || "");
      });
    }

    // ── 2. Build Content & Design Pulse ──
    const disenoRows = (disenoRes.data || []) as Array<{
      id: number;
      nombre_sugerido: string | null;
      tipo_solicitud: string | null;
      id_estatus: number;
      fecha_solicitud: string | null;
      conf_estatus:
        | { nombre_estado: string | null }
        | Array<{ nombre_estado: string | null }>
        | null;
      usuarios:
        | { nombre_apellido: string | null }
        | Array<{ nombre_apellido: string | null }>
        | null;
    }>;

    let solicitudesPendientes = 0;
    let solicitudesEnProceso = 0;

    const activeRequests: ActiveDesignRequestItem[] = disenoRows.map((row) => {
      if (row.id_estatus === 35) solicitudesPendientes += 1;
      if (row.id_estatus === 36) solicitudesEnProceso += 1;

      const statusObj = Array.isArray(row.conf_estatus)
        ? row.conf_estatus[0]
        : row.conf_estatus;
      const userObj = Array.isArray(row.usuarios)
        ? row.usuarios[0]
        : row.usuarios;

      return {
        id: row.id,
        nombreSugerido: row.nombre_sugerido || `Solicitud #${row.id}`,
        tipoSolicitud: row.tipo_solicitud || null,
        estatusId: row.id_estatus,
        estatusNombre:
          statusObj?.nombre_estado ||
          (row.id_estatus === 35 ? "Pendiente" : "En Proceso"),
        fechaSolicitud: row.fecha_solicitud || null,
        solicitanteNombre: userObj?.nombre_apellido
          ? toTitleCase(userObj.nombre_apellido)
          : null,
      };
    });

    const contentPulse: ContentWorkspacePulse = {
      solicitudesPendientes,
      solicitudesEnProceso,
      solicitudesActivasTotal: disenoRows.length,
      activeRequests: activeRequests.slice(0, 4),
      totalCursos: cursosCountRes.count ?? 0,
      totalPlantillasCursos: plantillasCountRes.count ?? 0,
      totalPlantillasExamenes: examenesCountRes.count ?? 0,
    };

    return {
      todayStr,
      upcomingCourses: upcomingItems.slice(0, 10),
      upcomingTotal: upcomingItems.length,
      contentPulse,
    };
  } catch (err) {
    console.error("[getRoleWorkspacePulse] Unexpected error:", err);
    return {
      todayStr,
      upcomingCourses: [],
      upcomingTotal: 0,
      contentPulse: emptyContent,
    };
  }
}
