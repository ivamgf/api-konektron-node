import { diagramVersionsService } from './diagrams.routes.js';
import { db } from '#database/connection.js';
import { AppError } from '#utils/AppError.js';
import { TEMPLATES, templateSummary } from './templates/index.js';
import { USER_TEMPLATE_FORMAT } from './templates/userTemplateExample.js';
import { USER_TEMPLATE_LIMITS, userTemplateSchema } from './systemAnalysis.schemas.js';

const ANALYSIS_FIELDS = ['goal', 'scope', 'technicalDescription', 'notes'];
const EMPTY_ANALYSIS = Object.fromEntries(ANALYSIS_FIELDS.map((f) => [f, null]));

const countBy = async (table, projectId, column) => {
  const rows = await db(table).where({ projectId }).select(column).count({ n: '*' }).groupBy(column);
  return Object.fromEntries(rows.map((r) => [r[column], r.n]));
};
const sum = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

const contentOf = (tpl) => ({
  analysis: tpl.analysis ?? {},
  requirements: tpl.requirements ?? [],
  userStories: tpl.userStories ?? [],
  diagrams: tpl.diagrams ?? [],
});

// Modelo próprio no mesmo formato dos modelos do sistema (a chave é o id)
const fromRow = (row) => ({
  key: row.id,
  name: row.name,
  description: row.description ?? '',
  custom: true,
  createdAt: row.createdAt,
  ...contentOf(row.content),
});
const userTemplateSummary = (tpl) => ({ ...templateSummary(tpl), custom: true, createdAt: tpl.createdAt });

export const systemAnalysisService = {
  // Chamado na criação de um projeto software
  initAnalysis(trx, projectId) {
    return trx('system_analyses').insert({ projectId });
  },

  async getAnalysis(projectId) {
    const row = await db('system_analyses').where({ projectId }).first(...ANALYSIS_FIELDS, 'updatedAt');
    return row ?? { ...EMPTY_ANALYSIS, updatedAt: null };
  },

  async updateAnalysis(projectId, data) {
    if (!Object.keys(data).length) throw new AppError('Nenhum campo para atualizar', 400);
    // upsert: cobre projetos criados antes da seção existir
    const [row] = await db('system_analyses')
      .insert({ projectId, ...data })
      .onConflict('projectId')
      .merge(Object.keys(data))
      .returning([...ANALYSIS_FIELDS, 'updatedAt']);
    return row;
  },

  // Visão geral para o dashboard do projeto
  async overview(project) {
    const projectId = project.id;
    const [analysis, requirementsByType, requirementsByStatus, storiesByStatus, diagramsByType] =
      await Promise.all([
        this.getAnalysis(projectId),
        countBy('requirements', projectId, 'type'),
        countBy('requirements', projectId, 'status'),
        countBy('user_stories', projectId, 'status'),
        countBy('diagrams', projectId, 'type'),
      ]);

    return {
      project: { id: project.id, name: project.name, version: project.version },
      analysis,
      counts: {
        requirements: { total: sum(requirementsByType), byType: requirementsByType, byStatus: requirementsByStatus },
        userStories: { total: sum(storiesByStatus), byStatus: storiesByStatus },
        diagrams: { total: sum(diagramsByType), byType: diagramsByType },
      },
    };
  },

  // Documento completo (base para relatório/PDF no front — RF6)
  async report(project) {
    const projectId = project.id;
    const [analysis, requirements, userStories, diagrams, latest] = await Promise.all([
      this.getAnalysis(projectId),
      db('requirements').where({ projectId }).orderBy([{ column: 'type' }, { column: 'code' }]),
      db('user_stories').where({ projectId }).orderBy('code'),
      db('diagrams').where({ projectId }).orderBy([{ column: 'type' }, { column: 'title' }]),
      diagramVersionsService.latestByDiagram(projectId),
    ]);

    // Rastreabilidade: cada requisito com as histórias que o refinam
    const storiesByRequirement = Object.groupBy(userStories, (s) => s.requirementId ?? 'none');

    return {
      generatedAt: new Date().toISOString(),
      project,
      analysis,
      requirements: requirements.map((r) => ({
        ...r,
        userStories: (storiesByRequirement[r.id] ?? []).map((s) => s.code),
      })),
      userStories,
      // com a última versão em imagem (o app a exibe no relatório)
      diagrams: diagrams.map((d) => ({ ...d, latestVersion: latest[d.id] ?? null })),
    };
  },

  // Modelos do sistema e, depois, os modelos próprios do usuário (mais recentes primeiro)
  async listTemplates(userId) {
    const own = await db('project_templates').where({ ownerId: userId }).orderBy('createdAt', 'desc');
    return [
      ...Object.values(TEMPLATES).map((t) => ({ ...templateSummary(t), custom: false })),
      ...own.map((row) => userTemplateSummary(fromRow(row))),
    ];
  },

  async findUserTemplate(userId, id) {
    const row = await db('project_templates').where({ id, ownerId: userId }).first();
    if (!row) throw AppError.notFound('Modelo');
    return fromRow(row);
  },

  // Arquivo JSON do modelo próprio, no formato aceito por createUserTemplate (para editar e enviar de novo)
  async exportUserTemplate(userId, id) {
    const tpl = await this.findUserTemplate(userId, id);
    return { format: USER_TEMPLATE_FORMAT, name: tpl.name, description: tpl.description, ...contentOf(tpl) };
  },

  async createUserTemplate(userId, data) {
    const [{ n }] = await db('project_templates').where({ ownerId: userId }).count({ n: '*' });
    if (n >= USER_TEMPLATE_LIMITS.perUser) {
      throw new AppError(`Limite de ${USER_TEMPLATE_LIMITS.perUser} modelos próprios atingido; exclua algum para adicionar outro`, 409);
    }
    const [row] = await db('project_templates')
      .insert({ ownerId: userId, name: data.name, description: data.description ?? null, content: JSON.stringify(contentOf(data)) })
      .returning('*');
    return userTemplateSummary(fromRow(row));
  },

  // Salva o conteúdo atual do projeto como modelo próprio (os status voltam ao início)
  async createUserTemplateFromProject(userId, project, { name, description }) {
    const projectId = project.id;
    const [analysis, requirements, userStories, diagrams] = await Promise.all([
      this.getAnalysis(projectId),
      db('requirements').where({ projectId }).orderBy([{ column: 'type' }, { column: 'code' }]),
      db('user_stories').where({ projectId }).orderBy('code'),
      db('diagrams').where({ projectId }).orderBy([{ column: 'type' }, { column: 'title' }]),
    ]);
    const codeById = new Map(requirements.map((r) => [r.id, r.code]));
    const pick = (row, keys) => Object.fromEntries(keys.filter((k) => row[k] != null).map((k) => [k, row[k]]));
    const result = userTemplateSchema.safeParse({
      name,
      description,
      analysis: pick(analysis, ANALYSIS_FIELDS),
      requirements: requirements.map((r) => pick(r, ['code', 'title', 'description', 'type', 'subType', 'priority', 'technicalDescription'])),
      userStories: userStories.map((st) => ({
        ...pick(st, ['code', 'title', 'asA', 'iWant', 'soThat', 'acceptanceCriteria', 'storyPoints', 'priority']),
        requirementCode: codeById.get(st.requirementId) ?? null,
      })),
      diagrams: diagrams.map((d) => pick(d, ['title', 'type', 'description', 'url', 'notation', 'source'])),
    });
    if (!result.success) {
      throw new AppError('O projeto não pode virar modelo', 422, Object.fromEntries(result.error.issues.map((i) => [i.path.join('.') || 'project', [i.message]])));
    }
    return this.createUserTemplate(userId, result.data);
  },

  async deleteUserTemplate(userId, id) {
    const n = await db('project_templates').where({ id, ownerId: userId }).del();
    if (!n) throw AppError.notFound('Modelo');
  },

  /**
   * Aplica um modelo ao projeto sem apagar nada: preenche só os campos vazios da análise e cria os
   * requisitos e histórias com códigos ainda livres e os diagramas com títulos ainda livres. Aplicar
   * de novo não duplica. As histórias ficam ligadas aos requisitos do projeto pelo código.
   * `key` é a chave de um modelo do sistema ou o id de um modelo próprio de `userId`.
   */
  async applyTemplate(project, key, userId) {
    const tpl = TEMPLATES[key] ?? (await this.findUserTemplate(userId, key));
    const projectId = project.id;
    const fill = (text) => (text == null ? text : text.replaceAll('{projeto}', () => project.name)); // função: "$&" no nome não vira padrão
    const tally = (total, created) => ({ created, skipped: total - created });

    return db.transaction(async (trx) => {
      // Análise: o que a pessoa já escreveu fica
      const current = await trx('system_analyses').where({ projectId }).first(...ANALYSIS_FIELDS);
      const analysis = Object.fromEntries(
        ANALYSIS_FIELDS.filter((f) => tpl.analysis[f] && !current?.[f]?.trim()).map((f) => [f, fill(tpl.analysis[f])]),
      );
      if (Object.keys(analysis).length) {
        await trx('system_analyses').insert({ projectId, ...analysis }).onConflict('projectId').merge(Object.keys(analysis));
      }

      // Requisitos (código único no projeto)
      const reqIds = new Map(
        (await trx('requirements').where({ projectId }).select('id', 'code')).map((r) => [r.code, r.id]),
      );
      const newReqs = tpl.requirements
        .filter((r) => !reqIds.has(r.code))
        .map((r) => ({ ...r, description: fill(r.description), projectId }));
      if (newReqs.length) {
        for (const r of await trx('requirements').insert(newReqs).returning(['id', 'code'])) reqIds.set(r.code, r.id);
      }

      // Histórias / casos de uso (código único no projeto)
      const storyCodes = new Set(await trx('user_stories').where({ projectId }).pluck('code'));
      const newStories = tpl.userStories
        .filter((s) => !storyCodes.has(s.code))
        .map(({ requirementCode, ...s }) => ({ ...s, requirementId: reqIds.get(requirementCode) ?? null, projectId }));
      if (newStories.length) await trx('user_stories').insert(newStories);

      // Diagramas (pelo título)
      const titles = new Set(await trx('diagrams').where({ projectId }).pluck('title'));
      const newDiagrams = tpl.diagrams
        .filter((d) => !titles.has(d.title))
        .map((d) => ({ ...d, description: fill(d.description), projectId }));
      if (newDiagrams.length) await trx('diagrams').insert(newDiagrams);

      return {
        template: tpl.custom ? userTemplateSummary(tpl) : { ...templateSummary(tpl), custom: false },
        analysis: { filled: Object.keys(analysis) },
        requirements: tally(tpl.requirements.length, newReqs.length),
        userStories: tally(tpl.userStories.length, newStories.length),
        diagrams: tally(tpl.diagrams.length, newDiagrams.length),
      };
    });
  },

  // Garante que um requisito referenciado pertence ao mesmo projeto
  async assertRequirementInProject(trx, projectId, requirementId) {
    if (!requirementId) return;
    const found = await trx('requirements').where({ id: requirementId, projectId }).first('id');
    if (!found) throw new AppError('Requisito não pertence a este projeto', 422);
  },
};
