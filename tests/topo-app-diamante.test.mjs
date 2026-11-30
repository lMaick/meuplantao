import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

describe("Topo do app no celular: saudação, diamante da assinatura e menu", () => {
  const shell = read("src/components/ui/app-shell.tsx");
  const diamond = read("src/components/subscription/subscription-diamond.tsx");
  const provider = read("src/lib/subscription/subscription-provider.tsx");

  test("topo mostra saudação com data, diamante e menu; sem o selo comprido", () => {
    const header = shell.match(/<header[\s\S]*?<\/header>/)?.[0] ?? "";
    assert.match(header, /<HeaderGreeting \/>/);
    assert.match(header, /<SubscriptionDiamond \/>/);
    assert.match(header, /aria-label="Abrir menu de opções"/);
    assert.doesNotMatch(header, /TrialBadgeMobile/, "selo comprido cobria o nome do app");
    assert.match(shell, /function greetingFor\(date: Date\)/);
    assert.match(shell, /useSyncExternalStore\(subscribeMinute, minuteSnapshot, serverMinuteSnapshot\)/,
      "relógio só no cliente, sem erro de hidratação");
  });

  test("falha de leitura mostra 'verificando', nunca teste grátis inventado", () => {
    assert.match(diamond, /if \(!trial \|\| isLoading \|\| isUnconfirmed\) return \{ kind: "checking" \}/);
    for (const file of [
      "src/components/subscription/trial-badge.tsx",
      "src/app/perfil/page.tsx",
      "src/components/subscription/subscription-card.tsx",
    ]) {
      assert.match(read(file), /isUnconfirmed/, `${file} trata o estado não confirmado`);
    }
  });

  test("provider tenta de novo sozinho e relê após login ou volta do segundo plano", () => {
    assert.match(provider, /SUBSCRIPTION_RETRY_DELAYS_MS = \[1500, 4000, 10000, 20000\]/);
    assert.match(provider, /setIsUnconfirmed\(true\)/);
    assert.match(provider, /setIsUnconfirmed\(false\)/);
    assert.match(provider, /onAuthStateChange/);
    assert.match(provider, /event === "SIGNED_IN"/);
    assert.match(provider, /visibilitychange/);
    // Continua fail-closed: falha de auth nunca preserva Pro anterior.
    assert.match(provider, /isSubscriptionAuthFailure\(normalized\)[\s\S]*?setUserId\(null\)/);
  });

  test("no app Android o balão não tem compra, preço nem pagamento externo", () => {
    const code = diamond.replace(/\/\*\*[\s\S]*?\*\//g, ""); // ignora comentários
    assert.doesNotMatch(code, /R\$|Mercado Pago|\bPix\b|preço/i);
    // Único link para a página de assinatura com chamada de compra fica fora da TWA.
    assert.match(diamond, /!isTwa && state\.kind !== "pro" \? \(\s*<Link[\s\S]*?href="\/assinatura"[\s\S]*?data-twa-hide="true"/);
    assert.match(diamond, /href=\{isTwa \? "\/configuracoes" : "\/assinatura"\}/);
    assert.match(diamond, /isTwa \? "Período de avaliação" : "Teste grátis"/);
  });

  test("diamante e balão acessíveis: 44px, rótulo, Escape e toque fora fecham", () => {
    assert.match(diamond, /size-11 min-h-\[44px\] min-w-\[44px\]/);
    assert.match(diamond, /aria-expanded=\{open\}/);
    assert.match(diamond, /e\.key === "Escape"/);
    assert.match(diamond, /pointerdown/);
    assert.match(diamond, /role="dialog"/);
  });
});

test("barra de baixo: Início, Agenda, '+' grande no meio, Receber e Histórico", () => {
  const shell = read("src/components/ui/app-shell.tsx");
  const nav = shell.match(/aria-label="Navegação móvel"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.match(nav, /\[primary\[0\], primary\[1\], null, primary\[2\], primary\[3\]\]/);
  assert.match(nav, /-mt-6 grid size-14 place-items-center rounded-2xl bg-gradient-to-br/);
  assert.match(nav, /data-tour="nav-novo"/);
  assert.match(nav, /onClick=\{handleNewShift\}/, "o '+' respeita o paywall/modo leitura");
});
