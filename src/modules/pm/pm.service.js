import { canAccessSection, isMasterAdmin, SECTIONS } from '#config/plans.js';
import { db } from '#database/connection.js';
import { extensionOf, mimeOf, sha256 } from '#shared/files.js';
import { insertAt, nextPosition, renumber } from '#shared/ordering.js';
import { invalid } from '#shared/projectRefs.js';
import { AppError } from '#utils/AppError.js';
import { BOARD_ACCESS, boardPermissions } from './pm.access.js';
import * as C from './pm.constants.js';

// ---------------------------------------------------------------- utilitários

const PEOPLE_COLUMNS = ['u.id as userId', 'u.email', 'u.plan', 'pr.fullName'];
const person = (q) => q.leftJoin('profiles as pr', 'pr.userId', 'u.id');

/** Pode criar quadros: a Gestão de projetos está no plano (Standard, Master ou administrador Master) */
export const canCreateBoards = (account) => canAccessSection(account, SECTIONS.PROJECT_MANAGEMENT);

// Trava o quadro: numeração das tarefas e movimentos simultâneos ficam em fila
const lockBoard = (trx, boardId) => trx('pm_boards').where({ id: boardId }).forUpdate().first('id');

async function nextNumber(trx, boardId) {
  const row = await trx('pm_tasks').where({ boardId }).max({ max: 'number' }).first();
  return (row?.max ?? 0) + 1;
}

/** Coluna padrão de um tipo (a primeira daquele tipo) ou, sem ela, a primeira do quadro */
const columnOfKind = (columns, ...kinds) => {
  for (const kind of kinds) {
    const c = columns.find((col) => col.kind === kind);
    if (c) return c;
  }
  return columns[0] ?? null;
};

/** Estimativa válida no baralho do quadro (ou null) */
export function assertEstimate(method, estimate) {
  if (estimate == null) return;
  if (!C.estimateCards(method).includes(estimate)) {
    throw invalid('estimate', `Use uma carta do baralho do quadro: ${C.estimateCards(method).join(', ')}`);
  }
}

/** Valor de estimativa vindo de pontos (história, item do backlog) que existe no baralho, ou null */
const estimateFromPoints = (method, points) =>
  points == null ? null : (C.estimateCards(method).find((c) => C.cardPoints(method, c) === Number(points)) ?? null);

// MoSCoW (análise) → prioridade da tarefa
/** { stories: {id: {id, code, title}}, requirements: {...} } das histórias/requisitos citados pelas tarefas */
async function workItemRefs(tasks) {
  const ids = (field) => [...new Set(tasks.map((t) => t[field]).filter(Boolean))];
  const load = async (table, list) =>
    list.length ? Object.fromEntries((await db(table).whereIn('id', list).select('id', 'code', 'title')).map((r) => [r.id, r])) : {};
  const [stories, requirements] = await Promise.all([
    load('user_stories', ids('userStoryId')),
    load('requirements', ids('requirementId')),
  ]);
  return { stories, requirements };
}

/** Ao trocar (ou tirar) o projeto do quadro, solta os vínculos com histórias/requisitos de outro projeto */
async function unlinkWorkItems(trx, board) {
  for (const [field, table] of [['userStoryId', 'user_stories'], ['requirementId', 'requirements']]) {
    const q = trx('pm_tasks').where({ boardId: board.id }).whereNotNull(field);
    if (board.projectId) q.whereNotIn(field, trx(table).where({ projectId: board.projectId }).select('id'));
    await q.update({ [field]: null });
  }
}

const MOSCOW_PRIORITY = { must: 'high', should: 'medium', could: 'low', wont: 'low' };

const STORY_LABELS = {
  'pt-BR': { asA: 'Como', iWant: 'quero', soThat: 'para', criteria: 'Critérios de aceitação' },
  en: { asA: 'As', iWant: 'I want', soThat: 'so that', criteria: 'Acceptance criteria' },
  es: { asA: 'Como', iWant: 'quiero', soThat: 'para', criteria: 'Criterios de aceptación' },
};

// ---------------------------------------------------------------- projeto ligado

/**
 * Quem liga um projeto ao quadro precisa ter acesso a ele: dono, participante (projeto inteiro ou só o
 * Kanban) ou administrador Master. Devolve { id, name, type, access }.
 */
export async function assertCanLinkProject(user, projectId) {
  const project = await db('projects').where({ id: projectId }).whereNull('deletedAt').first('id', 'name', 'type', 'ownerId');
  if (!project) throw invalid('projectId', 'Projeto não encontrado');
  if (project.ownerId === user.id) return { ...project, access: 'owner' };
  const member = await db('project_members').where({ projectId, userId: user.id }).first('access');
  if (member) return { ...project, access: member.access };
  if (isMasterAdmin(user)) return { ...project, access: 'admin' };
  throw invalid('projectId', 'Projeto não encontrado');
}

/**
 * Traz para o quadro os cartões do Kanban do projeto ligado que ainda não estão nele (uma vez cada).
 * A coluna segue a situação que a coluna do Kanban representa (A fazer, Em andamento, Concluído), depois
 * o nome igual; sem correspondência, o cartão entra em "A fazer".
 */
export async function syncKanban(trx, board, userId = null) {
  if (!board.projectId) return 0;
  const cards = await trx('kanban_cards as c')
    .join('kanban_columns as k', 'k.id', 'c.columnId')
    .where('c.projectId', board.projectId)
    .whereNotExists(
      trx('pm_tasks as t')
        .where('t.boardId', board.id)
        .where('t.sourceType', 'kanban_card')
        .whereRaw('t.source_id = c.id'),
    )
    .orderBy([{ column: 'k.position' }, { column: 'c.position' }])
    .select('c.id', 'c.title', 'c.description', 'c.priority', 'c.dueDate', 'k.taskStatus', 'k.name as columnName');
  if (!cards.length) return 0;

  await lockBoard(trx, board.id);
  const columns = await trx('pm_columns').where({ boardId: board.id }).orderBy(['position', 'createdAt']);
  if (!columns.length) return 0;
  const byName = new Map(columns.map((c) => [c.name.trim().toLowerCase(), c]));
  const statusKind = { todo: 'todo', in_progress: 'doing', done: 'done' };
  const pick = (card) =>
    (card.taskStatus && columnOfKind(columns, statusKind[card.taskStatus])) ||
    byName.get(card.columnName.trim().toLowerCase()) ||
    columnOfKind(columns, 'todo', 'backlog');

  let number = await nextNumber(trx, board.id);
  const positions = new Map();
  const rows = [];
  for (const card of cards) {
    const column = pick(card);
    if (!positions.has(column.id)) positions.set(column.id, await nextPosition(trx, 'pm_tasks', { columnId: column.id }));
    const position = positions.get(column.id);
    positions.set(column.id, position + 1);
    rows.push({
      boardId: board.id,
      columnId: column.id,
      number: number++,
      position,
      title: card.title,
      description: card.description,
      priority: card.priority,
      dueDate: card.dueDate,
      sourceType: 'kanban_card',
      sourceId: card.id,
      createdBy: userId,
    });
  }
  const inserted = await trx('pm_tasks').insert(rows).onConflict(['boardId', 'sourceType', 'sourceId']).ignore().returning('id');
  return inserted.length;
}

// ---------------------------------------------------------------- quadros

export const pmService = {
  async list(user, { page, pageSize, scope = 'all' }) {
    const account = await db('users').where({ id: user.id }).first('id', 'role', 'plan');
    const q = db('pm_boards as b')
      .join('users as o', 'o.id', 'b.ownerId')
      .leftJoin('pm_members as m', function joinMember() {
        this.on('m.boardId', '=', 'b.id').andOnVal('m.userId', '=', user.id);
      })
      .leftJoin('projects as p', function joinProject() {
        this.on('p.id', '=', 'b.projectId').andOnNull('p.deletedAt');
      })
      .whereNull('b.deletedAt');
    if (scope === 'owned') q.where('b.ownerId', user.id);
    else if (scope === 'shared') q.whereNotNull('m.id').whereNot('b.ownerId', user.id);
    else q.where((w) => w.where('b.ownerId', user.id).orWhereNotNull('m.id'));

    const [{ count }] = await q.clone().count({ count: '*' });
    const rows = await q
      .select(
        'b.*', 'o.email as ownerEmail', 'o.plan as ownerPlan', 'o.role as ownerRole', 'm.role as memberRole',
        'p.name as projectName', 'p.type as projectType',
        db('pm_tasks as t').where('t.boardId', db.ref('b.id')).count('*').as('taskCount'),
        db('pm_tasks as t')
          .join('pm_columns as c', 'c.id', 't.columnId')
          .where('t.boardId', db.ref('b.id'))
          .where('c.kind', 'done')
          .count('*')
          .as('doneCount'),
      )
      .orderBy('b.updatedAt', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const data = rows.map(({ ownerPlan, ownerRole, memberRole, ownerEmail, projectName, projectType, ...b }) => {
      const access = b.ownerId === user.id ? BOARD_ACCESS.OWNER : memberRole;
      return {
        ...b,
        taskCount: Number(b.taskCount),
        doneCount: Number(b.doneCount),
        ownerEmail: access === BOARD_ACCESS.OWNER ? null : ownerEmail,
        project: b.projectId && projectName ? { id: b.projectId, name: projectName, type: projectType } : null,
        ...boardPermissions(access, { role: ownerRole, plan: ownerPlan }),
      };
    });
    return { data, page, pageSize, total: Number(count), canCreate: canCreateBoards(account) };
  },

  async create(user, { locale = 'pt-BR', ...data }) {
    const account = await db('users').where({ id: user.id }).first('id', 'role', 'plan');
    if (!canCreateBoards(account)) {
      throw new AppError('Seu plano não permite criar quadros de gestão de projetos. Assine o Standard ou o Master.', 403, {
        section: SECTIONS.PROJECT_MANAGEMENT,
        reason: 'plan',
        plans: ['standard', 'master'],
      });
    }
    if (data.projectId) await assertCanLinkProject(account, data.projectId);
    return db.transaction(async (trx) => {
      const [board] = await trx('pm_boards').insert({ ...data, ownerId: user.id }).returning('*');
      const names = C.DEFAULT_COLUMN_NAMES[locale] ?? C.DEFAULT_COLUMN_NAMES['pt-BR'];
      await trx('pm_columns').insert(
        C.DEFAULT_COLUMNS.map((kind, position) => ({ boardId: board.id, kind, position, name: names[kind] })),
      );
      const imported = await syncKanban(trx, board, user.id);
      return { ...board, imported };
    });
  },

  async update(user, board, data) {
    if (!Object.keys(data).length) throw new AppError('Nenhum campo para atualizar', 400);
    if (data.projectId && data.projectId !== board.projectId) await assertCanLinkProject(user, data.projectId);
    return db.transaction(async (trx) => {
      const [updated] = await trx('pm_boards').where({ id: board.id }).update(data).returning('*');
      if (data.projectId !== undefined && data.projectId !== board.projectId) await unlinkWorkItems(trx, updated);
      const imported = await syncKanban(trx, updated, user.id);
      return { ...updated, imported };
    });
  },

  remove: (board) => db('pm_boards').where({ id: board.id }).update({ deletedAt: db.fn.now() }),

  /** Pessoas do quadro (dono + participantes): para responsáveis, votos e compartilhamento */
  async people(board) {
    const owner = await person(db('users as u')).where('u.id', board.ownerId).first(PEOPLE_COLUMNS);
    const members = await person(db('pm_members as m').join('users as u', 'u.id', 'm.userId'))
      .where('m.boardId', board.id)
      .whereNull('u.deletedAt')
      .orderBy('m.createdAt')
      .select('m.id', 'm.role', 'm.createdAt', ...PEOPLE_COLUMNS);
    return { owner, members };
  },

  /**
   * Quadro completo: colunas com as tarefas, baralho, pessoas e permissões. Antes, traz os cartões novos do
   * Kanban do projeto ligado (quem só lê o quadro não dispara a sincronização).
   */
  async view(req) {
    const { board, boardPerms: perms } = req;
    let imported = 0;
    if (perms.canEdit && board.projectId) imported = await db.transaction((trx) => syncKanban(trx, board, req.user.id));

    const [columns, tasks, attachments, people, project] = await Promise.all([
      db('pm_columns').where({ boardId: board.id }).orderBy([{ column: 'position' }, { column: 'createdAt' }]),
      db('pm_tasks').where({ boardId: board.id }).orderBy([{ column: 'position' }, { column: 'createdAt' }]),
      db('pm_attachments').where({ boardId: board.id }).groupBy('taskId').select('taskId').count({ n: '*' }),
      this.people(board),
      board.projectId
        ? db('projects').where({ id: board.projectId }).whereNull('deletedAt').first('id', 'name', 'type')
        : null,
    ]);
    const attachmentCount = Object.fromEntries(attachments.map((a) => [a.taskId, Number(a.n)]));
    const refs = await workItemRefs(tasks);
    const byColumn = Object.groupBy(
      tasks.map((t) => ({
        ...t,
        attachmentCount: attachmentCount[t.id] ?? 0,
        userStory: refs.stories[t.userStoryId] ?? null,
        requirement: refs.requirements[t.requirementId] ?? null,
      })),
      (t) => t.columnId,
    );
    const deck = C.DECKS[board.estimationMethod];
    return {
      board: { ...board, ownerEmail: req.boardOwner?.email },
      ...perms,
      project: project ?? null,
      deck: { method: board.estimationMethod, cards: deck.cards, estimateCards: C.estimateCards(board.estimationMethod), points: deck.points ?? null },
      people,
      imported,
      columns: columns.map((c) => ({ ...c, tasks: byColumn[c.id] ?? [] })),
    };
  },

  // ---------------------------------------------------------------- colunas e tarefas

  async assertColumn(trx, boardId, columnId) {
    const column = await trx('pm_columns').where({ id: columnId, boardId }).first('id');
    if (!column) throw invalid('columnId', 'Coluna não pertence a este quadro');
  },

  async assertAssignee(board, assigneeId) {
    if (assigneeId == null || assigneeId === board.ownerId) return;
    const member = await db('pm_members').where({ boardId: board.id, userId: assigneeId }).first('id');
    if (!member) throw invalid('assigneeId', 'O responsável precisa participar do quadro');
  },

  /** A história/o requisito que a tarefa desenvolve precisa ser do projeto ligado ao quadro */
  async assertWorkItems(board, data) {
    const checks = [
      ['userStoryId', 'user_stories', 'História de usuário'],
      ['requirementId', 'requirements', 'Requisito'],
    ].filter(([field]) => data[field] != null);
    if (!checks.length) return;
    if (!board.projectId) throw invalid(checks[0][0], 'Ligue um projeto ao quadro para escolher histórias e requisitos');
    for (const [field, table, label] of checks) {
      const row = await db(table).where({ id: data[field], projectId: board.projectId }).first('id');
      if (!row) throw invalid(field, `${label} não pertence ao projeto ligado ao quadro`);
    }
  },

  /** beforeWrite das tarefas (crudRouter): vínculos, estimativa, posição e número */
  async beforeTaskWrite(trx, req, data, id) {
    const { board } = req;
    if (data.assigneeId !== undefined) await this.assertAssignee(board, data.assigneeId);
    await this.assertWorkItems(board, data);
    if (data.estimate !== undefined) assertEstimate(board.estimationMethod, data.estimate);
    if (id) return;
    await this.assertColumn(trx, board.id, data.columnId);
    await lockBoard(trx, board.id);
    data.number = await nextNumber(trx, board.id);
    data.position = await nextPosition(trx, 'pm_tasks', { columnId: data.columnId });
    data.createdBy = req.user.id;
  },

  async moveColumn(req, columnId, position) {
    await db.transaction(async (trx) => {
      await lockBoard(trx, req.board.id);
      const rows = await trx('pm_columns').where({ boardId: req.board.id }).orderBy(['position', 'createdAt']).select('id', 'position');
      if (!rows.some((r) => r.id === columnId)) throw AppError.notFound('Coluna');
      await renumber(trx, 'pm_columns', rows, insertAt(rows.map((r) => r.id), columnId, position));
    });
    return this.view(req);
  },

  async moveTask(req, taskId, { columnId, position }) {
    await db.transaction(async (trx) => {
      await lockBoard(trx, req.board.id);
      const task = await trx('pm_tasks').where({ id: taskId, boardId: req.board.id }).first('id', 'columnId');
      if (!task) throw AppError.notFound('Tarefa');
      await this.assertColumn(trx, req.board.id, columnId);
      const columnTasks = (id) => trx('pm_tasks').where({ columnId: id }).orderBy(['position', 'createdAt']).select('id', 'position', 'columnId');
      const target = await columnTasks(columnId);
      await renumber(trx, 'pm_tasks', target, insertAt(target.map((c) => c.id), taskId, position), { columnId });
      if (task.columnId !== columnId) {
        const source = await columnTasks(task.columnId);
        await renumber(trx, 'pm_tasks', source, source.map((c) => c.id));
      }
    });
    return this.view(req);
  },

  // ---------------------------------------------------------------- importação do projeto ligado

  /** Histórias, requisitos e itens do Product Backlog do projeto ligado, marcando os que já viraram tarefa */
  async sources(board) {
    if (!board.projectId) return { project: null, userStories: [], requirements: [], scrumItems: [] };
    const projectId = board.projectId;
    const project = await db('projects').where({ id: projectId }).whereNull('deletedAt').first('id', 'name', 'type');
    if (!project) return { project: null, userStories: [], requirements: [], scrumItems: [] };
    const [userStories, requirements, scrumItems, imported] = await Promise.all([
      db('user_stories').where({ projectId }).orderBy('code')
        .select('id', 'code', 'title', 'asA', 'iWant', 'soThat', 'acceptanceCriteria', 'storyPoints', 'priority', 'status'),
      db('requirements').where({ projectId }).orderBy([{ column: 'type' }, { column: 'code' }])
        .select('id', 'code', 'title', 'description', 'type', 'priority', 'status'),
      db('scrum_items').where({ projectId }).orderBy('position')
        .select('id', 'code', 'title', 'type', 'storyPoints', 'status'),
      db('pm_tasks').where({ boardId: board.id }).select('sourceType', 'sourceId', 'userStoryId', 'requirementId'),
    ]);
    const done = new Set(imported.map((t) => `${t.sourceType}:${t.sourceId}`));
    const count = (field) => imported.reduce((acc, t) => (t[field] ? acc.set(t[field], (acc.get(t[field]) ?? 0) + 1) : acc), new Map());
    const counts = { user_story: count('userStoryId'), requirement: count('requirementId') };
    const mark = (type) => (r) => ({
      ...r,
      imported: done.has(`${type}:${r.id}`),
      ...(counts[type] && { taskCount: counts[type].get(r.id) ?? 0 }),
    });
    return {
      project,
      userStories: userStories.map(mark('user_story')),
      requirements: requirements.map(mark('requirement')),
      scrumItems: scrumItems.map(mark('scrum_item')),
    };
  },

  /** Cria tarefas a partir de histórias, requisitos ou itens do backlog do projeto ligado (sem duplicar) */
  async importTasks(req, { sourceType, ids, columnId, locale = 'pt-BR' }) {
    const { board } = req;
    if (!board.projectId) throw new AppError('Ligue um projeto ao quadro para importar', 409);
    const method = board.estimationMethod;
    const L = STORY_LABELS[locale] ?? STORY_LABELS['pt-BR'];
    const where = (table) => db(table).where({ projectId: board.projectId }).whereIn('id', [...new Set(ids)]);
    const toTask = {
      user_story: async () =>
        (await where('user_stories')).map((s) => ({
          sourceId: s.id,
          userStoryId: s.id,
          title: `${s.code} — ${s.title}`.slice(0, 200),
          description: [
            `${L.asA} ${s.asA}, ${L.iWant} ${s.iWant}${s.soThat ? `, ${L.soThat} ${s.soThat}` : ''}.`,
            s.acceptanceCriteria && `${L.criteria}:\n${s.acceptanceCriteria}`,
          ].filter(Boolean).join('\n\n'),
          priority: MOSCOW_PRIORITY[s.priority] ?? null,
          estimate: estimateFromPoints(method, s.storyPoints),
        })),
      requirement: async () =>
        (await where('requirements')).map((r) => ({
          sourceId: r.id,
          requirementId: r.id,
          title: `${r.code} — ${r.title}`.slice(0, 200),
          description: r.description,
          priority: MOSCOW_PRIORITY[r.priority] ?? null,
          estimate: null,
        })),
      scrum_item: async () =>
        (await where('scrum_items')).map((i) => ({
          sourceId: i.id,
          title: `${i.code} — ${i.title}`.slice(0, 200),
          description: [i.description, i.acceptanceCriteria && `${L.criteria}:\n${i.acceptanceCriteria}`].filter(Boolean).join('\n\n') || null,
          priority: null,
          estimate: estimateFromPoints(method, i.storyPoints),
        })),
    };
    const items = await toTask[sourceType]();

    return db.transaction(async (trx) => {
      await lockBoard(trx, board.id);
      const columns = await trx('pm_columns').where({ boardId: board.id }).orderBy(['position', 'createdAt']);
      const column = columnId ? columns.find((c) => c.id === columnId) : columnOfKind(columns, 'backlog', 'todo');
      if (!column) throw invalid('columnId', 'Coluna não pertence a este quadro');
      // (pluck não serve aqui: a conversão para camelCase acontece depois dele)
      const existing = await trx('pm_tasks')
        .where({ boardId: board.id, sourceType })
        .whereIn('sourceId', items.map((i) => i.sourceId))
        .select('sourceId');
      const already = new Set(existing.map((r) => r.sourceId));
      const fresh = items.filter((i) => !already.has(i.sourceId));
      let number = await nextNumber(trx, board.id);
      let position = await nextPosition(trx, 'pm_tasks', { columnId: column.id });
      const rows = fresh.map((i) => ({
        ...i, boardId: board.id, columnId: column.id, number: number++, position: position++, sourceType, createdBy: req.user.id,
      }));
      if (rows.length) await trx('pm_tasks').insert(rows);
      return { created: rows.length, skipped: ids.length - rows.length };
    });
  },

  // ---------------------------------------------------------------- anexos

  async assertTask(boardId, taskId) {
    const task = await db('pm_tasks').where({ id: taskId, boardId }).first('id');
    if (!task) throw AppError.notFound('Tarefa');
  },

  listAttachments: (boardId, taskId) =>
    db('pm_attachments as a')
      .leftJoin('users as u', 'u.id', 'a.uploadedBy')
      .where({ 'a.boardId': boardId, 'a.taskId': taskId })
      .orderBy('a.createdAt')
      .select('a.*', 'u.email as uploadedByEmail'),

  async addAttachment(req, taskId, name, buffer) {
    const ext = extensionOf(name);
    if (!C.ATTACHMENT_EXTENSIONS.includes(ext)) {
      throw invalid('file', `Extensão não aceita. Use: ${C.ATTACHMENT_EXTENSIONS.map((e) => `.${e}`).join(', ')}`);
    }
    return db.transaction(async (trx) => {
      const task = await trx('pm_tasks').where({ id: taskId, boardId: req.board.id }).forUpdate().first('id');
      if (!task) throw AppError.notFound('Tarefa');
      const [{ n }] = await trx('pm_attachments').where({ taskId }).count({ n: '*' });
      if (Number(n) >= C.MAX_ATTACHMENTS_PER_TASK) {
        throw new AppError(`Limite de ${C.MAX_ATTACHMENTS_PER_TASK} anexos por tarefa`, 409);
      }
      const [row] = await trx('pm_attachments')
        .insert({
          taskId,
          boardId: req.board.id,
          fileName: name,
          fileMime: mimeOf(ext),
          fileSize: buffer.length,
          fileSha256: sha256(buffer),
          uploadedBy: req.user.id,
        })
        .returning('*');
      await trx('pm_attachment_files').insert({ attachmentId: row.id, data: buffer });
      await trx('pm_tasks').where({ id: taskId }).update({ updatedAt: trx.fn.now() });
      return { ...row, uploadedByEmail: req.user.email ?? null };
    });
  },

  async attachmentFile(boardId, taskId, attachmentId) {
    const row = await db('pm_attachments as a')
      .join('pm_attachment_files as f', 'f.attachmentId', 'a.id')
      .where({ 'a.id': attachmentId, 'a.taskId': taskId, 'a.boardId': boardId })
      .first('a.fileName', 'a.fileMime', 'f.data');
    if (!row) throw AppError.notFound('Anexo');
    return row;
  },

  async removeAttachment(boardId, taskId, attachmentId) {
    const n = await db('pm_attachments').where({ id: attachmentId, taskId, boardId }).del();
    if (!n) throw AppError.notFound('Anexo');
  },

  // ---------------------------------------------------------------- participantes

  async addMember(board, actorId, { email, role }) {
    const target = await db('users').where({ email, isActive: true }).whereNull('deletedAt').first('id', 'email');
    if (!target) throw new AppError('Nenhuma conta ativa com este e-mail', 404);
    if (target.id === board.ownerId) throw new AppError('O dono já tem acesso ao quadro', 409);
    const exists = await db('pm_members').where({ boardId: board.id, userId: target.id }).first('id');
    if (exists) throw new AppError('Esta pessoa já participa do quadro', 409);
    const [row] = await db('pm_members').insert({ boardId: board.id, userId: target.id, role, grantedBy: actorId }).returning('id');
    return this.member(board, row.id);
  },

  async member(board, memberId) {
    const m = await person(db('pm_members as m').join('users as u', 'u.id', 'm.userId'))
      .where({ 'm.id': memberId, 'm.boardId': board.id })
      .first('m.id', 'm.role', 'm.createdAt', ...PEOPLE_COLUMNS);
    if (!m) throw AppError.notFound('Participante');
    return m;
  },

  async updateMember(board, memberId, { role }) {
    const n = await db('pm_members').where({ id: memberId, boardId: board.id }).update({ role });
    if (!n) throw AppError.notFound('Participante');
    return this.member(board, memberId);
  },

  async removeMember(board, memberId) {
    return db.transaction(async (trx) => {
      const m = await trx('pm_members').where({ id: memberId, boardId: board.id }).first('userId');
      if (!m) throw AppError.notFound('Participante');
      await trx('pm_members').where({ id: memberId }).del();
      // quem sai deixa de ser responsável pelas tarefas do quadro
      await trx('pm_tasks').where({ boardId: board.id, assigneeId: m.userId }).update({ assigneeId: null });
      return m;
    });
  },
};
