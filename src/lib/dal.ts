import { createClient } from "@/lib/supabase/client";
import { createJwtRecovery, SESSION_EXPIRED_MESSAGE } from "@/lib/auth/jwt-recovery";
import { clearDataCache, setCacheUser } from "./cache/data-cache";

let recoverSession: ReturnType<typeof createJwtRecovery> | undefined;
let inflightUserId: Promise<string> | undefined;
let authListenerBound = false;

function bindAuthCacheInvalidation(client: ReturnType<typeof createClient>): void {
  if (authListenerBound || typeof window === "undefined") return;
  if (typeof client.auth?.onAuthStateChange !== "function") return;
  authListenerBound = true;
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session?.user?.id) {
      clearDataCache();
      return;
    }
    setCacheUser(session.user.id);
  });
}

async function resolveAuthenticatedUserId(): Promise<string> {
  const client = createClient();
  bindAuthCacheInvalidation(client);

  // Fast-path no navegador: lê a sessão já persistida localmente (0 viagens de rede extras).
  // Cada consulta ao Supabase continua sendo validada no servidor pelo JWT e pelas policies de RLS.
  if (typeof client.auth?.getSession === "function") {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    await throwOnError(sessionError);
    const sessionUserId = sessionData.session?.user?.id;
    if (sessionUserId) {
      setCacheUser(sessionUserId);
      return sessionUserId;
    }
  }

  const { data, error } = await client.auth.getUser();
  await throwOnError(error);
  if (!data.user) {
    clearDataCache();
    throw new Error("Usuário não autenticado.");
  }
  setCacheUser(data.user.id);
  return data.user.id;
}

export async function getAuthenticatedUserId(): Promise<string> {
  // Em chamadas simultâneas (ex.: Promise.all com 5 listas), deduplica em uma única resolução.
  if (!inflightUserId) {
    inflightUserId = resolveAuthenticatedUserId().finally(() => {
      inflightUserId = undefined;
    });
  }
  return inflightUserId;
}

export async function throwOnError(error: { message: string } | null): Promise<void> {
  if (!error) return;
  if (typeof window !== "undefined") {
    recoverSession ??= createJwtRecovery(
      async () => {
        clearDataCache();
        return createClient().auth.signOut({ scope: "local" });
      },
      window.location,
    );
    if (await recoverSession(error)) throw new Error(SESSION_EXPIRED_MESSAGE);
  }
  throw error instanceof Error ? error : new Error(error.message, { cause: error });
}
