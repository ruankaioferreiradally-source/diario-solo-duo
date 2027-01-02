const fs = require("fs");
const path = require("path");
const pool = require("./connection");

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");

  await pool.query(schema);
  
  // Inicializar tabelas do painel administrativo.
const adminSchemaPath = path.join(
  __dirname,
  "../../admin-panel/schema.sql"
);

const adminSchema = fs.readFileSync(adminSchemaPath, "utf8");

await pool.query(adminSchema);

console.log("BANCO DO PAINEL ADMINISTRATIVO: OK");

  const result = await pool.query(`
    SELECT
      EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'payments'::regclass
        AND conname = 'payments_vacancy_id_key'
      ) AS old_unique,

      (
        SELECT column_default
        FROM information_schema.columns
        WHERE table_schema = current_schema()
        AND table_name = 'payments'
        AND column_name = 'confirmed_at'
      ) AS confirmed_at_default,

      EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE schemaname = current_schema()
        AND indexname = 'idx_payments_one_confirmed_per_vacancy'
      ) AS partial_index
  `);

  const check = result.rows[0];

  console.log("VERIFICACAO DO BANCO:", check);

  if (
    check.old_unique ||
    check.confirmed_at_default !== null ||
    !check.partial_index
  ) {
    throw new Error("A estrutura de pagamentos precisa de correção.");
  }

  console.log("BANCO DE PAGAMENTOS: OK");
  console.log("Estrutura do PostgreSQL verificada com sucesso!");
}

module.exports = initializeDatabase;
