"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { NICKNAME_METADATA_KEY, nicknameFromMetadata, normalizeNickname } from "./nickname";

/**
 * Nome da saudação, lido da sessão já carregada (sem ir ao servidor) e
 * atualizado quando o login muda ou o nome é salvo.
 */
export function useNickname(): string | null {
  const [nickname, setNickname] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setNickname(nicknameFromMetadata(data.session?.user?.user_metadata));
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setNickname(nicknameFromMetadata(session?.user?.user_metadata));
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return nickname;
}

/** Salva o nome na conta. Devolve a mensagem de erro, ou `null` se deu certo. */
export function useSaveNickname() {
  return useCallback(async (value: string): Promise<string | null> => {
    const nickname = normalizeNickname(value);
    const { error } = await createClient().auth.updateUser({ data: { [NICKNAME_METADATA_KEY]: nickname } });
    return error ? "Não foi possível salvar o nome agora. Tente de novo." : null;
  }, []);
}
