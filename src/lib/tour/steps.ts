/**
 * Textos das dicas de cada tela.
 *
 * Cada passo aponta para um elemento marcado com `data-tour="<target>"`.
 * Se o elemento não estiver visível (ex.: item só do menu do computador),
 * o passo é pulado sem erro. Textos curtos, em linguagem de plantonista.
 */

export type TourStep = {
  target: string;
  title: string;
  body: string;
};

export type TourId = "inicio" | "agenda" | "receber" | "novidades";

export const TOURS: Record<TourId, TourStep[]> = {
  inicio: [
    {
      target: "nav-novo",
      title: "Lançar um plantão",
      body: "Comece por aqui: informe local, data, horário e valor. Dá para repetir o mesmo plantão em vários dias de uma vez.",
    },
    {
      target: "inicio-resumo",
      title: "Seu dinheiro num olhar",
      body: "A receber é o que ainda falta pagar. Recebido é o que já entrou. Em atraso é o que passou da data combinada.",
    },
    {
      target: "filtros",
      title: "Filtre por período e local",
      body: "Escolha um mês ou um local de trabalho e todos os números da tela se ajustam.",
    },
    {
      target: "inicio-pendentes",
      title: "Quem ainda te deve",
      body: "Os valores em aberto aparecem do mais antigo para o mais novo. Toque em um item para abrir o plantão e registrar um pagamento.",
    },
    {
      target: "inicio-proximos",
      title: "Sua semana",
      body: "Os plantões dos próximos 7 dias. Depois de trabalhar, confirme o plantão para ele virar valor a receber.",
    },
    {
      target: "ocultar-valores",
      title: "Esconder os valores",
      body: "Vai mostrar a tela para alguém? Toque no olho e os valores em reais ficam ocultos. Toque de novo para ver.",
    },
    {
      target: "assinatura",
      title: "Seu plano",
      body: "O diamante mostra a situação do seu acesso: quanto tempo de avaliação falta ou até quando ele vai. Toque para ver os detalhes.",
    },
    {
      target: "nav-menu",
      title: "Cadastros e ajustes",
      body: "Seus locais de trabalho, quem paga, seu perfil e as configurações. Em Configurações você pode rever estas dicas.",
    },
  ],
  // Para quem já tinha visto as dicas do Início antes do olho e do diamante.
  novidades: [
    {
      target: "ocultar-valores",
      title: "Esconder os valores",
      body: "Vai mostrar a tela para alguém? Toque no olho e os valores em reais ficam ocultos. Toque de novo para ver.",
    },
    {
      target: "assinatura",
      title: "Seu plano",
      body: "O diamante mostra a situação do seu acesso: quanto tempo de avaliação falta ou até quando ele vai. Toque para ver os detalhes.",
    },
  ],
  agenda: [
    {
      target: "agenda-mes",
      title: "Navegue pelos meses",
      body: "Use as setas para trocar de mês. O botão Hoje volta para o dia atual.",
    },
    {
      target: "agenda-grade",
      title: "Seu mês de plantões",
      body: "Toque num dia para ver os plantões dele. As cores mostram a situação: âmbar é agendado e verde é realizado.",
    },
    {
      target: "agenda-dia",
      title: "Plantões do dia",
      body: "Aqui ficam os plantões do dia escolhido. Toque num deles para editar, duplicar ou marcar como realizado.",
    },
    {
      target: "agenda-novo",
      title: "Novo plantão",
      body: "Lança um plantão no dia escolhido. Quando ele for marcado como realizado, o valor entra em A Receber.",
    },
  ],
  receber: [
    {
      target: "receber-resumo",
      title: "O que entrou e o que falta",
      body: "Veja o saldo dos plantões selecionados. Em Recebimentos por data, confira o que entrou no mês, inclusive pagamentos parciais.",
    },
    {
      target: "receber-rapido",
      title: "Registrar um pagamento",
      body: "Escolha o plantão, confira o valor e a data em que o dinheiro caiu. Pode ser pagamento parcial: o app calcula o que falta.",
    },
    {
      target: "receber-lista",
      title: "Atrasados e a vencer",
      body: "Use os filtros para ver só os atrasados. Em cada plantão em aberto dá para cobrar pelo WhatsApp com a mensagem pronta.",
    },
    {
      target: "receber-exportar",
      title: "Levar para o contador",
      body: "Exporta a lista em CSV, um arquivo que abre no Excel ou no Google Planilhas.",
    },
  ],
};
