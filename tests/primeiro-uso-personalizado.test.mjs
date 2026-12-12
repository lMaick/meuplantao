import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { greetingName, normalizeNickname, NICKNAME_MAX, nicknameFromMetadata } from "../src/lib/profile/nickname.ts";
import { DEFAULT_HOLIDAY_PREFS, parseHolidayPrefs, UFS } from "../src/lib/preferences/holiday-prefs.ts";
import { getHolidays } from "../src/lib/holidays/index.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("nome da saudação: limpa, limita e usa o primeiro nome", () => {
  assert.equal(normalizeNickname("  Ana   Paula  "), "Ana Paula");
  assert.equal(normalizeNickname("   "), null);
  assert.equal(normalizeNickname(42), null);
  assert.equal(normalizeNickname("<b>Zé</b>"), "bZé/b");
  assert.equal(Array.from(normalizeNickname("x".repeat(80))).length, NICKNAME_MAX);
  assert.equal(greetingName("Ana Paula Souza"), "Ana");
  assert.equal(greetingName(null), null);
  assert.equal(nicknameFromMetadata({ apelido: " Maick " }), "Maick");
  assert.equal(nicknameFromMetadata(null), null);
});

test("feriados escolhidos: valor estranho volta ao padrão", () => {
  assert.equal(UFS.length, 27);
  assert.deepEqual(parseHolidayPrefs(null), DEFAULT_HOLIDAY_PREFS);
  assert.deepEqual(parseHolidayPrefs("{quebrado"), DEFAULT_HOLIDAY_PREFS);
  assert.deepEqual(parseHolidayPrefs('{"uf":"XX","facultativos":"sim"}'), { uf: null, facultativos: true });
  assert.deepEqual(parseHolidayPrefs('{"uf":"BA","facultativos":false}'), { uf: "BA", facultativos: false });
});

test("sem pontos facultativos, Carnaval e Corpus Christi saem; nacionais ficam", () => {
  const all = getHolidays(2026).map((h) => h.name);
  const noOptional = getHolidays(2026, { facultativos: false }).map((h) => h.name);
  assert.ok(all.includes("Carnaval") && all.includes("Corpus Christi"));
  assert.ok(!noOptional.includes("Carnaval") && !noOptional.includes("Corpus Christi"));
  assert.ok(noOptional.includes("Tiradentes") && noOptional.includes("Sexta-feira Santa"));
  assert.deepEqual(getHolidays(2026, { uf: "ZZ" }), getHolidays(2026), "estado desconhecido não muda nada");
});

test("boas-vindas: primeira tela leva ao cadastro e 'Ver como funciona' com personalização opcional", () => {
  const flow = read("src/components/tour/welcome-flow.tsx");
  assert.ok(flow.includes("Cadastrar primeiro plantão"));
  assert.ok(flow.includes("Ver como funciona"));
  assert.match(flow, /step === "intro"[\s\S]*Cadastrar primeiro plantão[\s\S]*Ver como funciona/);
  for (const piece of ["Como podemos te chamar?", "<ProfilePhotoPicker />", "Feriados na sua agenda", "<HolidayPrefsFields />", "Escolha o tema", "<ThemeToggle />"]) {
    assert.ok(flow.includes(piece), piece);
  }
  // O nome só vai para a conta pelo helper do perfil; nada de cookie.
  assert.match(flow, /useSaveNickname\(\)/);
  assert.doesNotMatch(flow, /document\.cookie|fetch\(/);
  const guide = read("src/components/tour/dashboard-guide.tsx");
  assert.match(guide, /router\.push\("\/calendario\?novo=1"\)/);
  assert.match(guide, /onCreateFirstShift=\{handleCreateFirstShift\}/);
});

test("foto fica só no aparelho: nada de servidor", () => {
  const photo = read("src/lib/preferences/photo.ts");
  assert.doesNotMatch(photo, /supabase|fetch\(|document\.cookie/i);
  assert.match(photo, /PROFILE_PHOTO_SIZE = 192/);
  const picker = read("src/components/preferences/profile-photo.tsx");
  assert.match(picker, /A foto fica só neste aparelho\./);
});

test("topo usa nome e foto; Perfil e Configurações permitem mudar depois", () => {
  const shell = read("src/components/ui/app-shell.tsx");
  assert.match(shell, /\$\{greetingFor\(now\)\}\$\{name \? `, \$\{name\}` : ""\}/);
  assert.match(shell, /<HeaderMark \/>/);
  const profile = read("src/app/perfil/page.tsx");
  assert.match(profile, /<NicknameForm \/><ProfilePhotoPicker \/>/);
  const settings = read("src/app/configuracoes/page.tsx");
  assert.match(settings, /<Card id="feriados"[\s\S]*?<HolidayPrefsFields \/>/);
  assert.match(read("src/components/shifts/shift-calendar.tsx"), /getHolidayMap\(cursorYear, holidayPrefs\)/);
});

test("dica do diamante e do olho; quem já viu as dicas vê só as novidades", async () => {
  const { TOURS } = await import("../src/lib/tour/steps.ts");
  const inicio = TOURS.inicio.map((s) => s.target);
  assert.ok(inicio.includes("assinatura") && inicio.includes("ocultar-valores"));
  assert.deepEqual(TOURS.novidades.map((s) => s.target), ["ocultar-valores", "assinatura"]);
  for (const step of TOURS.novidades) {
    assert.doesNotMatch(step.body, /R\$|pre[çc]o|assine|comprar|Pro\b/i, "texto serve também no app Android");
  }
  const guide = read("src/components/tour/dashboard-guide.tsx");
  assert.match(guide, /isTourDone\(storage, "inicio"\) && !isTourDone\(storage, "novidades"\)/);
  assert.match(guide, /<PageTour id="novidades" steps=\{TOURS\.novidades\}/);
});

test("balão do Pro no fim das dicas: só no site, só em teste ou encerrado, uma vez", () => {
  const diamond = read("src/components/subscription/subscription-diamond.tsx");
  assert.match(diamond, /const promoEligible = !isTwa && \(state\.kind === "trial" \|\| state\.kind === "expired"\);/);
  assert.match(diamond, /if \(isTourDone\(storage, PRO_PROMO_ID\)\) return;\s*markTourDone\(storage, PRO_PROMO_ID\);/);
  assert.match(diamond, /TOUR_INICIO_DONE_EVENT/);
});
