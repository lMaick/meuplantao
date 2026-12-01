"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { ShiftCalendar } from "@/components/shifts/shift-calendar";
import { Button } from "@/components/ui/button";
import { CalendarSkeleton } from "@/components/ui/skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { listPlaces, type Place } from "@/lib/places";
import { listShifts, type Shift } from "@/lib/shifts";
import { getCachedResource } from "@/lib/cache/data-cache";

export default function CalendarPage() {
  const [data, setData] = useState<{ places: Place[]; shifts: Shift[] } | null>(() => {
    const places = getCachedResource<Place[]>("places");
    const shifts = getCachedResource<Shift[]>("shifts");
    return places !== null && shifts !== null ? { places, shifts } : null;
  });
  const hasInitialDataRef = useRef(data !== null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(data === null);

  async function load({ background = false, force = false }: { background?: boolean; force?: boolean } = {}) {
    if (!background) setLoading(true);
    setError(false);
    try {
      const [places, shifts] = await Promise.all([listPlaces({ force }), listShifts({ force })]);
      setData({ places, shifts });
    } catch {
      if (!background) setError(true);
    } finally {
      if (!background) setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load({ background: hasInitialDataRef.current });
    });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <CalendarSkeleton />;
  }

  if (error || !data) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <EmptyState
          icon={AlertCircle}
          title="Erro ao carregar calendário"
          description="Não foi possível carregar seus plantões e locais de trabalho. Verifique sua conexão e tente novamente."
          action={
            <Button onClick={() => void load({ force: true })} variant="default">
              Tentar novamente
            </Button>
          }
        />
      </main>
    );
  }

  return <ShiftCalendar initialShifts={data.shifts} places={data.places} />;
}
