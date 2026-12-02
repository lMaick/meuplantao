import { ThemeToggle } from "@/components/theme/theme-toggle";
import { HolidayPrefsFields } from "@/components/preferences/holiday-prefs-fields";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmailAlertsToggle } from "@/components/notifications/email-alerts-toggle";
import { PushAlertsToggle } from "@/components/notifications/push-alerts-toggle";
import { CalendarSyncCard } from "@/components/calendar/calendar-sync-card";
import { SubscriptionCard } from "@/components/subscription";
import { RestartToursButton } from "@/components/tour/restart-tours-button";

interface SettingsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const params = await searchParams;
  const payment = typeof params.payment === "string" ? params.payment : null;
  const paymentId = typeof params.payment_id === "string" ? params.payment_id : null;
  const collectionId = typeof params.collection_id === "string" ? params.collection_id : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-6">
      <PageHeader
        title="Configurações"
        description="Personalize sua experiência e gerencie seu plano no MeuPlantão."
      />

      {/* Subscription & Plan Section */}
      <SubscriptionCard payment={payment} paymentId={paymentId ?? collectionId} />

      <Card className="border-border/60 p-5 shadow-none sm:p-6">
        <h2 className="text-lg font-bold tracking-tight text-foreground">Notificações</h2>
        <div className="mt-5 border-t border-border/80 pt-5">
          <EmailAlertsToggle />
        </div>
        <div className="mt-5 border-t border-border/80 pt-5">
          <PushAlertsToggle />
        </div>
      </Card>

      {/* App Preferences */}
      <Card className="border-border/60 p-5 shadow-none sm:p-6">
        <h2 className="text-lg font-bold tracking-tight text-foreground">Preferências do Sistema</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Ajuste as opções visuais e de interface do aplicativo.
        </p>
        <div className="mt-5 border-t border-border/80 pt-5">
          <ThemeToggle />
        </div>
      </Card>

      <Card id="agenda" className="scroll-mt-24 border-border/60 p-5 shadow-none sm:p-6">
        <h2 className="text-lg font-bold tracking-tight text-foreground">Google Agenda e calendário (.ics)</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Sincronize seus plantões automaticamente no Google Agenda ou baixe o arquivo .ics.
        </p>
        <div className="mt-5 border-t border-border/80 pt-5">
          <CalendarSyncCard />
        </div>
      </Card>

      <Card id="feriados" className="scroll-mt-24 border-border/60 p-5 shadow-none sm:p-6">
        <h2 className="text-lg font-bold tracking-tight text-foreground">Feriados na agenda</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Escolha o seu estado para ver os feriados estaduais. Fica salvo neste aparelho.
        </p>
        <div className="mt-5 border-t border-border/80 pt-5">
          <HolidayPrefsFields />
        </div>
      </Card>

      <Card className="border-border/60 p-5 shadow-none sm:p-6">
        <h2 className="text-lg font-bold tracking-tight text-foreground">Ajuda</h2>
        <div className="mt-5 border-t border-border/80 pt-5">
          <RestartToursButton />
        </div>
      </Card>
    </div>
  );
}
