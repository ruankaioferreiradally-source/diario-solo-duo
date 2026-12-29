const fs = require("fs");
const path = require("path");
const pool = require("./connection");

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");

  await pool.query(schema);

  console.log("Estrutura do PostgreSQL verificada com sucesso!");
}

module.exports = initializeDatabase;
