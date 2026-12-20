use std::path::PathBuf;

use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::{StatusCode, Uri},
    middleware,
    response::{Html, IntoResponse},
    routing::{get, post, put},
};
use serde_json::json;
use tower_http::{services::ServeDir, trace::TraceLayer};

use crate::{
    auth::{list_active_sessions, login, logout, me, require_auth, revoke_session},
    handlers::{analytics, audit, contracts, data_quality, map, post_offices, routes, users},
    security::{
        client_handshake, get_security_status, robots_txt, security_guard_middleware, unban_ip,
    },
    state::AppState,
};

pub fn build_router(state: AppState, frontend_dist: PathBuf) -> Router {
    let backoffice_api = Router::new()
        .route(
            "/post-offices",
            get(post_offices::list_post_offices).post(post_offices::create_post_office),
        )
        .route(
            "/post-offices/{id}",
            put(post_offices::update_post_office).delete(post_offices::delete_post_office),
        )
        .route("/routes", get(routes::list_routes).post(routes::create_route))
        .route(
            "/routes/{id}",
            put(routes::update_route).delete(routes::delete_route),
        )
        .route("/routes/{route_id}/history", get(routes::get_route_history))
        .route(
            "/routes/{route_id}/contracts/replace",
            post(contracts::replace_route_contract),
        )
        .route(
            "/contracts/{id}",
            put(contracts::update_contract).delete(contracts::delete_contract),
        )
        .route(
            "/contracts/{id}/pdf",
            post(contracts::upload_contract_pdf)
                .layer(DefaultBodyLimit::max(30 * 1024 * 1024)),
        )
        .route("/analytics", get(analytics::get_fleet_analytics))
        .route(
            "/analytics/fuel-price",
            get(analytics::get_diesel_b20_price),
        )
        .route("/data-quality", get(data_quality::get_data_quality_report))
        .route("/audit-logs", get(audit::list_audit_logs))
        .route("/security/status", get(get_security_status))
        .route("/security/unban", post(unban_ip))
        .route("/sessions", get(list_active_sessions))
        .route("/sessions/{session_key}", axum::routing::delete(revoke_session))
        .route("/users", get(users::list_users).post(users::create_user))
        .route(
            "/users/{id}",
            put(users::update_user).delete(users::delete_user),
        )
        .route("/change-password", post(users::change_own_password))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let api_router = Router::new()
        .route("/health", get(|| async { Json(json!({ "status": "ok" })) }))
        .route("/security/handshake", get(client_handshake))
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/auth/me", get(me))
        .route("/map/active-routes", get(map::get_active_routes))
        .route("/map/analytics", get(analytics::get_fleet_analytics))
        .route("/map/fuel-price", get(analytics::get_diesel_b20_price))
        .route(
            "/map/route-geometry",
            post(map::save_route_geometry).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route("/contracts/{id}", get(contracts::get_contract_detail))
        .route("/contracts/{id}/pdf", get(contracts::download_contract_pdf))
        .nest("/backoffice", backoffice_api)
        .layer(DefaultBodyLimit::max(512 * 1024));

    let assets_dir = frontend_dist.join("assets");
    let index_path = frontend_dist.join("index.html");

    let spa_fallback = move |uri: Uri| {
        let index_path = index_path.clone();
        async move {
            if uri.path().starts_with("/api/") {
                return (
                    StatusCode::NOT_FOUND,
                    Json(json!({ "error": "API endpoint not found" })),
                )
                    .into_response();
            }
            match tokio::fs::read_to_string(&index_path).await {
                Ok(html) => (StatusCode::OK, Html(html)).into_response(),
                Err(_) => (
                    StatusCode::NOT_FOUND,
                    "Frontend build not found. Run npm --prefix frontend run build.",
                )
                    .into_response(),
            }
        }
    };

    Router::new()
        .route("/robots.txt", get(robots_txt))
        .nest("/api", api_router)
        .nest_service("/assets", ServeDir::new(assets_dir))
        .fallback(spa_fallback)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security_guard_middleware,
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
