// Arquivo de exemplo para o usuário criar o próprio modelo de projeto (GET /templates/example).
// É um JSON válido para POST /templates: o usuário troca os textos, apaga ou repete os itens e envia de volta.
// As chaves "format" e "_ajuda" são só orientação e são descartadas na validação.
import { lines } from './helpers.js';

export const USER_TEMPLATE_FORMAT = 'konektron-template/1';

export const userTemplateExample = {
  format: USER_TEMPLATE_FORMAT,
  _ajuda: [
    'Modelo próprio do KonekTron: troque os textos de exemplo, apague o que não usar e envie o arquivo em "Adicionar modelo próprio".',
    'Obrigatório: "name" e algum conteúdo (análise, requisitos, casos de uso ou diagramas). Todo o resto é opcional.',
    'Em qualquer texto, {projeto} vira o nome do projeto em que o modelo for aplicado.',
    'requirements[].type: functional, non_functional, domain ou business_rule.',
    'priority (requisitos e casos de uso): must, should, could ou wont.',
    'requirements[].status: proposed, approved, implemented ou rejected. userStories[].status: backlog, ready, in_progress ou done.',
    'code: até 20 letras, dígitos, ".", "-" ou "_" (ex.: RF01), único em cada lista.',
    'userStories[].requirementCode liga o caso de uso a um requisito deste mesmo arquivo, pelo código.',
    'userStories[].storyPoints: 0, 1, 2, 3, 5, 8, 13, 21, 40 ou 100.',
    'diagrams[].type: use_case, class, sequence, activity, state, component, deployment, er, bpmn, flowchart, data_flow, data_model, dimensional, pipeline, architecture, lineage ou other.',
    'diagrams[].notation: mermaid, plantuml, drawio, bpmn_xml, image ou other; o código vai em "source". Títulos de diagrama não se repetem.',
    'Limites: 500 requisitos, 500 casos de uso, 200 diagramas e 1 MB por arquivo.',
  ],
  name: 'Meu modelo – Sistema de agendamento',
  description: 'Ponto de partida para os sistemas de agendamento que desenvolvo: análise, requisitos, casos de uso e diagramas.',
  analysis: {
    goal: 'Descrever os requisitos do sistema {projeto}, que permite a clientes agendar atendimentos on-line.',
    scope: lines(
      'Dentro do escopo: cadastro de clientes, agenda de horários, confirmação por e-mail.',
      'Fora do escopo: pagamento on-line.',
    ),
    technicalDescription: 'Aplicação web (SPA) com API REST e banco de dados relacional.',
    notes: 'Revise este modelo com os interessados antes de aprovar os requisitos de {projeto}.',
  },
  requirements: [
    {
      code: 'RF01',
      title: 'Agendar atendimento',
      description: 'O sistema deve permitir que o cliente escolha um horário livre e confirme o agendamento.',
      type: 'functional',
      priority: 'must',
      status: 'proposed',
      technicalDescription: 'Casos de uso: UC01',
    },
    {
      code: 'RNF01',
      title: 'Tempo de resposta',
      description: 'As telas de agenda devem carregar em até 2 segundos em 95% das requisições.',
      type: 'non_functional',
      subType: 'Desempenho',
      priority: 'should',
    },
    {
      code: 'RD01',
      title: 'Horário de funcionamento',
      description: 'Só podem ser agendados horários dentro do expediente cadastrado pelo estabelecimento.',
      type: 'domain',
      priority: 'must',
    },
  ],
  userStories: [
    {
      code: 'UC01',
      title: 'Agendar atendimento',
      requirementCode: 'RF01',
      asA: 'cliente',
      iWant: 'escolher um horário livre e confirmar o agendamento',
      soThat: 'eu seja atendido sem precisar telefonar',
      acceptanceCriteria: lines(
        'Dado que há horários livres, quando escolho um e confirmo, então o horário fica reservado para mim.',
        'Dado que o horário foi ocupado por outra pessoa, quando confirmo, então vejo um aviso e escolho outro.',
      ),
      storyPoints: 5,
      priority: 'must',
      status: 'backlog',
    },
  ],
  diagrams: [
    {
      title: 'Casos de uso – Agendamento',
      type: 'use_case',
      description: 'Visão geral dos atores e casos de uso de {projeto}.',
      notation: 'mermaid',
      source: lines('flowchart TD', '  cliente([Cliente]) --> uc01((Agendar atendimento))'),
    },
  ],
};
