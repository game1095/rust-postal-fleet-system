mod app;
mod auth;
mod error;
mod handlers;
mod models;
mod seed;
mod state;

use std::path::PathBuf;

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

    if std::env::args().any(|a| a == "--seed-demo") {
        seed::seed_demo_if_empty(&pool, &storage_dir).await?;
    } else {
        seed::seed_users_if_empty(&pool).await?;
    }

    let state = AppState {
        db: pool,
        storage_dir,
    };

    let router = app::build_router(state, frontend_dist);
    let listener = tokio::net::TcpListener::bind(&server_addr).await?;
    tracing::info!("Postal Logistics server listening on http://{server_addr}");

    axum::serve(listener, router).await?;
    Ok(())
}
