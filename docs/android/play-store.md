# MeuPlantão na Google Play Store — Decisão Arquitetural

**Data da decisão:** 18/11/2026  
**Arquitetura:** Tony (Maick Digital)  
**Implementação:** Jarvis  

---

## 1. Caminho Escolhido: TWA (Trusted Web Activity) com Bubblewrap

O aplicativo Android do **MeuPlantão** utiliza **TWA (Trusted Web Activity)** gerada via **Bubblewrap**, abrindo `https://meuplantao.pro` diretamente no motor do Google Chrome em tela cheia (sem barra de endereço, validado por Digital Asset Links).

### Motivos técnicos da escolha
- **Base única de código:** o aplicativo consome a própria aplicação Next.js em produção (`meuplantao.pro`). Cada deploy na Vercel atualiza a interface imediatamente, sem exigir novo envio ou revisão na Play Store para mudanças web.
- **Compatibilidade total com backend e autenticação:** o MeuPlantão utiliza rotas de API server-side (`/api/*`), `src/middleware.ts`, cookies SSR (`@supabase/ssr`) e login OAuth (Google e GitHub). Na TWA (baseada em Chrome Custom Tabs), OAuth e cookies funcionam nativamente, sem os bloqueios do Google a WebViews embarcadas.
- **Alternativas descartadas:**
  - **Capacitor com bundle estático (`output: "export"`):** inviável sem reescrever/separar todas as rotas server-side e a sessão SSR por cookies.
  - **Capacitor apontando para URL remota:** utiliza WebView em vez do Chrome completo, bloqueia fluxos padrão de Google OAuth e adiciona manutenção nativa desnecessária.
  - **Reescrita nativa / Expo:** fora do orçamento e duplicaria regras críticas de negócio e UI.

---

## 2. Identidade Android e Assinatura

- **Application ID (pacote):** `pro.meuplantao.app` (imutável após a primeira publicação na loja).
- **Assinatura de release:** **Play App Signing** gerenciado no Google Play Console.
- **Chave de upload (upload keystore):** armazenada **exclusivamente fora do repositório**; caminho e credenciais residem apenas no Cofre seguro, nunca no Git, em variáveis expostas, PRs ou conversas.
- **Estrutura do projeto Android:** diretório `android/` gerado pelo Bubblewrap (`@bubblewrap/core`, a partir de `https://meuplantao.pro/manifest.webmanifest`) e vínculo de domínio em `public/.well-known/assetlinks.json`. `minSdkVersion` 24 (exigido pela `androidbrowserhelper` 2.8).
- **Build:** `.github/workflows/android.yml` compila APK e AAB no GitHub Actions (sem Android SDK no PC). Com os segredos `ANDROID_UPLOAD_KEYSTORE_BASE64` e `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, assina com a chave de upload (alias `upload`) e guarda `meuplantao.apk` (teste no celular) e `meuplantao.aab` (Play Console) em *Artifacts*. Nada é enviado à loja.
- **Impressões digitais no `assetlinks.json`:** hoje só a da chave de upload (vale para o APK de teste). Quando o app existir na Play Console, acrescentar a da **chave de assinatura do app** (Play Console → Integridade do app → Assinatura do app), senão o app baixado da loja mostra a barra de endereço.
- **Nova versão do app Android:** só quando mudar algo do lado Android (ícone, nome, cores, URL inicial). Aumentar `appVersionCode`/`appVersionName` em `android/twa-manifest.json` e em `android/app/build.gradle`.

---

## 3. Política de Pagamentos da Google Play (Estratégia em 2 Fases)

Aplicativos distribuídos na Google Play que vendem acesso ou recursos digitais dentro do Android devem utilizar o **Google Play Billing**. Exibir checkout externo (Mercado Pago, Pix ou cartão fora do Play Billing), preços para contratação externa ou textos/links direcionando o usuário a assinar pelo navegador é motivo de rejeição pelas políticas de Pagamentos da Google Play.

### Fase 1 — Sem compra dentro do app Android (implementada)
- O Web App Manifest (`src/app/manifest.ts`) define `start_url: "/"` e `display: "standalone"`. Ele **não** leva `origem=twa`, porque também serve a quem salva o site na tela inicial (Android e iPhone), que deve continuar vendo preço e checkout.
- A URL inicial da TWA (`/?origem=twa`) é definida no projeto Android (`startUrl` do `twa-manifest.json` do Bubblewrap, na etapa 2).
- O app nunca mostra a página de vendas: o middleware redireciona `/?origem=twa` para `/dashboard?origem=twa` (sem sessão, segue para `/login?origem=twa&next=...`), e o script do `<head>` leva ao painel qualquer volta a `/` numa aba marcada como TWA (ex.: links "Voltar ao início"). O site no navegador continua abrindo na página de vendas.
- Um script no `<head>` detecta `?origem=twa` ou referrer exato `android-app://pro.meuplantao.app` (com ou sem `/` final, sem aceitar outros pacotes Android como Instagram ou Gmail) e marca `html[data-twa="true"]` antes da primeira pintura (sem flash visual). A marca fica em `sessionStorage`, só naquela aba: **nunca em cookie ou `localStorage`**, porque a TWA divide esses dados com o Chrome do aparelho e o site comum ficaria sem preço e checkout.
- **Dentro da TWA (`isTwa === true`):**
  - Esconde botões de assinar/estender plano, seletor de períodos, preços, checkout do paywall, atalhos para `/assinatura` e qualquer menção ou direcionamento a Mercado Pago, Pix ou pagamento externo (tanto na landing quanto nas telas autenticadas).
  - **Quem já possui assinatura Pro ativa** ou está em **período de avaliação gratuita** entra e utiliza todos os recursos normalmente.
  - Contas com período de avaliação encerrado permanecem em **modo leitura** para consulta de histórico, locais e recebimentos, sem oferta de pagamento externo.
- **Fora da TWA (navegador comum):** nenhuma alteração — o site mantém integralmente o fluxo atual de contratação via Mercado Pago.

### Exclusão de conta (exigência da Play)
- Caminho no app: Perfil → Excluir conta. Link da ficha (*Data Safety*): `https://meuplantao.pro/excluir-conta`, que funciona sem o app instalado.
- Apaga na hora, numa única transação (RPC `delete_account`). Fica só o recibo anônimo da assinatura (`deleted_account_receipts`).

### Fase 2 — Venda nativa no Android (futura, sob demanda)
- Quando houver decisão comercial de vender diretamente dentro do app Android:
  1. Confirmar na documentação oficial vigente do Google Play as regras aplicáveis ao Brasil (incluindo eventuais modalidades de faturamento alternativo / User Choice Billing e comissões).
  2. Integrar **Google Play Billing** via **Digital Goods API** + Payment Request API na TWA.
  3. Validar o `purchaseToken` no servidor via **Google Play Developer API** e notificações **RTDN (Real-Time Developer Notifications)**, gravando a vigência nas mesmas tabelas de assinatura (`subscriptions`) com idempotência e RLS preservados.

---

## 4. Ordem de Entrega

1. **Base PWA e Modo TWA Fase 1 (este PR):** `src/app/manifest.ts`, ícones `192`, `512` e `maskable` gerados de `public/brand/meuplantao-calendar-icon.svg`, página `/offline` + Service Worker de fallback offline seguro (sem cachear rotas autenticadas ou `/api/*`), detecção `origem=twa` por aba e ocultação completa de compra/preço externo na TWA, com testes automatizados.
2. **Projeto TWA Android:** geração da pasta `android/` via Bubblewrap, publicação de `public/.well-known/assetlinks.json` com o SHA-256 da chave aprovada e build local do pacote `.aab` (sem envio automático à loja).
3. **Ficha da Google Play Store:** preparação de textos, capturas de tela, classificação indicativa, referência à Política de Privacidade (`/privacidade`) e preenchimento guiado do formulário de Segurança de Dados (*Data Safety*) para submissão humana pelo responsável.
