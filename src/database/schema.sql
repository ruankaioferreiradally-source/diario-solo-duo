-- DIARIO SOLO DUO - estrutura do banco PostgreSQL

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  discord_id VARCHAR(30) NOT NULL UNIQUE,
  username VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS players (
  id BIGSERIAL PRIMARY KEY,
  discord_id VARCHAR(30) NOT NULL,
  nickname VARCHAR(100),
  free_fire_id VARCHAR(30) UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  phone VARCHAR(30),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Atualizações para bancos já existentes
ALTER TABLE players
ADD COLUMN IF NOT EXISTS free_fire_id VARCHAR(30);

ALTER TABLE players
ALTER COLUMN nickname DROP NOT NULL;

-- Remove somente a restrição UNIQUE de players.discord_id
-- Preserva todos os jogadores já cadastrados.
DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'players'::regclass
      AND contype = 'u'
      AND conkey = ARRAY[(
        SELECT attnum
        FROM pg_attribute
        WHERE attrelid = 'players'::regclass
          AND attname = 'discord_id'
          AND NOT attisdropped
      )]::smallint[]
  LOOP
    EXECUTE format(
      'ALTER TABLE players DROP CONSTRAINT %I',
      constraint_name
    );
  END LOOP;
END $$;

-- Impede IDs do Free Fire duplicados
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_free_fire_id
ON players(free_fire_id)
WHERE free_fire_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS matches (
  id BIGSERIAL PRIMARY KEY,
  title VARCHAR(150) NOT NULL,
  description TEXT,
  mode VARCHAR(10) NOT NULL DEFAULT 'solo',
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  scheduled_at TIMESTAMPTZ,
  created_by VARCHAR(30),
  max_players INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (mode IN ('solo', 'duo')),
  CHECK (status IN ('open', 'full', 'in_progress', 'finished', 'cancelled')),
  CHECK (max_players > 0)
);

CREATE TABLE IF NOT EXISTS match_players (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_discord_id VARCHAR(30) NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  result VARCHAR(20),
  UNIQUE (match_id, player_discord_id)
);

CREATE TABLE IF NOT EXISTS tickets (
  id BIGSERIAL PRIMARY KEY,
  discord_user_id VARCHAR(30) NOT NULL,
  category VARCHAR(50) NOT NULL,
  channel_id VARCHAR(30) UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  assigned_to VARCHAR(30),
  close_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id BIGSERIAL PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id VARCHAR(30) NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blacklist (
  id BIGSERIAL PRIMARY KEY,
  discord_id VARCHAR(30) NOT NULL,
  reason TEXT NOT NULL,
  added_by VARCHAR(30),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS admins (
  id BIGSERIAL PRIMARY KEY,
  discord_id VARCHAR(30) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_players_status ON players(status);
CREATE INDEX IF NOT EXISTS idx_matches_status_scheduled ON matches(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_match_players_match ON match_players(match_id);
CREATE INDEX IF NOT EXISTS idx_tickets_user_status ON tickets(discord_user_id, status);
CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS idx_blacklist_discord_active ON blacklist(discord_id, active);

-- =====================================
-- SISTEMA DE VAGAS
-- =====================================

CREATE TABLE IF NOT EXISTS vacancies (
    id SERIAL PRIMARY KEY,

    mode VARCHAR(10) NOT NULL
        CHECK (mode IN ('solo', 'duo')),

    creator_discord_id VARCHAR(32) NOT NULL,
    creator_name VARCHAR(100) NOT NULL,
    creator_nick VARCHAR(100) NOT NULL,

    partner_name VARCHAR(100),
    partner_nick VARCHAR(100),

    amount_cents INTEGER NOT NULL
        CHECK (amount_cents > 0),

    channel_id VARCHAR(32) UNIQUE,

    status VARCHAR(30) NOT NULL DEFAULT 'awaiting_payment'
        CHECK (status IN (
            'awaiting_payment',
            'paid',
            'cancelled',
            'completed'
        )),

    payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN (
            'pending',
            'paid',
            'rejected'
        )),

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    paid_at TIMESTAMP,

    CHECK (
        (mode = 'solo'
            AND partner_name IS NULL
            AND partner_nick IS NULL)
        OR
        (mode = 'duo'
            AND partner_name IS NOT NULL
            AND partner_nick IS NOT NULL)
    )
);

-- =====================================
-- REGISTRO DE PAGAMENTOS
-- =====================================

CREATE TABLE IF NOT EXISTS payments (
    id SERIAL PRIMARY KEY,

    vacancy_id INTEGER NOT NULL UNIQUE
        REFERENCES vacancies(id),

    gmail_message_id VARCHAR(255) NOT NULL UNIQUE,

    payer_name VARCHAR(150) NOT NULL,
    amount_cents INTEGER NOT NULL,

    bank_destination VARCHAR(50) DEFAULT 'Nubank',

    payment_date TIMESTAMP,
    confirmed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    status VARCHAR(20) NOT NULL DEFAULT 'confirmed'
);

CREATE INDEX IF NOT EXISTS idx_vacancies_status
ON vacancies(status);

CREATE INDEX IF NOT EXISTS idx_vacancies_creator
ON vacancies(creator_discord_id);

CREATE INDEX IF NOT EXISTS idx_payments_vacancy
ON payments(vacancy_id);
