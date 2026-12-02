"use server";

import { createClient } from "@/utils/supabase/server";
import { pickDefaultShaSignature } from "@/lib/sha-signature";

/**
 * Server-side action to fetch the default active Representante SHA signature
 * (prefers es_representante_sha = true, then Francis Martinez).
 */
export async function getDefaultShaSignatureServer(): Promise<any | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("firmas")
      .select("*")
      .eq("tipo", "representante_sha")
      .eq("is_active", true)
      .order("id");

    if (error || !data || data.length === 0) {
      return null;
    }

    return pickDefaultShaSignature(data) || null;
  } catch (error) {
    console.error("Error fetching default SHA signature:", error);
    return null;
  }
}

/**
 * Server-side action to fetch signature data by ID
 */
export async function getSignatureDataServer(
  signatureId: string,
): Promise<any | null> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("firmas")
      .select("*")
      .eq("id", parseInt(signatureId))
      .single();

    if (error) {
      console.error("Error fetching signature from database:", error);
      return null;
    }

    return data;
  } catch (error) {
    console.error("Error fetching signature:", error);
    return null;
  }
}

/**
 * Server-side action to fetch facilitator data by ID
 */
export async function getFacilitatorDataServer(
  facilitatorId: string,
): Promise<any | null> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("facilitadores")
      .select(
        `
        id,
        nombre_apellido,
        cedula,
        telefono,
        email,
        direccion,
        firma_id,
        firmas!facilitadores_firma_id_fkey (
          id,
          nombre,
          url_imagen,
          imagen_base64,
          tipo,
          is_active
        )
      `,
      )
      .eq("id", parseInt(facilitatorId))
      .eq("is_active", true)
      .single();

    if (error) {
      console.error("Error fetching facilitator from database:", error);
      return null;
    }

    return data;
  } catch (error) {
    console.error("Error fetching facilitator:", error);
    return null;
  }
}

/**
 * Server-side action to fetch certificate template by ID
 */
export async function getCertificateTemplateServer(
  templateId: number,
): Promise<{ id: number; nombre: string; archivo: string } | null> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("plantillas_certificados")
      .select("id, nombre, archivo")
      .eq("id", templateId)
      .single();

    if (error) {
      console.error(
        "Error fetching certificate template from database:",
        error,
      );
      return null;
    }

    return data;
  } catch (error) {
    console.error("Error fetching certificate template:", error);
    return null;
  }
}

/**
 * Server-side action to fetch carnet template by ID
 */
export async function getCarnetTemplateServer(
  templateId: number,
): Promise<{ id: number; nombre: string; archivo: string } | null> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("plantillas_carnets")
      .select("id, nombre, archivo")
      .eq("id", templateId)
      .single();

    if (error) {
      console.error(
        "Error fetching carnet template from database:",
        error,
      );
      return null;
    }

    return data;
  } catch (error) {
    console.error("Error fetching carnet template:", error);
    return null;
  }
}
