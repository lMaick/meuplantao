"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { TWA_HOME_PATH } from "@/lib/twa";
import { useIsTwa } from "@/lib/twa/use-is-twa";

/**
 * No app Android, a página de vendas nunca aparece. Cobre a navegação interna
 * (ex.: logo e "Voltar ao início"), que troca de tela sem recarregar e por isso
 * não passa pelo middleware nem pelo script do `<head>`.
 */
export function TwaHomeRedirect() {
  const isTwa = useIsTwa();
  const router = useRouter();

  useEffect(() => {
    if (isTwa) router.replace(TWA_HOME_PATH);
  }, [isTwa, router]);

  return null;
}
