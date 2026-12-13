import type { Metadata } from "next";
import PortalFooter from "@/components/PortalFooter";
import { getClienteSession, logoutCliente } from "@/app/actions/cliente-portal";
import { toTitleCase } from "@/utils/string-utils";
import { ClientePortalShell } from "./cliente-portal-shell";

export const metadata: Metadata = {
  title: "Portal de Clientes",
  description:
    "Acceso al portal de clientes de SHA de Venezuela. Consulta tus certificados, carnets, renovaciones e informes técnicos.",
  openGraph: {
    title: "Portal de Clientes | SHA de Venezuela",
    description:
      "Acceso al portal de clientes de SHA de Venezuela para consultar certificados, carnets e informes técnicos.",
  },
};

export default async function ClientePortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getClienteSession();
  const rawUserName = session?.display_name || session?.username || undefined;
  const displayName = rawUserName ? toTitleCase(rawUserName) : undefined;

  return (
    <ClientePortalShell
      displayName={displayName}
      empresaNombre={session?.empresa_nombre}
      logoUrl={session?.logo_url}
      footer={<PortalFooter />}
      onLogout={async () => {
        "use server";
        await logoutCliente();
      }}
    >
      {children}
    </ClientePortalShell>
  );
}
