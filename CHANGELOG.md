# Changelog

## 5.13.0 — 2026-12-21

### Adicionado
- **Modelos de projeto próprios** (Análise de Sistemas), ao lado dos modelos do sistema: `POST /templates` recebe um
  JSON com nome, descrição, análise, requisitos, casos de uso e diagramas (os casos de uso apontam para os requisitos
  do próprio modelo por `requirementCode`); `POST /templates/from-project` salva o projeto atual como modelo;
  `GET /templates/:templateId` baixa o modelo no mesmo formato e `DELETE` o exclui. Até 50 modelos por usuário,
  visíveis só para ele.
- `GET /templates/example`: arquivo de exemplo (`konektron-template/1`) com instruções em `_ajuda`, para o usuário
  montar o próprio modelo.
- `GET /templates` traz `custom` em cada modelo e, depois dos modelos do sistema, os do usuário;
  `POST /templates/:templateKey/apply` aceita também o id de um modelo próprio.
- Migration `20261221000028_project_templates`.

## 5.12.0 — 2026-12-17

### Adicionado
- Gestão de projetos: a tarefa diz qual **história de usuário** e/ou **requisito** do projeto ligado ela desenvolve
  (`userStoryId`, `requirementId` em `POST|PATCH /pm/boards/:boardId/tasks`). Várias tarefas podem desenvolver a
  mesma história; o item precisa ser do projeto ligado ao quadro (senão, 422).
- `GET /pm/boards/:boardId` traz `userStory` e `requirement` (código e título) em cada tarefa; `GET .../tasks` filtra
  por `userStoryId` e `requirementId`; `GET .../sources` traz o texto da história/do requisito e `taskCount`.
- A importação de histórias e requisitos grava o vínculo. Trocar ou tirar o projeto do quadro solta os vínculos do
  projeto anterior.
- Migration `20261217000027_pm_task_links` (as tarefas já importadas ganham o vínculo a partir da origem).

## 5.11.0 — 2026-12-17

### Adicionado
- **Versões de diagramas em PNG e JPG** (análise de sistemas e projetos de dados):
  `GET|POST /projects/:id/{system-analysis|crisp-dm}/diagrams/:id/versions`, `PATCH|DELETE .../versions/:versionId`
  e `GET .../versions/:versionId/file`. Até 50 versões de 10 MB por diagrama; a assinatura do arquivo é conferida
  (arquivo falso ou extensão trocada é recusado) e largura/altura são gravadas. A listagem de diagramas traz
  `versionCount` e `latestVersion`, que também entra nos relatórios.
- Projetos de dados ganham diagramas (`/crisp-dm/diagrams`) e os tipos `data_flow`, `data_model`, `dimensional`,
  `pipeline`, `architecture` e `lineage`.
- **Gestão de projetos** (`/api/v1/pm`, seção `project-management`, planos pagos): quadros Kanban com backlog,
  a fazer, fazendo, concluído e colunas próprias (com limite WIP); ligação a um projeto de análise ou de dados, cujas
  tarefas do Kanban entram sozinhas no quadro; importação de histórias de usuário, requisitos e itens do Scrum;
  prioridade, responsável, prazo e estimativa (Fibonacci, Fibonacci modificada, camiseta, potências de 2, horas);
  anexos com limite por quadro (1 a 20 MB); compartilhamento como editor ou leitor; **Scrum Poker** com votos
  ocultos, revelação, estatísticas, novas rodadas e gravação da estimativa na tarefa.
- Contas Free não criam quadros, mas participam quando convidadas. Se o dono perde o plano, o quadro fica só leitura.
- Migration `20261217000026_project_management`.

## 5.10.0 — 2026-12-04

### Alterado
- Diagnóstico de dados › Relatório › **Avaliação da qualidade dos dados**: limite de 300 para **500 fontes**
  (`content.quality`), para a importação CSV do app.

## 5.9.0 — 2026-11-30

### Alterado
- Diagnóstico de dados › Relatório › **Mapeamento dos fluxos de dados**: limite de 300 para **500 fluxos**
  (`content.flows`). As demais tabelas continuam com 300 linhas.

## 5.8.1 — 2026-11-30

### Corrigido
- **E-mails (esqueci a senha, ativação, contato) falhavam em silêncio**: o SMTP agora é conferido na inicialização
  (`SMTP conectado` ou `SMTP indisponível` no log, com código e resposta do servidor) e o `GET /health` traz
  `mail` (`up`, `down`, `off` ou `unknown`), `mailError` (só o código, ex.: `EAUTH`, `ETIMEDOUT`) e `mailCheckedAt`.
  Cada envio atualiza esse estado.
- Timeouts do SMTP (conexão 15 s, saudação 10 s, socket 30 s) no lugar dos 2 min do nodemailer: com a porta
  bloqueada, o pedido de "esqueci a senha" não fica mais pendurado.

## 5.8.0 — 2026-11-13

### Adicionado
- **Novos modelos de projeto na Análise de Sistemas** (aparecem no botão "Usar modelo" do app, junto da ERS web):
  - `ers-mobile-offline-online` – ERS "App Mobile offline/online" (Android e iOS): app + API local + banco interno,
    sincronizado com API Web + banco web. Modos de operação, estratégia de sincronização (fila de pendências,
    idempotência, versão e conflitos), RF01–RF29 (com o modo On/Off), RNF01–RNF23, RD01–RD17, UC01–UC14 e 19
    diagramas (casos de uso, classes do servidor/local/app/API, MER web e local, atividades, sequência,
    componentes e implantação).
  - `ers-desktop-offline-online` – a mesma estrutura para app desktop (Windows, macOS e Linux), com cofre de
    credenciais, distribuição, atualização e diretrizes de interface próprios do desktop.
  - `ers-desktop-local-offline` – ERS "App Desktop local, somente offline" (camada única: interface, API interna e
    banco embarcado no mesmo executável): primeiro acesso com Administrador Local, código de recuperação no lugar do
    e-mail, bloqueio de tela, backup/restauração criptografados, RF01–RF23, RNF01–RNF21, RD01–RD13, UC01–UC14 e 17
    diagramas.
- Todos os diagramas Mermaid dos modelos foram validados com o parser do Mermaid 11.

## 5.7.0 — 2026-11-12

### Adicionado
- **Importação de datasets (CRISP-DM)**: `POST /projects/:id/crisp-dm/datasets/import` com `{ datasets: [...] }` (até
  1000), usado pelo app ao ler um CSV. Tudo ou nada: com alguma linha inválida responde 422 e `details.rows` traz
  `[{ row, errors }]`. Nomes que já existem no projeto ou se repetem no arquivo (sem diferenciar maiúsculas) são
  pulados e voltam em `skipped`, então reimportar não duplica. Registro `crispdm.datasets_import` na auditoria.

## 5.6.0 — 2026-11-12

### Adicionado
- **Modelos de projeto na Análise de Sistemas**: `GET /projects/:id/system-analysis/templates` e
  `POST /projects/:id/system-analysis/templates/:templateKey/apply`. O primeiro modelo, `ers-auth-profile`, é a ERS
  "Cadastro, Autenticação e Perfil de Usuário" (ISO/IEC/IEEE 29148 e IEEE 830): objetivo, escopo, descrição técnica e
  observações; RF01–RF20, RNF01–RNF19 e RD01–RD11; UC01–UC10 como histórias de usuário ligadas ao requisito
  principal; e 14 diagramas (casos de uso e componentes em PlantUML; classes, MER conceitual e lógico, atividades e
  sequência em Mermaid). Aplicar não apaga nada: só os campos vazios da análise são preenchidos e códigos/títulos que
  já existem são pulados, então reaplicar não duplica. `{projeto}` nos textos vira o nome do projeto. Registro
  `project.template` na auditoria.

## 5.5.0 — 2026-11-12

### Alterado
- **Novos preços**: Standard R$ 49,90/mês e Master R$ 79,90/mês (`PLAN_PRICES`). Vale para novas assinaturas;
  as já criadas no Asaas mantêm o valor contratado.
- **CRISP-DM só no Master**: a seção sai do Free e do Standard.

## 5.4.0 — 2026-11-12

### Adicionado
- **Master vitalício** (`users.lifetime`, migration 000025): plano Master sem cobrança, concedido só pelo administrador em
  `PATCH /admin/users/:id` (`lifetime`). Não aparece nas páginas públicas nem em `/auth/me`. A conta vitalícia não
  assina (409), não é rebaixada pela rotina de assinaturas e, ao receber o vitalício, tem a assinatura cancelada no Asaas.
  O dono do sistema (`ivam.developer@gmail.com`) fica administrador, Master e vitalício.

### Alterado
- Administradores e contas vitalícias são isentos de cobrança pela mesma regra (`isExempt`).

## 5.3.1 — 2026-11-11

### Alterado
- **Asaas em produção**: `ASAAS_API_URL` passa a ter como padrão `https://api.asaas.com/v3` (o sandbox fica só para
  testes). A API não sobe se a chave for de outro ambiente que não o da URL (`$aact_hmlg_` só no sandbox,
  `$aact_prod_` só na produção).

## 5.3.0 — 2026-11-11

### Adicionado
- **Planos com cobrança pelo Asaas** (`/billing`): Free (grátis), Standard (R$ 79,90/mês) e Master (R$ 179,00/mês),
  assinaturas mensais com fatura do Asaas (Pix, boleto ou cartão). `POST /billing/subscribe` cria o cliente (CPF/CNPJ)
  e a assinatura e devolve o link da fatura; webhook `POST /billing/webhooks/asaas` com token e idempotência
  (`payment_events`); `POST /billing/subscription/refresh` confere sem esperar o webhook; cancelamento com
  arrependimento em 7 dias (estorno) e acesso até o fim do período pago; troca de plano (maior cobra hoje, menor
  começa no fim do período). Script `npm run asaas:webhook`.
- **Seções por plano**: Free tem análise (Análise de Sistemas ou CRISP-DM), Scrum e Kanban; Standard acrescenta BPM e
  Pontos de Função; Master tem todas. Todos com IA. Seção fora do plano responde 403 com `details.plans`; o plano é
  lido no banco a cada requisição.
- **Free**: até 3 projetos na vida da conta (`users.projects_created`; excluir não libera a vaga; 403
  `project-limit`); projetos sem uso por 3 meses (`projects.last_used_at`) são excluídos pela rotina horária.
  `GET /projects` traz a `quota` e o `purgeAt` de cada projeto.
- **Compartilhamento de projetos** (`/projects/:id/members`): o dono convida pelo e-mail com acesso ao projeto
  inteiro ou só ao Kanban; o participante usa só as seções dos dois planos (dele e do dono). `GET /projects` lista
  também os compartilhados (`scope`), e `GET /projects/:id` traz `access` e `sections`.
- Migration 000024 (`subscriptions`, `payments`, `payment_events`, `project_members`, colunas novas em `users` e
  `projects`), variáveis `ASAAS_*`, OpenAPI, README e testes.

### Alterado
- PATCH e DELETE do projeto só para o dono (ou administrador Master). Excluir a conta cancela a assinatura no Asaas.
- A conta Asaas pode ser compartilhada com outros sistemas: o que esta API cria leva `externalReference`
  `konektron:`, e avisos de outras assinaturas são ignorados sem gravar nada.

## 5.2.0 — 2026-11-11

### Adicionado
- **Seção "Diagnóstico de dados"** (`data-diagnosis`, qualquer tipo de projeto), com três documentos por projeto em
  `/projects/:projectId/data-diagnosis`: `inventories` (Inventário Preliminar das Bases e Sistemas), `reports`
  (Relatório de Diagnóstico das Fontes e Fluxos de Dados) e `plans` (Plano de Trabalho para Implantação de Sistema).
  CRUD pelo `crudRouter`; `GET /` lista os três tipos sem o conteúdo. Cada documento guarda as seções do modelo em
  `content` (jsonb), validado por Zod: sistemas, bases, integrações e pendências; fontes, fluxos, qualidade (1 a 5 por
  dimensão), governança/LGPD, problemas, plano de ação e **avaliação de maturidade** (nível atual e alvo de 1 a 5,
  peso e evidências para fontes, fluxos, qualidade, governança e uso); fases, atividades, equipe, RACI, riscos,
  comunicação, checklist de go-live e aprovações. Migration 000023 (`dd_inventories`, `dd_reports`, `dd_plans`).
- `POST /projects/:projectId/ai-usage`: o app gera textos com a conta de IA do próprio usuário, direto do navegador;
  a API só registra na auditoria (`project.ai_text`) o campo, o modo e o provedor/modelo — nunca o texto nem a chave.

## 5.1.0 — 2026-10-18

### Adicionado
- **Login com Google** (UC002 A1): `POST /auth/google` recebe o ID token do botão do Google e confere a
  assinatura com `google-auth-library`. Entra pela conta vinculada; senão vincula a conta com o mesmo e-mail
  (verificado pelo Google); senão cria a conta sem senha, com e-mail verificado, após o aceite dos Termos
  (422 com `details.acceptTerms` até lá). Nova variável `GOOGLE_CLIENT_ID`; vazia, a rota responde 503.
- `hasPassword` e `googleLinked` no usuário (`/auth/me`, login e cadastro).
- Audit log `auth.login_google` e `auth.register_google`; o resumo do admin conta os logins pelo Google.

### Alterado
- `POST /auth/change-password`: `currentPassword` só é exigida quando a conta tem senha (conta só Google
  define a primeira senha).
- `DELETE /auth/me`: conta só Google confirma com `confirmEmail` em vez da senha.

## 5.0.0 — 2026-10-16

### Adicionado
- `POST /admin/contact-messages/:id/reply`: o administrador responde à mensagem de contato pela plataforma. O e-mail
  sai pelo SMTP do sistema para o remetente, citando a mensagem original e com resposta para `CONTACT_EMAIL`.
  Só marca como respondida (`reply`, `repliedAt`, `repliedBy`, migration 000022) se o envio der certo; se o
  servidor de e-mail recusar, devolve 502 com o motivo, e 503 quando não há SMTP configurado.

### Removido
- **Integração com o PagBank desfeita**: rotas `/billing/*` (planos, checkout, assinatura, cancelamento,
  webhook) e `/admin/subscriptions`, o serviço `pagbank.js`, o script `pagbank:webhook`, a rotina horária de
  fim de acesso, as variáveis `PAGBANK_ENV`, `PAGBANK_TOKEN`, `PLAN_PRICE_STANDARD`, `PLAN_PRICE_MASTER` e os
  logs de homologação do sandbox.
- Migration 000021: apaga as tabelas `subscriptions` e `payment_events`, deixa todos os usuários no plano Free
  e com papel `client`, exceto o dono do sistema (administrador com plano Master).

### Alterado
- **Todas as seções liberadas em todos os planos**, inclusive o Free (antes o Free tinha só Análise de Sistemas
  e Kanban). Os planos `free`, `standard` e `master` e os papéis continuam distintos no cadastro; todo cadastro
  novo começa `client`/`free` e o perfil é mudado pelo administrador em `PATCH /admin/users/:id`.
- **Administração só para administrador com plano Master** (`requireMasterAdmin`): usuários, logs, mensagens de
  contato e acesso a projetos de outros usuários. A checagem relê o banco a cada requisição, então um
  rebaixamento vale na hora; quem perde a administração tem as sessões encerradas.
- O administrador não pode mudar o próprio papel nem o próprio plano (perderia o acesso).
- OpenAPI e README sem planos pagos; seção "Perfis" explica a regra de acesso.

## 4.3.0 — 2026-10-16

### Adicionado
- **Assinaturas pelo PagBank (Checkout Recorrente)**: `POST /billing/checkout` cria um checkout com
  `recurrence_plan` mensal (só cartão de crédito, sem fim) e devolve o `payUrl` da página de pagamento do
  PagBank; a volta é `APP_URL/billing/return?ref={id}`. Um checkout aberto do mesmo plano é reaproveitado.
- `GET /billing/plans` (público), `GET /billing/subscription`, `POST /billing/subscriptions/:id/refresh`
  (confere no PagBank sem esperar o webhook), `POST /billing/subscription/cancel` e `GET /admin/subscriptions`.
- Webhook `POST /billing/webhooks/pagbank`: avisos de pedido, checkout e `subscription.*`; confere o
  `x-authenticity-token` e sempre relê o estado na API do PagBank antes de mudar o plano do usuário.
- O plano do usuário segue a assinatura (`active`/`trial`/`overdue`/`pending_action` liberam;
  `suspended`/`canceled`/`expired` voltam ao Free). Trocar de plano cancela a assinatura anterior;
  excluir a conta cancela as assinaturas no PagBank.
- Migration 000020 (`subscriptions`, `payment_events`), variáveis `PAGBANK_ENV`, `PAGBANK_TOKEN`,
  `PLAN_PRICE_STANDARD`, `PLAN_PRICE_MASTER`, script `npm run pagbank:webhook`, OpenAPI, README e testes.
- Aceite obrigatório dos termos e da cobrança recorrente no checkout (`acceptTerms`, `terms_accepted_at`).
- Cancelamento conforme o CDC: em até 7 dias do 1º pagamento, estorno integral automático pelo PagBank
  (arrependimento, art. 49); depois, a cobrança para e o plano segue até o fim do período pago (`access_until`),
  com rotina horária que devolve ao Free.
- `npm run mail:test` (confere o SMTP e envia um e-mail de teste); contato da API: konektron@orkneytech-lab.com.
- Logs de depuração das chamadas ao PagBank (`LOG_LEVEL=debug`) e logs do sandbox para a homologação.

### Corrigido (testes no sandbox do PagBank)
- 1º pagamento recusado vira assinatura `OVERDUE`: agora não libera o plano (atraso só mantém o acesso de quem
  já pagou).
- Busca de assinaturas na volta do checkout: o PagBank exige `created_at_end` junto de `created_at_start`;
  janela de datas com folga para o fuso de Brasília.
- URLs locais no checkout eram bloqueadas pelo firewall do PagBank (403); só URLs públicas são enviadas.
- Aviso de recurso inexistente no PagBank responde 200 (antes 502, o que faria o PagBank reenviar sem parar).

## 4.2.0 — 2026-10-16

### Adicionado
- **Scrum ↔ Kanban**: `POST /projects/:projectId/scrum/sprints/:id/publish-kanban` publica no Kanban as tasks
  da sprint que ainda não estão lá (itens do Sprint Backlog sem tasks ganham uma task). Os cartões trazem
  responsável, prazo (fim da sprint), sprint e item de origem.
- Colunas do Kanban com `taskStatus` (`todo`, `in_progress`, `done`): mover o cartão de uma task para uma
  coluna marcada muda a task; mudar a task no Scrum move o cartão. Quadro vazio ganha as três colunas
  (nomes no idioma de quem publica); quadro sem marcação é marcado pela ordem.
- Título e descrição sincronizados entre task e cartão; excluir a task exclui o cartão.
- O item do backlog acompanha as suas tasks (todas concluídas → item concluído; alguma reaberta → em
  andamento), o que alimenta o burndown, a velocidade e o incremento.
- `GET /sprints/:id/detail` traz `delivered` (itens e tasks concluídos, pontos entregues) e o `kanbanCardId`
  de cada task.
- `crudRouter` aceita `afterWrite`. Migration 000019, OpenAPI, README e testes.

## 4.1.0 — 2026-10-15

### Adicionado
- **Formulário de contato** (`POST /contact`, público; com token válido a mensagem fica ligada ao usuário): nome,
  e-mail, assunto e mensagem, com limite de 5 envios a cada 15 minutos e campo-armadilha anti-robô. As mensagens
  ficam no banco e, com `CONTACT_EMAIL` definido, também são enviadas por e-mail (com `Reply-To` do remetente).
  Caixa do admin em `/admin/contact-messages` (lista paginada com contagem por situação, mudar situação, excluir).
- Seção **Pontos de Função** (`/projects/:projectId/function-points`, projetos `software`, plano Master): contagens
  IFPUG por tipo (projeto de desenvolvimento, de melhoria ou aplicação), com escopo e fronteira, e funções de dados
  (ALI/AIE) e de transação (EE/SE/CE). Complexidade e PF são calculados pela API a partir de TD e TR/ALR (tabelas de
  complexidade e contribuição do IFPUG). O resumo traz as tabelas das planilhas (determinação do escopo,
  complexidade, contribuição), PF de dados e de transação, PF por ação (melhoria) e estimativa de esforço e custo.
- Seção **Scrum** (`/projects/:projectId/scrum`, qualquer tipo de projeto, planos Standard e Master): dados gerais
  (visão, Meta do Produto, Definição de Preparado e de Pronto, duração da sprint, acordos), papéis (Product Owner,
  Scrum Master, Developers, stakeholders), Product Backlog ordenável, Sprint Backlog, sprints com meta, tasks e
  incremento, eventos (planning, daily com atualizações por membro, review, retrospectiva, refinamento), burndown
  e velocidade.
- `shared/ordering.js`: ordenação manual por posição, agora usada pelo Kanban e pelo Product Backlog.
- Migrations 000016 a 000018; rotas documentadas no OpenAPI.

### Configuração
- Nova variável opcional `CONTACT_EMAIL` (vazia: as mensagens só ficam no banco).

## 4.0.0 — 2026-10-14

### Removido (incompatível)
- Seção **Visão de Sistema** (`/projects/:projectId/system-view` e a seção `system-view` do catálogo e dos
  planos): a Análise de Sistemas já cobre requisitos, histórias e diagramas. A migration 000012 continua no
  histórico e as tabelas dela (`system_specs`, `stakeholders`, `glossary_terms`, `use_cases`, `use_case_flows`,
  `use_case_relations`, `bdd_scenarios`) não são apagadas: nenhum dado é perdido no deploy.

### Adicionado
- Seção **Ontologias** (`/projects/:projectId/ontologies`, plano Master, qualquer tipo de projeto): catálogo com
  título, descrição, formato, IRI, versão, situação, contagens de classes, relacionamentos, propriedades e
  objetos, vocabulários (RDF, RDFS, OWL, Schema.org, RDFa, SKOS, Dublin Core, FOAF, PROV, DCAT, SHACL...),
  princípios (FAIR, CARE, 5 estrelas, TRUST), URL de publicação e de repositório, questões de competência e
  upload do arquivo (OWL, RDF/XML, OWL/XML, Turtle, N-Triples, N3, JSON-LD, OBO, RDFa...). O arquivo é lido na
  hora: formato, IRI, versão, vocabulários e contagens estimadas preenchem os campos vazios.
- Seção **BPM** (`/projects/:projectId/bpm`, planos Standard e Master): arquitetura de processos
  (macroprocesso → atividade, sem ciclos) com SIPOC, indicadores, problemas e melhorias, e diagramas AS IS / TO BE
  com upload de BPMN 2.0 (contagem de tarefas, eventos, gateways, pools e raias), imagem ou PDF.
- Seção **CommonKADS** (`/projects/:projectId/commonkads`, plano Master): as 17 planilhas (OM-1 a OM-5, TM-1,
  TM-2, AM-1, MAS, OTA-1, KM-1, CM-1, CM-2, DM-1 a DM-4) com situação, conteúdo com merge, cadastros de tarefas,
  conhecimento (com natureza, forma, disponibilidade e gargalos), agentes e transações, visão geral com lacunas
  entre os modelos e documento completo.
- Upload/download de arquivos (`shared/files.js`): corpo binário até 20 MB, nome em `X-File-Name`, conteúdo em
  tabela própria apagada em cascata. Erros 413 (grande demais) e 415 (não enviado como octet-stream).
- `crudRouter` aceita `afterDelete`; os vínculos jsonb do CommonKADS são limpos quando o registro citado é excluído.
- Migrations 000013 a 000015; rotas documentadas no OpenAPI (inclusive o corpo binário).

## 3.8.0 — 2026-10-13

### Adicionado
- `POST /projects/:projectId/system-view/import`: monta a Visão de Sistema a partir de um projeto da
  Análise de Sistemas — o próprio ou outro projeto `software` do usuário (o admin pode usar qualquer um).
  Copia análise, requisitos, histórias, diagramas e, se houver, a Visão de Sistema da origem, religando
  os vínculos (requisitos, generalização, histórias, cenários, `«include»`/`«extend»`). Gera um caso de
  uso por requisito funcional sem caso de uso (ator e cenário principal vindos da história vinculada) e
  stakeholders a partir dos papéis das histórias. Nada é sobrescrito; `dryRun: true` devolve a prévia.

## 3.7.0 — 2026-10-13

### Adicionado
- Seção **Visão de Sistema** (`/projects/:projectId/system-view`), extensão da Análise de Sistemas
  para projetos `software` nos planos Standard e Master. Base: a *Planilha de Análise* do projeto,
  a ISO/IEC/IEEE 29148 e o modelo de documentação de casos de uso de Guedes (*UML 2*, tab. 3.1).
  - Definições do software, stakeholders e glossário de domínio.
  - Casos de uso com ator principal e secundários, resumo, pré e pós-condições, restrições,
    generalização (sem ciclos), rastreabilidade com requisitos, cenários principal (um só),
    alternativos e de exceção (passos ator/sistema) e relações `«include»`/`«extend»`.
  - BDD: cenários Dado/Quando/Então, gerados a partir dos fluxos do caso de uso ou cadastrados à
    mão, e exportação Gherkin (`.feature` por história) em português, inglês ou espanhol.
  - Visão geral com lacunas de rastreabilidade e documento de especificação completo.
- Tipo de requisito `domain` (requisitos de domínio, RD) na Análise de Sistemas.
- Migration 000012; rotas documentadas no OpenAPI.

## 3.6.0 — 2026-10-12

### Adicionado
- Espanhol: o perfil aceita `locale: "es"` e as fases do CRISP-DM trazem o nome em `es`.

### Alterado
- Português (`pt-BR`) passa a ser o idioma padrão dos perfis novos (migration 000011);
  perfis existentes mantêm o idioma que têm.

## 3.5.0 — 2026-10-12

### Adicionado
- Seção **Kanban** (`/projects/:projectId/kanban`), em todos os planos e para qualquer tipo
  de projeto: quadro com colunas ordenadas (limite WIP opcional) e cartões com prioridade,
  prazo e responsável. `POST /columns/:id/move` e `POST /cards/:id/move` reordenam os
  vizinhos numa transação e devolvem o quadro atualizado.
- Migration 000010 (`kanban_columns`, `kanban_cards`); rotas na documentação OpenAPI.

## 3.4.0 — 2026-10-11

### Adicionado
- `DATABASE_URL` (formato dos painéis de hospedagem), com prioridade sobre as variáveis `DB_*`.
- `npm run db:check`: testa a conexão, mostra a versão do PostgreSQL e as migrations pendentes,
  com dicas para host não encontrado, porta fechada, senha e banco inexistente.
- `npm run db:tunnel`: abre um túnel SSH até o Postgres do EasyPanel sem expor a porta,
  localizando o contêiner sozinho (variáveis `SSH_HOST`, `SSH_USER`, `SSH_PORT`,
  `DB_CONTAINER`, `TUNNEL_PORT`).
- `Dockerfile` e `.dockerignore` para o deploy no painel da VPS; `npm run start:prod` aplica
  as migrations antes de subir a API.
- README: como acessar o banco da HostGator de fora (túnel SSH ou porta pública) e deploy com Docker.

### Corrigido
- `GET /admin/logs` passa a devolver `total`, como os demais endpoints paginados (necessário
  para a paginação do app).
- `GET /api/v1` respondia 404; agora devolve nome, versão e links de saúde e documentação,
  e a raiz `/` redireciona para ele.
- `birth_date` do perfil passa a ser criada pela migration 000009. Antes ela tinha sido incluída
  na 000004 já aplicada, então bancos existentes ficavam sem a coluna e `/profiles/me` falhava.

## 3.3.0 — 2026-10-11

### Adicionado
- Página de documentação em `/api/v1/docs/` (Swagger UI servido localmente, sem CDN) e
  especificação OpenAPI 3.1 em `/api/v1/docs/openapi.json`, gerada dos schemas Zod.
  Login/cadastro pelo *Try it out* autorizam a página automaticamente.
- Variável `DOCS_ENABLED` (padrão `true`).

### Alterado
- Schemas de endereços e de filtro de logs movidos para `*.schemas.js`.
- `storyPoints` validado com `z.literal` (aparece como enum na documentação).

### Corrigido
- `.gitignore` ignorava `src/modules/logs/` (a regra `logs/` valia para qualquer pasta), então
  o módulo de logs ficava fora do repositório e a API não iniciava a partir de um clone.

## 3.2.0 — 2026-10-11

Incorpora as funcionalidades da API legada (`api-konektron-node` v2, TypeScript/MySQL/Sequelize).

### Adicionado
- Seção **Análise de Sistemas** (`/projects/:projectId/system-analysis`, projetos `software`,
  todos os planos): análise (objetivo, escopo, descrição técnica), requisitos, histórias de
  usuário (com vínculo ao requisito) e diagramas (URL ou fonte Mermaid/PlantUML), visão geral
  e relatório com rastreabilidade. Substitui `/analysis`, `/requirements`, `/userStories` e
  `/diagrams` da API legada e as tabelas `*_have_*`.
- `POST /auth/change-password` (exige a senha atual; encerra as outras sessões e devolve tokens
  novos) — substitui `PUT /users/password/:userId`, que não exigia autenticação.
- `DELETE /auth/me` (exige a senha) — substitui `DELETE /users/delete/:userId`.
- `POST /auth/resend-verification`.
- `birthDate` no perfil (o `dateBirth` da API legada).
- Filtros de listagem no `crudRouter` (`filters`), ex.: `GET .../requirements?type=functional`.
- `GET /engineering/sections` informa `projectType` de cada seção.
- Seed de projeto de software de demonstração.

### Corrigido
- Colunas `date` deslocavam um dia ao serializar em UTC (`collectedAt`, `birthDate`).
- `X-Request-Id` longo/arbitrário quebrava a gravação no `audit_logs`; agora só é reaproveitado
  se tiver até 100 caracteres seguros.
- Contas excluídas mantinham o e-mail (coluna única), impedindo novo cadastro; agora os dados de
  login são anonimizados na exclusão.
- Falha de SMTP no cadastro/recuperação devolvia 500 depois de o usuário já ter sido criado;
  agora é registrada no log.
- Corpo de `POST /auth/logout` passa a ser validado.

## 3.1.0 — 2026-10-11

### Adicionado
- Módulo **CRISP-DM**: fases com conteúdo por tarefa (jsonb com merge), objetivos,
  datasets com dicionário de dados, passos de preparação, modelos e métricas,
  visão geral com progresso e relatório completo.
- Tipo de projeto (`software` | `data_analysis`); fases CRISP-DM criadas automaticamente.
- `crudRouter` genérico com escopo, validação e hooks.
- Conversão automática snake_case ↔ camelCase entre banco e API.
- Trigger `set_updated_at` no banco (dispensa atualizar `updated_at` no código).
- Request ID (`X-Request-Id`) nos logs e no `audit_logs`.
- Detecção de reuso de refresh token (revoga todas as sessões).
- Logout de todos os dispositivos (`allDevices: true`).
- Resumo do admin com usuários por plano e projetos por tipo.
- Testes com `node:test`, ESLint 9 (flat config), workflow de CI no GitHub Actions.
- Seed de projeto CRISP-DM de demonstração.

### Alterado
- Node 24 (`.nvmrc` 24.21.0): `process.loadEnvFile()` no lugar do `dotenv`,
  *subpath imports* (`#config/...`), import de JSON com `with { type: 'json' }`.
- Express 4 → 5: erros async tratados nativamente (removido `asyncHandler`).
- Zod 3 → 4 (`z.email()`, `z.uuid()`, `z.flattenError`).
- bcryptjs 3, nodemailer 7, express-rate-limit 8.
- `PUT /profiles/me` → `PATCH /profiles/me`; endereços com `PATCH` (atualização parcial).
- Login compara hash mesmo quando o e-mail não existe (evita enumeração por tempo de resposta).
- Bigint/numeric do Postgres retornam como `number`.
- Índice parcial garante um único endereço principal por usuário.
- Admin não pode excluir/desativar a própria conta nem mudar o próprio papel.

### Removido
- Dependência `dotenv` e `pgcrypto` (`gen_random_uuid()` é nativo no PostgreSQL 13+).
