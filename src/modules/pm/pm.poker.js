import { db } from '#database/connection.js';
import { invalid } from '#shared/projectRefs.js';
import { AppError } from '#utils/AppError.js';
import * as C from './pm.constants.js';
import { assertEstimate, pmService } from './pm.service.js';

// Scrum Poker: a equipe vota com as cartas do baralho do quadro; os votos ficam ocultos até alguém com
// edição revelar. Uma nova rodada limpa a mesa (os votos antigos ficam guardados por rodada).

/**
 * Estatística dos votos revelados: média, mínimo e máximo (cartas numéricas), carta mais votada, consenso
 * e a carta sugerida (a do baralho mais próxima da média; no empate, a maior).
 */
export function pokerStats(method, values) {
  const counted = values.filter((v) => !C.SPECIAL_CARDS.includes(v));
  const numbers = counted.map((v) => C.cardPoints(method, v)).filter((n) => n != null);
  const tally = {};
  for (const v of values) tally[v] = (tally[v] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(tally));
  const mostVoted = Object.keys(tally).filter((v) => tally[v] === top);

  let suggestion = null;
  let average = null;
  if (numbers.length) {
    average = numbers.reduce((a, b) => a + b, 0) / numbers.length;
    let best = Infinity;
    for (const card of C.estimateCards(method)) {
      const p = C.cardPoints(method, card);
      if (p == null) continue;
      const d = Math.abs(p - average);
      if (d < best || d === best) {
        best = d;
        suggestion = card;
      }
    }
  }
  return {
    votes: values.length,
    tally,
    mostVoted,
    average: average == null ? null : Math.round(average * 100) / 100,
    min: numbers.length ? Math.min(...numbers) : null,
    max: numbers.length ? Math.max(...numbers) : null,
    consensus: counted.length > 0 && counted.length === values.length && new Set(counted).size === 1,
    suggestion,
  };
}

const SESSION_COLUMNS = [
  's.*', 't.number as taskNumber', 't.title as taskTitle', 't.estimate as taskEstimate',
];

async function findSession(boardId, sessionId, trx = db) {
  const s = await trx('pm_poker_sessions as s')
    .leftJoin('pm_tasks as t', 't.id', 's.taskId')
    .where({ 's.id': sessionId, 's.boardId': boardId })
    .first(SESSION_COLUMNS);
  if (!s) throw AppError.notFound('Sessão de Scrum Poker');
  return s;
}

export const pokerService = {
  list: (boardId) =>
    db('pm_poker_sessions as s')
      .leftJoin('pm_tasks as t', 't.id', 's.taskId')
      .where('s.boardId', boardId)
      .orderBy('s.createdAt', 'desc')
      .limit(100)
      .select(
        ...SESSION_COLUMNS,
        db('pm_poker_votes as v').where('v.sessionId', db.ref('s.id')).where('v.round', db.ref('s.round')).count('*').as('voteCount'),
      )
      .then((rows) => rows.map((r) => ({ ...r, voteCount: Number(r.voteCount) }))),

  async create(req, { taskId, title }) {
    const { board } = req;
    let task = null;
    if (taskId) {
      task = await db('pm_tasks').where({ id: taskId, boardId: board.id }).first('id', 'number', 'title');
      if (!task) throw invalid('taskId', 'Tarefa não pertence a este quadro');
    }
    const [row] = await db('pm_poker_sessions')
      .insert({
        boardId: board.id,
        taskId: task?.id ?? null,
        title: title?.trim() || `#${task.number} ${task.title}`.slice(0, 200),
        deck: board.estimationMethod,
        createdBy: req.user.id,
      })
      .returning('id');
    return this.detail(req, row.id);
  },

  /**
   * Mesa da sessão: participantes do quadro com o voto da rodada atual. Antes de revelar, cada um vê só o
   * próprio voto (dos outros, só se já votaram).
   */
  async detail(req, sessionId) {
    const session = await findSession(req.board.id, sessionId);
    const [people, votes] = await Promise.all([
      pmService.people(req.board),
      db('pm_poker_votes').where({ sessionId, round: session.round }).select('userId', 'value', 'updatedAt'),
    ]);
    const hidden = session.status === 'voting';
    const voteOf = Object.fromEntries(votes.map((v) => [v.userId, v.value]));
    const everyone = [
      { ...people.owner, role: 'owner' },
      ...people.members.map(({ id: _memberId, createdAt: _createdAt, ...m }) => m),
    ];
    const participants = everyone.map((p) => ({
      userId: p.userId,
      email: p.email,
      fullName: p.fullName,
      role: p.role,
      voted: p.userId in voteOf,
      value: !hidden || p.userId === req.user.id ? (voteOf[p.userId] ?? null) : null,
    }));
    return {
      session,
      deck: { method: session.deck, cards: C.DECKS[session.deck]?.cards ?? [], estimateCards: C.estimateCards(session.deck) },
      participants,
      myVote: voteOf[req.user.id] ?? null,
      stats: hidden ? null : pokerStats(session.deck, votes.map((v) => v.value)),
      canFacilitate: req.boardPerms.canEdit,
      canVote: req.boardPerms.canVote,
    };
  },

  async vote(req, sessionId, value) {
    const session = await findSession(req.board.id, sessionId);
    if (session.status !== 'voting') throw new AppError('A votação desta rodada já foi revelada', 409);
    if (!C.DECKS[session.deck]?.cards.includes(value)) {
      throw invalid('value', `Use uma carta do baralho: ${C.DECKS[session.deck].cards.join(', ')}`);
    }
    await db('pm_poker_votes')
      .insert({ sessionId, userId: req.user.id, round: session.round, value })
      .onConflict(['sessionId', 'userId', 'round'])
      .merge({ value });
    return this.detail(req, sessionId);
  },

  async withdraw(req, sessionId) {
    const session = await findSession(req.board.id, sessionId);
    if (session.status !== 'voting') throw new AppError('A votação desta rodada já foi revelada', 409);
    await db('pm_poker_votes').where({ sessionId, userId: req.user.id, round: session.round }).del();
    return this.detail(req, sessionId);
  },

  async reveal(req, sessionId) {
    const session = await findSession(req.board.id, sessionId);
    if (session.status !== 'voting') throw new AppError('Esta rodada já foi revelada', 409);
    await db('pm_poker_sessions').where({ id: sessionId }).update({ status: 'revealed' });
    return this.detail(req, sessionId);
  },

  // Nova rodada: mesa limpa, mesma tarefa (também reabre uma sessão encerrada)
  async newRound(req, sessionId) {
    const session = await findSession(req.board.id, sessionId);
    await db('pm_poker_sessions')
      .where({ id: sessionId })
      .update({ status: 'voting', round: session.round + 1, result: null });
    return this.detail(req, sessionId);
  },

  // Encerra com a estimativa escolhida; com tarefa, grava a estimativa nela
  async accept(req, sessionId, value) {
    await db.transaction(async (trx) => {
      const session = await findSession(req.board.id, sessionId, trx);
      if (session.status === 'voting') throw new AppError('Revele os votos antes de aceitar a estimativa', 409);
      assertEstimate(session.deck, value);
      if (session.taskId) {
        if (session.deck !== req.board.estimationMethod) {
          throw new AppError('O método de estimativa do quadro mudou: abra uma nova sessão para esta tarefa', 409);
        }
        await trx('pm_tasks').where({ id: session.taskId, boardId: req.board.id }).update({ estimate: value });
      }
      await trx('pm_poker_sessions').where({ id: sessionId }).update({ status: 'closed', result: value });
    });
    return this.detail(req, sessionId);
  },

  async remove(req, sessionId) {
    const n = await db('pm_poker_sessions').where({ id: sessionId, boardId: req.board.id }).del();
    if (!n) throw AppError.notFound('Sessão de Scrum Poker');
  },
};
