import { addUpdatedAtTrigger, uuidPk } from '../helpers.js';

// 1) Versões dos diagramas (Análise de Sistemas e projetos de dados): imagens PNG/JPG anexadas a um diagrama,
//    com rótulo (v1, v2...) e notas. O conteúdo fica em diagram_version_files (bytea, apagado em cascata).
// 2) Gestão de projetos (planos Standard/Master): quadros Kanban próprios, que podem ser ligados a um projeto
//    (de software ou de dados), com tarefas estimadas, anexos, participantes e sessões de Scrum Poker.
const TABLES = ['diagram_versions', 'pm_boards', 'pm_members', 'pm_columns', 'pm_tasks', 'pm_poker_sessions', 'pm_poker_votes'];

export async function up(knex) {
  await knex.schema.createTable('diagram_versions', (t) => {
    uuidPk(knex, t);
    t.uuid('diagram_id').notNullable().references('diagrams.id').onDelete('CASCADE');
    t.uuid('project_id').notNullable().references('projects.id').onDelete('CASCADE');
    t.string('label', 40).notNullable(); // v1, v2, 1.0...
    t.text('notes');
    t.string('file_name', 255).notNullable();
    t.string('file_mime', 100).notNullable();
    t.bigInteger('file_size').notNullable();
    t.string('file_sha256', 64).notNullable();
    t.smallint('width'); // lidos do cabeçalho da imagem
    t.smallint('height');
    t.uuid('uploaded_by').references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.index(['diagram_id', 'created_at']);
  });
  await knex.schema.createTable('diagram_version_files', (t) => {
    t.uuid('version_id').primary().references('diagram_versions.id').onDelete('CASCADE');
    t.binary('data').notNullable();
  });

  // Quadro de gestão (o "projeto gerenciado")
  await knex.schema.createTable('pm_boards', (t) => {
    uuidPk(knex, t);
    t.uuid('owner_id').notNullable().references('users.id').onDelete('CASCADE');
    t.uuid('project_id').references('projects.id').onDelete('SET NULL'); // projeto de análise ou de dados ligado
    t.string('name', 200).notNullable();
    t.text('description');
    t.string('estimation_method', 20).notNullable().defaultTo('fibonacci');
    t.smallint('attachment_max_mb').notNullable().defaultTo(10);
    t.timestamp('deleted_at', { useTz: true });
    t.timestamps(true, true);
    t.index(['owner_id']);
    t.index(['project_id']);
  });

  // Participantes convidados pelo dono: editor (mexe nas tarefas) ou viewer (só vê e vota no poker)
  await knex.schema.createTable('pm_members', (t) => {
    uuidPk(knex, t);
    t.uuid('board_id').notNullable().references('pm_boards.id').onDelete('CASCADE');
    t.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('role', 10).notNullable().defaultTo('editor');
    t.uuid('granted_by').references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.unique(['board_id', 'user_id']);
    t.index(['user_id']);
  });
  await knex.raw(`ALTER TABLE pm_members ADD CONSTRAINT pm_members_role_check CHECK (role IN ('editor', 'viewer'))`);

  // Colunas: backlog, todo, doing, done (as básicas) ou custom
  await knex.schema.createTable('pm_columns', (t) => {
    uuidPk(knex, t);
    t.uuid('board_id').notNullable().references('pm_boards.id').onDelete('CASCADE');
    t.string('name', 60).notNullable();
    t.string('kind', 10).notNullable().defaultTo('custom');
    t.integer('position').notNullable().defaultTo(0);
    t.smallint('wip_limit');
    t.timestamps(true, true);
    t.index(['board_id', 'position']);
  });

  await knex.schema.createTable('pm_tasks', (t) => {
    uuidPk(knex, t);
    t.uuid('board_id').notNullable().references('pm_boards.id').onDelete('CASCADE');
    t.uuid('column_id').notNullable().references('pm_columns.id').onDelete('CASCADE');
    t.integer('number').notNullable(); // #1, #2... no quadro
    t.integer('position').notNullable().defaultTo(0);
    t.string('title', 200).notNullable();
    t.text('description');
    t.string('priority', 10); // low, medium, high, urgent
    t.string('estimate', 10); // carta do baralho do quadro: 5, 13, M, XL...
    t.date('due_date');
    t.uuid('assignee_id').references('users.id').onDelete('SET NULL');
    // origem: cartão do Kanban do projeto, história de usuário, requisito ou item do Product Backlog
    t.string('source_type', 20);
    t.uuid('source_id');
    t.uuid('created_by').references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.unique(['board_id', 'number']);
    t.unique(['board_id', 'source_type', 'source_id']); // nulls não colidem: só as importadas são únicas
    t.index(['column_id', 'position']);
  });

  await knex.schema.createTable('pm_attachments', (t) => {
    uuidPk(knex, t);
    t.uuid('task_id').notNullable().references('pm_tasks.id').onDelete('CASCADE');
    t.uuid('board_id').notNullable().references('pm_boards.id').onDelete('CASCADE');
    t.string('file_name', 255).notNullable();
    t.string('file_mime', 100).notNullable();
    t.bigInteger('file_size').notNullable();
    t.string('file_sha256', 64).notNullable();
    t.uuid('uploaded_by').references('users.id').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['task_id']);
  });
  await knex.schema.createTable('pm_attachment_files', (t) => {
    t.uuid('attachment_id').primary().references('pm_attachments.id').onDelete('CASCADE');
    t.binary('data').notNullable();
  });

  // Scrum Poker: uma rodada de votação por vez; os votos ficam ocultos até revelar
  await knex.schema.createTable('pm_poker_sessions', (t) => {
    uuidPk(knex, t);
    t.uuid('board_id').notNullable().references('pm_boards.id').onDelete('CASCADE');
    t.uuid('task_id').references('pm_tasks.id').onDelete('SET NULL');
    t.string('title', 200).notNullable();
    t.string('deck', 20).notNullable();
    t.string('status', 10).notNullable().defaultTo('voting'); // voting, revealed, closed
    t.smallint('round').notNullable().defaultTo(1);
    t.string('result', 10);
    t.uuid('created_by').references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.index(['board_id', 'created_at']);
  });

  await knex.schema.createTable('pm_poker_votes', (t) => {
    uuidPk(knex, t);
    t.uuid('session_id').notNullable().references('pm_poker_sessions.id').onDelete('CASCADE');
    t.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.smallint('round').notNullable();
    t.string('value', 10).notNullable();
    t.timestamps(true, true);
    t.unique(['session_id', 'user_id', 'round']);
  });

  for (const table of TABLES) await addUpdatedAtTrigger(knex, table);
}

export async function down(knex) {
  for (const table of ['pm_poker_votes', 'pm_poker_sessions', 'pm_attachment_files', 'pm_attachments', 'pm_tasks',
    'pm_columns', 'pm_members', 'pm_boards', 'diagram_version_files', 'diagram_versions']) {
    await knex.schema.dropTableIfExists(table);
  }
}
