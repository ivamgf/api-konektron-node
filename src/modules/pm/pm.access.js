import { z } from 'zod';
import { canAccessSection, isMasterAdmin, SECTIONS } from '#config/plans.js';
import { db } from '#database/connection.js';
import { AppError } from '#utils/AppError.js';

// Acesso ao quadro: owner (dono), admin (administrador Master), editor ou viewer (participantes convidados).
// O plano de quem participa não importa: uma conta Free convidada pelo dono usa o quadro normalmente.
export const BOARD_ACCESS = Object.freeze({ OWNER: 'owner', ADMIN: 'admin', EDITOR: 'editor', VIEWER: 'viewer' });

/**
 * Situação de um quadro para quem pede: { access, canEdit, canManage, readOnlyReason }.
 * Se o plano do dono deixou de incluir a Gestão de projetos, o quadro fica só para leitura para todos
 * (nada é apagado; volta a ser editável quando o dono assinar de novo).
 */
export function boardPermissions(access, owner) {
  const ownerPlanOk = canAccessSection(owner, SECTIONS.PROJECT_MANAGEMENT);
  const writer = access === BOARD_ACCESS.OWNER || access === BOARD_ACCESS.ADMIN || access === BOARD_ACCESS.EDITOR;
  return {
    access,
    canEdit: ownerPlanOk && writer,
    canManage: ownerPlanOk && (access === BOARD_ACCESS.OWNER || access === BOARD_ACCESS.ADMIN),
    // todos os participantes votam no Scrum Poker (inclusive quem só vê o quadro)
    canVote: ownerPlanOk,
    readOnlyReason: ownerPlanOk ? (writer ? null : 'viewer') : 'owner-plan',
  };
}

/** Carrega req.board (de :boardId) e req.boardPerms. Quem não participa recebe 404. */
export async function loadBoard(req, _res, next) {
  const { boardId } = req.params;
  if (!z.uuid().safeParse(boardId).success) throw AppError.notFound('Quadro');
  const board = await db('pm_boards').where({ id: boardId }).whereNull('deletedAt').first();
  if (!board) throw AppError.notFound('Quadro');

  let access;
  if (board.ownerId === req.user.id) access = BOARD_ACCESS.OWNER;
  else {
    const member = await db('pm_members').where({ boardId, userId: req.user.id }).first('role');
    if (member) access = member.role;
    else if (isMasterAdmin(req.user)) access = BOARD_ACCESS.ADMIN;
    else throw AppError.notFound('Quadro');
  }
  const owner = await db('users').where({ id: board.ownerId }).first('id', 'email', 'role', 'plan');
  req.board = board;
  req.boardOwner = owner;
  req.boardPerms = boardPermissions(access, owner);
  next();
}

const denied = (reason) =>
  new AppError(
    reason === 'owner-plan'
      ? 'O plano do dono deste quadro não inclui mais a Gestão de projetos: o quadro está só para leitura'
      : 'Você tem acesso só para leitura neste quadro',
    403,
    { reason, section: SECTIONS.PROJECT_MANAGEMENT },
  );

export function requireBoardEdit(req, _res, next) {
  if (req.boardPerms.canEdit) return next();
  next(denied(req.boardPerms.readOnlyReason));
}

export function requireBoardManager(req, _res, next) {
  if (req.boardPerms.canManage) return next();
  if (req.boardPerms.readOnlyReason === 'owner-plan') return next(denied('owner-plan'));
  next(new AppError('Só o dono do quadro pode fazer isto', 403));
}

export function requireBoardVote(req, _res, next) {
  if (req.boardPerms.canVote) return next();
  next(denied('owner-plan'));
}

// Escritas (POST, PATCH, PUT, DELETE) exigem edição; leituras passam
export const editOnWrite = (req, res, next) =>
  req.method === 'GET' || req.method === 'HEAD' ? next() : requireBoardEdit(req, res, next);
