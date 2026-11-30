/**
 * Cores com transparência no Chrome antigo (< 111, ainda comum em Android
 * velho e no celular de teste com Chrome 103).
 *
 * O Tailwind v4 escreve `bg-primary/10` como `color-mix(...)` dentro de
 * `@supports` e deixa como reserva a cor CHEIA (`var(--primary)`). Sem
 * `color-mix`, um fundo que deveria ser 10% verde vira um bloco verde sólido.
 *
 * Este passo troca só essa reserva por `rgb(var(--primary-rgb) / 10%)`, que
 * qualquer navegador entende. Os canais `--*-rgb` ficam em `globals.css`
 * (tema claro e escuro). Navegadores novos continuam usando o `color-mix`.
 */
const TOKENS = new Set([
  "background",
  "foreground",
  "card",
  "primary",
  "secondary",
  "muted",
  "muted-foreground",
  "accent",
  "destructive",
  "success",
  "warning",
  "info",
]);

// Seletor escapado do Tailwind: `.bg-primary\/10` (barra invertida + barra + número).
const OPACITY_IN_SELECTOR = /\\\/(\d{1,3})(?!\d)/;
const PLAIN_TOKEN = /^var\(--([a-z-]+)\)$/;

function insideSupports(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && parent.name === "supports") return true;
  }
  return false;
}

function fallbackValue(selector, value) {
  const token = PLAIN_TOKEN.exec(value.trim());
  if (!token || !TOKENS.has(token[1])) return null;
  const opacity = OPACITY_IN_SELECTOR.exec(selector);
  if (!opacity) return null;
  const percent = Number(opacity[1]);
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) return null;
  return `rgb(var(--${token[1]}-rgb) / ${percent}%)`;
}

const plugin = () => ({
  postcssPlugin: "meuplantao-cores-chrome-antigo",
  OnceExit(root) {
    root.walkDecls((decl) => {
      const rule = decl.parent;
      if (!rule || rule.type !== "rule" || insideSupports(rule)) return;
      const next = fallbackValue(rule.selector, decl.value);
      if (next) decl.value = next;
    });
  },
});
plugin.postcss = true;
plugin.fallbackValue = fallbackValue;

module.exports = plugin;
