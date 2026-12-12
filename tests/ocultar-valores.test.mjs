import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

const layout = read("src/app/layout.tsx");
const css = read("src/app/globals.css");
const toggle = read("src/components/privacy/hide-values-toggle.tsx");

const scriptSource = /const hideValuesScript = `([\s\S]*?)`;/.exec(layout)?.[1];

function runScript(stored, { throws = false } = {}) {
  const attrs = new Map();
  const context = {
    localStorage: {
      getItem(key) {
        if (throws) throw new Error("bloqueado");
        return key === "mp_ocultar_valores" ? stored : null;
      },
    },
    document: {
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        getAttribute: (k) => attrs.get(k) ?? null,
      },
    },
  };
  vm.runInNewContext(scriptSource, context);
  return attrs;
}

test("o script do <head> liga o atributo só quando a preferência é 1", () => {
  assert.ok(scriptSource, "hideValuesScript precisa existir em layout.tsx");
  assert.equal(runScript("1").get("data-ocultar-valores"), "true");
  assert.equal(runScript("0").has("data-ocultar-valores"), false);
  assert.equal(runScript(null).has("data-ocultar-valores"), false);
  assert.equal(runScript("qualquer").has("data-ocultar-valores"), false);
});

test("o script não quebra quando o localStorage está bloqueado", () => {
  assert.doesNotThrow(() => runScript("1", { throws: true }));
  assert.equal(runScript("1", { throws: true }).has("data-ocultar-valores"), false);
});

test("o script roda no <head>, junto dos outros", () => {
  const head = /<head>([\s\S]*?)<\/head>/.exec(layout)?.[1] ?? "";
  assert.match(head, /hideValuesScript/);
});

test("o CSS oculta de imediato, bloqueia seleção e mostra apenas a máscara", () => {
  const rule = /html\[data-ocultar-valores="true"\] \.valor-sensivel\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /visibility:\s*hidden/);
  assert.match(rule, /user-select:\s*none/);
  assert.match(rule, /transition:\s*none/);
  assert.match(css, /\.valor-sensivel::after\s*\{[^}]*content: "R\$ ••••";[^}]*visibility: visible/);
});

test("o botão liga e desliga o atributo, grava no localStorage e tem acessibilidade", () => {
  assert.match(toggle, /^"use client";/);
  assert.match(toggle, /useSyncExternalStore/);
  assert.match(toggle, /Eye, EyeOff/);
  assert.match(toggle, /aria-pressed=\{hidden\}/);
  assert.match(toggle, /"Mostrar valores" : "Ocultar valores"/);
  assert.match(toggle, /setAttribute\(ATTRIBUTE, "true"\)/);
  assert.match(toggle, /removeAttribute\(ATTRIBUTE\)/);
  assert.match(toggle, /next \? "1" : "0"/);
  assert.match(toggle, /mp_ocultar_valores/);
  assert.match(toggle, /size-11/);
  assert.match(toggle, /rounded-xl border/);
  assert.match(toggle, /bg-background/);
});

test("o botão fica no topo do celular (antes do diamante) e no menu lateral do computador", () => {
  const shell = read("src/components/ui/app-shell.tsx");
  const header = shell.match(/<header[\s\S]*?<\/header>/)?.[0] ?? "";
  assert.match(header, /<HideValuesToggle \/>\s*<\/span>\s*<SubscriptionDiamond \/>/);
  const aside = shell.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? "";
  assert.match(aside, /<HideValuesToggle /);
});

const marked = [
  "src/components/alerts/alerts-list.tsx",
  "src/components/dashboard/dashboard-alerts.tsx",
  "src/components/payments/payments-page.tsx",
  "src/app/historico/history-view.tsx",
  "src/app/calendario/plantao/[id]/page.tsx",
  "src/components/shifts/shift-calendar.tsx",
  "src/lib/places/places-page.tsx",
  "src/components/ui/primitives.tsx",
];

for (const file of marked) {
  test(`${file} marca os valores em reais com valor-sensivel`, () => {
    assert.match(read(file), /valor-sensivel/);
  });
}

test("Money marca o próprio valor", () => {
  const primitives = read("src/components/ui/primitives.tsx");
  const money = /export function Money[\s\S]*?\n}\n/.exec(primitives)?.[0] ?? "";
  assert.match(money, /className="valor-sensivel"/);
});

test("todo format em BRL das telas marcadas fica perto de um valor-sensivel", () => {
  for (const file of marked.filter((f) => !f.endsWith("primitives.tsx"))) {
    const lines = read(file).split("\n");
    lines.forEach((line, i) => {
      if (!/(money|brl|moneyWhole|moneyCents)\.format\(|formatMoneyShort\(|Intl\.NumberFormat\("pt-BR", \{ style: "currency", currency: "BRL" \}\)\.format/.test(line)) return;
      // textos de confirmação, erro e aria-label são strings, sem elemento para borrar.
      // <option> nativo também não aceita blur.
      if (/confirm\(|aria-label=|setModalError|^function |^\s*return Number\.isInteger|: formatMoneyShort\(/.test(line) || /<option/.test(lines[i - 1])) return;
      const window = lines.slice(Math.max(0, i - 9), i + 1).join("\n");
      assert.match(window, /valor-sensivel|sensitive: /, `${file}:${i + 1} mostra dinheiro sem valor-sensivel`);
    });
  }
});

test("campos de digitação, assinatura, CSV e WhatsApp não usam valor-sensivel", () => {
  for (const file of [
    "src/components/subscription/plan-period-selector.tsx",
    "src/components/subscription/subscription-card.tsx",
    "src/lib/exports/extrato-csv.ts",
    "src/lib/contacts/whatsapp.ts",
  ]) {
    assert.doesNotMatch(read(file), /valor-sensivel/, file);
  }
  for (const file of marked) {
    const source = read(file);
    assert.doesNotMatch(source, /<(input|Input|textarea|Textarea|select|Select)\b[^>]*valor-sensivel/, file);
  }
});

test("o cancelamento privado mostra a orientação no próprio pagamento antes de qualquer confirmação", () => {
  const detail = read("src/app/calendario/plantao/[id]/page.tsx");
  const action = detail.split("async function cancelPaymentAction")[1].split("if (!confirm(")[0];
  assert.match(action, /if \(valuesHidden\) \{\s*setCancelHintId\(payment\.id\);\s*return;/);
  assert.doesNotMatch(action, /removePayment|brl\.format|setMessage/);
  const row = detail.split("detail.payments.map((p) => (")[1].split("<PaymentReceipt")[0];
  assert.match(row, /valuesHidden && cancelHintId === p\.id &&/);
  assert.match(row, /aria-describedby=.*"cancel-payment-hint"/);
  assert.match(row, /ref=\{scrollToCancelHint\}/);
  assert.match(detail.split("export default function ShiftDetailPage")[0], /function scrollToCancelHint[\s\S]*?scrollIntoView\(\{ block: "nearest" \}\)/);
  assert.match(row, /<HideValuesToggle \/>/);
  assert.match(row, /id="cancel-payment-hint" role="status"/);
});

test("modo privado exige ação explícita nos dois formulários antes de receber", () => {
  const page = read("src/components/payments/payments-page.tsx");
  assert.match(page, /hideInline = valuesHidden && revealed !== "inline"/);
  assert.match(page, /hideModal = valuesHidden && revealed !== "modal"/);
  assert.match(page, /hideInline \? \([\s\S]*?Mostrar valor[\s\S]*?\) : \([\s\S]*?id="inline-amount"/);
  assert.match(page, /hideModal \? \([\s\S]*?Mostrar valor para conferir[\s\S]*?\) : \([\s\S]*?id="modal-amount"/);
  assert.match(page, /if \(hideModal \|\| !modalRow/);
  assert.match(page, /if \(hideInline \|\| inlineSaving\) return/);
});
