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

function opacityOf(selector) {
  const match = OPACITY_IN_SELECTOR.exec(selector);
  return match ? match[1] : null;
}

function hasTokenDecl(rule) {
  return (rule.nodes ?? []).some((node) => node.type === "decl" && fallbackValue(".x\\/1", node.value));
}

/**
 * No build de produção o Tailwind junta regras com a mesma declaração, por
 * exemplo `.bg-card, .bg-card\/50 { background-color: var(--card) }`. Trocar
 * a reserva nessa regra deixaria o `bg-card` sólido transparente. Antes de
 * mexer, separa a lista em uma regra por opacidade (sólidos juntos).
 */
function splitMixedSelectors(rule) {
  const selectors = rule.selectors ?? [rule.selector];
  const groups = new Map();
  for (const selector of selectors) {
    const key = opacityOf(selector) ?? "solid";
    groups.set(key, [...(groups.get(key) ?? []), selector]);
  }
  if (groups.size <= 1) return [rule];
  const parts = [];
  for (const group of groups.values()) {
    const part = rule.clone({ selectors: group });
    rule.before(part);
    parts.push(part);
  }
  rule.remove();
  return parts;
}

function applyFallbacks(rule) {
  for (const node of rule.nodes ?? []) {
    if (node.type !== "decl") continue;
    const next = fallbackValue(rule.selector, node.value);
    if (next) node.value = next;
  }
}

const plugin = () => ({
  postcssPlugin: "meuplantao-cores-chrome-antigo",
  OnceExit(root) {
    const targets = [];
    root.walkRules((rule) => {
      if (insideSupports(rule) || !hasTokenDecl(rule)) return;
      if (!opacityOf(rule.selector)) return;
      targets.push(rule);
    });
    for (const rule of targets) {
      for (const part of splitMixedSelectors(rule)) {
        // Cada parte tem só uma opacidade (ou nenhuma: sólidos ficam iguais).
        if (opacityOf(part.selector)) applyFallbacks(part);
      }
    }
  },
});
plugin.postcss = true;
plugin.fallbackValue = fallbackValue;

module.exports = plugin;
