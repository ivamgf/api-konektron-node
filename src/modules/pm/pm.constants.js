// Gestão de projetos — quadros Kanban próprios, estimativas e Scrum Poker

// Baralhos de estimativa. `?` (não sei) e `coffee` (pausa) servem só para votar: não viram estimativa.
// `points` dá um valor numérico a cada carta (tamanhos de camiseta inclusive) para somas e médias.
export const DECKS = Object.freeze({
  fibonacci: {
    cards: ['0', '1', '2', '3', '5', '8', '13', '21', '34', '55', '89', '?', 'coffee'],
  },
  // a sequência do Planning Poker (Fibonacci modificada, com ½, 20, 40 e 100)
  modified_fibonacci: {
    cards: ['0', '1/2', '1', '2', '3', '5', '8', '13', '20', '40', '100', '?', 'coffee'],
  },
  tshirt: {
    cards: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '?', 'coffee'],
    points: { XS: 1, S: 2, M: 3, L: 5, XL: 8, XXL: 13 },
  },
  powers_of_two: {
    cards: ['0', '1', '2', '4', '8', '16', '32', '64', '?', 'coffee'],
  },
  // horas ideais de trabalho
  hours: {
    cards: ['1', '2', '4', '8', '12', '16', '24', '32', '40', '?', 'coffee'],
  },
});
export const ESTIMATION_METHODS = Object.keys(DECKS);
export const SPECIAL_CARDS = ['?', 'coffee'];

/** Valor numérico da carta (ou null: ?, café, carta de outro baralho) */
export function cardPoints(method, value) {
  if (value == null || SPECIAL_CARDS.includes(value)) return null;
  const deck = DECKS[method];
  if (deck?.points) return deck.points[value] ?? null;
  if (value === '1/2') return 0.5;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Cartas que podem ser a estimativa de uma tarefa (sem ? e café) */
export const estimateCards = (method) => DECKS[method].cards.filter((c) => !SPECIAL_CARDS.includes(c));

export const COLUMN_KINDS = ['backlog', 'todo', 'doing', 'done', 'custom'];
// quadro novo: as colunas básicas, nesta ordem
export const DEFAULT_COLUMNS = ['backlog', 'todo', 'doing', 'done'];
export const DEFAULT_COLUMN_NAMES = {
  'pt-BR': { backlog: 'Backlog', todo: 'A fazer', doing: 'Fazendo', done: 'Concluído' },
  en: { backlog: 'Backlog', todo: 'To do', doing: 'In progress', done: 'Done' },
  es: { backlog: 'Backlog', todo: 'Por hacer', doing: 'En curso', done: 'Hecho' },
};
export const LOCALES = Object.keys(DEFAULT_COLUMN_NAMES);

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const MEMBER_ROLES = ['editor', 'viewer'];

// Origens de uma tarefa: cartão do Kanban do projeto ligado (importado sozinho), história de usuário,
// requisito ou item do Product Backlog (importados pelo usuário)
export const SOURCE_TYPES = ['kanban_card', 'user_story', 'requirement', 'scrum_item'];
export const IMPORTABLE_SOURCES = ['user_story', 'requirement', 'scrum_item'];

// Anexos das tarefas: o dono define o limite por arquivo (em MB) até o teto abaixo
export const ATTACHMENT_MAX_MB = 20;
export const ATTACHMENT_DEFAULT_MB = 10;
export const MAX_ATTACHMENTS_PER_TASK = 30;
export const ATTACHMENT_EXTENSIONS = [
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'md', 'csv', 'json', 'xml',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'zip', 'bpmn', 'drawio',
];

export const POKER_STATUS = ['voting', 'revealed', 'closed'];
