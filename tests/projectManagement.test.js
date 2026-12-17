import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { canAccessSection, IMPLEMENTED_SECTIONS, PLANS, SECTIONS, STANDALONE_SECTIONS } from '#config/plans.js';
import { boardPermissions } from '#modules/pm/pm.access.js';
import { cardPoints, DECKS, estimateCards } from '#modules/pm/pm.constants.js';
import { pokerStats } from '#modules/pm/pm.poker.js';
import * as s from '#modules/pm/pm.schemas.js';
import { assertEstimate } from '#modules/pm/pm.service.js';
import { versionQuery } from '#modules/system-analysis/diagrams.routes.js';
import { diagramSchema } from '#modules/system-analysis/systemAnalysis.schemas.js';
import { imageKind, imageSize } from '#shared/images.js';
import { buildOpenApi } from '../src/docs/openapi.js';

const uuid = '0b0f6d0e-3c1a-4f6e-9d55-1f2a3b4c5d6e';
const client = (plan) => ({ role: 'client', plan });

test('Gestão de projetos: Standard e Master; Free não (só como convidado)', () => {
  assert.ok(IMPLEMENTED_SECTIONS.includes(SECTIONS.PROJECT_MANAGEMENT));
  assert.ok(STANDALONE_SECTIONS[SECTIONS.PROJECT_MANAGEMENT]);
  assert.ok(!canAccessSection(client(PLANS.FREE), SECTIONS.PROJECT_MANAGEMENT));
  assert.ok(canAccessSection(client(PLANS.STANDARD), SECTIONS.PROJECT_MANAGEMENT));
  assert.ok(canAccessSection(client(PLANS.MASTER), SECTIONS.PROJECT_MANAGEMENT));
});

test('permissões: o plano do convidado não importa; dono sem o plano deixa o quadro só para leitura', () => {
  const standard = client('standard');
  assert.deepEqual(boardPermissions('owner', standard), {
    access: 'owner', canEdit: true, canManage: true, canVote: true, readOnlyReason: null,
  });
  const editor = boardPermissions('editor', standard);
  assert.ok(editor.canEdit && !editor.canManage && editor.canVote);
  const viewer = boardPermissions('viewer', standard);
  assert.ok(!viewer.canEdit && viewer.canVote);
  assert.equal(viewer.readOnlyReason, 'viewer');
  const downgraded = boardPermissions('owner', client('free'));
  assert.ok(!downgraded.canEdit && !downgraded.canManage && !downgraded.canVote);
  assert.equal(downgraded.readOnlyReason, 'owner-plan');
});

test('baralhos: Fibonacci, Fibonacci modificada, camisetas, potências de 2 e horas', () => {
  assert.deepEqual(Object.keys(DECKS).sort(), ['fibonacci', 'hours', 'modified_fibonacci', 'powers_of_two', 'tshirt']);
  for (const deck of Object.values(DECKS)) assert.ok(deck.cards.includes('?') && deck.cards.includes('coffee'));
  assert.ok(!estimateCards('fibonacci').includes('?'));
  assert.equal(cardPoints('modified_fibonacci', '1/2'), 0.5);
  assert.equal(cardPoints('tshirt', 'L'), 5);
  assert.equal(cardPoints('fibonacci', 'coffee'), null);
  assert.throws(() => assertEstimate('fibonacci', '4'), /estimate|Dados/);
  assert.doesNotThrow(() => assertEstimate('tshirt', 'XL'));
  assert.doesNotThrow(() => assertEstimate('tshirt', null));
});

test('Scrum Poker: média, sugestão, consenso e cartas especiais', () => {
  const a = pokerStats('fibonacci', ['3', '5', '8', '?']);
  assert.equal(a.average, 5.33);
  assert.equal(a.suggestion, '5');
  assert.equal(a.min, 3);
  assert.equal(a.max, 8);
  assert.equal(a.consensus, false);
  const b = pokerStats('tshirt', ['M', 'M']);
  assert.ok(b.consensus);
  assert.equal(b.suggestion, 'M');
  const c = pokerStats('fibonacci', ['coffee', '?']);
  assert.equal(c.average, null);
  assert.equal(c.suggestion, null);
  assert.equal(c.consensus, false);
  // empate de distância: a carta maior (estimativa conservadora)
  assert.equal(pokerStats('fibonacci', ['8', '13']).suggestion, '13');
});

test('schemas: quadro, tarefa, convite, importação e sessão', () => {
  assert.equal(s.createBoardSchema.safeParse({ name: 'Q', attachmentMaxMb: 21 }).success, false);
  assert.equal(s.createBoardSchema.safeParse({ name: 'Q', estimationMethod: 'tshirt', attachmentMaxMb: 5 }).success, true);
  assert.equal(s.createBoardSchema.safeParse({ name: 'Q', estimationMethod: 'dias' }).success, false);
  assert.deepEqual(s.taskUpdateSchema.parse({ columnId: uuid, title: 'x' }), { title: 'x' });
  assert.deepEqual(s.addMemberSchema.parse({ email: 'Ana@X.com' }), { email: 'ana@x.com', role: 'editor' });
  assert.equal(s.addMemberSchema.safeParse({ email: 'a@x.com', role: 'owner' }).success, false);
  assert.equal(s.importSchema.safeParse({ sourceType: 'kanban_card', ids: [uuid] }).success, false);
  assert.equal(s.importSchema.safeParse({ sourceType: 'user_story', ids: [] }).success, false);
  assert.equal(s.pokerCreateSchema.safeParse({}).success, false);
  assert.equal(s.pokerCreateSchema.safeParse({ title: 'Estimar login' }).success, true);
});

test('tarefa: história de usuário e requisito que ela desenvolve', () => {
  const id = '6f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f';
  const col = '0f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f';
  const ok = s.taskSchema.parse({ columnId: col, title: 'API do agendamento', userStoryId: id, requirementId: null });
  assert.equal(ok.userStoryId, id);
  assert.equal(ok.requirementId, null);
  assert.equal(s.taskUpdateSchema.safeParse({ requirementId: id }).success, true);
  assert.equal(s.taskUpdateSchema.safeParse({ userStoryId: 'US1' }).success, false);
  assert.deepEqual(s.taskFilters.parse({ userStoryId: id }), { userStoryId: id });
  const doc = buildOpenApi();
  const docs = JSON.stringify(doc.components.schemas.PmTask);
  assert.ok(docs.includes('userStoryId') && docs.includes('requirementId'), 'PmTask documenta os vínculos');
});

test('diagramas: tipos de dados e rótulo/notas da versão', () => {
  for (const type of ['data_flow', 'data_model', 'pipeline', 'use_case']) {
    assert.equal(diagramSchema.safeParse({ title: 'D', type }).success, true, type);
  }
  assert.equal(versionQuery.safeParse({ label: 'x'.repeat(41) }).success, false);
});

function png(w, h) {
  const ihdr = Buffer.alloc(25);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(ihdr);
  ihdr.writeUInt32BE(13, 8);
  ihdr.write('IHDR', 12);
  ihdr.writeUInt32BE(w, 16);
  ihdr.writeUInt32BE(h, 20);
  return Buffer.concat([ihdr, deflateSync(Buffer.alloc(4))]);
}

test('imagens: assinatura e dimensões de PNG e JPEG', () => {
  assert.equal(imageKind(png(10, 20)), 'png');
  assert.deepEqual(imageSize(png(10, 20)), { width: 10, height: 20 });
  const jpg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0 curto
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9,
  ]);
  assert.equal(imageKind(jpg), 'jpeg');
  assert.deepEqual(imageSize(jpg), { width: 600, height: 300 });
  assert.equal(imageKind(Buffer.from('<svg/>')), null);
});

test('OpenAPI documenta a Gestão de projetos e as versões dos diagramas', () => {
  const { paths } = buildOpenApi();
  for (const p of [
    '/pm/boards', '/pm/boards/{boardId}', '/pm/boards/{boardId}/members/{memberId}', '/pm/boards/{boardId}/import',
    '/pm/boards/{boardId}/tasks/{id}/attachments', '/pm/boards/{boardId}/poker/{sessionId}/reveal',
    '/projects/{projectId}/system-analysis/diagrams/{id}/versions',
    '/projects/{projectId}/crisp-dm/diagrams/{id}/versions/{versionId}/file',
  ]) {
    assert.ok(paths[p], p);
  }
});
