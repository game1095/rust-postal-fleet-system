mod app;
mod auth;
mod error;
mod handlers;
mod models;
mod security;
mod seed;
mod state;

use std::{net::SocketAddr, path::PathBuf};

use sqlx::postgres::PgPoolOptions;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::state::AppState;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "rust_postal_fleet_system=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .expect("DATABASE_URL must be set in environment or .env");
    let server_addr = std::env::var("SERVER_ADDR").unwrap_or_else(|_| "127.0.0.1:3000".to_string());
    let storage_dir = PathBuf::from(
        std::env::var("STORAGE_DIR").unwrap_or_else(|_| "./storage".to_string()),
    );
    let frontend_dist = PathBuf::from(
        std::env::var("FRONTEND_DIST_DIR").unwrap_or_else(|_| "./frontend/dist".to_string()),
    );

    tokio::fs::create_dir_all(storage_dir.join("contracts")).await?;

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await?;

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS route_geometry_cache (
            contract_id UUID PRIMARY KEY REFERENCES contracts(id) ON DELETE CASCADE,
            stops_signature TEXT NOT NULL,
            geometry_json JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        "#,
    )
    .execute(&pool)
    .await?;

    // Auto-migrate contract_stops to support multiple arrival/departure schedules per contract
    sqlx::query(
        r#"
        ALTER TABLE contract_stops
            ADD COLUMN IF NOT EXISTS schedule_no INT NOT NULL DEFAULT 1 CHECK (schedule_no >= 1),
            ADD COLUMN IF NOT EXISTS schedule_name VARCHAR(100) NOT NULL DEFAULT 'ตารางที่ 1'
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conname = 'uq_contract_stop_order'
            ) THEN
                ALTER TABLE contract_stops DROP CONSTRAINT uq_contract_stop_order;
            END IF;

            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conname = 'uq_contract_schedule_stop_order'
            ) THEN
                ALTER TABLE contract_stops
                    ADD CONSTRAINT uq_contract_schedule_stop_order
                    UNIQUE (contract_id, schedule_no, direction, stop_order);
            END IF;
        END $$
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        CREATE INDEX IF NOT EXISTS idx_contract_stops_schedule_order
            ON contract_stops (contract_id, schedule_no, direction, stop_order)
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS audit_logs (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
            username VARCHAR(100) NOT NULL,
            user_role VARCHAR(30) NOT NULL,
            action VARCHAR(64) NOT NULL,
            entity_type VARCHAR(50) NOT NULL,
            entity_id TEXT NULL,
            summary TEXT NOT NULL,
            details JSONB NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
            ON audit_logs (created_at DESC)
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        ALTER TABLE contract_vehicles
            ADD COLUMN IF NOT EXISTS cargo_volume_m3 NUMERIC(8, 2) NULL,
            ADD COLUMN IF NOT EXISTS fuel_consumption_km_per_l NUMERIC(6, 2) NULL
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        ALTER TABLE sessions
            ADD COLUMN IF NOT EXISTS session_key UUID NOT NULL DEFAULT gen_random_uuid(),
            ADD COLUMN IF NOT EXISTS client_ip VARCHAR(64) NULL,
            ADD COLUMN IF NOT EXISTS user_agent VARCHAR(255) NULL
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        r#"
        CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_session_key
            ON sessions (session_key)
        "#,
    )
    .execute(&pool)
    .await?;

    if std::env::args().any(|a| a == "--seed-demo") {
        seed::seed_demo_if_empty(&pool, &storage_dir).await?;
    } else {
        seed::seed_users_if_empty(&pool).await?;
    }

    sqlx::query(
        r#"
        UPDATE contract_vehicles
        SET
            cargo_volume_m3 = COALESCE(
                cargo_volume_m3,
                CASE regexp_replace(COALESCE(vehicle_type, ''), '\s+', '', 'g')
                    WHEN '6ล้อ6ตัน' THEN 39.74
                    WHEN '6ล้อ4ตัน' THEN 22.57
                    WHEN '6ล้อ2ตัน' THEN 11.52
                    WHEN '4ล้อ2ตัน' THEN 7.86
                    WHEN '4ล้อ1ตัน' THEN 6.12
                    ELSE NULL
                END
            ),
            fuel_consumption_km_per_l = COALESCE(
                fuel_consumption_km_per_l,
                CASE regexp_replace(COALESCE(vehicle_type, ''), '\s+', '', 'g')
                    WHEN '6ล้อ6ตัน' THEN 5.00
                    WHEN '6ล้อ4ตัน' THEN 7.00
                    WHEN '6ล้อ2ตัน' THEN 8.00
                    WHEN '4ล้อ2ตัน' THEN 8.00
                    WHEN '4ล้อ1ตัน' THEN 12.00
                    ELSE NULL
                END
            )
        WHERE cargo_volume_m3 IS NULL OR fuel_consumption_km_per_l IS NULL
        "#,
    )
    .execute(&pool)
    .await?;

    let state = AppState {
        db: pool,
        storage_dir,
        login_limiter: state::LoginRateLimiter::default(),
        security: security::SecurityGuard::from_env(),
    };

    let router = app::build_router(state, frontend_dist);
    let listener = tokio::net::TcpListener::bind(&server_addr).await?;
    tracing::info!("Postal Logistics server listening on http://{server_addr}");

    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
