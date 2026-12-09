import type { Metadata } from "next";
import { PublicPage, LegalSection } from "@/components/public-page";
import Link from "next/link";
import { AnalyticsPreferences } from "@/components/analytics/marketing-analytics";

export const metadata: Metadata = {
  title: "Política de Privacidade | MeuPlantão",
  description: "Entenda como o MeuPlantão protege suas informações e dados de plantões com isolamento e segurança.",
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: "/privacidade",
  },
};

export default function PrivacidadePage() {
  return (
    <PublicPage
      title="Política de Privacidade"
      intro="Entenda como tratamos e protegemos seus dados de cadastro, escalas e repasses no MeuPlantão."
    >
      <LegalSection title="1. O que o MeuPlantão armazena">
        <p>
          Se você ativar os avisos no celular, guardamos o endereço de entrega e as chaves
          públicas ou de autenticação fornecidas pelo navegador. O serviço de notificações do
          navegador entrega o aviso. O texto na tela bloqueada omite nomes, locais e valores.
          Você pode desativar os avisos deste aparelho em Configurações.
        </p>
        <p>
          Para viabilizar o funcionamento da plataforma e proteger sua conta, utilizamos seu e-mail e
          os identificadores de autenticação gerenciados via infraestrutura segura do Supabase.
        </p>
        <p>
          Dentro da sua central, você pode registrar plantões, locais de trabalho, contatos de
          escala/repasse, valores previstos, custos, adicionais e comprovantes de pagamento. Todos esses registros ficam
          estritamente associados ao seu identificador individual de usuário.
        </p>
      </LegalSection>

      <LegalSection title="2. Como usamos as informações">
        <p>
          Utilizamos seus dados para a prestação das funcionalidades da plataforma: autenticar sua conta,
          exibir sua agenda de trabalho, calcular saldos e prazos de repasse a partir dos valores lançados
          e emitir os alertas operacionais configurados.
        </p>
        <p>
          Adicionalmente, dados técnicos e eventos de execução podem ser tratados para finalidades estritas
          de segurança, diagnóstico de erros, disponibilidade, prevenção de abuso e observabilidade do
          serviço (incluindo registros de telemetria e rastreamento sanitizado de falhas via ferramentas especializadas
          como o Sentry).
        </p>
        <p>
          O isolamento dos seus registros é garantido no banco de dados por regras de acesso restritas.
          O MeuPlantão <strong>não comercializa</strong> seus dados em hipótese
          alguma e não utiliza cookies ou rastreadores de terceiros para publicidade comportamental.
        </p>
      </LegalSection>

      <div id="medicao" className="scroll-mt-6">
        <LegalSection title="Medição opcional de visitas">
          <p>
            Os cookies de acesso mantêm sua sessão e o site funcionando. Quando a medição está disponível,
            você pode aceitar ou recusar os cookies opcionais do Google Analytics. Usamos essa medição para
            entender visitas, cliques no teste grátis e cadastros criados por e-mail ou Google.
          </p>
          <p>
            A medição usa um identificador do navegador e, quando existem na primeira visita, as etiquetas
            de campanha do link. O MeuPlantão não envia e-mail, senha, identificador da conta, valores ou dados
            de plantões para essa ferramenta. A medição fica desligada até você aceitar e não é usada para
            personalizar anúncios. Você pode alterar a escolha neste navegador a qualquer momento.
          </p>
          <AnalyticsPreferences />
        </LegalSection>
      </div>

      <LegalSection title="3. O que você NÃO deve registrar">
        <p>
          O MeuPlantão é uma ferramenta de apoio à gestão operacional e financeira do próprio
          profissional. Registre apenas o estritamente necessário para o seu controle.
        </p>
        <p>
          <strong>Nunca insira</strong> informações médicas sigilosas de prontuários de pacientes,
          senhas de acesso a sistemas hospitalares, números de cartão de crédito ou dados sensíveis de
          terceiros sem autorização.
        </p>
      </LegalSection>

      <LegalSection title="4. Direitos do titular e integridade dos dados">
        <p>
          Você pode visualizar seus registros e, conforme a natureza do dado e as regras de
          integridade aplicáveis, editar, cancelar ou excluir informações pela interface.
        </p>
        <p>
          Você pode excluir sua conta e os dados associados a qualquer momento em{" "}
          <Link href="/excluir-conta" className="font-medium text-foreground underline underline-offset-4">
            Excluir conta
          </Link>
          . A exclusão é imediata e definitiva. Se houve pagamento de assinatura, mantemos apenas o
          recibo (valor, data, período, situação e número do pagamento), sem nome nem e-mail, para
          obrigações fiscais e contestações de pagamento. Cópias de segurança e registros técnicos
          podem guardar dados por um período limitado até serem substituídos.
        </p>
        <p>
          Se não conseguir entrar na conta, peça a exclusão pelo suporte. Os pedidos são atendidos
          observadas as necessidades legítimas de integridade, segurança e retenção.
        </p>
        <p>
          Para tirar dúvidas sobre privacidade ou exercer direitos sobre seus dados, entre em contato através da nossa página de{" "}
          <Link href="/suporte" className="font-medium text-foreground underline underline-offset-4">
            Suporte e Feedback
          </Link>{" "}
          ou pelo e-mail{" "}
          <a
            href="mailto:contato@meuplantao.pro"
            className="font-medium text-foreground underline underline-offset-4"
          >
            contato@meuplantao.pro
          </a>
          .
        </p>
      </LegalSection>
      <LegalSection title="Responsável pelo serviço">
        <p>
          MeuPlantão — desenvolvido e operado por Maick Silva Campos ·{" "}
          <a href="mailto:contato@meuplantao.pro" className="font-medium text-foreground underline underline-offset-4">
            contato@meuplantao.pro
          </a>{" "}· Brasil
        </p>
      </LegalSection>
    </PublicPage>
  );
}
