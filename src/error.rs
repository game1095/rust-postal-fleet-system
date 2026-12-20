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
    TooManyRequests(String),
    Internal(String),
}

fn map_unique_constraint_message(constraint: Option<&str>) -> String {
    match constraint {
        Some("post_offices_office_code_key") => {
            "รหัสที่ทำการไปรษณีย์นี้มีอยู่ในระบบแล้ว".to_string()
        }
        Some("routes_route_code_key") => "รหัสเส้นทางนี้มีอยู่ในระบบแล้ว".to_string(),
        Some("users_username_key") => "ชื่อผู้ใช้นี้มีอยู่ในระบบแล้ว".to_string(),
        Some("uq_contract_stop_order") | Some("uq_contract_schedule_stop_order") => {
            "ลำดับจุดจอดซ้ำกันในตารางและทิศทางเดียวกัน กรุณาตรวจสอบลำดับจุดจอด".to_string()
        }
        _ => "ข้อมูลซ้ำกับรายการที่มีอยู่ในระบบแล้ว".to_string(),
    }
}

fn map_check_constraint_message(constraint: Option<&str>) -> String {
    match constraint {
        Some("chk_contract_dates") => {
            "วันสิ้นสุดสัญญาต้องไม่น้อยกว่าวันเริ่มสัญญา".to_string()
        }
        _ => "ข้อมูลไม่ถูกต้องตามเงื่อนไขของระบบ".to_string(),
    }
}

impl AppError {
    pub fn from_sqlx(err: sqlx::Error, context: &str) -> Self {
        match &err {
            sqlx::Error::RowNotFound => AppError::NotFound("ไม่พบข้อมูลที่ต้องการ".to_string()),
            sqlx::Error::Database(db_err) => {
                let code = db_err.code().unwrap_or_default();
                match code.as_ref() {
                    "23505" => AppError::Conflict(map_unique_constraint_message(
                        db_err.constraint(),
                    )),
                    "23503" => AppError::Conflict(
                        "ไม่สามารถลบหรือแก้ไขข้อมูลนี้ได้ เนื่องจากถูกอ้างอิงในข้อมูลสัญญาหรือจุดจอด"
                            .to_string(),
                    ),
                    "23514" => AppError::BadRequest(map_check_constraint_message(
                        db_err.constraint(),
                    )),
                    "22001" => {
                        AppError::BadRequest("ข้อมูลบางช่องมีความยาวเกินกว่าที่ระบบกำหนด".to_string())
                    }
                    _ => {
                        tracing::error!(error = %err, "{context}");
                        AppError::Internal(format!("Database error in {context}"))
                    }
                }
            }
            _ => {
                tracing::error!(error = %err, "{context}");
                AppError::Internal(format!("Database error in {context}"))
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
            AppError::TooManyRequests(m) => (StatusCode::TOO_MANY_REQUESTS, m),
            AppError::Internal(detail) => {
                tracing::error!(detail = %detail, "Internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง".to_string(),
                )
            }
        };
        (status, Json(json!({ "error": message }))).into_response()
    }
}
