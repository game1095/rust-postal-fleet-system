use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

#[derive(Debug)]
pub enum AppError {
    BadRequest(String),
    Unauthorized(String),
    Forbidden(String),
    NotFound(String),
    Conflict(String),
    Internal(String),
}

impl AppError {
    pub fn from_sqlx(err: sqlx::Error, context: &str) -> Self {
        match &err {
            sqlx::Error::RowNotFound => AppError::NotFound(format!("{context}: not found")),
            sqlx::Error::Database(db_err) => {
                let code = db_err.code().unwrap_or_default();
                match code.as_ref() {
                    "23505" => AppError::Conflict(format!(
                        "ข้อมูลซ้ำในระบบ ({})",
                        db_err.constraint().unwrap_or("unique constraint")
                    )),
                    "23503" => AppError::Conflict(
                        "ไม่สามารถลบหรือแก้ไขข้อมูลนี้ได้ เนื่องจากถูกอ้างอิงในข้อมูลสัญญาหรือจุดจอด".to_string(),
                    ),
                    "23514" => AppError::BadRequest(format!(
                        "ข้อมูลไม่ถูกต้องตามเงื่อนไข ({})",
                        db_err.constraint().unwrap_or("check constraint")
                    )),
                    _ => {
                        tracing::error!(error = %err, "{context}");
                        AppError::Internal(format!("Database error: {db_err}"))
                    }
                }
            }
            _ => {
                tracing::error!(error = %err, "{context}");
                AppError::Internal(format!("Database error: {err}"))
            }
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            AppError::Unauthorized(m) => (StatusCode::UNAUTHORIZED, m),
            AppError::Forbidden(m) => (StatusCode::FORBIDDEN, m),
            AppError::NotFound(m) => (StatusCode::NOT_FOUND, m),
            AppError::Conflict(m) => (StatusCode::CONFLICT, m),
            AppError::Internal(m) => (StatusCode::INTERNAL_SERVER_ERROR, m),
        };
        (status, Json(json!({ "error": message }))).into_response()
    }
}

