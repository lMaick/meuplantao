# Medição do teste grátis

- Configure `NEXT_PUBLIC_GA_MEASUREMENT_ID` com o identificador público do fluxo web do Google Analytics 4. Use um fluxo separado para a prévia. Sem um identificador `G-…` válido, a interface de consentimento e a medição ficam desligadas.
- No fluxo web, desligue a **Medição otimizada**, os **Sinais do Google** e a coleta de dados fornecidos pelo usuário. Mantenha o fluxo sem vínculo publicitário. A página dedicada envia as visitas do site e os dois eventos definidos aqui.
- O visitante escolhe se aceita medição. A opção pode ser alterada na Política de Privacidade. Depois do aceite, as etiquetas UTM válidas da primeira visita ficam no navegador por 30 dias. Elas acompanham os dois eventos. Cadastros pelo Google concluídos em outro navegador ou domínio podem ficar fora da contagem.
- `clique_teste_gratis` conta cliques em links de cadastro na página inicial. `cadastro_concluido` conta contas novas. Com e-mail, o evento registra a criação da conta mesmo que o endereço ainda aguarde confirmação. Com Google, só registra a criação concluída a partir da tela de cadastro. Pode haver visitas ou cadastros ausentes por recusa, bloqueio do navegador ou perda da sessão do teste.

## Teste da prévia

1. Use um banco de teste e abra `/?utm_source=qa&utm_medium=preview&utm_campaign=teste_gratis` em uma guia nova. Recuse a medição e confirme que a tag do Google não carrega.
2. Aceite na Política de Privacidade e volte à página inicial. Abra o teste grátis. No Google Analytics, confira o evento `clique_teste_gratis` no relatório em tempo real ou com o DebugView ativado pelo Google Tag Assistant.
3. Na guia de teste, crie uma conta isolada por e-mail. Confira `cadastro_concluido` com `method=email`. Repita em sessão separada com uma conta Google nova no banco de teste e confira `method=google`. Um novo login e uma repetição de e-mail já cadastrado não devem criar outro evento.
4. Confira as etiquetas UTM nos parâmetros dos eventos. Se precisar filtrá-las em relatórios personalizados, registre-as como dimensões de evento na propriedade.
5. Desative a medição na Política de Privacidade. Use uma conta de teste diferente em futuras verificações. O aplicativo deve continuar funcional com a medição desligada.

Referências

- [Consentimento básico do Google](https://developers.google.com/tag-platform/security/guides/consent?consentmode=basic)
- [Guia de cookies da ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf)
