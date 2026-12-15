import { redirect } from "next/navigation";
import {
  getClienteQrContext,
  getClienteSession,
} from "@/app/actions/cliente-portal";
import { ClienteLoginForm } from "@/app/portal/cliente/login/login-form";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Acceso al Portal de Clientes | SHA de Venezuela",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ClienteQrAccessPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [qrContext, session] = await Promise.all([
    getClienteQrContext(token),
    getClienteSession(),
  ]);

  // If the client already holds an active session matching this QR credential,
  // send them straight to their portal dashboard without asking for password again.
  if (qrContext.valid && session && session.username === qrContext.username) {
    redirect("/portal/cliente/dashboard");
  }

  // If QR is invalid/disabled but they already have a valid session, still allow dashboard
  if (!qrContext.valid && session) {
    return (
      <ClienteLoginForm
        branding={{
          qrErrorMessage:
            "Este enlace QR no está activo o fue renovado. Ingresa con tus credenciales o vuelve a tu sesión actual.",
          existingSessionUsername: session.username,
        }}
      />
    );
  }

  if (!qrContext.valid) {
    return (
      <ClienteLoginForm
        branding={{
          qrErrorMessage:
            "Este enlace QR no es válido o fue desactivado. Ingresa tus credenciales manualmente o solicita un nuevo código.",
        }}
      />
    );
  }

  return (
    <ClienteLoginForm
      branding={{
        prefilledUsername: qrContext.username,
        displayName: qrContext.display_name,
        companyName: qrContext.empresa_nombre,
        logoUrl: qrContext.logo_url,
        existingSessionUsername: session?.username ?? null,
      }}
    />
  );
}
