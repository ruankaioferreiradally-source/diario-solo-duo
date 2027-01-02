
"use strict";

const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const pgSession = require("connect-pg-simple")(session);
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const pool = require("../src/database/connection");

const app = express();

const PORT = Number(
  process.env.ADMIN_PANEL_PORT || process.env.PORT || 3000
);

if (!process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET não configurado.");
}

if (!process.env.ADMIN_BOOTSTRAP_SECRET) {
  throw new Error("ADMIN_BOOTSTRAP_SECRET não configurado.");
}

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "10kb" }));

app.use(session({
  store: new pgSession({
    pool,
    tableName: "web_admin_sessions",
    createTableIfMissing: true
  }),
  name: "diario_admin_session",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Muitas tentativas. Aguarde 15 minutos." }
});

const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false
});

// Proteção contra solicitações de outros sites.
app.use("/api", (req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const origin = req.get("origin");

    const expectedOrigin = process.env.ADMIN_PUBLIC_URL
      ? new URL(process.env.ADMIN_PUBLIC_URL).origin
      : `${req.protocol}://${req.get("host")}`;

    if (!origin || origin !== expectedOrigin) {
      return res.status(403).json({
        error: "Origem não autorizada."
      });
    }
  }

  next();
});

function requireAdmin(req, res, next) {
  if (!req.session.admin) {
    return res.status(401).json({
      error: "Acesso não autorizado."
    });
  }

  next();
}

function safeSecretEqual(received, expected) {
  const a = Buffer.from(String(received || ""));
  const b = Buffer.from(String(expected || ""));

  return a.length === b.length &&
    require("crypto").timingSafeEqual(a, b);
}

// Criar o primeiro dono. Só funciona enquanto não existir um dono.
app.post("/api/setup/owner", setupLimiter, async (req, res) => {
  try {
    const { username, password, bootstrapSecret } = req.body;

    if (!safeSecretEqual(
      bootstrapSecret,
      process.env.ADMIN_BOOTSTRAP_SECRET
    )) {
      return res.status(403).json({
        error: "Código de configuração inválido."
      });
    }

    if (
      typeof username !== "string" ||
      !/^[a-zA-Z0-9_.-]{3,80}$/.test(username) ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: "Usuário inválido ou senha fora do tamanho permitido."
      });
    }

    const existing = await pool.query(
      "SELECT id FROM web_admin_accounts WHERE role = 'owner' LIMIT 1"
    );

    if (existing.rowCount > 0) {
      return res.status(403).json({
        error: "O dono já foi configurado."
      });
    }

    const hash = await bcrypt.hash(password, 12);

    const created = await pool.query(
      `INSERT INTO web_admin_accounts
       (username, password_hash, role)
       VALUES ($1, $2, 'owner')
       RETURNING id, username, role`,
      [username.toLowerCase(), hash]
    );

    await pool.query(
      `INSERT INTO web_admin_audit_logs (admin_id, action)
       VALUES ($1, 'owner_created')`,
      [created.rows[0].id]
    );

    return res.status(201).json({
      message: "Conta do dono criada com sucesso."
    });
  } catch (error) {
    console.error("Erro na configuração do dono:", error);
    return res.status(500).json({
      error: "Não foi possível configurar o dono."
    });
  }
});

// Login.
app.post("/api/auth/login", loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      username.length > 80 ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: "Credenciais inválidas."
      });
    }

    const result = await pool.query(
      `SELECT id, username, password_hash, role
       FROM web_admin_accounts
       WHERE LOWER(username) = LOWER($1)
       AND is_active = TRUE
       LIMIT 1`,
      [username]
    );

    const admin = result.rows[0];

    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      return res.status(401).json({
        error: "Usuário ou senha incorretos."
      });
    }

    req.session.regenerate(async (error) => {
      if (error) {
        return res.status(500).json({
          error: "Erro ao iniciar sessão."
        });
      }

      req.session.admin = {
        id: admin.id,
        username: admin.username,
        role: admin.role
      };

      try {
        await pool.query(
          "UPDATE web_admin_accounts SET last_login_at = NOW() WHERE id = $1",
          [admin.id]
        );

        await pool.query(
          `INSERT INTO web_admin_audit_logs (admin_id, action)
           VALUES ($1, 'login')`,
          [admin.id]
        );

        req.session.save((saveError) => {
          if (saveError) {
            return res.status(500).json({
              error: "Erro ao salvar sessão."
            });
          }

          return res.json({
            message: "Login realizado.",
            admin: req.session.admin
          });
        });
      } catch (dbError) {
        console.error("Erro ao registrar login:", dbError);
        return res.status(500).json({
          error: "Erro ao registrar acesso."
        });
      }
    });
  } catch (error) {
    console.error("Erro no login:", error);
    return res.status(500).json({
      error: "Erro interno no login."
    });
  }
});

// Consultar sessão atual.
app.get("/api/auth/me", requireAdmin, (req, res) => {
  res.json({ admin: req.session.admin });
});

// Sair do painel.
app.post("/api/auth/logout", requireAdmin, (req, res) => {
  const adminId = req.session.admin.id;

  req.session.destroy(async (error) => {
    if (error) {
      return res.status(500).json({
        error: "Não foi possível encerrar a sessão."
      });
    }

    res.clearCookie("diario_admin_session");

    try {
      await pool.query(
        `INSERT INTO web_admin_audit_logs (admin_id, action)
         VALUES ($1, 'logout')`,
        [adminId]
      );
    } catch (dbError) {
      console.error("Erro no histórico:", dbError);
    }

    return res.json({ message: "Sessão encerrada." });
  });
});

// Arquivos visuais do painel.
app.use(express.static(
  path.join(__dirname, "public"),
  { index: "index.html" }
));

app.use((error, req, res, next) => {
  console.error("Erro no painel administrativo:", error);

  if (res.headersSent) return next(error);

  res.status(500).json({
    error: "Erro interno do servidor."
  });
});

async function startAdminPanel() {
  await pool.query(
    "SELECT 1 FROM web_admin_accounts LIMIT 1"
  );

  app.listen(PORT, () => {
    console.log(`Painel administrativo iniciado na porta ${PORT}.`);
  });
}

module.exports = { app, startAdminPanel };
