import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const plugin = require("../postcss/cores-chrome-antigo.cjs");
const postcss = require("postcss");
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("reserva de cor com transparência vira rgb() com canais do tema", () => {
  const { fallbackValue } = plugin;
  assert.equal(fallbackValue(".bg-primary\\/10", "var(--primary)"), "rgb(var(--primary-rgb) / 10%)");
  assert.equal(fallbackValue(".hover\\:bg-destructive\\/90", "var(--destructive)"), "rgb(var(--destructive-rgb) / 90%)");
  // sem opacidade, cor fora da lista ou valor composto: não mexe
  assert.equal(fallbackValue(".bg-primary", "var(--primary)"), null);
  assert.equal(fallbackValue(".border-border\\/50", "var(--border)"), null);
  assert.equal(fallbackValue(".bg-primary\\/10", "color-mix(in oklab, var(--primary) 10%, transparent)"), null);
});

test("o passo só troca a reserva, nunca o color-mix dentro de @supports", async () => {
  const input = `.bg-primary\\/10 { background-color: var(--primary); @supports (color: color-mix(in lab, red, red)) { background-color: color-mix(in oklab, var(--primary) 10%, transparent); } }
@supports (color: color-mix(in lab, red, red)) { .x\\/20 { color: var(--primary); } }`;
  const { css } = await postcss([plugin()]).process(input, { from: undefined });
  assert.match(css, /background-color: rgb\(var\(--primary-rgb\) \/ 10%\);/);
  assert.match(css, /color-mix\(in oklab, var\(--primary\) 10%, transparent\)/);
  assert.match(css, /\.x\\\/20 \{ color: var\(--primary\); \}/, "regra dentro de @supports fica igual");
});

test("regra juntada no build (sólido + /50) é separada: o sólido continua sólido", async () => {
  // Formato do build de produção do Tailwind (regras com a mesma declaração juntas).
  const input = `.bg-card, .bg-card\\/50 { background-color: var(--card); }
.text-primary, .text-primary\\/80, .hover\\:text-primary\\/80:hover { color: var(--primary); }`;
  const { css } = await postcss([plugin()]).process(input, { from: undefined });
  assert.match(css, /\.bg-card \{ background-color: var\(--card\); \}/, "bg-card sólido intacto");
  assert.match(css, /\.bg-card\\\/50 \{ background-color: rgb\(var\(--card-rgb\) \/ 50%\); \}/);
  assert.match(css, /\.text-primary \{ color: var\(--primary\); \}/);
  assert.match(css, /\.text-primary\\\/80, \.hover\\:text-primary\\\/80:hover \{ color: rgb\(var\(--primary-rgb\) \/ 80%\); \}/);
  assert.doesNotMatch(css, /\.bg-card, \.bg-card/, "lista mista não sobra");
});

test("postcss usa o passo e o tema define os canais RGB claros e escuros", () => {
  const config = read("postcss.config.mjs");
  assert.match(config, /path\.join\(process\.cwd\(\), "postcss", "cores-chrome-antigo\.cjs"\)/);
  assert.match(config, /\[coresChromeAntigo\]: \{\}/);
  const css = read("src/app/globals.css");
  const light = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  const dark = css.slice(css.indexOf(".dark {"), css.indexOf("}", css.indexOf(".dark {")));
  for (const token of ["background", "foreground", "card", "primary", "secondary", "muted", "muted-foreground", "accent", "destructive", "success", "warning", "info"]) {
    assert.match(light, new RegExp(`--${token}-rgb: \\d+ \\d+ \\d+;`), `claro: --${token}-rgb`);
    assert.match(dark, new RegExp(`--${token}-rgb: \\d+ \\d+ \\d+;`), `escuro: --${token}-rgb`);
  }
});

test("degradês têm direção sem 'in oklab' quando o navegador não entende", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /@supports not \(background-image: linear-gradient\(in oklab, red, red\)\)/);
  for (const dir of ["t", "tr", "r", "br", "b", "bl", "l", "tl"]) {
    assert.match(css, new RegExp(`\\.bg-gradient-to-${dir}, \\.bg-linear-to-${dir} \\{ --tw-gradient-position: to `));
  }
});

test("reserva aceita opacidades arbitrárias em colchetes do Tailwind v4", () => {
  const { fallbackValue } = plugin;
  assert.equal(fallbackValue(".bg-destructive\\/\\[0\\.02\\]", "var(--destructive)"), "rgb(var(--destructive-rgb) / 2%)");
  assert.equal(fallbackValue(".bg-destructive\\/\\[\\.05\\]", "var(--destructive)"), "rgb(var(--destructive-rgb) / 5%)");
  assert.equal(fallbackValue(".bg-destructive\\/\\[2\\%\\]", "var(--destructive)"), "rgb(var(--destructive-rgb) / 2%)");
  assert.equal(fallbackValue(".bg-destructive\\/\\[2%\\]", "var(--destructive)"), "rgb(var(--destructive-rgb) / 2%)");
  assert.equal(fallbackValue(".bg-primary\\/\\[12\\.5\\%\\]", "var(--primary)"), "rgb(var(--primary-rgb) / 12.5%)");
  assert.equal(fallbackValue(".bg-primary\\/\\[0\\]", "var(--primary)"), "rgb(var(--primary-rgb) / 0%)");
  assert.equal(fallbackValue(".bg-primary\\/\\[1\\]", "var(--primary)"), "rgb(var(--primary-rgb) / 100%)");
  // valores fora da faixa ou inválidos continuam ignorados
  assert.equal(fallbackValue(".bg-destructive\\/\\[1\\.5\\]", "var(--destructive)"), null);
  assert.equal(fallbackValue(".bg-destructive\\/\\[150\\%\\]", "var(--destructive)"), null);
  assert.equal(fallbackValue(".bg-destructive\\/\\[\\%\\]", "var(--destructive)"), null);
  assert.equal(fallbackValue(".bg-destructive\\/\\[var\\(--x\\)\\]", "var(--destructive)"), null);
});

test("regra com opacidade em colchetes e seletor misto é convertida sem afetar o sólido", async () => {
  const input = `.bg-destructive, .bg-destructive\\/\\[0\\.02\\], .bg-destructive\\/\\[\\.05\\] { background-color: var(--destructive); @supports (color: color-mix(in lab, red, red)) { background-color: color-mix(in oklab, var(--destructive) 2%, transparent); } }
.hover\\:bg-primary\\/\\[2\\%\\]:hover { background-color: var(--primary); }`;
  const { css } = await postcss([plugin()]).process(input, { from: undefined });
  assert.match(css, /\.bg-destructive \{ background-color: var\(--destructive\);/);
  assert.match(css, /\.bg-destructive\\\/\\\[0\\\.02\\\] \{ background-color: rgb\(var\(--destructive-rgb\) \/ 2%\);/);
  assert.match(css, /\.bg-destructive\\\/\\\[\\\.05\\\] \{ background-color: rgb\(var\(--destructive-rgb\) \/ 5%\);/);
  assert.match(css, /\.hover\\:bg-primary\\\/\\\[2\\%\\\]:hover \{ background-color: rgb\(var\(--primary-rgb\) \/ 2%\); \}/);
});

test("cartão atrasado em A Receber usa bg-destructive/5 sem opacidade decimal frágil", () => {
  const payments = read("src/components/payments/payments-page.tsx");
  assert.match(payments, /border-destructive\/40 bg-destructive\/5/);
  assert.doesNotMatch(payments, /bg-destructive\/\[0\.02\]/);
});
