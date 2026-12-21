import { z } from 'zod';
import { longText, optText } from '#shared/schemas.js';
import * as C from './systemAnalysis.constants.js';
import { TEMPLATE_KEYS } from './templates/index.js';

// Modelo de projeto aplicado (POST /templates/:templateKey/apply): um modelo do sistema ou o id de um modelo próprio
export const templateParams = z.object({
  templateKey: z.union([z.enum(TEMPLATE_KEYS), z.uuid()]).describe('Chave de um modelo do sistema ou id de um modelo próprio'),
});
export const userTemplateParams = z.object({ templateId: z.uuid() });

// Códigos como RF1, RNF7, US12: letras maiúsculas, dígitos, ponto, hífen ou underscore
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9._-]{1,20}$/, { error: 'Use até 20 letras, dígitos, ".", "-" ou "_"' })
  .describe('Único no projeto; convertido para maiúsculas (ex.: "rf1" → "RF1")');
const title = z.string().trim().min(1).max(200);

export const analysisUpdateSchema = z.object({
  goal: longText(10_000),
  scope: longText(),
  technicalDescription: longText(),
  notes: longText(),
});

export const requirementSchema = z.object({
  code,
  title,
  description: longText(10_000),
  type: z.enum(C.REQUIREMENT_TYPES),
  subType: optText(50),
  priority: z.enum(C.PRIORITIES).nullable().optional(),
  status: z.enum(C.REQUIREMENT_STATUS).optional(),
  technicalDescription: longText(),
});

export const userStorySchema = z.object({
  code,
  title,
  requirementId: z.uuid().nullable().optional(),
  asA: z.string().trim().min(1).max(2000),
  iWant: z.string().trim().min(1).max(5000),
  soThat: longText(5000),
  acceptanceCriteria: longText(10_000),
  storyPoints: z
    .literal(C.STORY_POINTS, { error: `Use um destes valores: ${C.STORY_POINTS.join(', ')}` })
    .nullable()
    .optional(),
  priority: z.enum(C.PRIORITIES).nullable().optional(),
  status: z.enum(C.USER_STORY_STATUS).optional(),
});

export const diagramSchema = z.object({
  title,
  type: z.enum(C.DIAGRAM_TYPES),
  description: longText(10_000),
  url: z.url().max(1000).nullable().optional(),
  notation: z.enum(C.DIAGRAM_NOTATIONS).nullable().optional(),
  source: longText(200_000),
});

// Filtros das listagens (GET ?type=functional&status=approved)
export const requirementFilters = z.object({
  type: z.enum(C.REQUIREMENT_TYPES).optional(),
  status: z.enum(C.REQUIREMENT_STATUS).optional(),
  priority: z.enum(C.PRIORITIES).optional(),
});

export const userStoryFilters = z.object({
  requirementId: z.uuid().optional(),
  status: z.enum(C.USER_STORY_STATUS).optional(),
  priority: z.enum(C.PRIORITIES).optional(),
});

export const diagramFilters = z.object({ type: z.enum(C.DIAGRAM_TYPES).optional() });

// ---------- Modelos próprios do usuário ----------
export const USER_TEMPLATE_LIMITS = { perUser: 50, requirements: 500, userStories: 500, diagrams: 200 };

const templateName = z.string().trim().min(1).max(200);
const templateDescription = optText(2000);

// Caso de uso do modelo: em vez do id, o código do requisito do próprio modelo
export const templateStorySchema = userStorySchema
  .omit({ requirementId: true })
  .extend({ requirementCode: code.nullable().optional() });

const duplicates = (values) => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];

// Conteúdo do modelo (arquivo JSON enviado ou gerado a partir de um projeto). Chaves desconhecidas,
// como as instruções do arquivo de exemplo, são descartadas.
export const userTemplateSchema = z
  .object({
    name: templateName,
    description: templateDescription,
    analysis: analysisUpdateSchema.optional(),
    requirements: z.array(requirementSchema).max(USER_TEMPLATE_LIMITS.requirements).optional(),
    userStories: z.array(templateStorySchema).max(USER_TEMPLATE_LIMITS.userStories).optional(),
    diagrams: z.array(diagramSchema).max(USER_TEMPLATE_LIMITS.diagrams).optional(),
  })
  .superRefine((tpl, ctx) => {
    const reqCodes = (tpl.requirements ?? []).map((r) => r.code);
    const checks = [
      ['requirements', 'Códigos de requisito repetidos', duplicates(reqCodes)],
      ['userStories', 'Códigos de caso de uso repetidos', duplicates((tpl.userStories ?? []).map((s) => s.code))],
      ['diagrams', 'Títulos de diagrama repetidos', duplicates((tpl.diagrams ?? []).map((d) => d.title))],
    ];
    for (const [path, message, dup] of checks) {
      if (dup.length) ctx.addIssue({ code: 'custom', path: [path], message: `${message}: ${dup.join(', ')}` });
    }
    const missing = (tpl.userStories ?? []).filter((s) => s.requirementCode && !reqCodes.includes(s.requirementCode));
    if (missing.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['userStories'],
        message: `requirementCode sem requisito no modelo: ${missing.map((s) => `${s.code} → ${s.requirementCode}`).join(', ')}`,
      });
    }
    const hasAnalysis = Object.values(tpl.analysis ?? {}).some((v) => v?.trim());
    const items = (tpl.requirements?.length ?? 0) + (tpl.userStories?.length ?? 0) + (tpl.diagrams?.length ?? 0);
    if (!hasAnalysis && !items) {
      ctx.addIssue({ code: 'custom', path: ['requirements'], message: 'O modelo precisa de algum conteúdo: análise, requisitos, casos de uso ou diagramas' });
    }
  });

// Salvar o projeto atual como modelo
export const templateFromProjectSchema = z.object({ name: templateName, description: templateDescription });
