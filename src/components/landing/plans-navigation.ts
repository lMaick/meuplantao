import type { LinkProps } from "next/link";

export const revisitPlansSection: NonNullable<LinkProps["onNavigate"]> = (event) => {
  if (window.location.hash !== "#preco") return;

  const section = document.getElementById("preco");
  if (!section) return;

  event.preventDefault();
  // Espera o menu móvel fechar para rolar até a posição atualizada da seção.
  window.requestAnimationFrame(() => {
    section.scrollIntoView({ block: "start" });
    section.focus({ preventScroll: true });
  });
};
