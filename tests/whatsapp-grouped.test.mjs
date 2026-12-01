import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  buildChargeMessage,
  buildGroupedChargeMessage,
  groupOverdueByPhone,
} from "../src/lib/contacts/whatsapp.ts";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("buildGroupedChargeMessage ordena datas da mais antiga para a mais recente, soma total sem \\u00A0 e não muta entrada", () => {
  const items = [
    { shiftDate: "2026-10-18", placeName: "UPA Norte", balance: 350.2, daysOverdue: 1 },
    { shiftDate: "2026-10-05", placeName: "Hospital X", balance: 1200.1, daysOverdue: 14 },
  ];
  const snapshot = items.map((item) => ({ ...item }));

  const message = buildGroupedChargeMessage({
    responsibleName: "Dr. Carlos",
    items,
  });

  assert.deepEqual(items, snapshot);
  assert.equal(message.includes("\u00A0"), false);
  assert.match(message, /^Olá, Dr\. Carlos! Tudo bem\?/);

  const firstIndex = message.indexOf("05/10 · Hospital X: R$ 1.200,10 (14 dias de atraso)");
  const secondIndex = message.indexOf("18/10 · UPA Norte: R$ 350,20 (1 dia de atraso)");
  assert.ok(firstIndex > 0, "deve incluir o plantão mais antigo");
  assert.ok(secondIndex > firstIndex, "deve listar do mais antigo para o mais recente");
  assert.match(message, /Total em aberto: R\$ 1\.550,30\./);
});

test("buildGroupedChargeMessage com 1 item reutiliza a cobrança unitária e com 0 retorna vazio", () => {
  const single = {
    shiftDate: "2026-10-12",
    placeName: "Hospital X",
    balance: 1200,
    daysOverdue: 15,
  };
  assert.equal(
    buildGroupedChargeMessage({ responsibleName: "Dr. Carlos", items: [single] }),
    buildChargeMessage(single),
  );
  assert.equal(buildGroupedChargeMessage({ responsibleName: "Dr. Carlos", items: [] }), "");
});

test("groupOverdueByPhone agrupa mesmo telefone com formatações diferentes e ignora inválidos/nulos ou unitários", () => {
  const groups = groupOverdueByPhone([
    {
      phone: "(71) 99999-8888",
      responsibleName: "Dr. Carlos",
      shiftDate: "2026-10-12",
      placeName: "Hospital X",
      balance: 800,
      daysOverdue: 10,
    },
    {
      phone: "+55 71 99999-8888",
      responsibleName: "Dr. Carlos",
      shiftDate: "2026-10-02",
      placeName: "Clínica Sul",
      balance: 1200,
      daysOverdue: 20,
    },
    {
      phone: null,
      responsibleName: "Sem Telefone",
      shiftDate: "2026-10-01",
      placeName: "Hospital A",
      balance: 500,
      daysOverdue: 21,
    },
    {
      phone: "123",
      responsibleName: "Telefone Inválido",
      shiftDate: "2026-10-01",
      placeName: "Hospital B",
      balance: 500,
      daysOverdue: 21,
    },
    {
      phone: "11988887777",
      responsibleName: "Apenas Um",
      shiftDate: "2026-10-03",
      placeName: "UPA Centro",
      balance: 900,
      daysOverdue: 19,
    },
    {
      phone: "71999998888",
      responsibleName: "Dr. Carlos",
      shiftDate: "2026-10-05",
      placeName: "Quitado",
      balance: 0,
      daysOverdue: 17,
    },
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].phone, "5571999998888");
  assert.equal(groups[0].responsibleName, "Dr. Carlos");
  assert.equal(groups[0].items.length, 2);
  assert.deepEqual(
    groups[0].items.map((item) => item.shiftDate),
    ["2026-10-02", "2026-10-12"],
  );
  assert.equal(groups[0].totalBalance, 2000);
  assert.equal(groups[0].message.includes("\u00A0"), false);
  assert.ok(groups[0].whatsappUrl.startsWith("https://wa.me/5571999998888?text="));
  assert.equal(new URL(groups[0].whatsappUrl).searchParams.get("text"), groups[0].message);
});

test("groupOverdueByPhone separa responsáveis com telefones diferentes em grupos distintos", () => {
  const groups = groupOverdueByPhone([
    {
      phone: "(71) 99999-8888",
      responsibleName: "Dr. Carlos",
      shiftDate: "2026-10-10",
      placeName: "Hospital X",
      balance: 1000,
      daysOverdue: 12,
    },
    {
      phone: "71 99999-8888",
      responsibleName: "Dr. Carlos",
      shiftDate: "2026-10-15",
      placeName: "Hospital X",
      balance: 500,
      daysOverdue: 7,
    },
    {
      phone: "(21) 97777-6666",
      responsibleName: "Dra. Ana",
      shiftDate: "2026-09-25",
      placeName: "UPA Zona Sul",
      balance: 750.5,
      daysOverdue: 27,
    },
    {
      phone: "21977776666",
      responsibleName: "Dra. Ana",
      shiftDate: "2026-09-30",
      placeName: "Clínica Vida",
      balance: 249.5,
      daysOverdue: 22,
    },
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].phone, "5521977776666");
  assert.equal(groups[0].responsibleName, "Dra. Ana");
  assert.equal(groups[0].totalBalance, 1000);
  assert.equal(groups[1].phone, "5571999998888");
  assert.equal(groups[1].responsibleName, "Dr. Carlos");
  assert.equal(groups[1].totalBalance, 1500);
});

test("payments-page implementa indicador de rolagem dos filtros compatível com Chrome 103 e cobrança agrupada mascarada", () => {
  const payments = read("src/components/payments/payments-page.tsx");
  const css = read("src/app/globals.css");

  assert.match(payments, /scrollWidth - el\.clientWidth/);
  assert.match(payments, /ResizeObserver/);
  assert.match(payments, /addEventListener\("scroll"/);
  assert.match(payments, /addEventListener\("resize"/);
  assert.match(payments, /prefers-reduced-motion: reduce/);
  assert.match(payments, /Rolar filtros para a direita/);
  assert.match(payments, /from-background\/95 via-background\/85 to-transparent/);
  assert.doesNotMatch(payments, /oklch\(/);
  assert.match(css, /\.no-scrollbar::-webkit-scrollbar/);

  assert.match(payments, /groupOverdueByPhone\(/);
  assert.match(payments, /Cobrança agrupada por WhatsApp/);
  assert.match(payments, /valor-sensivel[^>]*>\s*\{money\.format\(group\.totalBalance\)\}/);
});

test("A Receber e telas de apoio seguem visual limpo sem selos piscando e modal seguro para teclado", () => {
  const payments = read("src/components/payments/payments-page.tsx");
  assert.doesNotMatch(payments, /animate-pulse/);
  assert.match(payments, /window\.visualViewport/);
  assert.match(payments, /max-h-folha overflow-y-auto/);
  assert.match(payments, /useBackGuard\(modalRow !== null/);
  assert.match(payments, /useValuesHidden\(\)/);
  assert.match(payments, /Saldo oculto/);
  assert.ok(
    payments.indexOf('data-tour="receber-lista"') > -1 &&
      payments.indexOf('data-tour="receber-lista"') < payments.indexOf('data-tour="receber-rapido"'),
    "Lista de recebimentos deve aparecer antes do formulário rápido"
  );

  const places = read("src/lib/places/places-page.tsx");
  assert.doesNotMatch(places, /Unidades de Atendimento/);

  const contacts = read("src/components/contacts/contacts-page.tsx");
  assert.doesNotMatch(contacts, />MeuPlantão<\/p>/);
});
