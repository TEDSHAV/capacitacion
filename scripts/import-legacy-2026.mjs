#!/usr/bin/env node
/**
 * Import 2026+ historical certificates and carnets from legacy MySQL dump
 * (Z:\Alex\Training\Training Database\bsd_edukairos.sql) into Supabase using
 * the old certificate format (id_plantilla_certificado = 5, certificado_old.jpg)
 * and old carnet format (id_plantilla_carnet = 7, carnet_1782250886564_carnet_old.jpg).
 *
 * Usage:
 *   node scripts/import-legacy-2026.mjs              # Dry run (default, no DB writes)
 *   node scripts/import-legacy-2026.mjs --execute    # Perform import into Supabase
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const SQL_PATH =
  process.env.LEGACY_SQL_PATH ||
  "Z:\\Alex\\Training\\Training Database\\bsd_edukairos.sql";
const MIN_DATE = "2026-01-01";
const EXECUTE = process.argv.includes("--execute");

const OLD_CERT_TEMPLATE_ID = 5;
const OLD_CERT_TEMPLATE_FILE = "certificado_old.jpg";
const OLD_CARNET_TEMPLATE_ID = 7;
const DEFAULT_SHA_SIGNATURE_ID = "83"; // Active Francis Martinez

// Calibrated coordinates for certificado_old.jpg (from existing custom cert id 2245)
const OLD_CERT_COORDINATES = {
  name: {
    maxWidth: 180,
    maxFontSize: 18,
    lineHeight: 10,
    color: "rgb(0,0,0)",
    font: "helvetica",
    style: "bold",
  },
  title: {
    maxWidth: 160,
    maxFontSize: 18,
    lineHeight: 7,
    color: "rgb(0,0,0)",
    font: "helvetica",
    style: "bold",
  },
  subtitle: {
    maxWidth: 140,
    maxFontSize: 14,
    lineHeight: 4,
    color: "rgb(0,0,0)",
    font: "helvetica",
    style: "normal",
  },
  centerPoint: 60,
  uniformGap: 5,
  facilitatorName: { x: 56, y: 100 },
  facilitatorSignature: { x: 38, y: 78 },
  shaSignatureOffset: { x: 20, y: -40 },
  dateY: 105,
  durationY: 98.5,
  durationOffsetX: -2,
  seal: { x: 140, y: 95, size: 25 },
  presentationText: {
    text: "Se otorga el presente certificado a:",
    x: 104.95,
    y: 38,
    fontSize: 18,
    color: "rgb(0,0,0)",
    font: "times",
    style: "bold",
  },
};

const OLD_CARNET_COORDINATES = {
  participantName: { x: 3, y: 30, fontSize: 8 },
  participantId: { x: 3, y: 35, fontSize: 8 },
  courseTitle: { x: 33, y: 21, maxWidth: 60, fontSize: 8 },
  subtitle: { x: 33, y: 25, maxWidth: 50, fontSize: 6 },
  emissionDate: { x: 3, y: 40, fontSize: 8 },
  expirationDate: { x: 3, y: 44.5, fontSize: 8 },
  controlNumber: { x: 64.5, y: 14, fontSize: 6 },
  qr: { x: 64.5, y: 15, size: 17.5 },
};

// Verified 1:1 legacy course code -> catalogo_servicios.id aliases
const COURSE_CODE_ALIASES = {
  "7964742": 12, // ELEVADORES DE CARGA -> SEGURIDAD EN ELEVADORES DE CARGA (MANLIFT)
  "896371": 184, // ANÁLISIS DE RIESGO EN EL TRABAJO -> ANALISIS DE RIESGOS EN EL TRABAJO
  "FT-CO-008": 7, // BLOQUEO Y ETIQUETADO (LOTO - LOCK OUT TAG OUT) -> BLOQUEO Y ETIQUETADO LOTO
  "FT-CO-023": 14, // TRABAJOS EN ALTURAS -> TRABAJO EN ALTURAS
  "FT-CO-025": 110, // MANEJO DEFENSIVO DE AMBULANCIA -> MANEJO DEFENSIVO DE AMBULANCIAS
  "FT-CO-033": 16, // MANEJO DEFENSIVO FLOTA PESADA -> MANEJO DEFENSIVO DE FLOTA PESADA
  "FT-CO-206": 11, // EQUIPO DE IZAMIENTO-TRANSPALETA -> SEGURIDAD EN EL MANEJO DE TRANSPALETA
  FT100: 2, // SISTEMA DE PERMISO DE TRABAJO -> PERMISO DE TRABAJO
};

// Normalized city string -> cat_ciudades.id
const CITY_ALIASES = {
  LECHERIAS: 6, // Lechería (Anzoátegui)
  "EL TIGRITO": 8, // El Tigre (Anzoátegui)
  "EL ACEITAL": 41, // Maturín (Monagas)
  APURE: 10, // San Fernando de Apure
  BOLIVAR: 18, // Ciudad Bolívar
  CARABOBO: 21, // Valencia
  MIRANDA: 37, // Los Teques
};

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
}

loadEnvFile(path.resolve(".env.local"));
loadEnvFile(path.resolve(".env"));

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
});

function normRif(r) {
  return String(r || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normStr(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function addYearsYmd(ymd, years) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

function formatContentAsHtml(rawText) {
  if (!rawText) return "";
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  return lines.map((l) => `<p>${l}</p>`).join("");
}

function parseMysqlTuple(s) {
  const vals = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    while (i < n && (s[i] === " " || s[i] === "\t" || s[i] === "\r" || s[i] === "\n")) i++;
    if (i >= n) break;
    if (s[i] === "'") {
      i++;
      let buf = "";
      while (i < n) {
        const ch = s[i];
        if (ch === "\\" && i + 1 < n) {
          const nxt = s[i + 1];
          if (nxt === "r") buf += "\r";
          else if (nxt === "n") buf += "\n";
          else if (nxt === "t") buf += "\t";
          else if (nxt === "0") buf += "\0";
          else buf += nxt;
          i += 2;
        } else if (ch === "'") {
          if (i + 1 < n && s[i + 1] === "'") {
            buf += "'";
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          buf += ch;
          i++;
        }
      }
      vals.push(buf);
      while (i < n && (s[i] === " " || s[i] === "\t" || s[i] === "\r" || s[i] === "\n")) i++;
      if (i < n && s[i] === ",") i++;
    } else {
      let j = i;
      while (j < n && s[j] !== ",") j++;
      const tok = s.slice(i, j).trim();
      vals.push(tok === "NULL" ? null : tok);
      i = j + 1;
    }
  }
  return vals;
}

function extractTableInserts(sqlText, tableName) {
  const rows = [];
  const prefix = `INSERT INTO \`${tableName}\` VALUES (`;
  let pos = 0;
  while (true) {
    const idx = sqlText.indexOf(prefix, pos);
    if (idx === -1) break;
    const start = idx + prefix.length;
    let i = start;
    let inStr = false;
    const n = sqlText.length;
    while (i < n) {
      const ch = sqlText[i];
      if (inStr) {
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === "'") {
          if (i + 1 < n && sqlText[i + 1] === "'") {
            i += 2;
            continue;
          }
          inStr = false;
        }
      } else {
        if (ch === "'") inStr = true;
        else if (ch === ")" && i + 1 < n && sqlText[i + 1] === ";") break;
      }
      i++;
    }
    rows.push(parseMysqlTuple(sqlText.slice(start, i)));
    pos = i + 2;
  }
  return rows;
}

async function fetchAll(table, select = "*") {
  const all = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(select)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`Failed to fetch ${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function matchSede(empresaId, clientName, sedesByEmpresa) {
  const list = sedesByEmpresa.get(empresaId);
  if (!list || list.length === 0) return null;
  const fullNorm = normStr(clientName);
  const parts = String(clientName || "").split("-");
  const suffix = parts.length >= 2 ? normStr(parts.slice(1).join(" ")) : "";
  if (suffix) {
    // Exact normalized match
    for (const s of list) {
      if (normStr(s.nombre_sede) === suffix) return s;
    }
    // Substring match on suffix
    for (const s of list) {
      const ns = normStr(s.nombre_sede);
      if (suffix.includes(ns) || ns.includes(suffix)) return s;
    }
  }
  // Fallback: match against full client name (handles missing hyphen, e.g. "... S.A DISTRIBUIDORA EL TIGRE")
  for (const s of list) {
    const ns = normStr(s.nombre_sede);
    if (ns && fullNorm.includes(ns)) return s;
  }
  return null;
}

async function main() {
  console.log(`\n=== Legacy 2026+ Certificate & Carnet Importer (${EXECUTE ? "EXECUTE" : "DRY RUN"}) ===`);
  console.log(`Source SQL: ${SQL_PATH}`);
  console.log(`Date filter: ctrl_fecha >= ${MIN_DATE}\n`);

  const sqlText = fs.readFileSync(SQL_PATH, "utf8");

  const k_control = extractTableInserts(sqlText, "k_control");
  const k_opart = extractTableInserts(sqlText, "k_oparticipantes");
  const k_temas = extractTableInserts(sqlText, "k_temasosi");
  const k_osi = extractTableInserts(sqlText, "k_osi");
  const k_part = extractTableInserts(sqlText, "k_participantes");
  const k_cursos = extractTableInserts(sqlText, "k_cursos");
  const k_clientes = extractTableInserts(sqlText, "k_clientes");
  const k_fac = extractTableInserts(sqlText, "k_facilitador");

  const temasById = new Map(k_temas.map((r) => [r[0], r]));
  const osiByNum = new Map(k_osi.filter((r) => r[1]).map((r) => [r[1].trim(), r]));
  const clientesById = new Map(k_clientes.map((r) => [r[0], r]));
  const cursosByCode = new Map(k_cursos.filter((r) => r[0]).map((r) => [r[0].trim(), r]));
  const facByCode = new Map(k_fac.filter((r) => r[1]).map((r) => [r[1].trim(), r]));
  const partByCed = new Map(k_part.filter((r) => r[1]).map((r) => [r[1].trim(), r]));
  const opartByKey = new Map(k_opart.map((r) => [`${r[1]}|${r[3]}`, r]));

  // Fetch Supabase reference tables
  console.log("Loading Supabase reference tables...");
  const [
    empresas,
    sedes,
    catalogo,
    facilitadores,
    cities,
    existingCerts,
    ejecOsis,
    vOsis,
    existingParticipants,
    existingVis,
  ] = await Promise.all([
    fetchAll("empresas", "id,razon_social,rif"),
    fetchAll("empresa_sedes", "id,id_empresa,nombre_sede,id_estado,esta_activo"),
    fetchAll("catalogo_servicios", "id,nombre,emite_carnet,nota_aprobatoria,carga_horaria_std"),
    fetchAll("facilitadores", "id,nombre_apellido,cedula,firma_id,is_active"),
    fetchAll("cat_ciudades", "id,nombre_ciudad,id_estado"),
    fetchAll("certificados", "id,nro_osi,nro_control,is_active"),
    fetchAll("ejecucion_osi", "id,nro_osi_secuencial,carnet_impreso"),
    fetchAll(
      "v_osi_formato_completo",
      "id_osi,nro_osi,id_empresa,id_sede,sede,id_ciudad_direccion_ejecucion_efectiva,id_estado_direccion_ejecucion_efectiva"
    ),
    fetchAll("participantes_certificados", "id,nombre,cedula,nacionalidad,is_active"),
    fetchAll("osi_visibilidad_cliente", "id,osi_id,nro_osi,oculto"),
  ]);

  const empByRif = new Map();
  for (const e of empresas) {
    const nr = normRif(e.rif);
    if (nr && !empByRif.has(nr)) empByRif.set(nr, e);
  }
  const empByName = new Map(empresas.map((e) => [normStr(e.razon_social), e]));

  const sedesByEmpresa = new Map();
  for (const s of sedes) {
    if (!s.esta_activo) continue;
    if (!sedesByEmpresa.has(s.id_empresa)) sedesByEmpresa.set(s.id_empresa, []);
    sedesByEmpresa.get(s.id_empresa).push(s);
  }

  const cursoById = new Map(catalogo.map((c) => [c.id, c]));
  const cursoByName = new Map(catalogo.map((c) => [normStr(c.nombre), c]));

  const facByCed = new Map();
  for (const f of facilitadores) {
    const c = String(f.cedula || "").replace(/\D/g, "");
    if (c) facByCed.set(c, f);
  }
  const facByName = new Map(facilitadores.map((f) => [normStr(f.nombre_apellido), f]));

  const cityById = new Map(cities.map((c) => [c.id, c]));
  const cityByName = new Map(cities.map((c) => [normStr(c.nombre_ciudad), c]));

  const existingOsiCertCounts = new Map();
  const existingCtrlSet = new Set();
  for (const c of existingCerts) {
    if (c.nro_osi != null) {
      existingOsiCertCounts.set(c.nro_osi, (existingOsiCertCounts.get(c.nro_osi) || 0) + 1);
    }
    if (c.nro_control != null) existingCtrlSet.add(c.nro_control);
  }

  const ejecByNro = new Map();
  for (const e of ejecOsis) {
    const n = parseInt(String(e.nro_osi_secuencial || ""), 10);
    if (!Number.isNaN(n)) ejecByNro.set(n, e);
  }

  const vOsiByNro = new Map();
  for (const v of vOsis) {
    const n = parseInt(String(v.nro_osi || "").replace(/[^\d]/g, ""), 10);
    if (!Number.isNaN(n)) vOsiByNro.set(n, v);
  }

  const partByCedSupa = new Map(
    existingParticipants.map((p) => [String(p.cedula || "").trim(), p])
  );

  const visOsiIdSet = new Set(existingVis.filter((v) => v.osi_id != null).map((v) => v.osi_id));
  const visNroOsiSet = new Set(existingVis.filter((v) => v.nro_osi != null).map((v) => v.nro_osi));

  // Filter 2026+ k_control rows
  const rows2026 = k_control.filter((r) => r[7] && r[7] >= MIN_DATE);

  const skippedOverlaps = new Map(); // nroOsi -> { sqlCount, supaCount, ctrlOverlaps, sample }
  const toImport = [];
  const unmatchedCoursesSummary = new Map(); // code -> { title, osis: Set, count }
  const unmatchedFacsSummary = new Map(); // code -> { name, cedula, count }
  const unmatchedSedeOsis = new Set();

  for (const r of rows2026) {
    const [ctrlId, pref, cedRaw, ctrlNumRaw, pagRaw, libroRaw, lineaRaw, fecha, , idcurso] = r;
    const tema = temasById.get(idcurso);
    if (!tema) continue;
    const osiNumStr = String(tema[1] || "").trim();
    const nroOsi = parseInt(osiNumStr, 10);
    if (Number.isNaN(nroOsi)) continue;

    const nroControl = ctrlNumRaw ? parseInt(ctrlNumRaw, 10) : null;
    const nroLibro = libroRaw ? parseInt(libroRaw, 10) : null;
    const nroHoja = pagRaw ? parseInt(pagRaw, 10) : null;
    const nroLinea = lineaRaw ? parseInt(lineaRaw, 10) : null;

    // Skip OSIs that already have certificates in Supabase (report for later decision)
    if (existingOsiCertCounts.has(nroOsi)) {
      if (!skippedOverlaps.has(nroOsi)) {
        skippedOverlaps.set(nroOsi, {
          nro_osi: nroOsi,
          sql_count: 0,
          supabase_count: existingOsiCertCounts.get(nroOsi),
          ctrl_overlap_count: 0,
          fecha_emision: fecha,
        });
      }
      const entry = skippedOverlaps.get(nroOsi);
      entry.sql_count++;
      if (nroControl && existingCtrlSet.has(nroControl)) entry.ctrl_overlap_count++;
      continue;
    }

    const osi = osiByNum.get(osiNumStr);
    const cliente = osi ? clientesById.get(String(osi[6] || "").trim()) : null;
    const cursoLegacy = cursosByCode.get(String(tema[2] || "").trim());
    const facLegacy = facByCode.get(String(tema[6] || "").trim());
    const partLegacy = partByCed.get(String(cedRaw || "").trim());
    const opart = opartByKey.get(`${cedRaw}|${idcurso}`);

    const ejecRow = ejecByNro.get(nroOsi) || null;
    const vOsiRow = vOsiByNro.get(nroOsi) || null;

    // Resolve empresa
    let empresa = null;
    if (vOsiRow?.id_empresa) {
      empresa = empresas.find((e) => e.id === vOsiRow.id_empresa) || null;
    }
    if (!empresa && cliente) {
      empresa =
        empByRif.get(normRif(cliente[1])) ||
        empByName.get(normStr(cliente[2])) ||
        null;
    }

    // Resolve sede
    let idSede = vOsiRow?.id_sede || null;
    let sedeNombre = vOsiRow?.sede || null;
    if (!idSede && empresa && cliente) {
      const matchedSede = matchSede(empresa.id, cliente[2], sedesByEmpresa);
      if (matchedSede) {
        idSede = matchedSede.id;
        sedeNombre = matchedSede.nombre_sede;
      } else if (sedesByEmpresa.has(empresa.id)) {
        unmatchedSedeOsis.add(`${nroOsi} (${cliente[2]})`);
      }
    }

    // Resolve city & state
    let cityObj = null;
    if (vOsiRow?.id_ciudad_direccion_ejecucion_efectiva) {
      cityObj = cityById.get(vOsiRow.id_ciudad_direccion_ejecucion_efectiva) || null;
    }
    if (!cityObj && tema[7]) {
      const nc = normStr(tema[7]);
      cityObj = cityByName.get(nc) || (CITY_ALIASES[nc] ? cityById.get(CITY_ALIASES[nc]) : null) || null;
    }
    const idCiudad = cityObj?.id || null;
    const idEstado =
      vOsiRow?.id_estado_direccion_ejecucion_efectiva || cityObj?.id_estado || null;
    const locationText = cityObj?.nombre_ciudad || String(tema[7] || "").trim() || "";

    // Resolve course
    const legacyCode = String(cursoLegacy?.[0] || tema[2] || "").trim();
    const legacyTitle = String(cursoLegacy?.[2] || osi?.[14] || "CURSO").trim();
    let supaCurso = null;
    if (COURSE_CODE_ALIASES[legacyCode]) {
      supaCurso = cursoById.get(COURSE_CODE_ALIASES[legacyCode]) || null;
    }
    if (!supaCurso && legacyTitle) {
      supaCurso = cursoByName.get(normStr(legacyTitle)) || null;
    }
    if (!supaCurso) {
      if (!unmatchedCoursesSummary.has(legacyCode)) {
        unmatchedCoursesSummary.set(legacyCode, {
          code: legacyCode,
          title: legacyTitle,
          osis: new Set(),
          count: 0,
        });
      }
      const u = unmatchedCoursesSummary.get(legacyCode);
      u.osis.add(nroOsi);
      u.count++;
    }

    // Resolve facilitator
    let supaFac = null;
    if (facLegacy) {
      const fCed = String(facLegacy[3] || "").replace(/\D/g, "");
      supaFac =
        (fCed ? facByCed.get(fCed) : null) ||
        facByName.get(normStr(facLegacy[2])) ||
        null;
      if (!supaFac) {
        if (!unmatchedFacsSummary.has(facLegacy[1])) {
          unmatchedFacsSummary.set(facLegacy[1], {
            code: facLegacy[1],
            name: String(facLegacy[2] || "").trim(),
            cedula: facLegacy[3],
            count: 0,
          });
        }
        unmatchedFacsSummary.get(facLegacy[1]).count++;
      }
    }

    // Participant details
    const cleanCedula = String(cedRaw || "").trim();
    const rawPref = String(pref || partLegacy?.[2] || "V").trim().toUpperCase();
    const nationality = rawPref.startsWith("E") ? "extranjero" : "venezolano";
    const fullName = partLegacy
      ? `${String(partLegacy[3] || "").trim()} ${String(partLegacy[4] || "").trim()}`
          .replace(/\s+/g, " ")
          .trim()
          .toUpperCase()
      : `PARTICIPANTE ${cleanCedula}`;

    const score = opart && opart[5] != null ? Number(opart[5]) : 14;
    const passingGrade =
      supaCurso?.nota_aprobatoria ??
      (opart && opart[6] != null ? Number(opart[6]) : 14);
    const hours =
      tema[8] && Number(tema[8]) > 0
        ? Number(tema[8])
        : supaCurso?.carga_horaria_std || 8;
    const subtitle = String(tema[12] || cursoLegacy?.[18] || "").trim() || null;
    const courseContentHtml = formatContentAsHtml(tema[10]);

    // Carnet eligibility:
    // - If matched to catalogo_servicios -> use supaCurso.emite_carnet
    // - If unmatched course -> use ejecRow?.carnet_impreso ?? (osi?.[18] === "1")
    // - Participant must pass (score >= passingGrade)
    const courseEmitsCarnet = supaCurso
      ? Boolean(supaCurso.emite_carnet)
      : ejecRow
        ? Boolean(ejecRow.carnet_impreso)
        : String(osi?.[18]) === "1";
    const shouldEmitCarnet = courseEmitsCarnet && score >= passingGrade;

    const fechaVencimiento = addYearsYmd(fecha, 2);

    toImport.push({
      ctrlId: Number(ctrlId),
      nroOsi,
      ejecucionOsiId: ejecRow?.id || null,
      fechaEmision: fecha,
      fechaVencimiento,
      nroLibro,
      nroHoja,
      nroLinea,
      nroControl,
      participant: {
        cedula: cleanCedula,
        name: fullName,
        nationality,
        prefix: nationality === "extranjero" ? "E-" : "V-",
        score,
      },
      empresaId: empresa?.id || null,
      empresaNombre: empresa?.razon_social || cliente?.[2] || "",
      idSede,
      sedeNombre,
      idCiudad,
      idEstado,
      locationText,
      cursoId: supaCurso?.id || null,
      cursoNombre: supaCurso?.nombre || legacyTitle,
      legacyTitle,
      subtitle,
      hours,
      passingGrade,
      courseContentHtml,
      facilitadorId: supaFac?.id || null,
      facilitadorNombre: supaFac?.nombre_apellido || String(facLegacy?.[2] || "").trim() || null,
      shouldEmitCarnet,
    });
  }

  const distinctOsis = new Set(toImport.map((x) => x.nroOsi));
  const prismaOsis = new Set(toImport.filter((x) => x.ejecucionOsiId != null).map((x) => x.nroOsi));
  const orphanOsis = new Set(toImport.filter((x) => x.ejecucionOsiId == null).map((x) => x.nroOsi));
  const carnetsCount = toImport.filter((x) => x.shouldEmitCarnet).length;
  const newParticipants = new Map();
  for (const item of toImport) {
    if (!partByCedSupa.has(item.participant.cedula) && !newParticipants.has(item.participant.cedula)) {
      newParticipants.set(item.participant.cedula, item.participant);
    }
  }

  console.log("--- DRY RUN / PRE-FLIGHT SUMMARY ---");
  console.log(`Total 2026+ k_control rows scanned: ${rows2026.length}`);
  console.log(`Skipped overlapping OSIs: ${skippedOverlaps.size} (${[...skippedOverlaps.values()].reduce((a, b) => a + b.sql_count, 0)} rows)`);
  for (const ov of [...skippedOverlaps.values()].sort((a, b) => a.nro_osi - b.nro_osi)) {
    console.log(
      `  SKIP OSI ${ov.nro_osi}: sql=${ov.sql_count}, supabase=${ov.supabase_count}, ctrl_overlap=${ov.ctrl_overlap_count}, sample_date=${ov.fecha_emision}`
    );
  }
  console.log(`\nReady to import:`);
  console.log(`  Distinct OSIs: ${distinctOsis.size} (${prismaOsis.size} in ejecucion_osi, ${orphanOsis.size} orphan/sin OSI)`);
  console.log(`  Certificates: ${toImport.length}`);
  console.log(`  Carnets (emite_carnet & passing): ${carnetsCount}`);
  console.log(`  New participants to create: ${newParticipants.size}`);
  console.log(`  Certs with id_curso = null (manual link in UI): ${toImport.filter((x) => x.cursoId == null).length}`);
  if (unmatchedCoursesSummary.size > 0) {
    console.log("  Unmatched courses:");
    for (const u of unmatchedCoursesSummary.values()) {
      console.log(`    [${u.code}] ${u.title} -> ${u.count} certs across OSIs ${[...u.osis].sort().join(", ")}`);
    }
  }
  if (unmatchedFacsSummary.size > 0) {
    console.log("  Unmatched facilitators (name stored in snapshot, id_facilitador=null):");
    for (const f of unmatchedFacsSummary.values()) {
      console.log(`    [${f.code}] ${f.name} (CI ${f.cedula}) -> ${f.count} certs`);
    }
  }
  if (unmatchedSedeOsis.size > 0) {
    console.log(`  Multi-sede OSIs without auto-matched sede (${unmatchedSedeOsis.size}):`, [...unmatchedSedeOsis].slice(0, 10));
  }

  if (!EXECUTE) {
    console.log("\nDry run complete. Re-run with --execute to write to Supabase.");
    return;
  }

  // ─── EXECUTE MODE ───
  console.log("\n=== EXECUTING IMPORT ===");

  // 1. Insert missing participants in chunks
  const newPartList = [...newParticipants.values()];
  if (newPartList.length > 0) {
    console.log(`Inserting ${newPartList.length} new participants...`);
    const CHUNK = 200;
    for (let i = 0; i < newPartList.length; i += CHUNK) {
      const slice = newPartList.slice(i, i + CHUNK).map((p) => ({
        nombre: p.name,
        cedula: p.cedula,
        nacionalidad: p.nationality,
        is_active: true,
      }));
      const { data, error } = await supabase
        .from("participantes_certificados")
        .insert(slice)
        .select("id,nombre,cedula,nacionalidad,is_active");
      if (error) {
        throw new Error(`Participant insert failed at offset ${i}: ${error.message}`);
      }
      for (const row of data || []) {
        partByCedSupa.set(String(row.cedula).trim(), row);
      }
    }
  }

  // 2. Insert certificates in chunks and collect inserted IDs for carnets
  console.log(`Inserting ${toImport.length} certificates...`);
  const insertedCerts = []; // { item, certId, participantId, actualCtrl }
  const CERT_CHUNK = 100;
  for (let i = 0; i < toImport.length; i += CERT_CHUNK) {
    const slice = toImport.slice(i, i + CERT_CHUNK);
    const payload = slice.map((item) => {
      const partRow = partByCedSupa.get(item.participant.cedula);
      if (!partRow) {
        throw new Error(`Participant missing after insert: ${item.participant.cedula}`);
      }
      const participantId = partRow.id;
      const snapshot = {
        certificado: {
          id_participante: participantId,
          id_empresa: item.empresaId,
          id_curso: item.cursoId,
          fecha_emision: item.fechaEmision,
          fecha_vencimiento: item.fechaVencimiento,
          nro_osi: String(item.nroOsi),
          id_estado: item.idEstado,
          id_facilitador: item.facilitadorId ? String(item.facilitadorId) : null,
          id_plantilla_certificado: OLD_CERT_TEMPLATE_ID,
          calificacion: item.participant.score,
          is_active: true,
          nro_libro: item.nroLibro,
          nro_hoja: item.nroHoja,
          nro_linea: item.nroLinea,
          nro_control: item.nroControl,
        },
        participante: {
          id: participantId,
          name: item.participant.name,
          cedula: item.participant.cedula,
          nacionalidad: item.participant.nationality,
          score: item.participant.score,
          cedula_completa: `Cédula: ${item.participant.prefix}${item.participant.cedula}`,
        },
        certificado_detalles: {
          title: item.legacyTitle,
          subtitle: item.subtitle,
          course_content: item.courseContentHtml,
          date: item.fechaEmision,
          location: item.locationText,
          horas_estimadas: item.hours,
          passing_grade: item.passingGrade,
        },
        osi: {
          id_osi: item.ejecucionOsiId,
          nro_osi: String(item.nroOsi),
          cliente_nombre_empresa: item.empresaNombre,
          tipo_servicio: "Legacy",
          id_ciudad: item.idCiudad,
          id_sede: item.idSede,
          sede: item.sedeNombre,
          empresa_id: item.empresaId,
          direccion_ejecucion: "",
        },
        curso: {
          name: item.cursoNombre,
          id: item.cursoId ? String(item.cursoId) : null,
          contenido: item.courseContentHtml,
          nota_aprobatoria: item.passingGrade,
          emite_carnet: item.shouldEmitCarnet,
        },
        plantilla: {
          id_plantilla_certificado: OLD_CERT_TEMPLATE_ID,
          archivo_plantilla_certificado: OLD_CERT_TEMPLATE_FILE,
          id_plantilla_carnet: item.shouldEmitCarnet ? OLD_CARNET_TEMPLATE_ID : null,
        },
        firmas: {
          facilitator_id: item.facilitadorId ? String(item.facilitadorId) : null,
          facilitator_data:
            !item.facilitadorId && item.facilitadorNombre
              ? {
                  id: null,
                  name: item.facilitadorNombre,
                  nombre_apellido: item.facilitadorNombre,
                  facilitator: item.facilitadorNombre,
                  cargo: "Facilitador",
                }
              : null,
          sha_signature_id: DEFAULT_SHA_SIGNATURE_ID,
          sha_signature_data: null,
        },
        coordenadas: OLD_CERT_COORDINATES,
        metadatos: {
          generated_at: new Date().toISOString(),
          generated_by: "custom_certificate_generation",
          source: "bsd_edukairos_import",
          legacy_ctrl_id: item.ctrlId,
        },
      };

      return {
        id_participante: participantId,
        id_empresa: item.empresaId,
        id_curso: item.cursoId,
        id_ciudad: item.idCiudad,
        id_sede: item.idSede,
        fecha_emision: item.fechaEmision,
        fecha_vencimiento: item.fechaVencimiento,
        nro_osi: item.nroOsi,
        id_estado: item.idEstado,
        id_facilitador: item.facilitadorId,
        id_plantilla_certificado: OLD_CERT_TEMPLATE_ID,
        id_plantilla_carnet: item.shouldEmitCarnet ? OLD_CARNET_TEMPLATE_ID : null,
        calificacion: item.participant.score,
        is_active: true,
        nro_libro: item.nroLibro,
        nro_hoja: item.nroHoja,
        nro_linea: item.nroLinea,
        nro_control: item.nroControl,
        snapshot_contenido: JSON.stringify(snapshot),
      };
    });

    const { data, error } = await supabase
      .from("certificados")
      .insert(payload)
      .select("id,nro_control,id_participante");
    if (error) {
      throw new Error(`Certificate insert failed at offset ${i}: ${error.message}`);
    }
    for (let j = 0; j < slice.length; j++) {
      const item = slice[j];
      const certId = data[j].id;
      const participantId = data[j].id_participante;
      // Restore legacy control numbers if the BEFORE INSERT trigger overwrote them
      if (
        data[j].nro_control !== item.nroControl &&
        item.nroControl != null
      ) {
        const { error: restoreErr } = await supabase
          .from("certificados")
          .update({
            nro_libro: item.nroLibro,
            nro_hoja: item.nroHoja,
            nro_linea: item.nroLinea,
            nro_control: item.nroControl,
          })
          .eq("id", certId);
        if (restoreErr) {
          throw new Error(`Failed restoring legacy control numbers for cert ${certId}: ${restoreErr.message}`);
        }
      }
      insertedCerts.push({
        item,
        certId,
        participantId,
        actualCtrl: item.nroControl ?? data[j].nro_control,
      });
    }
    process.stdout.write(`  Certificates inserted: ${insertedCerts.length}/${toImport.length}\r`);
  }
  console.log(`\n  Done inserting ${insertedCerts.length} certificates.`);

  // 3. Insert carnets for eligible approved certificates
  const carnetEntries = insertedCerts.filter((c) => c.item.shouldEmitCarnet);
  console.log(`Inserting ${carnetEntries.length} carnets...`);
  let carnetsInserted = 0;
  for (let i = 0; i < carnetEntries.length; i += CERT_CHUNK) {
    const slice = carnetEntries.slice(i, i + CERT_CHUNK);
    const carnetPayload = slice.map(({ item, certId, participantId, actualCtrl }) => {
      const carnetSnap = {
        id_certificado: certId,
        id_participante: participantId,
        id_empresa: item.empresaId,
        id_curso: item.cursoId,
        id_osi: item.ejecucionOsiId,
        titulo_curso: item.legacyTitle,
        subtitulo_curso: item.subtitle,
        fecha_emision: item.fechaEmision,
        fecha_vencimiento: item.fechaVencimiento,
        nombre_participante: item.participant.name,
        cedula_participante: item.participant.cedula,
        empresa_participante: null,
        nro_control: actualCtrl || item.nroControl || certId,
        id_plantilla_carnet: OLD_CARNET_TEMPLATE_ID,
        coordenadas_carnet: OLD_CARNET_COORDINATES,
        generated_at: new Date().toISOString(),
        source: "bsd_edukairos_import",
      };
      return {
        id_certificado: certId,
        id_participante: participantId,
        id_empresa: item.empresaId,
        id_curso: item.cursoId,
        id_osi: item.ejecucionOsiId,
        titulo_curso: item.legacyTitle,
        subtitulo_curso: item.subtitle,
        fecha_emision: item.fechaEmision,
        fecha_vencimiento: item.fechaVencimiento,
        nombre_participante: item.participant.name,
        cedula_participante: item.participant.cedula,
        empresa_participante: null,
        snapshot_contenido: JSON.stringify(carnetSnap),
        is_active: true,
      };
    });

    const { error } = await supabase.from("carnets").insert(carnetPayload);
    if (error) {
      throw new Error(`Carnet insert failed at offset ${i}: ${error.message}`);
    }
    carnetsInserted += slice.length;
    process.stdout.write(`  Carnets inserted: ${carnetsInserted}/${carnetEntries.length}\r`);
  }
  console.log(`\n  Done inserting ${carnetsInserted} carnets.`);

  // 4. Mark all imported OSIs visible by default in osi_visibilidad_cliente
  const visToInsert = [];
  for (const nroOsi of distinctOsis) {
    const ejec = ejecByNro.get(nroOsi);
    if (ejec) {
      if (!visOsiIdSet.has(ejec.id)) {
        visToInsert.push({
          osi_id: ejec.id,
          nro_osi: null,
          oculto: false,
          updated_at: new Date().toISOString(),
        });
      }
    } else {
      if (!visNroOsiSet.has(nroOsi)) {
        visToInsert.push({
          osi_id: null,
          nro_osi: nroOsi,
          oculto: false,
          updated_at: new Date().toISOString(),
        });
      }
    }
  }

  if (visToInsert.length > 0) {
    console.log(`Marking ${visToInsert.length} OSIs visible in osi_visibilidad_cliente...`);
    const { error } = await supabase.from("osi_visibilidad_cliente").insert(visToInsert);
    if (error) {
      throw new Error(`Visibility insert failed: ${error.message}`);
    }
  }

  console.log("\n=== IMPORT COMPLETE ===");
  console.log(`  OSIs imported: ${distinctOsis.size} (${visToInsert.length} newly marked visible)`);
  console.log(`  Certificates inserted: ${insertedCerts.length}`);
  console.log(`  Carnets inserted: ${carnetsInserted}`);
  console.log(`  Skipped overlapping OSIs: ${[...skippedOverlaps.keys()].sort((a, b) => a - b).join(", ")}`);
}

main().catch((err) => {
  console.error("\nFATAL:", err);
  process.exit(1);
});
