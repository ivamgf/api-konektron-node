import express, { Router } from 'express';
import { z } from 'zod';
import { db } from '#database/connection.js';
import { validate } from '#middlewares/validate.js';
import { crudRouter } from '#shared/crudRouter.js';
import { extensionOf, mimeOf, readFileName, sendStored, sha256 } from '#shared/files.js';
import { imageKind, imageSize } from '#shared/images.js';
import { invalid } from '#shared/projectRefs.js';
import { idParams, optText } from '#shared/schemas.js';
import { AppError } from '#utils/AppError.js';
import * as s from './systemAnalysis.schemas.js';

// Diagramas de um projeto (Análise de Sistemas ou projeto de dados) e as versões em imagem de cada um.
// Montado em /projects/:projectId/system-analysis/diagrams e /projects/:projectId/crisp-dm/diagrams.

export const VERSION_EXTENSIONS = ['png', 'jpg', 'jpeg'];
export const MAX_VERSION_BYTES = 10 * 1024 * 1024;
export const MAX_VERSIONS = 50; // por diagrama

export const versionParams = z.object({ id: z.uuid(), versionId: z.uuid() });
export const versionQuery = z.object({
  label: optText(40).describe('Rótulo da versão (padrão: v<n>)'),
  notes: optText(2000).describe('O que mudou nesta versão'),
});
export const versionUpdateSchema = z.object({
  label: z.string().trim().min(1).max(40).optional(),
  notes: optText(2000),
});

const VERSION_COLUMNS = [
  'id', 'diagramId', 'label', 'notes', 'fileName', 'fileMime', 'fileSize', 'fileSha256', 'width', 'height',
  'uploadedBy', 'createdAt', 'updatedAt',
];
// dimensão fora do smallint (imagens gigantes) fica sem registro
const dim = (n) => (Number.isInteger(n) && n > 0 && n <= 32767 ? n : null);

export const diagramVersionsService = {
  list: (projectId, diagramId) =>
    db('diagram_versions').where({ projectId, diagramId }).orderBy('createdAt', 'desc').select(VERSION_COLUMNS),

  /** Valida e grava uma versão (PNG ou JPEG de verdade, conferido pela assinatura) */
  async add({ projectId, diagramId, userId, name, buffer, label, notes }) {
    const ext = extensionOf(name);
    if (!VERSION_EXTENSIONS.includes(ext)) throw invalid('file', 'Envie uma imagem .png, .jpg ou .jpeg');
    const kind = imageKind(buffer);
    if (!kind) throw invalid('file', 'O arquivo não é uma imagem PNG ou JPEG válida');
    if ((kind === 'png') !== (ext === 'png')) throw invalid('file', 'A extensão não corresponde ao conteúdo da imagem');
    const size = imageSize(buffer);

    return db.transaction(async (trx) => {
      // trava o diagrama: duas versões simultâneas não ganham o mesmo rótulo nem passam do limite
      const diagram = await trx('diagrams').where({ id: diagramId, projectId }).forUpdate().first('id');
      if (!diagram) throw AppError.notFound('Diagrama');
      const [{ n }] = await trx('diagram_versions').where({ diagramId }).count({ n: '*' });
      if (Number(n) >= MAX_VERSIONS) {
        throw new AppError(`Limite de ${MAX_VERSIONS} versões por diagrama: exclua versões antigas`, 409);
      }
      const [row] = await trx('diagram_versions')
        .insert({
          diagramId,
          projectId,
          label: label?.trim() || `v${Number(n) + 1}`,
          notes: notes ?? null,
          fileName: name,
          fileMime: mimeOf(ext),
          fileSize: buffer.length,
          fileSha256: sha256(buffer),
          width: dim(size?.width),
          height: dim(size?.height),
          uploadedBy: userId,
        })
        .returning(VERSION_COLUMNS);
      await trx('diagram_version_files').insert({ versionId: row.id, data: buffer });
      // o diagrama é "atualizado" quando ganha uma versão
      await trx('diagrams').where({ id: diagramId }).update({ updatedAt: trx.fn.now() });
      return row;
    });
  },

  async update(projectId, diagramId, versionId, data) {
    if (!Object.keys(data).length) throw new AppError('Nenhum campo para atualizar', 400);
    const [row] = await db('diagram_versions').where({ id: versionId, diagramId, projectId }).update(data).returning(VERSION_COLUMNS);
    if (!row) throw AppError.notFound('Versão');
    return row;
  },

  async remove(projectId, diagramId, versionId) {
    const n = await db('diagram_versions').where({ id: versionId, diagramId, projectId }).del();
    if (!n) throw AppError.notFound('Versão');
  },

  async file(projectId, diagramId, versionId) {
    const row = await db('diagram_versions as v')
      .join('diagram_version_files as f', 'f.versionId', 'v.id')
      .where({ 'v.id': versionId, 'v.diagramId': diagramId, 'v.projectId': projectId })
      .first('v.fileName', 'v.fileMime', 'f.data');
    if (!row) throw AppError.notFound('Versão');
    return row;
  },

  /** Última versão de cada diagrama do projeto (para listagens e relatórios) */
  async latestByDiagram(projectId) {
    const rows = await db('diagram_versions')
      .where({ projectId })
      .distinctOn('diagramId')
      .orderBy([{ column: 'diagramId' }, { column: 'createdAt', order: 'desc' }])
      .select('diagramId', 'id', 'label', 'width', 'height', 'createdAt');
    const counts = await db('diagram_versions').where({ projectId }).groupBy('diagramId').select('diagramId').count({ n: '*' });
    const countOf = Object.fromEntries(counts.map((c) => [c.diagramId, Number(c.n)]));
    return Object.fromEntries(rows.map(({ diagramId, ...v }) => [diagramId, { ...v, count: countOf[diagramId] ?? 0 }]));
  },
};

/** Rotas dos diagramas (CRUD) com as versões em imagem */
export function diagramsRouter() {
  const router = Router({ mergeParams: true });
  const svc = diagramVersionsService;
  const pid = (req) => req.project.id;

  // listagem com a última versão de cada diagrama (sem os bytes) e o total de versões
  router.get('/', validate({ query: s.diagramFilters }), async (req, res) => {
    const [rows, latest] = await Promise.all([
      db('diagrams').where(req.validated.query).where({ projectId: pid(req) }).orderBy([{ column: 'type' }, { column: 'title' }]),
      svc.latestByDiagram(pid(req)),
    ]);
    res.json(rows.map((d) => ({ ...d, latestVersion: latest[d.id] ?? null, versionCount: latest[d.id]?.count ?? 0 })));
  });

  router.get('/:id/versions', validate({ params: idParams }), async (req, res) => {
    const exists = await db('diagrams').where({ id: req.validated.params.id, projectId: pid(req) }).first('id');
    if (!exists) throw AppError.notFound('Diagrama');
    res.json(await svc.list(pid(req), req.validated.params.id));
  });

  router.post(
    '/:id/versions',
    validate({ params: idParams, query: versionQuery }),
    express.raw({ type: () => true, limit: MAX_VERSION_BYTES }),
    async (req, res) => {
      const name = readFileName(req);
      if (!name) throw invalid('file', 'Informe o nome do arquivo no cabeçalho X-File-Name');
      if (!Buffer.isBuffer(req.body)) throw new AppError('Envie o arquivo como application/octet-stream', 415);
      if (!req.body.length) throw invalid('file', 'Arquivo vazio');
      const row = await svc.add({
        projectId: pid(req),
        diagramId: req.validated.params.id,
        userId: req.user.id,
        name,
        buffer: req.body,
        ...req.validated.query,
      });
      res.status(201).json(row);
    },
  );

  router.patch('/:id/versions/:versionId', validate({ params: versionParams, body: versionUpdateSchema }), async (req, res) => {
    const { id, versionId } = req.validated.params;
    res.json(await svc.update(pid(req), id, versionId, req.validated.body));
  });

  router.delete('/:id/versions/:versionId', validate({ params: versionParams }), async (req, res) => {
    const { id, versionId } = req.validated.params;
    await svc.remove(pid(req), id, versionId);
    res.status(204).end();
  });

  // PNG/JPEG conferidos no envio: podem ser exibidos (inline) no app
  router.get('/:id/versions/:versionId/file', validate({ params: versionParams }), async (req, res) => {
    const { id, versionId } = req.validated.params;
    const f = await svc.file(pid(req), id, versionId);
    sendStored(res, { name: f.fileName, mime: f.fileMime, data: f.data, inline: true });
  });

  router.use(
    '/',
    crudRouter({
      table: 'diagrams',
      label: 'Diagrama',
      scope: (req) => ({ projectId: pid(req) }),
      createSchema: s.diagramSchema,
      filters: s.diagramFilters,
      orderBy: [{ column: 'type' }, { column: 'title' }],
    }),
  );
  return router;
}
