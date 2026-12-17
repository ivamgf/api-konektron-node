import { z } from 'zod';
import { longText, optText, pagination } from '#shared/schemas.js';
import * as C from './pm.constants.js';

const locale = z.enum(C.LOCALES).optional().describe('Idioma dos nomes padrão (colunas, descrições importadas)');

export const boardParams = z.object({ boardId: z.uuid() });
export const memberParams = z.object({ boardId: z.uuid(), memberId: z.uuid() });
export const attachmentParams = z.object({ boardId: z.uuid(), id: z.uuid(), attachmentId: z.uuid() });
export const sessionParams = z.object({ boardId: z.uuid(), sessionId: z.uuid() });

export const listQuery = z.object({
  ...pagination,
  scope: z.enum(['all', 'owned', 'shared']).optional().describe('Meus quadros, compartilhados comigo ou todos (padrão)'),
});

const boardFields = {
  name: z.string().trim().min(1).max(200),
  description: longText(10_000),
  projectId: z.uuid().nullable().optional().describe('Projeto de análise ou de dados ligado ao quadro'),
  estimationMethod: z.enum(C.ESTIMATION_METHODS).optional(),
  attachmentMaxMb: z
    .number()
    .int()
    .min(1)
    .max(C.ATTACHMENT_MAX_MB)
    .optional()
    .describe(`Tamanho máximo de cada anexo, em MB (1 a ${C.ATTACHMENT_MAX_MB})`),
};

export const createBoardSchema = z.object({ ...boardFields, locale });
export const updateBoardSchema = z.object(boardFields).partial();

export const addMemberSchema = z.object({
  email: z.email({ error: 'E-mail inválido' }).max(255).transform((s) => s.trim().toLowerCase()),
  role: z.enum(C.MEMBER_ROLES).optional().default('editor'),
});
export const updateMemberSchema = z.object({ role: z.enum(C.MEMBER_ROLES) });

export const columnSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(C.COLUMN_KINDS).optional().describe('backlog, todo, doing, done ou custom (padrão)'),
  wipLimit: z.number().int().min(1).max(999).nullable().optional(),
});

export const moveSchema = z.object({ position: z.number().int().min(0) });
export const moveTaskSchema = z.object({
  columnId: z.uuid().describe('Coluna de destino (pode ser a mesma)'),
  position: z.number().int().min(0).describe('Posição na coluna (0 = topo); acima do fim vai para o fim'),
});

export const taskSchema = z.object({
  columnId: z.uuid().describe('Coluna do quadro; a tarefa entra no fim dela'),
  title: z.string().trim().min(1).max(200),
  description: longText(20_000),
  priority: z.enum(C.TASK_PRIORITIES).nullable().optional(),
  estimate: z.string().trim().max(10).nullable().optional().describe('Uma carta do baralho do quadro (sem ? e café)'),
  dueDate: z.iso.date().nullable().optional(),
  assigneeId: z.uuid().nullable().optional().describe('Dono ou participante do quadro'),
  userStoryId: z.uuid().nullable().optional().describe('História de usuário do projeto ligado que a tarefa desenvolve'),
  requirementId: z.uuid().nullable().optional().describe('Requisito do projeto ligado que a tarefa desenvolve'),
});
// coluna e ordem só mudam por /move
export const taskUpdateSchema = taskSchema.omit({ columnId: true }).partial();

export const taskFilters = z.object({
  columnId: z.uuid().optional(),
  priority: z.enum(C.TASK_PRIORITIES).optional(),
  assigneeId: z.uuid().optional(),
  userStoryId: z.uuid().optional(),
  requirementId: z.uuid().optional(),
});

export const importSchema = z.object({
  sourceType: z.enum(C.IMPORTABLE_SOURCES),
  ids: z.array(z.uuid()).min(1).max(200),
  columnId: z.uuid().optional().describe('Coluna de destino (padrão: o Backlog do quadro)'),
  locale,
});

export const pokerCreateSchema = z
  .object({
    taskId: z.uuid().nullable().optional().describe('Tarefa estimada; aceitar o resultado grava a estimativa nela'),
    title: optText(200).describe('Obrigatório sem tarefa'),
  })
  .refine((d) => d.taskId || d.title, { error: 'Informe a tarefa ou um título', path: ['title'] });

export const voteSchema = z.object({ value: z.string().trim().min(1).max(10) });
export const acceptSchema = z.object({
  value: z.string().trim().min(1).max(10).describe('Carta escolhida como estimativa final'),
});
