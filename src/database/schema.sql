
-- =========================================
-- DIÁRIO | SOLO DUO
-- ESTRUTURA DO BANCO DE DADOS
-- =========================================

CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(32) UNIQUE NOT NULL,
    username VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS players (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(32) NOT NULL,
    free_fire_id VARCHAR(30) UNIQUE NOT NULL,
    nickname VARCHAR(100) NOT NULL,
    status VARCHAR(20) DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS matches (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(150),
    mode VARCHAR(20),
    status VARCHAR(30) DEFAULT 'open',
    scheduled_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS match_players (
    id BIGSERIAL PRIMARY KEY,
    match_id BIGINT REFERENCES matches(id),
    player_id BIGINT REFERENCES players(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(match_id, player_id)
);

CREATE TABLE IF NOT EXISTS tickets (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(32) NOT NULL,
    channel_id VARCHAR(32) UNIQUE,
    category VARCHAR(100) NOT NULL,
    status VARCHAR(20) DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ticket_messages (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT REFERENCES tickets(id),
    discord_user_id VARCHAR(32),
    message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS blacklist (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(32) UNIQUE NOT NULL,
    reason TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admins (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(32) UNIQUE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_settings (
    id BIGSERIAL PRIMARY KEY,
    setting_key VARCHAR(100) UNIQUE NOT NULL,
    setting_value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE app_settings
ADD COLUMN IF NOT EXISTS setting_value TEXT;

ALTER TABLE app_settings
ADD COLUMN IF NOT EXISTS setting_key VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_settings_setting_key
ON app_settings (setting_key);


-- =========================================
-- VAGAS
-- =========================================

CREATE TABLE IF NOT EXISTS vacancies (
    id BIGSERIAL PRIMARY KEY,
    mode VARCHAR(10) NOT NULL
        CHECK (mode IN ('solo', 'duo')),

    creator_discord_id VARCHAR(32) NOT NULL,
    creator_name VARCHAR(100) NOT NULL,
    creator_nick VARCHAR(100) NOT NULL,

    partner_discord_id VARCHAR(32),
    partner_name VARCHAR(100),
    partner_nick VARCHAR(100),

    amount_cents INTEGER NOT NULL
    CHECK (amount_cents > 0),

is_test BOOLEAN NOT NULL DEFAULT FALSE,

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

ALTER TABLE vacancies
ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;

-- =========================================
-- SOLICITAÇÕES DE VAGAS PENDENTES
-- =========================================

CREATE TABLE IF NOT EXISTS vacancy_requests (
    id BIGSERIAL PRIMARY KEY,

    discord_user_id VARCHAR(32) NOT NULL,
    guild_id VARCHAR(32) NOT NULL,
    channel_id VARCHAR(32) UNIQUE,

    mode VARCHAR(10) NOT NULL
        CHECK (mode IN ('solo', 'duo')),

    creator_name VARCHAR(100) NOT NULL,
    creator_nick VARCHAR(100) NOT NULL,

    partner_name VARCHAR(100),
    partner_nick VARCHAR(100),

    amount_cents INTEGER NOT NULL
        CHECK (amount_cents > 0),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'cancelled')),

    vacancy_id BIGINT REFERENCES vacancies(id),

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP
);


ALTER TABLE vacancy_requests
ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;


CREATE UNIQUE INDEX IF NOT EXISTS
idx_one_pending_request_per_user
ON vacancy_requests (discord_user_id)
WHERE status = 'pending';

-- =========================================
-- PAGAMENTOS
-- =========================================

CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,

    vacancy_id BIGINT NOT NULL UNIQUE
        REFERENCES vacancies(id),

    gmail_message_id VARCHAR(255) NOT NULL UNIQUE,

    payer_name VARCHAR(150) NOT NULL,
    amount_cents INTEGER NOT NULL
        CHECK (amount_cents > 0),

    bank_destination VARCHAR(50) DEFAULT 'Nubank',
    payment_date TIMESTAMP,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'confirmed',
            'rejected',
            'manual_review'
        )),

    confirmed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =========================================
-- HISTÓRICO DE MENSAGENS EM MASSA
-- =========================================

CREATE TABLE IF NOT EXISTS mass_messages (
    id BIGSERIAL PRIMARY KEY,

    admin_discord_id VARCHAR(32) NOT NULL,
    message_content TEXT NOT NULL,

    target_type VARCHAR(30) NOT NULL,
    total_targets INTEGER DEFAULT 0,
    success_count INTEGER DEFAULT 0,
    failure_count INTEGER DEFAULT 0,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mass_message_targets (
    id BIGSERIAL PRIMARY KEY,

    mass_message_id BIGINT NOT NULL
        REFERENCES mass_messages(id),

    channel_id VARCHAR(32) NOT NULL,
    status VARCHAR(20) DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'sent',
            'failed'
        )),

    error_message TEXT,
    sent_at TIMESTAMP
);

-- =========================================
-- ÍNDICES
-- =========================================

CREATE INDEX IF NOT EXISTS idx_players_status
ON players(status);

CREATE INDEX IF NOT EXISTS idx_matches_status_scheduled
ON matches(status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_match_players_match
ON match_players(match_id);

CREATE INDEX IF NOT EXISTS idx_tickets_user_status
ON tickets(discord_user_id, status);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket
ON ticket_messages(ticket_id);

CREATE INDEX IF NOT EXISTS idx_vacancies_status
ON vacancies(status);

CREATE INDEX IF NOT EXISTS idx_vacancies_creator
ON vacancies(creator_discord_id);

CREATE INDEX IF NOT EXISTS idx_payments_vacancy
ON payments(vacancy_id);

CREATE INDEX IF NOT EXISTS idx_mass_messages_admin
ON mass_messages(admin_discord_id);

CREATE INDEX IF NOT EXISTS idx_mass_targets_message
ON mass_message_targets(mass_message_id);

-- MIGRAÇÃO DE PAGAMENTOS

ALTER TABLE payments
DROP CONSTRAINT IF EXISTS payments_vacancy_id_key;

ALTER TABLE payments
ALTER COLUMN confirmed_at DROP DEFAULT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_confirmed_per_vacancy
ON payments (vacancy_id)
WHERE status = 'confirmed';

-- VERIFICAÇÃO DE PAGAMENTOS DUPLICADOS

SELECT
    vacancy_id,
    COUNT(*) AS total
FROM payments
WHERE status = 'confirmed'
GROUP BY vacancy_id
HAVING COUNT(*) > 1;
