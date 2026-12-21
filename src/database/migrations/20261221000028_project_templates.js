import { addUpdatedAtTrigger, uuidPk } from '../helpers.js';

/**
 * Modelos de projeto próprios do usuário (Análise de Sistemas), ao lado dos modelos do sistema.
 * `content` guarda { analysis, requirements, userStories, diagrams } já validados; o caso de uso aponta
 * para o requisito do próprio modelo pelo código (requirementCode).
 */
export async function up(knex) {
  await knex.schema.createTable('project_templates', (t) => {
    uuidPk(knex, t);
    t.uuid('owner_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('name', 200).notNullable();
    t.text('description');
    t.jsonb('content').notNullable();
    t.timestamps(true, true);
    t.index(['owner_id', 'created_at']);
  });
  await addUpdatedAtTrigger(knex, 'project_templates');
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('project_templates');
}
