/**
 * Gestão de projetos: a tarefa pode dizer qual história de usuário e/ou requisito do projeto ligado ela desenvolve.
 * Várias tarefas podem desenvolver a mesma história (ex.: front, API, testes). Apagar a história solta o vínculo.
 * As tarefas já importadas de histórias/requisitos ganham o vínculo a partir da origem.
 */
export async function up(knex) {
  await knex.schema.alterTable('pm_tasks', (t) => {
    t.uuid('user_story_id').references('id').inTable('user_stories').onDelete('SET NULL');
    t.uuid('requirement_id').references('id').inTable('requirements').onDelete('SET NULL');
    t.index(['board_id', 'user_story_id']);
    t.index(['board_id', 'requirement_id']);
  });
  await knex.raw(`
    UPDATE pm_tasks t SET user_story_id = t.source_id
     WHERE t.source_type = 'user_story' AND EXISTS (SELECT 1 FROM user_stories s WHERE s.id = t.source_id)`);
  await knex.raw(`
    UPDATE pm_tasks t SET requirement_id = t.source_id
     WHERE t.source_type = 'requirement' AND EXISTS (SELECT 1 FROM requirements r WHERE r.id = t.source_id)`);
}

export async function down(knex) {
  await knex.schema.alterTable('pm_tasks', (t) => {
    t.dropIndex(['board_id', 'user_story_id']);
    t.dropIndex(['board_id', 'requirement_id']);
    t.dropColumn('user_story_id');
    t.dropColumn('requirement_id');
  });
}
