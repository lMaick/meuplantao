import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isReferralProgramEnabled, REFERRAL_COOKIE, referralToken } from "@/lib/referrals/config";
import { safeNext } from "@/lib/auth/redirect";
import Link from "next/link";
import { AuthForm } from "@/lib/auth/auth-forms";
import { getCanonicalOrigin } from "@/lib/config/site-url";

export const metadata: Metadata = {
  title: "Criar Conta | MeuPlantão",
  description: "Organize seus plantões em um só lugar.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CadastroPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safeNext((await searchParams).next);
  const authOrigin = getCanonicalOrigin();
  const invite = isReferralProgramEnabled() ? referralToken((await cookies()).get(REFERRAL_COOKIE)?.value) : null;
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-8">
      <section className="w-full max-w-md space-y-6 rounded-xl border bg-background p-6 shadow-sm sm:p-8">
        <div className="space-y-2 text-center">
          <p className="text-sm font-semibold text-primary">MeuPlantão</p>
          <h1 className="text-2xl font-semibold tracking-tight">Crie sua conta</h1>
          <p className="text-sm text-muted-foreground">Organize seus plantões em um só lugar.</p>
        </div>
        <AuthForm mode="signup" next={next} authOrigin={authOrigin} referralInvite={invite} />
        <p className="text-center text-xs text-muted-foreground leading-relaxed">
          Ao criar sua conta, você concorda com nossos{" "}
          <Link href="/termos" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center font-medium text-foreground underline underline-offset-4">
            Termos de Uso
          </Link>{" "}
          e{" "}
          <Link href="/privacidade" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center font-medium text-foreground underline underline-offset-4">
            Política de Privacidade
          </Link>
          .
        </p>
        <p className="text-center text-sm text-muted-foreground">
          Já tem uma conta?{" "}
          <Link
            href={`/login?next=${encodeURIComponent(next)}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center font-medium text-foreground underline underline-offset-4"
          >
            Entrar
          </Link>
        </p>
        <nav
          aria-label="Informações públicas"
          className="flex flex-wrap justify-center gap-x-4 gap-y-2 border-t pt-4 text-xs text-muted-foreground"
        >
          <Link href="/privacidade" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">
            Privacidade
          </Link>
          <Link href="/termos" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">
            Termos
          </Link>
          <Link href="/suporte" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">
            Suporte
          </Link>
        </nav>
      </section>
    </main>
  );
}
