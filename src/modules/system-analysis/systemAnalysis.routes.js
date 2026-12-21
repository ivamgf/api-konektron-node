import { Router } from 'express';
import { SECTION_PROJECT_TYPE, SECTIONS } from '#config/plans.js';
import { requireSection } from '#middlewares/authorize.js';
import { loadProject } from '#middlewares/loadProject.js';
import { validate } from '#middlewares/validate.js';
import { audit } from '#services/auditLog.js';
import { crudRouter } from '#shared/crudRouter.js';
import { diagramsRouter } from './diagrams.routes.js';
import * as s from './systemAnalysis.schemas.js';
import { userTemplateExample } from './templates/userTemplateExample.js';
import { systemAnalysisService as svc } from './systemAnalysis.service.js';

// Montado em /projects/:projectId/system-analysis (authenticate já aplicado pelo módulo projects)
const router = Router({ mergeParams: true });
router.use(
  requireSection(SECTIONS.SYSTEM_ANALYSIS),
  loadProject({ type: SECTION_PROJECT_TYPE[SECTIONS.SYSTEM_ANALYSIS] }),
);

const byProject = (req) => ({ projectId: req.project.id });

// ---------- Visão geral, análise e relatório ----------
router.get('/', async (req, res) => res.json(await svc.overview(req.project)));
router.get('/report', async (req, res) => res.json(await svc.report(req.project)));

router.get('/analysis', async (req, res) => res.json(await svc.getAnalysis(req.project.id)));
router.patch('/analysis', validate({ body: s.analysisUpdateSchema }), async (req, res) =>
  res.json(await svc.updateAnalysis(req.project.id, req.validated.body)),
);

// ---------- Modelos de projeto: os do sistema (ex.: ERS web, mobile, desktop) e os próprios do usuário ----------
router.get('/templates', async (req, res) => res.json(await svc.listTemplates(req.user.id)));
// Arquivo de exemplo para o usuário montar o próprio modelo
router.get('/templates/example', (_req, res) => res.json(userTemplateExample));
router.post('/templates', validate({ body: s.userTemplateSchema }), async (req, res) => {
  const created = await svc.createUserTemplate(req.user.id, req.validated.body);
  await audit({ userId: req.user.id, action: 'template.create', description: `${created.key} · ${created.name}`, req });
  res.status(201).json(created);
});
router.post('/templates/from-project', validate({ body: s.templateFromProjectSchema }), async (req, res) => {
  const created = await svc.createUserTemplateFromProject(req.user.id, req.project, req.validated.body);
  await audit({ userId: req.user.id, action: 'template.create', description: `${created.key} · ${created.name} ← ${req.project.id}`, req });
  res.status(201).json(created);
});
router.get('/templates/:templateId', validate({ params: s.userTemplateParams }), async (req, res) =>
  res.json(await svc.exportUserTemplate(req.user.id, req.validated.params.templateId)),
);
router.delete('/templates/:templateId', validate({ params: s.userTemplateParams }), async (req, res) => {
  await svc.deleteUserTemplate(req.user.id, req.validated.params.templateId);
  await audit({ userId: req.user.id, action: 'template.delete', description: req.validated.params.templateId, req });
  res.status(204).end();
});
router.post('/templates/:templateKey/apply', validate({ params: s.templateParams }), async (req, res) => {
  const result = await svc.applyTemplate(req.project, req.validated.params.templateKey, req.user.id);
  await audit({
    userId: req.user.id,
    action: 'project.template',
    description: `${req.project.id} · ${req.validated.params.templateKey}`,
    req,
  });
  res.json(result);
});

// ---------- Artefatos ----------
router.use(
  '/requirements',
  crudRouter({
    table: 'requirements',
    label: 'Requisito',
    scope: byProject,
    createSchema: s.requirementSchema,
    filters: s.requirementFilters,
    orderBy: [{ column: 'type' }, { column: 'code' }],
  }),
);

router.use(
  '/user-stories',
  crudRouter({
    table: 'user_stories',
    label: 'História de usuário',
    scope: byProject,
    createSchema: s.userStorySchema,
    filters: s.userStoryFilters,
    orderBy: [{ column: 'code' }],
    beforeWrite: (trx, req, data) =>
      svc.assertRequirementInProject(trx, req.project.id, data.requirementId),
  }),
);

// Diagramas com as versões em imagem (PNG/JPG)
router.use('/diagrams', diagramsRouter());

export default router;
