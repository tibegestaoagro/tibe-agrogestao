"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import Sidebar, { type NavItem } from "@/components/layout/sidebar";
import BillingBanner from "@/components/billing/billing-banner";
import PropertySelector, { type PropertyOption } from "@/components/layout/property-selector";
import UserMenu from "@/components/layout/user-menu";
import LojaDoTopoSeletor from "@/components/emporio/loja-do-topo-seletor";
import { seletorDeLojaVale } from "@/lib/emporio/loja-do-topo";
import type { BillingAccess } from "@/lib/billing-access";

/**
 * Casca do dashboard (sidebar + header + conteúdo). Extraído de
 * (dashboard)/layout.tsx pra virar client component: precisa de estado pra
 * abrir/fechar o menu no celular, já que o painel é usado majoritariamente
 * pelo WhatsApp/celular, não desktop.
 *
 * Briefing de layout (`briefing-novo-layout.md` (no histórico do git)): seletor de
 * propriedade e menu de conta (Perfil/Minha senha/Sair) no topo, seção 12;
 * nome do tenant/usuário e os atalhos de senha/logout continuam TAMBÉM no
 * rodapé da sidebar (Fase 1): os dois elementos coexistem no mockup.
 */
export default function DashboardShell({
  navItems,
  tenantName,
  userName,
  roleLabel,
  billingAccess,
  archived,
  properties,
  activePropertyId,
  lojaDoTopo,
  children,
}: {
  navItems: NavItem[];
  tenantName: string;
  userName: string;
  roleLabel: string;
  billingAccess: BillingAccess;
  archived: boolean;
  properties: PropertyOption[];
  activePropertyId: string | null;
  /** Só existe com o Empório liberado: as lojas ao alcance e a do cookie ("" = Todas). */
  lojaDoTopo?: { lojas: { id: string; name: string }[]; lojaDoCookie: string };
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Fecha a gaveta ao navegar. Ajuste durante o render, e nao efeito: com
  // efeito, o React pintava a tela nova com a gaveta ainda aberta e so entao
  // fechava, causando um piscar. Este e o padrao que a documentacao do React
  // chama de "ajustar estado quando uma prop muda".
  const [pathAnterior, setPathAnterior] = useState(pathname);
  if (pathAnterior !== pathname) {
    setPathAnterior(pathname);
    setMobileOpen(false);
  }

  return (
    <div className="flex min-h-screen bg-superficie-afundada">
      <Sidebar
        navItems={navItems}
        tenantName={tenantName}
        userName={userName}
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <BillingBanner access={billingAccess} archived={archived} />
        <header className="flex print:hidden items-center gap-3 border-b border-borda bg-superficie px-4 py-3 md:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-texto-discreto hover:bg-superficie-afundada focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria md:hidden"
            aria-label="Abrir menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          {/* No Empório a propriedade da fazenda não se aplica: o seletor sai. */}
          {!(pathname === "/emporio" || pathname.startsWith("/emporio/")) && (
            <PropertySelector properties={properties} activePropertyId={activePropertyId} />
          )}
          {/* No lugar dele, a loja: só nas telas que filtram por loja e só com mais de uma. */}
          {lojaDoTopo && seletorDeLojaVale(pathname) && lojaDoTopo.lojas.length > 1 && (
            <LojaDoTopoSeletor lojas={lojaDoTopo.lojas} lojaDoCookie={lojaDoTopo.lojaDoCookie} />
          )}
          <div className="min-w-0 flex-1" />
          <UserMenu userName={userName} roleLabel={roleLabel} />
        </header>
        <main className="flex-1 p-4 md:p-6 print:p-0">{children}</main>
      </div>
    </div>
  );
}
