use std::path::PathBuf;
use sqlx::PgPool;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub storage_dir: PathBuf,
}

