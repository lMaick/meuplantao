import type { Metadata } from "next";
import { safeNext } from "@/lib/auth/redirect";
import Link from "next/link";
import { AuthForm } from "@/lib/auth/auth-forms";
import { SESSION_EXPIRED_MESSAGE } from "@/lib/auth/jwt-recovery";
import { getCanonicalOrigin } from "@/lib/config/site-url";

export const metadata: Metadata = {
  title: "Login | MeuPlantão",
  description: "Entre para acompanhar seus plantões.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; reason?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const authOrigin = getCanonicalOrigin();
  const authError = params.error === "oauth" ? "Não foi possível concluir o acesso. Tente novamente." : params.error === "configuration" ? "O acesso está temporariamente indisponível. Tente novamente mais tarde." : null;
  return <main className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-8"><section className="w-full max-w-md space-y-6 rounded-xl border bg-background p-6 shadow-sm sm:p-8"><div className="space-y-2 text-center"><p className="text-sm font-semibold text-primary">MeuPlantao</p><h1 className="text-2xl font-semibold tracking-tight">Bem-vindo de volta</h1><p className="text-sm text-muted-foreground">Entre para acompanhar seus plantões.</p></div>{params.reason === "session-expired" && <p role="status" className="text-sm text-muted-foreground">{SESSION_EXPIRED_MESSAGE}</p>}{authError && <p role="alert" className="text-sm text-destructive">{authError}</p>}<AuthForm mode="login" next={next} authOrigin={authOrigin} /><p className="text-center text-sm text-muted-foreground">Ainda não tem uma conta? <Link href={`/cadastro?next=${encodeURIComponent(next)}`} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center font-medium text-foreground underline underline-offset-4">Cadastre-se</Link></p><nav aria-label="Informações públicas" className="flex flex-wrap justify-center gap-x-4 gap-y-2 border-t pt-4 text-xs text-muted-foreground"><Link href="/privacidade" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">Privacidade</Link><Link href="/termos" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">Termos</Link><Link href="/suporte" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center underline underline-offset-4">Suporte</Link></nav></section></main>;
}
