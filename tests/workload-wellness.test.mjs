import assert from "node:assert/strict";
import fs from "node:fs";
import test, { describe } from "node:test";
import { computeMonthlyWorkload } from "../src/lib/shifts/workload.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const shift = (data, hora_inicio, hora_fim, status = "realizado") => ({
  data,
  hora_inicio,
  hora_fim,
  status,
});

describe("computeMonthlyWorkload", () => {
  test("calcula duração diurna, noturna, 24h, ignora cancelados e entradas malformadas", () => {
    const result = computeMonthlyWorkload(
      [
        shift("2026-11-02", "07:00:00", "19:00:00", "realizado"), // 12h
        shift("2026-11-05", "19:00", "07:00", "agendado"), // 12h noturno
        shift("2026-11-10", "07:00", "07:00", "realizado"), // 24h (inclui virada)
        shift("2026-11-14", "13:00", "19:30", "agendado"), // 6.5h sábado
        shift("2026-11-16", "07:00", "19:00", "cancelado"), // ignorado
        shift("2026-02-30", "07:00", "19:00", "realizado"), // data inválida -> ignorada
        shift("2026-11-20", "25:99", "19:00", "realizado"), // hora inválida -> ignorada
        shift("2026-11-21", "", "19:00", "realizado"), // hora vazia -> ignorada
        shift("2026-10-15", "07:00", "19:00", "realizado"), // outro mês -> ignorado
      ],
      "2026-11-18",
    );

    assert.equal(result.monthKey, "2026-11");
    assert.equal(result.monthLabel, "Novembro/2026");
    assert.equal(result.shiftCount, 4);
    assert.equal(result.totalHours, 54.5);
    assert.equal(result.realizedHours, 36);
    assert.equal(result.scheduledHours, 18.5);
    assert.equal(result.nightShifts, 2); // 19:00->07:00 e 07:00->07:00
    assert.equal(result.weekendShifts, 1); // 2026-11-14 (sábado)
    assert.equal(result.shortRestCount, 0);
    assert.equal(result.level, "equilibrado");
    assert.deepEqual(result.notices, []);
  });

  test("classifica noturnos corretamente (< 05:00, >= 19:00, virada com fim após 00:00) e não conta 18:00→00:00", () => {
    const result = computeMonthlyWorkload(
      [
        shift("2026-11-03", "04:00", "10:00"), // < 05:00 -> noturno
        shift("2026-11-05", "18:00", "00:00"), // termina exatamente à meia-noite -> não noturno e não vira o dia
        shift("2026-11-07", "20:00", "02:00"), // >= 19:00 -> noturno (sábado)
        shift("2026-11-15", "18:30", "06:30"), // vira a noite com fim após 00:00 -> noturno (domingo)
      ],
      "2026-11-10",
    );

    assert.equal(result.nightShifts, 3);
    assert.equal(result.weekendShifts, 2);
  });

  test("calcula sequência de dias seguidos com spillover noturno restrito ao mês e pico semanal", () => {
    const result = computeMonthlyWorkload(
      [
        // Semana 01-07/11 (domingo a sábado):
        shift("2026-11-01", "07:00", "19:00"), // dom 1 (12h)
        shift("2026-11-02", "19:00", "07:00"), // seg 2 -> ocupa ter 3 manhã (12h)
        shift("2026-11-04", "07:00", "19:00"), // qua 4 (12h)
        shift("2026-11-05", "07:00", "19:00"), // qui 5 (12h) -> dias 1,2,3,4,5 seguidos = 5!
        // Fim do mês: dia 30 noturno vira para 01/12, mas não deve contar dia fora do mês
        shift("2026-11-30", "19:00", "07:00"),
      ],
      "2026-11-20",
    );

    assert.equal(result.maxConsecutiveDays, 5);
    assert.equal(result.peakWeekHours, 48);
    assert.equal(result.level, "alerta"); // maxConsecutiveDays >= 5
    assert.ok(result.notices.includes("5 dias seguidos com plantão neste mês"));
  });

  test("detecta descanso curto < 11h no mesmo dia e na transição do último dia do mês anterior", () => {
    // Caso 1: noturno 19:00→07:00 no dia 10 (termina dia 11 às 07:00) + diurno dia 11 às 13:00 (6h descanso)
    const sameMonth = computeMonthlyWorkload(
      [
        shift("2026-11-10", "19:00", "07:00"),
        shift("2026-11-11", "13:00", "19:00"),
        // Descanso exato de 11h (07:00 -> 18:00): NÃO deve contar como curto
        shift("2026-11-15", "00:00", "07:00"),
        shift("2026-11-15", "18:00", "23:00"),
      ],
      "2026-11-15",
    );
    assert.equal(sameMonth.shortRestCount, 1);
    assert.equal(sameMonth.level, "alerta");
    assert.ok(sameMonth.notices.includes("1 intervalo com menos de 11h de descanso entre plantões"));

    // Caso 2: última noite do mês anterior (31/10 19:00→07:00) terminando no dia 01/11 + plantão 01/11 às 13:00
    // Inclui também transição interna de 31/10 (07:00→13:00 + 19:00→07:00) que NÃO deve vazar para novembro
    const monthBoundary = computeMonthlyWorkload(
      [
        shift("2026-10-31", "07:00", "13:00"),
        shift("2026-10-31", "19:00", "07:00"),
        shift("2026-11-01", "13:00", "19:00"),
      ],
      "2026-11-01",
    );
    assert.equal(monthBoundary.shiftCount, 1);
    assert.equal(monthBoundary.shortRestCount, 1);
    assert.equal(monthBoundary.level, "alerta");
  });

  test("classifica todos os 4 níveis (leve, equilibrado, intenso, alerta) e limita avisos a 3", () => {
    const leve = computeMonthlyWorkload([shift("2026-11-02", "07:00", "19:00", "cancelado")], "2026-11-10");
    assert.equal(leve.level, "leve");
    assert.equal(leve.shiftCount, 0);
    assert.deepEqual(leve.notices, []);

    const equilibrado = computeMonthlyWorkload(
      [shift("2026-11-02", "07:00", "19:00"), shift("2026-11-09", "07:00", "19:00")],
      "2026-11-10",
    );
    assert.equal(equilibrado.level, "equilibrado");

    // Intenso por pico semanal > 48h (54h na semana, descanso > 11h, < 4 dias seguidos)
    const intenso = computeMonthlyWorkload(
      [
        shift("2026-11-01", "07:00", "19:00"), // 12h
        shift("2026-11-02", "07:00", "19:00"), // 12h
        shift("2026-11-04", "07:00", "19:00"), // 12h
        shift("2026-11-06", "07:00", "19:00"), // 12h
        shift("2026-11-07", "13:00", "19:00"), // 6h -> total semana 54h
      ],
      "2026-11-10",
    );
    assert.equal(intenso.peakWeekHours, 54);
    assert.equal(intenso.level, "intenso");
    assert.ok(intenso.notices.includes("Semana mais puxada com 54h de plantão"));

    // Alerta com múltiplos gatilhos: notices nunca ultrapassa 3 itens
    const alertaMulti = computeMonthlyWorkload(
      [
        shift("2026-11-01", "19:00", "07:00"),
        shift("2026-11-02", "13:00", "19:00"), // shortRest 1
        shift("2026-11-03", "19:00", "07:00"),
        shift("2026-11-04", "13:00", "19:00"), // shortRest 2
        shift("2026-11-05", "19:00", "07:00"),
        shift("2026-11-07", "07:00", "19:00"), // pico semanal 60h+
        shift("2026-11-09", "19:00", "07:00"),
        shift("2026-11-11", "19:00", "07:00"),
        shift("2026-11-13", "19:00", "07:00"), // 6+ noturnos
      ],
      "2026-11-15",
    );
    assert.equal(alertaMulti.level, "alerta");
    assert.ok(alertaMulti.notices.length <= 3 && alertaMulti.notices.length > 0);
  });
});

describe("Contrato visual do WellnessCard e integração no Histórico", () => {
  test("WellnessCard não exibe dados financeiros nem oklch cru, é recolhível e usa tokens do Chrome 103", () => {
    const card = read("src/components/dashboard/wellness-card.tsx");

    assert.match(card, /Bem-estar e carga horária/);
    assert.match(card, /Rotina leve/);
    assert.match(card, /Ritmo equilibrado/);
    assert.match(card, /Rotina intensa/);
    assert.match(card, /Atenção ao descanso/);
    assert.match(card, /aria-expanded=\{expanded\}/);
    assert.match(card, /border-warning\/30 bg-warning\/10/);
    assert.match(card, /motion-reduce:transition-none/);

    // Sem dados financeiros nem oklch cru
    assert.doesNotMatch(card, /valor_previsto|R\$|Currency|BRL|valor-sensivel|payments|obligations/i);
    assert.doesNotMatch(card, /oklch\(/);
  });

  test("Histórico integra WellnessCard com filtro de local e Início fica enxuto sem ele", () => {
    const history = read("src/app/historico/history-view.tsx");
    assert.match(history, /<WellnessCard/);
    assert.match(history, /placeFiltered=\{place !== "todos"\}/);

    const dashboard = read("src/components/dashboard/dashboard.tsx");
    assert.doesNotMatch(dashboard, /<WellnessCard/);
    assert.match(dashboard, /data-tour="inicio-resumo"/);
    assert.match(dashboard, /data-tour="inicio-pendentes"/);
    // Filtros ficam logo acima dos indicadores que eles filtram
    assert.ok(
      dashboard.indexOf("<FinanceFilters") > -1 &&
        dashboard.indexOf("<FinanceFilters") < dashboard.indexOf('data-tour="inicio-resumo"'),
      "FinanceFilters deve aparecer antes do resumo financeiro"
    );
  });
});
