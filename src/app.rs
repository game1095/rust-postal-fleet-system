use std::path::PathBuf;

use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::{StatusCode, Uri},
    middleware,
    response::{Html, IntoResponse, Response},
    routing::{get, post, put},
};
use serde_json::json;
use tower_http::{services::ServeDir, trace::TraceLayer};

use crate::{
    auth::{login, logout, me, require_auth},
    handlers::{contracts, map, post_offices, routes},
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
        .route_layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let api_router = Router::new()
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/auth/me", get(me))
        .route("/map/active-routes", get(map::get_active_routes))
        .route("/map/route-geometry", post(map::save_route_geometry))
        .route("/contracts/{id}", get(contracts::get_contract_detail))
        .route("/contracts/{id}/pdf", get(contracts::download_contract_pdf))
        .nest("/backoffice", backoffice_api);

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

    let _unused: Option<Response> = None;

    Router::new()
        .nest("/api", api_router)
        .nest_service("/assets", ServeDir::new(assets_dir))
        .fallback(spa_fallback)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
