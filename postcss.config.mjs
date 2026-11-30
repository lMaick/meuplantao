const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    // Reserva de cores com transparência para Chrome < 111 (ver o arquivo).
    "./postcss/cores-chrome-antigo.cjs": {},
  },
};

export default config;
