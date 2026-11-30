"use client";

import { useEffect, useState } from "react";
import { listContacts, type Contact } from "@/lib/contacts";
import { listPlaces, type Place } from "@/lib/places";
import { listShifts, type Shift } from "@/lib/shifts";
import { listObligations, type Obligation } from "@/lib/obligations";
import { getCachedResource } from "@/lib/cache/data-cache";
import { HistorySkeleton } from "@/components/ui/skeletons";
import HistoryView from "./history-view";

export default function HistoricoPage() {
  const [initialCache] = useState(() => {
    const s = getCachedResource<Shift[]>("shifts");
    const p = getCachedResource<Place[]>("places");
    const o = getCachedResource<Obligation[]>("obligations");
    const c = getCachedResource<Contact[]>("contacts");
    const ready = s !== null && p !== null && o !== null && c !== null;
    return { s, p, o, c, ready };
  });

  const [shifts, setShifts] = useState<Shift[]>(initialCache.s ?? []);
  const [places, setPlaces] = useState<Place[]>(initialCache.p ?? []);
  const [obligations, setObligations] = useState<Obligation[]>(initialCache.o ?? []);
  const [contacts, setContacts] = useState<Contact[]>(initialCache.c ?? []);
  const [loading, setLoading] = useState(!initialCache.ready);

  useEffect(() => {
    let active = true;
    Promise.all([
      listShifts(),
      listPlaces(),
      listObligations(),
      listContacts(),
    ])
      .then(([s, p, o, c]) => {
        if (!active) return;
        setShifts(s);
        setPlaces(p);
        setObligations(o);
        setContacts(c);
      })
      .catch((err) => {
        console.error("Erro ao carregar histórico:", err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <HistorySkeleton />;
  }

  return (
    <HistoryView
      shifts={shifts}
      places={places}
      obligations={obligations}
      contacts={contacts}
    />
  );
}

