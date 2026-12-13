"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { updateReferralAccess } from "./actions";

const input = "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm";

export function AdjustmentForm({ requestId, bonusId }: { requestId: string; bonusId?: string }) {
  const [state, submit, pending] = useActionState(updateReferralAccess, { message: "", error: false });
  const key = bonusId ?? "manual";

  return (
    <form action={submit} className="space-y-3" aria-busy={pending}>
      <input name="requestId" type="hidden" value={state.nextRequestId ?? requestId} />
      {bonusId ? <input name="bonusId" type="hidden" value={bonusId} /> : (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <div className="space-y-1">
            <label htmlFor={"email-" + key} className="text-sm font-medium">E-mail da conta</label>
            <input id={"email-" + key} name="email" className={input} type="email" maxLength={320} required />
          </div>
          <div className="space-y-1">
            <label htmlFor={"days-" + key} className="text-sm font-medium">Dias</label>
            <input id={"days-" + key} name="days" className={input} type="number" min={1} max={365} required />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <label htmlFor={"reason-" + key} className="text-sm font-medium">Motivo</label>
        <input id={"reason-" + key} name="reason" className={input} minLength={3} maxLength={300} required />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="operation"
          value={bonusId ? "keep" : "add"}
          className="min-h-11 bg-[#006b37] text-white hover:bg-[#00592f] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
          disabled={pending}
        >
          {bonusId ? "Manter bônus" : "Somar dias"}
        </Button>
        <Button type="submit" name="operation" value="remove" variant="outline" className="min-h-11" disabled={pending}>
          {bonusId ? "Retirar dias disponíveis" : "Remover dias extras"}
        </Button>
      </div>
      {state.message && (
        <p role={state.error ? "alert" : "status"} className={state.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {state.message}
        </p>
      )}
    </form>
  );
}
