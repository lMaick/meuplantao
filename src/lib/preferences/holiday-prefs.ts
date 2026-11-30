export const HOLIDAY_PREFS_KEY = "meuplantao:feriados";

export const UFS = [
  ["AC", "Acre"],
  ["AL", "Alagoas"],
  ["AP", "Amapá"],
  ["AM", "Amazonas"],
  ["BA", "Bahia"],
  ["CE", "Ceará"],
  ["DF", "Distrito Federal"],
  ["ES", "Espírito Santo"],
  ["GO", "Goiás"],
  ["MA", "Maranhão"],
  ["MT", "Mato Grosso"],
  ["MS", "Mato Grosso do Sul"],
  ["MG", "Minas Gerais"],
  ["PA", "Pará"],
  ["PB", "Paraíba"],
  ["PR", "Paraná"],
  ["PE", "Pernambuco"],
  ["PI", "Piauí"],
  ["RJ", "Rio de Janeiro"],
  ["RN", "Rio Grande do Norte"],
  ["RS", "Rio Grande do Sul"],
  ["RO", "Rondônia"],
  ["RR", "Roraima"],
  ["SC", "Santa Catarina"],
  ["SP", "São Paulo"],
  ["SE", "Sergipe"],
  ["TO", "Tocantins"],
] as const;

export type Uf = (typeof UFS)[number][0];

export type HolidayPrefs = {
  /** Estado escolhido para mostrar os feriados estaduais; `null` = só nacionais. */
  uf: Uf | null;
  /** Mostrar pontos facultativos (Carnaval, Corpus Christi). Padrão: sim. */
  facultativos: boolean;
};

export const DEFAULT_HOLIDAY_PREFS: HolidayPrefs = { uf: null, facultativos: true };

export function isUf(value: unknown): value is Uf {
  return typeof value === "string" && UFS.some(([uf]) => uf === value);
}

/** Lê o texto salvo; qualquer valor estranho volta ao padrão. */
export function parseHolidayPrefs(raw: string | null): HolidayPrefs {
  if (!raw) return DEFAULT_HOLIDAY_PREFS;
  try {
    const data = JSON.parse(raw) as Partial<HolidayPrefs>;
    return {
      uf: isUf(data.uf) ? data.uf : null,
      facultativos: typeof data.facultativos === "boolean" ? data.facultativos : true,
    };
  } catch {
    return DEFAULT_HOLIDAY_PREFS;
  }
}
