import express, { Router } from 'express';
import { authenticate } from '#middlewares/authenticate.js';
import { validate } from '#middlewares/validate.js';
import { audit } from '#services/auditLog.js';
import { crudRouter } from '#shared/crudRouter.js';
import { readFileName, sendStored } from '#shared/files.js';
import { nextPosition } from '#shared/ordering.js';
import { invalid } from '#shared/projectRefs.js';
import { idParams } from '#shared/schemas.js';
import { AppError } from '#utils/AppError.js';
import { editOnWrite, loadBoard, requireBoardEdit, requireBoardManager, requireBoardVote } from './pm.access.js';
import { pokerService as poker } from './pm.poker.js';
import * as s from './pm.schemas.js';
import { pmService as svc } from './pm.service.js';

// Gestão de projetos: /pm/boards. Criar quadros exige o plano Standard ou Master; participar de um quadro
// compartilhado não depende do plano (contas Free convidadas pelo dono entram).
const router = Router();
router.use(authenticate);

const MB = 1024 * 1024;

router.get('/boards', validate({ query: s.listQuery }), async (req, res) =>
  res.json(await svc.list(req.user, req.validated.query)),
);

router.post('/boards', validate({ body: s.createBoardSchema }), async (req, res) => {
  const board = await svc.create(req.user, req.validated.body);
  await audit({ userId: req.user.id, action: 'pm.board.create', description: board.id, req });
  res.status(201).json(board);
});

// ---------- Um quadro ----------
const board = Router({ mergeParams: true });
router.use('/boards/:boardId', board);
board.use(loadBoard);

board.get('/', async (req, res) => res.json(await svc.view(req)));

board.patch('/', requireBoardManager, validate({ body: s.updateBoardSchema }), async (req, res) =>
  res.json(await svc.update(req.user, req.board, req.validated.body)),
);

board.delete('/', requireBoardManager, async (req, res) => {
  await svc.remove(req.board);
  await audit({ userId: req.user.id, action: 'pm.board.delete', description: req.board.id, req });
  res.status(204).end();
});

// ---------- Participantes (o dono convida pelo e-mail: editor ou só leitura) ----------
board.get('/members', async (req, res) => res.json(await svc.people(req.board)));

board.post('/members', requireBoardManager, validate({ body: s.addMemberSchema }), async (req, res) => {
  const member = await svc.addMember(req.board, req.user.id, req.validated.body);
  await audit({ userId: req.user.id, action: 'pm.share', description: `${req.board.id} · ${member.email} · ${member.role}`, req });
  res.status(201).json(member);
});

board.patch('/members/:memberId', validate({ params: s.memberParams, body: s.updateMemberSchema }), requireBoardManager, async (req, res) =>
  res.json(await svc.updateMember(req.board, req.validated.params.memberId, req.validated.body)),
);

// O dono remove qualquer participante; o participante pode sair do quadro
board.delete('/members/:memberId', validate({ params: s.memberParams }), async (req, res) => {
  const { memberId } = req.validated.params;
  if (!req.boardPerms.canManage) {
    const self = await svc.member(req.board, memberId).catch(() => null);
    if (self?.userId !== req.user.id) throw new AppError('Só o dono do quadro pode remover participantes', 403);
  }
  await svc.removeMember(req.board, memberId);
  await audit({ userId: req.user.id, action: 'pm.unshare', description: `${req.board.id} · ${memberId}`, req });
  res.status(204).end();
});

// ---------- Projeto ligado: histórias, requisitos e itens do backlog que podem virar tarefas ----------
board.get('/sources', async (req, res) => res.json(await svc.sources(req.board)));

board.post('/import', requireBoardEdit, validate({ body: s.importSchema }), async (req, res) =>
  res.json(await svc.importTasks(req, req.validated.body)),
);

// ---------- Colunas ----------
const byBoard = (req) => ({ boardId: req.board.id });

board.post('/columns/:id/move', requireBoardEdit, validate({ params: idParams, body: s.moveSchema }), async (req, res) =>
  res.json(await svc.moveColumn(req, req.validated.params.id, req.validated.body.position)),
);

board.use(
  '/columns',
  editOnWrite,
  crudRouter({
    table: 'pm_columns',
    label: 'Coluna',
    scope: byBoard,
    createSchema: s.columnSchema,
    orderBy: [{ column: 'position' }, { column: 'createdAt' }],
    beforeWrite: async (trx, req, data, id) => {
      // nova coluna entra à direita
      if (!id) data.position = await nextPosition(trx, 'pm_columns', { boardId: req.board.id });
    },
  }),
);

// ---------- Tarefas ----------
board.post('/tasks/:id/move', requireBoardEdit, validate({ params: idParams, body: s.moveTaskSchema }), async (req, res) =>
  res.json(await svc.moveTask(req, req.validated.params.id, req.validated.body)),
);

// Anexos (limite por arquivo definido pelo dono do quadro, em MB)
board.get('/tasks/:id/attachments', validate({ params: idParams }), async (req, res) => {
  await svc.assertTask(req.board.id, req.validated.params.id);
  res.json(await svc.listAttachments(req.board.id, req.validated.params.id));
});

board.post(
  '/tasks/:id/attachments',
  requireBoardEdit,
  validate({ params: idParams }),
  (req, res, next) => {
    const limit = req.board.attachmentMaxMb * MB;
    // tamanho declarado acima do limite: recusa antes de ler o corpo
    if (Number(req.get('content-length')) > limit) {
      return next(new AppError(`O anexo passa do limite de ${req.board.attachmentMaxMb} MB deste quadro`, 413, { limitMb: req.board.attachmentMaxMb }));
    }
    express.raw({ type: () => true, limit })(req, res, (err) =>
      err?.type === 'entity.too.large'
        ? next(new AppError(`O anexo passa do limite de ${req.board.attachmentMaxMb} MB deste quadro`, 413, { limitMb: req.board.attachmentMaxMb }))
        : next(err),
    );
  },
  async (req, res) => {
    const name = readFileName(req);
    if (!name) throw invalid('file', 'Informe o nome do arquivo no cabeçalho X-File-Name');
    if (!Buffer.isBuffer(req.body)) throw new AppError('Envie o arquivo como application/octet-stream', 415);
    if (!req.body.length) throw invalid('file', 'Arquivo vazio');
    res.status(201).json(await svc.addAttachment(req, req.validated.params.id, name, req.body));
  },
);

board.get('/tasks/:id/attachments/:attachmentId', validate({ params: s.attachmentParams }), async (req, res) => {
  const { id, attachmentId } = req.validated.params;
  const f = await svc.attachmentFile(req.board.id, id, attachmentId);
  sendStored(res, { name: f.fileName, mime: f.fileMime, data: f.data });
});

board.delete('/tasks/:id/attachments/:attachmentId', requireBoardEdit, validate({ params: s.attachmentParams }), async (req, res) => {
  const { id, attachmentId } = req.validated.params;
  await svc.removeAttachment(req.board.id, id, attachmentId);
  res.status(204).end();
});

board.use(
  '/tasks',
  editOnWrite,
  crudRouter({
    table: 'pm_tasks',
    label: 'Tarefa',
    scope: byBoard,
    createSchema: s.taskSchema,
    updateSchema: s.taskUpdateSchema,
    filters: s.taskFilters,
    orderBy: [{ column: 'number' }],
    beforeWrite: (trx, req, data, id) => svc.beforeTaskWrite(trx, req, data, id),
  }),
);

// ---------- Scrum Poker ----------
board.get('/poker', async (req, res) => res.json(await poker.list(req.board.id)));

board.post('/poker', requireBoardEdit, validate({ body: s.pokerCreateSchema }), async (req, res) =>
  res.status(201).json(await poker.create(req, req.validated.body)),
);

board.get('/poker/:sessionId', validate({ params: s.sessionParams }), async (req, res) =>
  res.json(await poker.detail(req, req.validated.params.sessionId)),
);

// todos os participantes votam (inclusive quem só vê o quadro)
board.post('/poker/:sessionId/vote', requireBoardVote, validate({ params: s.sessionParams, body: s.voteSchema }), async (req, res) =>
  res.json(await poker.vote(req, req.validated.params.sessionId, req.validated.body.value)),
);

board.delete('/poker/:sessionId/vote', requireBoardVote, validate({ params: s.sessionParams }), async (req, res) =>
  res.json(await poker.withdraw(req, req.validated.params.sessionId)),
);

board.post('/poker/:sessionId/reveal', requireBoardEdit, validate({ params: s.sessionParams }), async (req, res) =>
  res.json(await poker.reveal(req, req.validated.params.sessionId)),
);

board.post('/poker/:sessionId/round', requireBoardEdit, validate({ params: s.sessionParams }), async (req, res) =>
  res.json(await poker.newRound(req, req.validated.params.sessionId)),
);

board.post('/poker/:sessionId/accept', requireBoardEdit, validate({ params: s.sessionParams, body: s.acceptSchema }), async (req, res) =>
  res.json(await poker.accept(req, req.validated.params.sessionId, req.validated.body.value)),
);

board.delete('/poker/:sessionId', requireBoardEdit, validate({ params: s.sessionParams }), async (req, res) => {
  await poker.remove(req, req.validated.params.sessionId);
  res.status(204).end();
});

export default router;
