import path from "node:path";

// Caminho absoluto: o Turbopack avalia esta configuração a partir de outra
// pasta, então "./postcss/..." não seria encontrado no build.
const coresChromeAntigo = path.join(process.cwd(), "postcss", "cores-chrome-antigo.cjs");

const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    // Reserva de cores com transparência para Chrome < 111 (ver o arquivo).
    [coresChromeAntigo]: {},
  },
};

export default config;
