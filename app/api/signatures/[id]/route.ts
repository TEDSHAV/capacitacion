import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { unlink } from "fs/promises";
import { join } from "path";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const resolvedParams = await params;
    const supabase = await createClient();
    const id = parseInt(resolvedParams.id);

    const { data, error } = await supabase
      .from("firmas")
      .select("*")
      .eq("id", id)
      .eq("is_active", true)
      .single();

    if (error) {
      return NextResponse.json(
        { error: "Signature not found" },
        { status: 404 },
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Signature fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch signature" },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const resolvedParams = await params;
    const supabase = await createClient();
    const id = parseInt(resolvedParams.id);

    const body = await request.json();
    const { activate, setRepresentanteSha } = body;

    if (setRepresentanteSha === true) {
      const { data: signature, error: fetchError } = await supabase
        .from("firmas")
        .select("tipo")
        .eq("id", id)
        .single();

      if (fetchError || !signature) {
        return NextResponse.json(
          { error: "Signature not found" },
          { status: 404 },
        );
      }

      // Clear es_representante_sha on all other rows without touching their is_active flag
      await supabase
        .from("firmas")
        .update({
          es_representante_sha: false,
          fecha_actualizacion: new Date().toISOString(),
        })
        .eq("tipo", "representante_sha")
        .neq("id", id);

      const { error: updateError } = await supabase
        .from("firmas")
        .update({
          es_representante_sha: true,
          is_active: true,
          fecha_actualizacion: new Date().toISOString(),
        })
        .eq("id", id);

      if (updateError) throw updateError;

      return NextResponse.json({
        success: true,
        message: "Representante SHA principal actualizado",
      });
    }

    if (typeof activate !== "boolean") {
      return NextResponse.json(
        { error: "activate or setRepresentanteSha field is required" },
        { status: 400 },
      );
    }

    // Update the signature's is_active flag without deactivating other rows
    const updatePayload: Record<string, any> = {
      is_active: activate,
      fecha_actualizacion: new Date().toISOString(),
    };
    if (!activate) {
      updatePayload.es_representante_sha = false;
    }

    const { error: updateError } = await supabase
      .from("firmas")
      .update(updatePayload)
      .eq("id", id);

    if (updateError) {
      throw updateError;
    }

    return NextResponse.json({
      success: true,
      message: activate
        ? "Signature activated successfully"
        : "Signature deactivated successfully",
    });
  } catch (error) {
    console.error("Signature patch error:", error);
    return NextResponse.json(
      { error: "Failed to update signature" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const resolvedParams = await params;
    const supabase = await createClient();
    const id = parseInt(resolvedParams.id);

    // First, get signature record to check if it exists and get its type and image path
    const { data: signature, error: fetchError } = await supabase
      .from("firmas")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchError || !signature) {
      return NextResponse.json(
        { error: "Signature not found" },
        { status: 404 },
      );
    }

    // If it's a facilitator signature, clear firma_id from facilitador
    if (signature.tipo === "facilitador") {
      const { error: facilitatorUpdateError } = await supabase
        .from("facilitadores")
        .update({
          firma_id: null,
          fecha_actualizacion: new Date().toISOString(),
        })
        .eq("firma_id", id);

      if (facilitatorUpdateError) {
        console.error(
          "Error updating facilitator to remove signature ID:",
          facilitatorUpdateError,
        );
        // Don't fail the operation, but log the error
      }
    }

    // Hard delete: remove the record from the database
    const { error: deleteError } = await supabase
      .from("firmas")
      .delete()
      .eq("id", id);

    if (deleteError) {
      throw deleteError;
    }

    // Delete the physical image file from public/signatures directory
    try {
      const publicDir = process.cwd();
      const imagePath = join(
        publicDir,
        "public",
        "signatures",
        signature.url_imagen.split("/").pop() || "",
      );
      await unlink(imagePath);
    } catch (fileError) {
      console.error("Error deleting signature image file:", fileError);
      // Don't fail the operation if file deletion fails
    }

    return NextResponse.json({
      success: true,
      message: "Signature deleted successfully",
    });
  } catch (error) {
    console.error("Signature delete error:", error);
    return NextResponse.json(
      { error: "Failed to delete signature" },
      { status: 500 },
    );
  }
}
