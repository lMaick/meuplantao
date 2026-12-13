"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  CircleDollarSign,
  Clock3,
  Contact,
  Gift,
  House,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Settings,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { LogoutButton } from "@/lib/auth/logout-button";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { TrialBadge, SubscriptionDiamond, PaywallModal } from "@/components/subscription";
import { SubscriptionProvider, useSubscription, canCreateShift } from "@/lib/subscription";
import { useIsTwa } from "@/lib/twa/use-is-twa";
import { HideValuesToggle } from "@/components/privacy/hide-values-toggle";
import { ProfileAvatar } from "@/components/preferences/profile-photo";
import { useProfilePhoto } from "@/lib/preferences/use-preferences";
import { greetingName } from "@/lib/profile/nickname";
import { useNickname } from "@/lib/profile/use-nickname";

const primary = [
  { href: "/dashboard", label: "Início", short: "Início", icon: House },
  { href: "/calendario", label: "Agenda", short: "Agenda", icon: CalendarDays },
  { href: "/pagamentos", label: "A Receber", short: "Receber", icon: CircleDollarSign, tour: "nav-receber" },
  { href: "/historico", label: "Histórico", short: "Histórico", icon: Clock3 },
];

const secondary = [
  { href: "/locais", label: "Locais de Trabalho", icon: MapPin },
  { href: "/contatos", label: "Contatos e Escalas", icon: Contact },
  { href: "/perfil", label: "Meu Perfil", icon: UserRound },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];

const BRAND_LOGO_SRC = "/brand/meuplantao-simbolo-oficial.png";

/**
 * BrandLogo (MAI-115): lockup único do símbolo oficial + texto + pulso de status.
 * Usado de forma consistente na sidebar desktop, no header mobile e no drawer,
 * com `shrink-0` para nunca desaparecer/comprimir no resize.
 */
function BrandLogo({
  size = "md",
  label = "MeuPlantão",
  showStatus = true,
  priority = false,
}: {
  size?: "sm" | "md";
  label?: string;
  showStatus?: boolean;
  priority?: boolean;
}) {
  const markSize = size === "sm" ? "size-8" : "size-9";
  const pixels = size === "sm" ? 32 : 36;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white shadow-md shadow-emerald-500/20 ring-1 ring-border/60",
          markSize
        )}
      >
        <Image
          src={BRAND_LOGO_SRC}
          alt="MeuPlantão"
          width={pixels}
          height={pixels}
          sizes={`${pixels}px`}
          className={cn(markSize, "object-contain")}
          priority={priority}
        />
      </span>
      <span className="flex shrink-0 items-center gap-1.5 font-bold tracking-tight text-foreground">
        {label}
        {showStatus && (
          <span className="size-1.5 shrink-0 rounded-full bg-emerald-500 inline-block" aria-hidden="true" />
        )}
      </span>
    </span>
  );
}

/** "Bom dia" / "Boa tarde" / "Boa noite" pelo relógio do aparelho. */
export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return "Boa noite";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** "Dom, 29 de nov" (curto para caber ao lado de 3 botões no celular) */
export function headerDateLabel(date: Date): string {
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", "");
  const rest = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(date).replace(".", "");
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${rest}`;
}

const subscribeMinute = (onChange: () => void) => {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
};
const minuteSnapshot = () => Math.floor(Date.now() / 60_000);
const serverMinuteSnapshot = () => null;

/**
 * Saudação e data do topo no celular. No servidor não há relógio do aparelho:
 * renderiza vazio e preenche no cliente (sem erro de hidratação).
 */
function HeaderGreeting() {
  const minute = useSyncExternalStore(subscribeMinute, minuteSnapshot, serverMinuteSnapshot);
  const name = greetingName(useNickname());
  const now = minute === null ? null : new Date(minute * 60_000);
  return (
    <span className="flex min-w-0 flex-col leading-tight">
      <span className="truncate text-xs font-medium text-muted-foreground">
        {now ? `${greetingFor(now)}${name ? `, ${name}` : ""}` : " "}
      </span>
      <span className="truncate text-[1.05rem] font-bold tracking-tight text-foreground">
        {now ? headerDateLabel(now) : "MeuPlantão"}
      </span>
    </span>
  );
}

/** Foto do perfil (se a pessoa escolheu uma) ou o símbolo do MeuPlantão. */
function HeaderMark() {
  const photo = useProfilePhoto();
  const [logoFailed, setLogoFailed] = useState(false);
  if (photo || logoFailed) return <ProfileAvatar photo={photo} className="size-9 shrink-0 ring-2 ring-primary/30" />;
  return (
    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white shadow-md shadow-emerald-500/20 ring-1 ring-border/60">
      <Image src={BRAND_LOGO_SRC} onError={() => setLogoFailed(true)} alt="" width={36} height={36} sizes="36px" className="size-9 object-contain" priority />
    </span>
  );
}

export function AppShell({ children, referralsEnabled = false }: { children: ReactNode; referralsEnabled?: boolean }) {
  return (
    <SubscriptionProvider>
      <Suspense fallback={<>{children}</>}>
        <AppShellInner referralsEnabled={referralsEnabled}>{children}</AppShellInner>
      </Suspense>
    </SubscriptionProvider>
  );
}

function AppShellInner({ children, referralsEnabled }: { children: ReactNode; referralsEnabled: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isTwa = useIsTwa();
  const managementLinks = referralsEnabled && !isTwa
    ? [...secondary, { href: "/indicacoes", label: "Indicar colega", icon: Gift }]
    : secondary;
  const { trial } = useSubscription();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(drawerOpen, drawerRef);

  const blocked = trial ? !canCreateShift(trial) : false;

  // MAI-126: intercepta a rota /calendario?novo=1 quando o trial expirou sem Pro.
  useEffect(() => {
    if (!trial) return;
    if (pathname === "/calendario" && searchParams.get("novo") === "1" && !canCreateShift(trial)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- abre o paywall em resposta à navegação externa (?novo=1)
      setPaywallOpen(true);
    }
  }, [pathname, searchParams, trial]);

  const handleNewShift = (e: { preventDefault: () => void }) => {
    if (blocked) {
      e.preventDefault();
      setPaywallOpen(true);
    }
  };

  const handleNewShiftButton = () => {
    if (blocked) {
      setPaywallOpen(true);
      return;
    }
    if (pathname === "/calendario") router.replace("/calendario?novo=1", { scroll: false });
    else router.push("/calendario?novo=1");
  };

  // Close drawer on Escape key and prevent background scroll when open
  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  if (["/login", "/cadastro"].includes(pathname)) return <>{children}</>;
  if (
    [
      "/",
      "/offline",
      "/esqueci-senha",
      "/redefinir-senha",
      "/privacidade",
      "/termos",
      "/suporte",
      "/descadastrar",
      "/excluir-conta",
    ].includes(pathname)
  ) {
    return <>{children}</>;
  }

  const active = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    // MAI-115: o offset da sidebar (256px) vive como padding no container raiz.
    // O <main> em fluxo normal ocupa exatamente a largura disponível — sem o
    // cálculo quebrado de lg:ml-64 + w-full (100vw + 256px) que cortava a direita.
    <div className="min-h-screen bg-background lg:pl-64">
      {/* Desktop Sidebar (z-30) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/60 bg-card/95 backdrop-blur-md px-4 py-5 lg:flex overflow-y-auto overflow-x-hidden">
        <Link
          href="/dashboard"
          className="mb-3 flex min-w-0 items-center gap-3 px-2 text-lg font-bold tracking-tight text-foreground focus-visible:outline-ring group shrink-0"
        >
          <BrandLogo priority />
        </Link>
        <div className="mb-4 w-full min-w-0 shrink-0 overflow-hidden px-0.5">
          <TrialBadge />
        </div>
        <nav className="flex flex-1 flex-col gap-1.5 min-h-0" aria-label="Navegação principal">
          <Link
            href="/calendario?novo=1"
            replace={pathname === "/calendario"}
            scroll={pathname !== "/calendario"}
            onClick={handleNewShift}
            data-tour="nav-novo"
            aria-label={blocked ? (isTwa ? "Novo plantão (modo leitura)" : "Novo plantão (assinatura necessária)") : "Cadastrar novo plantão"}
            className="mb-3 flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-700/20 transition-all hover:from-emerald-500 hover:to-teal-500 hover:shadow-lg focus-visible:outline-ring active:scale-[0.98]"
          >
            <Plus className="size-4 stroke-[2.5]" />
            Novo plantão
          </Link>
          {primary.map(({ href, label, icon: Icon, tour }) => (
            <Link
              key={href}
              href={href}
              data-tour={tour}
              aria-current={active(href) ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all",
                active(href)
                  ? "bg-primary/10 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              )}
            >
              <Icon className="size-4.5 shrink-0" />
              {label}
            </Link>
          ))}
          <div data-tour="nav-menu" className="flex shrink-0 flex-col gap-1.5">
          <p className="mb-1 mt-5 shrink-0 px-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Gerenciamento
          </p>
          {managementLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              data-twa-hide={href === "/indicacoes" ? "true" : undefined}
              href={href}
              aria-current={active(href) ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all",
                active(href)
                  ? "bg-primary/10 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              )}
            >
              <Icon className="size-4.5 shrink-0" />
              {label}
            </Link>
          ))}
          </div>
          <div className="mt-auto shrink-0 flex items-center gap-2 border-t border-border/80 pt-4 pb-2">
            <div className="flex-1 [&_button]:w-full">
              <LogoutButton />
            </div>
            <HideValuesToggle className="border-transparent bg-transparent" />
            <ThemeToggle compact />
          </div>
        </nav>
      </aside>

      {/* Mobile Top Header (z-20): saudação + data, assinatura (diamante) e menu */}
      <header className="sticky top-0 z-20 flex h-[4.25rem] items-center justify-between gap-3 border-b border-border/60 bg-background/95 px-4 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md lg:hidden">
        <Link
          href="/dashboard"
          aria-label="MeuPlantão, ir para o início"
          className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-foreground"
        >
          <HeaderMark />
          <HeaderGreeting />
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <span data-tour="ocultar-valores" className="inline-flex">
            <HideValuesToggle />
          </span>
          <SubscriptionDiamond />
          <Button
            size="icon"
            variant="ghost"
            aria-label="Abrir menu de opções"
            data-tour="nav-menu"
            className="size-11 min-h-[44px] min-w-[44px] rounded-xl border border-border bg-background text-foreground hover:bg-muted active:bg-muted/80"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
        </div>
      </header>

      {/* Mobile Slide-Out Sheet Drawer (z-50) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs motion-overlay-in transition-opacity duration-300 lg:hidden"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Menu de opções"
        >
          <div
            ref={drawerRef}
            tabIndex={-1}
            className="motion-drawer-in ml-auto flex h-full w-80 max-w-[85vw] flex-col bg-background p-6 shadow-2xl transition-transform duration-300 ease-out pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex min-w-0 items-center justify-between border-b border-border/80 pb-4">
              <div className="flex min-w-0 items-center">
                <BrandLogo size="sm" label="Menu" showStatus={false} />
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Fechar menu"
                className="size-11 min-h-[44px] min-w-[44px] rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setDrawerOpen(false)}
              >
                <X className="size-5" />
              </Button>
            </div>

            <nav className="mt-5 flex flex-1 flex-col overflow-y-auto space-y-1" aria-label="Menu secundário">
              <p className="px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Cadastros & Ajustes
              </p>
              {managementLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  data-twa-hide={href === "/indicacoes" ? "true" : undefined}
                  href={href}
                  onClick={() => setDrawerOpen(false)}
                  aria-current={active(href) ? "page" : undefined}
                  className={cn(
                    "flex min-h-[44px] items-center gap-3.5 rounded-xl px-3.5 py-3 text-sm font-medium transition-colors",
                    active(href)
                      ? "bg-primary/10 font-semibold text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/80"
                  )}
                >
                  <Icon className="size-5 shrink-0" />
                  {label}
                </Link>
              ))}

              <div className="mt-auto border-t border-border/80 pt-4">
                <div className="mb-2 flex min-h-[44px] items-center justify-between gap-3 px-3.5 text-sm font-medium text-muted-foreground">
                  <span>Modo escuro</span>
                  <ThemeToggle compact />
                </div>
                <div className="flex items-center gap-3 px-2 py-1 text-sm text-muted-foreground">
                  <LogOut className="size-5 shrink-0" />
                  <div className="flex-1 [&_button]:min-h-[44px] [&_button]:w-full [&_button]:justify-center">
                    <LogoutButton />
                  </div>
                </div>
              </div>
            </nav>
          </div>
        </div>
      )}

      {/* Main Container (pb-28 lg:pb-8 prevents bottom bar occlusion) */}
      <main className="min-h-screen w-full min-w-0 flex-1 pb-28 lg:pb-8">
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar (z-30): 2 abas, "+" grande no meio, 2 abas */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(4.25rem+env(safe-area-inset-bottom,0px))] grid-cols-5 border-t border-border/60 bg-card/95 px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-[0_-1px_2px_rgba(0,0,0,0.04)] backdrop-blur-md lg:hidden"
        aria-label="Navegação móvel"
      >
        {[primary[0], primary[1], null, primary[2], primary[3]].map((item) => {
          if (item === null) {
            return (
              <Link
                key="novo"
                href="/calendario?novo=1"
                replace={pathname === "/calendario"}
                scroll={pathname !== "/calendario"}
                onClick={handleNewShift}
                data-tour="nav-novo"
                aria-label={blocked ? (isTwa ? "Novo plantão (modo leitura)" : "Novo plantão (assinatura necessária)") : "Cadastrar novo plantão"}
                className="group relative flex h-full min-h-[44px] w-full flex-col items-center justify-start select-none touch-manipulation"
              >
                <span className="-mt-6 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-lg shadow-emerald-700/30 ring-4 ring-background transition-transform group-active:scale-90">
                  <Plus className="size-7 stroke-[2.5]" aria-hidden="true" />
                </span>
                <span className="sr-only">Novo Plantão</span>
              </Link>
            );
          }
          const { href, short, icon: Icon, tour } = item;
          const isActive = active(href);
          return (
            <Link
              key={href}
              href={href}
              data-tour={tour}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "group flex h-full min-h-[44px] w-full flex-col items-center justify-center select-none py-1 px-0.5 text-center touch-manipulation transition-colors",
                isActive
                  ? "font-semibold text-primary"
                  : "text-muted-foreground hover:text-foreground active:text-primary"
              )}
            >
              <div
                className={cn(
                  "grid h-7 w-12 place-items-center rounded-full transition-transform group-active:scale-90",
                  isActive && "bg-primary/15"
                )}
              >
                <Icon
                  className={cn(
                    "size-5 transition-transform",
                    isActive ? "stroke-[2.5]" : "stroke-2"
                  )}
                />
              </div>
              <span className="mt-0.5 max-w-full truncate text-[0.65rem] leading-none tracking-tight">
                {short}
              </span>
            </Link>
          );
        })}
      </nav>
      {/* MAI-126: botão acessível alternativo + Paywall global reativo */}
      <button
        type="button"
        onClick={handleNewShiftButton}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <PaywallModal open={paywallOpen} onClose={() => setPaywallOpen(false)} />
    </div>
  );
}
