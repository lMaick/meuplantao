import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { isTourDone, markTourDone, resetAllTours, tourKey, TOUR_PREFIX, WELCOME_ID } from "../src/lib/tour/storage.ts";
import { TOURS } from "../src/lib/tour/steps.ts";

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

/** Armazenamento em memória com a mesma interface do localStorage. */
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

test("guia nova ainda não foi vista; depois de marcar, fica vista", () => {
  const storage = memoryStorage();
  assert.equal(isTourDone(storage, "inicio"), false);
  markTourDone(storage, "inicio");
  assert.equal(isTourDone(storage, "inicio"), true);
  assert.equal(isTourDone(storage, "agenda"), false);
});

test("chave usa o prefixo próprio e a versão", () => {
  assert.ok(tourKey("inicio").startsWith(TOUR_PREFIX));
  assert.match(tourKey("inicio"), /:v\d+$/);
});

test("rever as dicas apaga só as marcas das dicas, não outros dados do app", () => {
  const storage = memoryStorage({
    "meuplantao:onboarding-dismissed": "true",
    "meuplantao-theme": "dark",
  });
  markTourDone(storage, "inicio");
  markTourDone(storage, WELCOME_ID);
  resetAllTours(storage);
  assert.equal(isTourDone(storage, "inicio"), false);
  assert.equal(isTourDone(storage, WELCOME_ID), false);
  assert.equal(storage.getItem("meuplantao:onboarding-dismissed"), "true");
  assert.equal(storage.getItem("meuplantao-theme"), "dark");
});

test("sem armazenamento ou com erro, não insiste em mostrar as dicas", () => {
  assert.equal(isTourDone(null, "inicio"), true);
  const broken = {
    length: 0,
    key: () => null,
    getItem: () => {
      throw new Error("bloqueado");
    },
    setItem: () => {
      throw new Error("bloqueado");
    },
    removeItem: () => {},
  };
  assert.equal(isTourDone(broken, "inicio"), true);
  assert.doesNotThrow(() => markTourDone(broken, "inicio"));
  assert.doesNotThrow(() => resetAllTours(null));
});

test("cada guia tem passos com título e texto curtos", () => {
  for (const [id, steps] of Object.entries(TOURS)) {
    // "novidades" é a rodada curta de recursos novos para quem já viu as dicas.
    const [min, max] = id === "novidades" ? [1, 3] : [3, 8];
    assert.ok(steps.length >= min && steps.length <= max, `${id}: entre ${min} e ${max} dicas`);
    const targets = new Set();
    for (const step of steps) {
      assert.ok(step.title.length > 0 && step.title.length <= 40, `${id}/${step.target}: título curto`);
      assert.ok(step.body.length > 0 && step.body.length <= 160, `${id}/${step.target}: texto curto`);
      assert.ok(!targets.has(step.target), `${id}: alvo repetido ${step.target}`);
      targets.add(step.target);
    }
  }
});

test("todo alvo das dicas existe marcado com data-tour no código das telas", () => {
  const sources = [
    "src/components/ui/app-shell.tsx",
    "src/components/dashboard/dashboard.tsx",
    "src/components/finance/finance-filters.tsx",
    "src/components/shifts/shift-calendar.tsx",
    "src/components/payments/payments-page.tsx",
    "src/components/subscription/subscription-diamond.tsx",
  ]
    .map(read)
    .join("\n");
  for (const steps of Object.values(TOURS)) {
    for (const step of steps) {
      const literal = sources.includes(`data-tour="${step.target}"`);
      const viaMenuList = sources.includes(`tour: "${step.target}"`);
      assert.ok(literal || viaMenuList, `alvo sem marcação: ${step.target}`);
    }
  }
});

test("as telas montam a guia certa e a tela Início monta as boas-vindas", () => {
  assert.match(read("src/components/shifts/shift-calendar.tsx"), /<PageTour id="agenda" steps=\{TOURS\.agenda\}/);
  assert.match(read("src/components/payments/payments-page.tsx"), /<PageTour id="receber" steps=\{TOURS\.receber\}/);
  assert.match(read("src/components/dashboard/dashboard.tsx"), /<DashboardGuide /);
  assert.match(read("src/app/configuracoes/page.tsx"), /<RestartToursButton \/>/);
});

test("a guia é acessível: diálogo, Esc para sair, foco preso e menos movimento", () => {
  const tour = read("src/components/tour/page-tour.tsx");
  assert.match(tour, /role="dialog"/);
  assert.match(tour, /aria-modal="true"/);
  assert.match(tour, /"Escape"/);
  assert.match(tour, /useFocusTrap\(/);
  assert.match(tour, /min-h-\[44px\]/);
  // Rolagem sempre instantânea (a suave não funciona com o overflow do globals.css).
  assert.match(tour, /scrollIntoView\(\{ block: "center", behavior: "auto" \}\)/);
  const css = read("src/app/globals.css");
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*\.motion-tour-in/);
});

test("as dicas não guardam nada fora do aparelho nem em cookie", () => {
  for (const file of [
    "src/lib/tour/storage.ts",
    "src/components/tour/page-tour.tsx",
    "src/components/tour/welcome-flow.tsx",
    "src/components/tour/dashboard-guide.tsx",
    "src/components/tour/restart-tours-button.tsx",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /document\.cookie/, file);
    assert.doesNotMatch(source, /supabase|fetch\(/i, file);
  }
});
