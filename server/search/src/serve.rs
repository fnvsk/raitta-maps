use crate::index::*;
use axum::body::Bytes;
use axum::extract::{RawQuery, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;

const FUEL_EVERY: Duration = Duration::from_secs(6 * 3600);
const FUEL_RETRY: Duration = Duration::from_secs(15 * 60);
const MAX_TRANSLATE_CHARS: usize = 3000;
const MYMEMORY_CHUNK: usize = 450;
const LANGUAGES: &[&str] = &["fi", "sv", "en", "ru", "et"];

struct App {
    index: Index,
    details: std::fs::File,
    fuel: RwLock<Option<Value>>,
    translations: RwLock<HashMap<String, String>>,
    state: PathBuf,
    outbound: String,
    deepl: bool,
    client: reqwest::Client,
}

type Shared = Arc<App>;

fn params(raw: Option<String>) -> Vec<(String, String)> {
    raw.map(|q| form_urlencoded::parse(q.as_bytes()).into_owned().collect()).unwrap_or_default()
}

fn param<'a>(list: &'a [(String, String)], key: &str) -> Option<&'a str> {
    list.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}

fn number(list: &[(String, String)], key: &str) -> Option<f64> {
    param(list, key).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite())
}

fn cached(body: Value, seconds: u32) -> Response {
    let mut response = Json(body).into_response();
    if let Ok(value) = HeaderValue::from_str(&format!("public, max-age={seconds}")) {
        response.headers_mut().insert(header::CACHE_CONTROL, value);
    }
    response
}

#[derive(Serialize)]
struct Found {
    id: String,
    name: String,
    detail: String,
    kind: &'static str,
    lat: f64,
    lon: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    cls: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    osm: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ovt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    m: Option<u32>,
    #[serde(rename = "cashIn", skip_serializing_if = "Option::is_none")]
    cash_in: Option<bool>,
}

fn join(parts: &[Option<&str>]) -> String {
    let mut out: Vec<&str> = Vec::new();
    for part in parts.iter().flatten() {
        if !part.is_empty() && !out.contains(part) {
            out.push(part);
        }
    }
    out.join(", ")
}

fn found(index: &Index, hit: &Hit) -> Found {
    let entry = &index.data.entries[hit.entry as usize];
    let (name, lat, lon) = index.label(hit);
    let city = index.name_of(entry.city);
    let district = index.name_of(entry.district).filter(|d| Some(*d) != city);
    let region = index.name_of(entry.region);
    let classes = index.classes(entry);
    let place_class = classes.first().map(|&c| index.class_name(c).starts_with("place:")).unwrap_or(false);
    let own = index.name(entry);
    let address = index.text(entry.address);
    let mut detail = if hit.house.is_some() || entry.kind == K_STREET {
        join(&[district, city])
    } else if entry.flags & SETTLEMENT != 0 {
        join(&[city.filter(|c| *c != own), region])
    } else if place_class {
        join(&[city.filter(|c| *c != own), if city.is_none() { region } else { None }])
    } else if !address.is_empty() {
        join(&[Some(address), city])
    } else {
        join(&[district, city])
    };
    if hit.alt.is_some() && hit.house.is_none() && fold_differs(&name, own) {
        detail = join(&[Some(own), Some(detail.as_str())]);
    }
    let ovt = (entry.osm == 0 && !entry.ovt.is_empty()).then(|| index.text(entry.ovt).to_string());
    let id = match (hit.house, osm_text(entry.osm)) {
        (Some(h), _) => format!("h{}", h),
        (None, Some(osm)) => osm,
        (None, None) => ovt.clone().map(|o| format!("ovt/{o}")).unwrap_or_else(|| format!("e{}", hit.entry)),
    };
    Found {
        id,
        name,
        detail,
        kind: KINDS[if hit.house.is_some() { K_ADDRESS } else { entry.kind } as usize],
        lat: (lat * 1e6).round() / 1e6,
        lon: (lon * 1e6).round() / 1e6,
        cls: classes.first().map(|&c| index.class_name(c).to_string()),
        osm: if hit.house.is_some() { None } else { osm_text(entry.osm) },
        ovt,
        m: hit.metres.map(|m| m.round() as u32),
        cash_in: if entry.flags & CASH_IN != 0 {
            Some(true)
        } else if entry.flags & NO_CASH_IN != 0 {
            Some(false)
        } else {
            None
        },
    }
}

fn fold_differs(a: &str, b: &str) -> bool {
    crate::text::fold(a) != crate::text::fold(b)
}

async fn search(State(app): State<Shared>, RawQuery(raw): RawQuery) -> Response {
    let list = params(raw);
    let q = param(&list, "q").unwrap_or("").trim().to_string();
    if q.is_empty() || q.chars().count() > 120 {
        return cached(json!([]), 60);
    }
    let near = number(&list, "lat").zip(number(&list, "lon"));
    let limit = number(&list, "limit").map(|l| l as usize).unwrap_or(10).clamp(1, 30);
    let index = &app.index;
    let hits = index.search(&q, near, limit);
    let out: Vec<Found> = hits.iter().map(|h| found(index, h)).collect();
    cached(serde_json::to_value(out).unwrap_or(json!([])), 300)
}

async fn nearby(State(app): State<Shared>, RawQuery(raw): RawQuery) -> Response {
    let list = params(raw);
    let (Some(lat), Some(lon)) = (number(&list, "lat"), number(&list, "lon")) else {
        return (StatusCode::BAD_REQUEST, "lat and lon").into_response();
    };
    let tags: Vec<String> = list.iter().filter(|(k, _)| k == "tag").map(|(_, v)| v.clone()).take(12).collect();
    let names: Vec<String> = list.iter().filter(|(k, _)| k == "name").map(|(_, v)| v.clone()).take(12).collect();
    if tags.is_empty() && names.is_empty() {
        return (StatusCode::BAD_REQUEST, "tag or name").into_response();
    }
    let limit = number(&list, "limit").map(|l| l as usize).unwrap_or(40).clamp(1, 100);
    let radius = number(&list, "radius").unwrap_or(if names.is_empty() { 25.0 } else { 400.0 }).clamp(0.1, 1200.0) * 1000.0;
    let index = &app.index;
    let out: Vec<Found> = index
        .nearby(&tags, &names, lat, lon, radius, limit)
        .into_iter()
        .map(|(entry, m)| found(index, &Hit { entry, house: None, alt: None, score: 0.0, metres: Some(m), complete: true }))
        .collect();
    cached(serde_json::to_value(out).unwrap_or(json!([])), 300)
}

fn read_detail(app: &App, id: u32) -> Option<Detail> {
    use std::os::unix::fs::FileExt;
    let from = *app.index.data.detail_at.get(id as usize)?;
    let to = *app.index.data.detail_at.get(id as usize + 1)?;
    let mut bytes = vec![0u8; (to - from) as usize];
    app.details.read_exact_at(&mut bytes, from).ok()?;
    bincode::deserialize(&bytes).ok()
}

async fn place(State(app): State<Shared>, RawQuery(raw): RawQuery) -> Response {
    let list = params(raw);
    let index = &app.index;
    let entry = if let Some(osm) = param(&list, "osm") {
        let mut parts = osm.splitn(2, '/');
        let kind = match parts.next() {
            Some("node") => 0,
            Some("way") => 1,
            Some("relation") => 2,
            _ => return (StatusCode::BAD_REQUEST, "osm").into_response(),
        };
        parts.next().and_then(|id| id.parse::<i64>().ok()).and_then(|id| index.by_osm(kind, id))
    } else if let Some(ovt) = param(&list, "ovt") {
        index.by_ovt(ovt)
    } else {
        return (StatusCode::BAD_REQUEST, "osm or ovt").into_response();
    };
    let Some(id) = entry else { return cached(json!({}), 3600) };
    let e = &index.data.entries[id as usize];
    let loaded = if e.detail == NO_DETAIL { None } else { read_detail(&app, e.detail) };
    let detail = loaded.as_ref();
    let tags: serde_json::Map<String, Value> = detail.map(|d| d.tags.iter().map(|(k, v)| (k.clone(), Value::String(v.clone()))).collect()).unwrap_or_default();
    let base = found(index, &Hit { entry: id, house: None, alt: None, score: 0.0, metres: None, complete: true });
    cached(
        json!({
            "name": base.name,
            "detail": base.detail,
            "kind": base.kind,
            "lat": base.lat,
            "lon": base.lon,
            "cls": base.cls,
            "osm": base.osm,
            "ovt": base.ovt,
            "tags": tags,
            "phones": detail.map(|d| d.phones.clone()).unwrap_or_default(),
            "websites": detail.map(|d| d.websites.clone()).unwrap_or_default(),
            "socials": detail.map(|d| d.socials.clone()).unwrap_or_default(),
            "emails": detail.map(|d| d.emails.clone()).unwrap_or_default(),
            "category": detail.map(|d| d.category.clone()).unwrap_or_default(),
        }),
        3600,
    )
}

fn price(text: &str, label: &str) -> Option<f64> {
    let at = text.find(label)? + label.len();
    let rest = text[at..].trim_start();
    let rest = rest.strip_prefix('€')?;
    rest.split_whitespace().next()?.parse().ok()
}

fn read_fuel(text: &str) -> Option<Value> {
    let petrol = price(text, "Euro 95")?;
    let diesel = price(text, "Diesel")?;
    let updated = text.split("Last updated:").nth(1)?.split_whitespace().next()?.to_string();
    Some(json!({ "petrol95": petrol, "diesel": diesel, "updated": updated }))
}

async fn refresh_fuel(app: Shared) {
    loop {
        let fetched = async {
            let res = app.client.get(format!("{}/fuel", app.outbound)).send().await.ok()?;
            if !res.status().is_success() {
                return None;
            }
            read_fuel(&res.text().await.ok()?)
        }
        .await;
        let wait = match fetched {
            Some(value) => {
                let _ = std::fs::write(app.state.join("fuel.json"), value.to_string());
                *app.fuel.write().await = Some(value);
                FUEL_EVERY
            }
            None => FUEL_RETRY,
        };
        tokio::time::sleep(wait).await;
    }
}

async fn fuel_prices(State(app): State<Shared>) -> Response {
    match app.fuel.read().await.clone() {
        Some(value) => cached(value, 600),
        None => (StatusCode::SERVICE_UNAVAILABLE, "no prices yet").into_response(),
    }
}

#[derive(Deserialize)]
struct TranslateRequest {
    text: String,
    from: Option<String>,
    to: String,
}

fn chunks(text: &str, size: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    for sentence in text.split_inclusive(|c| c == '.' || c == '!' || c == '?' || c == '\n') {
        if current.len() + sentence.len() > size && !current.is_empty() {
            out.push(std::mem::take(&mut current));
        }
        if sentence.len() > size {
            for word in sentence.split_inclusive(' ') {
                if current.len() + word.len() > size && !current.is_empty() {
                    out.push(std::mem::take(&mut current));
                }
                current.push_str(word);
            }
        } else {
            current.push_str(sentence);
        }
    }
    if !current.trim().is_empty() {
        out.push(current);
    }
    out
}

async fn translate_with(app: &App, text: &str, from: &str, to: &str) -> Option<String> {
    if app.deepl {
        let target = if to == "en" { "EN-GB".to_string() } else { to.to_uppercase() };
        let res = app
            .client
            .post(format!("{}/deepl", app.outbound))
            .form(&[("text", text), ("source_lang", &from.to_uppercase()), ("target_lang", &target)])
            .send()
            .await
            .ok()?;
        if res.status().is_success() {
            let value: Value = res.json().await.ok()?;
            if let Some(out) = value["translations"][0]["text"].as_str() {
                return Some(out.to_string());
            }
        }
    }
    let mut parts = Vec::new();
    for chunk in chunks(text, MYMEMORY_CHUNK) {
        let res = app
            .client
            .get(format!("{}/mymemory", app.outbound))
            .query(&[("q", chunk.trim()), ("langpair", &format!("{from}|{to}"))])
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        let value: Value = res.json().await.ok()?;
        if value["responseStatus"].as_i64().unwrap_or(200) != 200 {
            return None;
        }
        parts.push(value["responseData"]["translatedText"].as_str()?.to_string());
    }
    Some(parts.join(" "))
}

async fn translate(State(app): State<Shared>, body: Bytes) -> Response {
    let Ok(request) = serde_json::from_slice::<TranslateRequest>(&body) else {
        return (StatusCode::BAD_REQUEST, "json").into_response();
    };
    let from = request.from.unwrap_or_else(|| "fi".to_string());
    let text = request.text.trim().to_string();
    if !LANGUAGES.contains(&from.as_str()) || !LANGUAGES.contains(&request.to.as_str()) || text.is_empty() || text.chars().count() > MAX_TRANSLATE_CHARS {
        return (StatusCode::BAD_REQUEST, "text or language").into_response();
    }
    if from == request.to {
        return Json(json!({ "text": text })).into_response();
    }
    let key = format!("{from}|{}|{text}", request.to);
    if let Some(done) = app.translations.read().await.get(&key) {
        return cached(json!({ "text": done }), 86400);
    }
    match translate_with(&app, &text, &from, &request.to).await {
        Some(done) => {
            app.translations.write().await.insert(key.clone(), done.clone());
            if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(app.state.join("translations.jsonl")) {
                let _ = writeln!(file, "{}", json!({ "k": key, "v": done }));
            }
            cached(json!({ "text": done }), 86400)
        }
        None => (StatusCode::BAD_GATEWAY, "translation failed").into_response(),
    }
}

async fn health(State(app): State<Shared>) -> Response {
    Json(json!({ "entries": app.index.data.entries.len(), "built": app.index.data.built, "fuel": app.fuel.read().await.is_some() })).into_response()
}

pub async fn run(data: PathBuf, address: String, state: PathBuf) {
    let file = std::io::BufReader::new(std::fs::File::open(&data).expect("cannot open index"));
    let loaded: Data = bincode::deserialize_from(file).expect("cannot read index");
    let index = Index::new(loaded);
    let details = std::fs::File::open(data.with_extension("details")).expect("cannot open details");
    std::fs::create_dir_all(&state).ok();
    let fuel = std::fs::read_to_string(state.join("fuel.json")).ok().and_then(|t| serde_json::from_str(&t).ok());
    let mut translations = HashMap::new();
    if let Ok(text) = std::fs::read_to_string(state.join("translations.jsonl")) {
        for line in text.lines() {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                if let (Some(k), Some(v)) = (value["k"].as_str(), value["v"].as_str()) {
                    translations.insert(k.to_string(), v.to_string());
                }
            }
        }
    }
    let app = Arc::new(App {
        index,
        details,
        fuel: RwLock::new(fuel),
        translations: RwLock::new(translations),
        state,
        outbound: std::env::var("RAITTA_OUTBOUND").unwrap_or_else(|_| "http://127.0.0.1:8091".to_string()),
        deepl: std::env::var("RAITTA_DEEPL").map(|v| v == "1").unwrap_or(false),
        client: reqwest::Client::builder().timeout(Duration::from_secs(20)).user_agent("RAITTA/1.0 (https://raitta.fi)").build().expect("http client"),
    });
    tokio::spawn(refresh_fuel(app.clone()));
    let router = Router::new()
        .route("/search", get(search))
        .route("/nearby", get(nearby))
        .route("/place", get(place))
        .route("/fuel.json", get(fuel_prices))
        .route("/translate", post(translate))
        .route("/search-health", get(health))
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(&address).await.expect("cannot listen");
    eprintln!("listening on {address}");
    axum::serve(listener, router).await.expect("server stopped");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_fuel_prices() {
        let text = "Last updated: 2026-11-23\nEuro 95     €2.006      €7.59\nDiesel      €2.393      €9.06";
        let value = read_fuel(text).unwrap();
        assert_eq!(value["petrol95"], 2.006);
        assert_eq!(value["diesel"], 2.393);
        assert_eq!(value["updated"], "2026-11-23");
    }

    #[test]
    fn splits_long_text_by_sentences() {
        let text = "Yksi lause. ".repeat(80);
        let parts = chunks(&text, 450);
        assert!(parts.len() > 1);
        assert!(parts.iter().all(|p| p.len() <= 450));
    }
}
