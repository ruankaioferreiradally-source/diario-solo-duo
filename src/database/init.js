const fs = require("fs");
const path = require("path");
const pool = require("./connection");

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");

  await pool.query(schema);

  const duplicates = await pool.query(`
    SELECT vacancy_id, COUNT(*) AS total
    FROM payments
    WHERE status = 'confirmed'
    GROUP BY vacancy_id
    HAVING COUNT(*) > 1
  `);

  if (duplicates.rows.length === 0) {
    console.log("VERIFICACAO PAGAMENTOS: nenhum duplicado encontrado.");
  } else {
    console.error(
      "ATENCAO: pagamentos confirmados duplicados:",
      duplicates.rows
    );
  }

  console.log("Estrutura do PostgreSQL verificada com sucesso!");
}

module.exports = initializeDatabase;
