use crate::index::*;
use crate::pbf::scan;
use crate::text::{fold, tokens};
use osmpbf::RelMemberType;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::Path;

const POI_KEYS: &[&str] = &[
    "amenity", "shop", "tourism", "leisure", "office", "craft", "healthcare", "historic", "aeroway", "railway", "public_transport", "man_made", "natural", "boundary", "station",
    "club", "emergency",
];
const SKIPPED_AMENITY: &[&str] = &[
    "bench", "waste_basket", "parking_space", "parking_entrance", "grit_bin", "hunting_stand", "waste_disposal", "loading_dock", "clock", "letter_box", "post_box", "feeding_place",
    "watering_place", "bbq", "vending_machine", "bicycle_parking", "motorcycle_parking", "give_box", "telephone", "smoking_area", "lounger", "table", "compressed_air",
    "vacuum_cleaner", "water_point", "sanitary_dump_station", "trolley_bay", "kick-scooter_parking", "bicycle_repair_station", "device_charging_station", "ticket_validator",
];
const SKIPPED_LEISURE: &[&str] = &["picnic_table", "firepit", "outdoor_seating", "bleachers", "slipway", "track", "pitch", "common"];
const MAN_MADE: &[&str] = &["lighthouse", "tower", "observatory", "windmill", "watermill", "water_tower", "pier", "bridge", "works", "telescope", "obelisk"];
const NATURAL: &[&str] = &["water", "peak", "hill", "beach", "bay", "cape", "strait", "cave_entrance", "rock", "stone", "spring", "wetland", "glacier"];
const RAILWAY: &[&str] = &["station", "halt", "subway_entrance"];
const AEROWAY: &[&str] = &["aerodrome", "terminal", "heliport"];
const BOUNDARY: &[&str] = &["national_park", "protected_area"];
const EMERGENCY: &[&str] = &["ambulance_station", "lifeguard_base", "water_rescue"];
const NEARBY_ONLY: &[&str] = &[
    "amenity:parking", "amenity:toilets", "amenity:atm", "amenity:charging_station", "amenity:bicycle_rental", "amenity:parcel_locker", "amenity:fuel", "amenity:car_sharing",
    "amenity:taxi", "amenity:drinking_water", "amenity:recycling", "leisure:playground", "leisure:fitness_station", "tourism:viewpoint", "tourism:camp_site", "tourism:picnic_site",
    "natural:beach", "railway:subway_entrance", "amenity:shelter", "leisure:sauna", "amenity:bank",
];
const SETTLEMENTS: &[(&str, u16)] = &[
    ("city", 900),
    ("town", 800),
    ("municipality", 760),
    ("suburb", 600),
    ("borough", 600),
    ("quarter", 560),
    ("village", 560),
    ("neighbourhood", 470),
    ("island", 430),
    ("square", 420),
    ("hamlet", 360),
    ("islet", 300),
    ("locality", 300),
    ("isolated_dwelling", 160),
    ("farm", 120),
];
const STREETS: &[(&str, u16)] = &[
    ("motorway", 460),
    ("trunk", 460),
    ("primary", 460),
    ("secondary", 450),
    ("tertiary", 420),
    ("unclassified", 380),
    ("residential", 380),
    ("living_street", 380),
    ("pedestrian", 400),
    ("road", 340),
    ("busway", 300),
    ("service", 280),
    ("track", 260),
    ("footway", 260),
    ("path", 260),
    ("cycleway", 260),
];
const DETAIL_TAGS: &[&str] = &[
    "opening_hours", "phone", "contact:phone", "contact:mobile", "mobile", "website", "contact:website", "url", "email", "contact:email", "contact:facebook", "contact:instagram",
    "facebook", "instagram", "cuisine", "description", "wheelchair", "internet_access", "outdoor_seating", "takeaway", "delivery", "diet:vegan", "diet:vegetarian", "brand",
    "operator", "level", "fee", "image", "wikimedia_commons", "wikidata", "wikipedia", "addr:street", "addr:housenumber", "addr:postcode", "addr:city", "name:fi", "name:sv",
    "name:en", "name:ru", "opening_hours:kitchen", "sport", "beds", "stars", "payment:cash", "payment:cards",
];
const ALT_NAMES: &[&str] = &["name:sv", "name:fi", "name:en", "name:ru", "alt_name", "official_name", "short_name", "old_name", "brand"];

const LAT0: f64 = 59.3;
const LON0: f64 = 19.0;
const DLAT: f64 = 0.004;
const DLON: f64 = 0.008;
const ROWS: usize = 2750;
const COLS: usize = 1600;
const STREET_GAP_M: f64 = 1500.0;
const HOUSE_REACH_M: f64 = 2000.0;
const DISTRICT_REACH_M: f64 = 2500.0;
const OVERTURE_REACH_M: f64 = 160.0;
const OVERTURE_MIN_CONFIDENCE: f64 = 0.55;
const OVERTURE_GENERIC_CONFIDENCE: f64 = 0.8;
const WAY_SAMPLE: usize = 12;
const RELATION_WAYS: usize = 30;

#[derive(Clone, Default)]
struct Item {
    name: String,
    alts: Vec<String>,
    classes: Vec<String>,
    kind: u8,
    rank: u16,
    flags: u8,
    street: String,
    number: String,
    tags: Vec<(String, String)>,
    district_weight: f64,
    searchable: bool,
}

#[derive(Default)]
struct Read {
    item: Option<Item>,
    street: Option<(String, Vec<String>, u16)>,
}

fn first_name(value: &str) -> String {
    value.split(';').next().unwrap_or("").trim().to_string()
}

fn kind_of(classes: &[String], has_number: bool, named: bool) -> u8 {
    let has = |c: &str| classes.iter().any(|x| x == c);
    let key = |k: &str| classes.iter().any(|x| x.split(':').next() == Some(k));
    if key("aeroway") {
        return K_AIRPORT;
    }
    if has("railway:station") || has("railway:halt") || has("amenity:bus_station") || has("amenity:ferry_terminal") || has("public_transport:station") {
        return K_STATION;
    }
    if has("amenity:university") || has("amenity:college") {
        return K_UNIVERSITY;
    }
    if has("amenity:school") || has("amenity:kindergarten") {
        return K_SCHOOL;
    }
    if key("shop") {
        return K_SHOP;
    }
    if ["amenity:restaurant", "amenity:cafe", "amenity:fast_food", "amenity:bar", "amenity:pub", "amenity:ice_cream", "amenity:biergarten"].iter().any(|c| has(c)) {
        return K_FOOD;
    }
    if key("tourism") || key("historic") || key("man_made") || key("leisure") {
        return K_LANDMARK;
    }
    if has_number && !named {
        return K_ADDRESS;
    }
    K_PLACE
}

fn rank_of(classes: &[String], tags: &[(&str, &str)]) -> u16 {
    let has = |c: &str| classes.iter().any(|x| x == c);
    let get = |k: &str| tags.iter().find(|(key, _)| *key == k).map(|(_, v)| *v);
    let mut rank: u16 = if has("aeroway:aerodrome") {
        if get("iata").is_some() { 880 } else { 330 }
    } else if has("railway:station") {
        700
    } else if has("amenity:bus_station") {
        620
    } else if has("amenity:university") || has("tourism:zoo") || has("tourism:theme_park") || has("boundary:national_park") {
        660
    } else if has("amenity:hospital") || has("shop:mall") || has("amenity:college") {
        620
    } else if has("amenity:ferry_terminal") || has("tourism:museum") || has("leisure:stadium") || has("public_transport:station") {
        560
    } else if has("railway:halt") || has("tourism:attraction") || has("amenity:theatre") || has("amenity:concert_hall") {
        520
    } else if has("amenity:cinema") || has("amenity:library") || has("leisure:sports_centre") || has("natural:water") {
        480
    } else if has("shop:supermarket") || has("leisure:park") || has("amenity:townhall") {
        450
    } else if has("amenity:school") || has("tourism:hotel") || has("natural:peak") {
        420
    } else if classes.iter().all(|c| c.starts_with("building:")) {
        260
    } else if classes.iter().any(|c| c.starts_with("office:") || c.starts_with("craft:")) {
        300
    } else {
        360
    };
    if get("wikidata").is_some() {
        rank += 60;
    }
    if get("wikipedia").is_some() {
        rank += 30;
    }
    rank
}

fn allowed(key: &str, value: &str) -> bool {
    match key {
        "amenity" => !SKIPPED_AMENITY.contains(&value),
        "leisure" => !SKIPPED_LEISURE.contains(&value),
        "man_made" => MAN_MADE.contains(&value),
        "natural" => NATURAL.contains(&value),
        "railway" => RAILWAY.contains(&value),
        "aeroway" => AEROWAY.contains(&value),
        "boundary" => BOUNDARY.contains(&value),
        "public_transport" => value == "station",
        "station" => value == "subway",
        "emergency" => EMERGENCY.contains(&value),
        "tourism" => value != "information",
        "shop" => value != "vacant" && value != "no",
        _ => value != "no",
    }
}

fn read(tags: &[(&str, &str)]) -> Read {
    let mut out = Read::default();
    let get = |k: &str| tags.iter().find(|(key, _)| *key == k).map(|(_, v)| *v);
    let name = get("name").map(first_name).unwrap_or_default();
    let alts: Vec<String> = ALT_NAMES
        .iter()
        .filter_map(|k| get(k).map(first_name))
        .filter(|a| !a.is_empty() && fold(a) != fold(&name))
        .fold(Vec::new(), |mut acc, a| {
            if !acc.iter().any(|x: &String| fold(x) == fold(&a)) {
                acc.push(a);
            }
            acc
        });
    let number = get("addr:housenumber").map(first_name).unwrap_or_default();
    let street = get("addr:street").or_else(|| get("addr:place")).map(first_name).unwrap_or_default();

    if let Some(highway) = get("highway") {
        if !name.is_empty() {
            if let Some(&(_, rank)) = STREETS.iter().find(|(h, _)| *h == highway) {
                out.street = Some((name.clone(), alts.clone(), rank));
            }
        }
    }

    let detail: Vec<(String, String)> = tags
        .iter()
        .filter(|(k, _)| DETAIL_TAGS.contains(k))
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();

    if let Some(place) = get("place") {
        if let Some(&(_, base)) = SETTLEMENTS.iter().find(|(p, _)| *p == place) {
            if !name.is_empty() {
                let population: f64 = get("population").and_then(|p| p.replace(' ', "").parse().ok()).unwrap_or(0.0);
                let bonus = if population > 0.0 { (population.log10() * 30.0).min(180.0) as u16 } else { 0 };
                let weight = match place {
                    "suburb" | "quarter" | "borough" | "village" => 1.0,
                    "neighbourhood" | "hamlet" => 1.3,
                    _ => 0.0,
                };
                out.item = Some(Item {
                    name,
                    alts,
                    classes: vec![format!("place:{place}")],
                    kind: K_PLACE,
                    rank: base + bonus + if get("wikidata").is_some() { 40 } else { 0 },
                    flags: if ["city", "town", "municipality"].contains(&place) { SETTLEMENT } else { 0 },
                    street,
                    number,
                    tags: detail,
                    district_weight: weight,
                    searchable: true,
                });
                return out;
            }
        }
    }

    let mut classes: Vec<String> = tags.iter().filter(|(k, v)| POI_KEYS.contains(k) && allowed(k, v)).map(|(k, v)| format!("{k}:{v}")).collect();
    if classes.is_empty() && !name.is_empty() {
        if let Some(building) = get("building") {
            if !["house", "detached", "garage", "garages", "shed", "roof", "hut", "cabin"].contains(&building) {
                classes.push(format!("building:{building}"));
            }
        }
    }
    let nearby_only = classes.iter().any(|c| NEARBY_ONLY.contains(&c.as_str()));
    if classes.is_empty() || (name.is_empty() && !nearby_only) {
        if !number.is_empty() && !street.is_empty() {
            out.item = Some(Item { street, number, kind: K_ADDRESS, ..Default::default() });
        }
        return out;
    }
    let shown = if name.is_empty() { get("brand").or_else(|| get("operator")).map(first_name).unwrap_or_default() } else { name.clone() };
    let mut flags = 0;
    if get("cash_in") == Some("yes") {
        flags |= CASH_IN;
    } else if get("cash_in") == Some("no") {
        flags |= NO_CASH_IN;
    }
    let searchable = !name.is_empty() && !classes.iter().any(|c| c == "railway:subway_entrance");
    out.item = Some(Item {
        kind: kind_of(&classes, !number.is_empty(), !name.is_empty()),
        rank: rank_of(&classes, tags),
        name: shown,
        alts,
        classes,
        flags,
        street,
        number,
        tags: detail,
        district_weight: 0.0,
        searchable,
    });
    out
}

fn sample(refs: &[i64], count: usize) -> Vec<i64> {
    if refs.len() <= count {
        return refs.to_vec();
    }
    (0..count).map(|i| refs[i * (refs.len() - 1) / (count - 1)]).collect()
}

enum WayOut {
    Boundary(i64, Vec<i64>),
    Member(i64, Vec<i64>),
    Item(Item, Vec<i64>, u64),
    Street(String, Vec<String>, u16, i64),
}

struct Boundary {
    level: u8,
    name: String,
    ways: Vec<i64>,
}

struct Raster {
    cells: Vec<u16>,
}

impl Raster {
    fn new() -> Raster {
        Raster { cells: vec![NONE; ROWS * COLS] }
    }

    fn fill(&mut self, value: u16, segments: &[((f64, f64), (f64, f64))]) {
        let mut crossings: Vec<(usize, f64)> = Vec::new();
        for &((lat1, lon1), (lat2, lon2)) in segments {
            if lat1 == lat2 {
                continue;
            }
            let (low, high) = if lat1 < lat2 { (lat1, lat2) } else { (lat2, lat1) };
            let first = (((low - LAT0) / DLAT) - 0.5).ceil().max(0.0) as usize;
            let last = ((((high - LAT0) / DLAT) - 0.5).floor().min(ROWS as f64 - 1.0)) as isize;
            if last < first as isize {
                continue;
            }
            for row in first..=last as usize {
                let lat = LAT0 + (row as f64 + 0.5) * DLAT;
                if lat < low || lat >= high {
                    continue;
                }
                let t = (lat - lat1) / (lat2 - lat1);
                crossings.push((row, lon1 + (lon2 - lon1) * t));
            }
        }
        crossings.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.partial_cmp(&b.1).unwrap()));
        let mut i = 0;
        while i < crossings.len() {
            let row = crossings[i].0;
            let mut j = i;
            while j < crossings.len() && crossings[j].0 == row {
                j += 1;
            }
            if (j - i) % 2 == 0 {
                for pair in crossings[i..j].chunks(2) {
                    let from = (((pair[0].1 - LON0) / DLON) - 0.5).ceil().max(0.0) as usize;
                    let to = ((((pair[1].1 - LON0) / DLON) - 0.5).floor().min(COLS as f64 - 1.0)) as isize;
                    for col in from as isize..=to {
                        self.cells[row * COLS + col as usize] = value;
                    }
                }
            }
            i = j;
        }
    }

    fn at(&self, lat: f64, lon: f64) -> u16 {
        let row = ((lat - LAT0) / DLAT).floor();
        let col = ((lon - LON0) / DLON).floor();
        if row < 0.0 || col < 0.0 || row >= ROWS as f64 || col >= COLS as f64 {
            return NONE;
        }
        let (row, col) = (row as isize, col as isize);
        for reach in 0..=4isize {
            for dr in -reach..=reach {
                for dc in -reach..=reach {
                    if dr.abs() != reach && dc.abs() != reach {
                        continue;
                    }
                    let (r, c) = (row + dr, col + dc);
                    if r >= 0 && c >= 0 && (r as usize) < ROWS && (c as usize) < COLS {
                        let v = self.cells[r as usize * COLS + c as usize];
                        if v != NONE {
                            return v;
                        }
                    }
                }
            }
        }
        NONE
    }
}

struct Names {
    list: Vec<String>,
    index: HashMap<String, u16>,
}

impl Names {
    fn id(&mut self, name: &str) -> u16 {
        if let Some(&id) = self.index.get(name) {
            return id;
        }
        let id = self.list.len() as u16;
        self.list.push(name.to_string());
        self.index.insert(name.to_string(), id);
        id
    }
}

struct Built {
    item: Item,
    lat: i32,
    lon: i32,
    osm: u64,
}

struct Draft {
    name: String,
    alts: Vec<String>,
    searchable: bool,
    lat: i32,
    lon: i32,
    kind: u8,
    rank: u16,
    flags: u8,
    classes: Vec<u16>,
    city: u16,
    region: u16,
    district: u16,
    address: String,
    osm: u64,
    houses: [u32; 2],
    detail: u32,
    ovt: String,
}

fn span(text: &mut String, value: &str) -> Span {
    let at = text.len() as u32;
    text.push_str(value);
    Span { at, len: value.len() as u32 }
}

#[derive(Deserialize)]
struct Overture {
    id: String,
    name: Option<String>,
    category: Option<String>,
    basic: Option<String>,
    status: Option<String>,
    confidence: Option<f64>,
    websites: Option<Vec<String>>,
    socials: Option<Vec<String>>,
    emails: Option<Vec<String>>,
    phones: Option<Vec<String>>,
    brand: Option<String>,
    street: Option<String>,
    lon: f64,
    lat: f64,
}

fn overture_class(basic: &str, category: &str) -> (&'static str, u8, u16) {
    let text = format!("{basic} {category}");
    let has = |w: &str| text.contains(w);
    if has("university") || has("college") {
        ("amenity:university", K_UNIVERSITY, 560)
    } else if has("kindergarten") || has("day_care") || has("preschool") {
        ("amenity:kindergarten", K_SCHOOL, 340)
    } else if has("school") {
        ("amenity:school", K_SCHOOL, 380)
    } else if has("supermarket") || has("grocery") {
        ("shop:supermarket", K_SHOP, 420)
    } else if has("convenience") {
        ("shop:convenience", K_SHOP, 360)
    } else if has("pharmacy") || has("drugstore") {
        ("amenity:pharmacy", K_PLACE, 400)
    } else if has("cafe") || has("coffee") {
        ("amenity:cafe", K_FOOD, 360)
    } else if has("bakery") {
        ("shop:bakery", K_SHOP, 340)
    } else if has("bar") || has("pub") || has("brewery") || has("night_club") || has("nightclub") {
        ("amenity:bar", K_FOOD, 350)
    } else if has("restaurant") || has("pizza") || has("burger") || has("sushi") || has("kebab") || has("food") {
        ("amenity:restaurant", K_FOOD, 360)
    } else if has("hotel") || has("hostel") || has("motel") || has("accommodation") || has("bed_and_breakfast") {
        ("tourism:hotel", K_LANDMARK, 380)
    } else if has("museum") || has("gallery") {
        ("tourism:museum", K_LANDMARK, 420)
    } else if has("cinema") || has("movie") {
        ("amenity:cinema", K_LANDMARK, 420)
    } else if has("theat") {
        ("amenity:theatre", K_LANDMARK, 420)
    } else if has("park") && !has("parking") {
        ("leisure:park", K_LANDMARK, 360)
    } else if has("gym") || has("fitness") {
        ("leisure:fitness_centre", K_LANDMARK, 330)
    } else if has("hospital") {
        ("amenity:hospital", K_PLACE, 500)
    } else if has("dentist") || has("dental") {
        ("amenity:dentist", K_PLACE, 320)
    } else if has("clinic") || has("doctor") || has("medical") || has("health") {
        ("amenity:clinic", K_PLACE, 330)
    } else if has("hair") || has("barber") || has("beauty") || has("nail") || has("spa") {
        ("shop:hairdresser", K_SHOP, 300)
    } else if has("gas_station") || has("fuel") {
        ("amenity:fuel", K_PLACE, 360)
    } else if has("parking") {
        ("amenity:parking", K_PLACE, 220)
    } else if has("atm") {
        ("amenity:atm", K_PLACE, 260)
    } else if has("bank") {
        ("amenity:bank", K_PLACE, 320)
    } else if has("church") || has("religio") || has("mosque") || has("temple") {
        ("amenity:place_of_worship", K_LANDMARK, 380)
    } else if has("library") {
        ("amenity:library", K_PLACE, 420)
    } else if has("store") || has("shop") || has("retail") || has("market") {
        ("shop:yes", K_SHOP, 330)
    } else if has("office") || has("company") || has("business") || has("service") || has("agency") || has("consult") || has("contractor") {
        ("office:company", K_PLACE, 220)
    } else {
        ("place:business", K_PLACE, 250)
    }
}

fn similar(a: &str, b: &str) -> bool {
    let a = fold(a);
    let b = fold(b);
    if a.is_empty() || b.is_empty() {
        return false;
    }
    let ja: String = a.split_whitespace().collect();
    let jb: String = b.split_whitespace().collect();
    if ja == jb || (ja.len() >= 4 && jb.contains(&ja)) || (jb.len() >= 4 && ja.contains(&jb)) {
        return true;
    }
    let ta: HashSet<&str> = a.split_whitespace().filter(|t| t.len() >= 3).collect();
    let tb: HashSet<&str> = b.split_whitespace().filter(|t| t.len() >= 3).collect();
    let common = ta.intersection(&tb).count();
    let fewer = ta.len().min(tb.len());
    fewer > 0 && common * 2 >= fewer + 1
}

pub fn run(pbf: &Path, overture: Option<&Path>, out: &Path) {
    let started = std::time::Instant::now();
    let relations: Vec<(Option<Boundary>, Option<(Item, Vec<i64>, u64)>)> = scan(pbf, |block, out| {
        for group in block.groups() {
            for relation in group.relations() {
                let tags: Vec<(&str, &str)> = relation.tags().collect();
                let get = |k: &str| tags.iter().find(|(key, _)| *key == k).map(|(_, v)| *v);
                let kind = get("type").unwrap_or("");
                let ways = |outer_only: bool| -> Vec<i64> {
                    relation
                        .members()
                        .filter(|m| m.member_type == RelMemberType::Way)
                        .filter(|m| !outer_only || matches!(m.role(), Ok("outer") | Ok("")))
                        .map(|m| m.member_id)
                        .collect()
                };
                if get("boundary") == Some("administrative") && (kind == "boundary" || kind == "multipolygon") {
                    let level = match get("admin_level") {
                        Some("8") => 8,
                        Some("6") => 6,
                        _ => 0,
                    };
                    if level > 0 {
                        if let Some(name) = get("name") {
                            out.push((Some(Boundary { level, name: first_name(name), ways: ways(false) }), None));
                        }
                        continue;
                    }
                }
                if kind == "multipolygon" || kind == "boundary" {
                    let read = read(&tags);
                    if let Some(item) = read.item {
                        if !item.name.is_empty() {
                            let mut members = ways(true);
                            members.truncate(RELATION_WAYS);
                            out.push((None, Some((item, members, osm_key(2, relation.id())))));
                        }
                    }
                }
            }
        }
    });
    let mut boundaries = Vec::new();
    let mut relation_items = Vec::new();
    for (b, r) in relations {
        if let Some(b) = b {
            boundaries.push(b);
        }
        if let Some(r) = r {
            relation_items.push(r);
        }
    }
    let boundary_ways: HashSet<i64> = boundaries.iter().flat_map(|b| b.ways.iter().copied()).collect();
    let member_ways: HashSet<i64> = relation_items.iter().flat_map(|(_, w, _)| w.iter().copied()).collect();
    eprintln!("relations: {} boundaries, {} areas ({:?})", boundaries.len(), relation_items.len(), started.elapsed());

    let ways: Vec<WayOut> = scan(pbf, |block, out| {
        for group in block.groups() {
            for way in group.ways() {
                let id = way.id();
                let refs: Vec<i64> = way.refs().collect();
                if boundary_ways.contains(&id) {
                    out.push(WayOut::Boundary(id, refs.clone()));
                }
                if member_ways.contains(&id) {
                    out.push(WayOut::Member(id, sample(&refs, WAY_SAMPLE)));
                }
                let tags: Vec<(&str, &str)> = way.tags().collect();
                if tags.is_empty() {
                    continue;
                }
                let read = read(&tags);
                if let Some((name, alts, rank)) = read.street {
                    out.push(WayOut::Street(name, alts, rank, refs[refs.len() / 2]));
                }
                if let Some(item) = read.item {
                    out.push(WayOut::Item(item, sample(&refs, WAY_SAMPLE), osm_key(1, id)));
                }
            }
        }
    });
    let mut needed: Vec<i64> = Vec::new();
    for w in &ways {
        match w {
            WayOut::Boundary(_, refs) | WayOut::Member(_, refs) | WayOut::Item(_, refs, _) => needed.extend_from_slice(refs),
            WayOut::Street(_, _, _, node) => needed.push(*node),
        }
    }
    needed.sort_unstable();
    needed.dedup();
    eprintln!("ways: {} kept, {} nodes needed ({:?})", ways.len(), needed.len(), started.elapsed());

    enum NodeOut {
        Coord(u32, i32, i32),
        Item(Item, i32, i32, u64),
    }
    let nodes: Vec<NodeOut> = scan(pbf, |block, out| {
        for group in block.groups() {
            for node in group.dense_nodes() {
                if let Ok(i) = needed.binary_search(&node.id()) {
                    out.push(NodeOut::Coord(i as u32, node.decimicro_lat(), node.decimicro_lon()));
                }
                let mut tags = node.tags().peekable();
                if tags.peek().is_none() {
                    continue;
                }
                let tags: Vec<(&str, &str)> = tags.collect();
                if let Some(item) = read(&tags).item {
                    out.push(NodeOut::Item(item, node.decimicro_lat(), node.decimicro_lon(), osm_key(0, node.id())));
                }
            }
            for node in group.nodes() {
                if let Ok(i) = needed.binary_search(&node.id()) {
                    out.push(NodeOut::Coord(i as u32, node.decimicro_lat(), node.decimicro_lon()));
                }
                let tags: Vec<(&str, &str)> = node.tags().collect();
                if tags.is_empty() {
                    continue;
                }
                if let Some(item) = read(&tags).item {
                    out.push(NodeOut::Item(item, node.decimicro_lat(), node.decimicro_lon(), osm_key(0, node.id())));
                }
            }
        }
    });
    let mut lat = vec![i32::MIN; needed.len()];
    let mut lon = vec![i32::MIN; needed.len()];
    let mut built: Vec<Built> = Vec::new();
    for n in nodes {
        match n {
            NodeOut::Coord(i, a, o) => {
                lat[i as usize] = a;
                lon[i as usize] = o;
            }
            NodeOut::Item(item, a, o, osm) => built.push(Built { item, lat: a, lon: o, osm }),
        }
    }
    let coord = |id: i64| -> Option<(i32, i32)> {
        let i = needed.binary_search(&id).ok()?;
        (lat[i] != i32::MIN).then(|| (lat[i], lon[i]))
    };
    let mean = |refs: &[i64]| -> Option<(i32, i32)> {
        let points: Vec<(i32, i32)> = refs.iter().filter_map(|&r| coord(r)).collect();
        if points.is_empty() {
            return None;
        }
        let n = points.len() as i64;
        Some(((points.iter().map(|p| p.0 as i64).sum::<i64>() / n) as i32, (points.iter().map(|p| p.1 as i64).sum::<i64>() / n) as i32))
    };
    eprintln!("nodes: {} node items ({:?})", built.len(), started.elapsed());

    let mut full_ways: HashMap<i64, Vec<i64>> = HashMap::new();
    let mut sampled_ways: HashMap<i64, Vec<i64>> = HashMap::new();
    let mut segments: Vec<(String, Vec<String>, u16, (i32, i32))> = Vec::new();
    for w in ways {
        match w {
            WayOut::Boundary(id, refs) => {
                full_ways.insert(id, refs);
            }
            WayOut::Member(id, refs) => {
                sampled_ways.insert(id, refs);
            }
            WayOut::Item(item, refs, osm) => {
                if let Some((a, o)) = mean(&refs) {
                    built.push(Built { item, lat: a, lon: o, osm });
                }
            }
            WayOut::Street(name, alts, rank, node) => {
                if let Some(p) = coord(node) {
                    segments.push((name, alts, rank, p));
                }
            }
        }
    }
    for (item, members, osm) in relation_items {
        let refs: Vec<i64> = members.iter().filter_map(|w| sampled_ways.get(w)).flatten().copied().collect();
        if let Some((a, o)) = mean(&refs) {
            built.push(Built { item, lat: a, lon: o, osm });
        }
    }

    let mut names = Names { list: Vec::new(), index: HashMap::new() };
    let mut cities = Raster::new();
    let mut regions = Raster::new();
    boundaries.sort_by_key(|b| b.level);
    for boundary in &boundaries {
        let mut segs = Vec::new();
        for way in &boundary.ways {
            if let Some(refs) = full_ways.get(way) {
                let points: Vec<(f64, f64)> = refs.iter().filter_map(|&r| coord(r)).map(|(a, o)| (degrees(a), degrees(o))).collect();
                for pair in points.windows(2) {
                    segs.push((pair[0], pair[1]));
                }
            }
        }
        let id = names.id(&boundary.name);
        if boundary.level == 8 {
            cities.fill(id, &segs);
        } else {
            regions.fill(id, &segs);
        }
    }
    drop(full_ways);
    eprintln!("borders drawn ({:?})", started.elapsed());

    let mut district_grid: HashMap<(i32, i32), Vec<(f64, f64, f64, u16)>> = HashMap::new();
    for b in &built {
        if b.item.district_weight > 0.0 {
            let id = names.id(&b.item.name);
            let (la, lo) = (degrees(b.lat), degrees(b.lon));
            district_grid.entry(((la / 0.02).floor() as i32, (lo / 0.04).floor() as i32)).or_default().push((la, lo, b.item.district_weight, id));
        }
    }
    let district_at = |la: f64, lo: f64| -> u16 {
        let (cy, cx) = ((la / 0.02).floor() as i32, (lo / 0.04).floor() as i32);
        let mut best = (f64::MAX, NONE);
        for dy in -1..=1 {
            for dx in -1..=1 {
                for &(pa, po, w, id) in district_grid.get(&(cy + dy, cx + dx)).map(Vec::as_slice).unwrap_or(&[]) {
                    let m = metres(la, lo, pa, po);
                    if m <= DISTRICT_REACH_M && m * w < best.0 {
                        best = (m * w, id);
                    }
                }
            }
        }
        best.1
    };

    let mut entries: Vec<Draft> = Vec::new();
    let mut details: Vec<Detail> = Vec::new();
    let mut class_ids: HashMap<String, u16> = HashMap::new();
    let mut class_list: Vec<String> = Vec::new();
    let mut class_id = |name: &str| -> u16 {
        if let Some(&id) = class_ids.get(name) {
            return id;
        }
        let id = class_list.len() as u16;
        class_list.push(name.to_string());
        class_ids.insert(name.to_string(), id);
        id
    };
    let mut raw_houses: Vec<(String, u16, String, i32, i32)> = Vec::new();

    for b in built {
        let (la, lo) = (degrees(b.lat), degrees(b.lon));
        let city = cities.at(la, lo);
        if !b.item.number.is_empty() && !b.item.street.is_empty() {
            raw_houses.push((b.item.street.clone(), city, b.item.number.clone(), b.lat, b.lon));
        }
        if b.item.kind == K_ADDRESS && b.item.name.is_empty() {
            continue;
        }
        let region = regions.at(la, lo);
        let mut district = if b.item.flags & SETTLEMENT == 0 { district_at(la, lo) } else { NONE };
        if district != NONE && (Some(district) == (city != NONE).then_some(city) || names.list[district as usize] == b.item.name) {
            district = NONE;
        }
        let address = if b.item.street.is_empty() { String::new() } else { format!("{} {}", b.item.street, b.item.number).trim().to_string() };
        let detail = if b.item.tags.is_empty() {
            NO_DETAIL
        } else {
            details.push(Detail { tags: b.item.tags.clone(), ..Default::default() });
            (details.len() - 1) as u32
        };
        entries.push(Draft {
            name: b.item.name.clone(),
            alts: b.item.alts.clone(),
            searchable: b.item.searchable,
            lat: b.lat,
            lon: b.lon,
            kind: b.item.kind,
            rank: b.item.rank,
            flags: b.item.flags,
            classes: b.item.classes.iter().map(|c| class_id(c)).collect(),
            city,
            region,
            district,
            address,
            osm: b.osm,
            houses: [0, 0],
            detail,
            ovt: String::new(),
        });
    }
    eprintln!("places: {} entries ({:?})", entries.len(), started.elapsed());

    let mut groups: HashMap<(String, u16), Vec<usize>> = HashMap::new();
    let segment_city: Vec<u16> = segments.iter().map(|s| cities.at(degrees(s.3 .0), degrees(s.3 .1))).collect();
    for (i, s) in segments.iter().enumerate() {
        groups.entry((fold(&s.0), segment_city[i])).or_default().push(i);
    }
    let mut house_groups: HashMap<(String, u16), Vec<usize>> = HashMap::new();
    for (i, h) in raw_houses.iter().enumerate() {
        house_groups.entry((fold(&h.0), h.1)).or_default().push(i);
    }
    let mut keys: HashSet<(String, u16)> = groups.keys().cloned().collect();
    keys.extend(house_groups.keys().cloned());
    let mut houses: Vec<House> = Vec::new();
    let mut numbers = String::new();

    for key in keys {
        let segs = groups.get(&key).cloned().unwrap_or_default();
        let mut clusters: Vec<Vec<(f64, f64)>> = Vec::new();
        let mut cluster_info: Vec<(String, Vec<String>, u16)> = Vec::new();
        let points: Vec<(f64, f64)> = segs.iter().map(|&i| (degrees(segments[i].3 .0), degrees(segments[i].3 .1))).collect();
        let mut parent: Vec<usize> = (0..segs.len()).collect();
        fn root(parent: &mut Vec<usize>, i: usize) -> usize {
            let mut r = i;
            while parent[r] != r {
                r = parent[r];
            }
            let mut j = i;
            while parent[j] != r {
                let next = parent[j];
                parent[j] = r;
                j = next;
            }
            r
        }
        if segs.len() <= 4000 {
            for i in 0..segs.len() {
                for j in i + 1..segs.len() {
                    if metres(points[i].0, points[i].1, points[j].0, points[j].1) <= STREET_GAP_M {
                        let (a, b) = (root(&mut parent, i), root(&mut parent, j));
                        if a != b {
                            parent[a] = b;
                        }
                    }
                }
            }
        } else {
            parent = vec![0; segs.len()];
        }
        let mut cluster_of: HashMap<usize, usize> = HashMap::new();
        for i in 0..segs.len() {
            let r = root(&mut parent, i);
            let c = *cluster_of.entry(r).or_insert_with(|| {
                clusters.push(Vec::new());
                let s = &segments[segs[i]];
                cluster_info.push((s.0.clone(), s.1.clone(), s.2));
                clusters.len() - 1
            });
            clusters[c].push(points[i]);
            cluster_info[c].2 = cluster_info[c].2.max(segments[segs[i]].2);
        }

        let mut cluster_houses: Vec<Vec<usize>> = vec![Vec::new(); clusters.len()];
        let mut loose: Vec<usize> = Vec::new();
        for &h in house_groups.get(&key).map(Vec::as_slice).unwrap_or(&[]) {
            let (la, lo) = (degrees(raw_houses[h].3), degrees(raw_houses[h].4));
            let best = clusters
                .iter()
                .enumerate()
                .map(|(c, pts)| (c, pts.iter().map(|p| metres(la, lo, p.0, p.1)).fold(f64::MAX, f64::min)))
                .filter(|(_, m)| *m <= HOUSE_REACH_M)
                .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap());
            match best {
                Some((c, _)) => cluster_houses[c].push(h),
                None => loose.push(h),
            }
        }
        if !loose.is_empty() {
            let mut extra: Vec<Vec<usize>> = Vec::new();
            for h in loose {
                let (la, lo) = (degrees(raw_houses[h].3), degrees(raw_houses[h].4));
                match extra.iter().position(|c| c.iter().any(|&o| metres(la, lo, degrees(raw_houses[o].3), degrees(raw_houses[o].4)) <= HOUSE_REACH_M)) {
                    Some(c) => extra[c].push(h),
                    None => extra.push(vec![h]),
                }
            }
            for list in extra {
                clusters.push(list.iter().map(|&h| (degrees(raw_houses[h].3), degrees(raw_houses[h].4))).collect());
                cluster_info.push((raw_houses[list[0]].0.clone(), Vec::new(), 300));
                cluster_houses.push(list);
            }
        }

        for (c, pts) in clusters.iter().enumerate() {
            let (sa, so) = pts.iter().fold((0.0, 0.0), |acc, p| (acc.0 + p.0, acc.1 + p.1));
            let (ca, co) = (sa / pts.len() as f64, so / pts.len() as f64);
            let center = pts.iter().min_by(|a, b| metres(ca, co, a.0, a.1).partial_cmp(&metres(ca, co, b.0, b.1)).unwrap()).copied().unwrap();
            let mut list = cluster_houses[c].clone();
            list.sort_by(|&a, &b| {
                let na = fold(&raw_houses[a].2).replace(' ', "");
                let nb = fold(&raw_houses[b].2).replace(' ', "");
                let da: u32 = na.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(u32::MAX);
                let db: u32 = nb.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(u32::MAX);
                da.cmp(&db).then(na.cmp(&nb))
            });
            let first = houses.len() as u32;
            let mut seen = HashSet::new();
            for h in list {
                let number = fold(&raw_houses[h].2).replace(' ', "");
                if number.is_empty() || number.len() > 12 || !seen.insert(number.clone()) {
                    continue;
                }
                houses.push(House { lat: raw_houses[h].3, lon: raw_houses[h].4, at: numbers.len() as u32, len: number.len() as u8 });
                numbers.push_str(&number);
            }
            let (name, alts, rank) = &cluster_info[c];
            let city = key.1;
            let region = regions.at(center.0, center.1);
            let mut district = district_at(center.0, center.1);
            if district != NONE && (district == city || names.list[district as usize] == *name) {
                district = NONE;
            }
            entries.push(Draft {
                name: name.clone(),
                alts: alts.clone(),
                searchable: true,
                lat: (center.0 * 1e7) as i32,
                lon: (center.1 * 1e7) as i32,
                kind: K_STREET,
                rank: *rank + (pts.len().min(40) as u16),
                flags: 0,
                classes: Vec::new(),
                city,
                region,
                district,
                address: String::new(),
                osm: 0,
                houses: [first, houses.len() as u32],
                detail: NO_DETAIL,
                ovt: String::new(),
            });
        }
    }
    eprintln!("streets: {} entries, {} houses ({:?})", entries.len(), houses.len(), started.elapsed());

    if let Some(path) = overture {
        let file = std::fs::File::open(path).expect("cannot open overture places");
        let mut grid: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        for (i, e) in entries.iter().enumerate() {
            if e.kind != K_STREET && !e.classes.is_empty() {
                grid.entry(((degrees(e.lat) / 0.003).floor() as i32, (degrees(e.lon) / 0.006).floor() as i32)).or_default().push(i as u32);
            }
        }
        let (mut matched, mut added) = (0, 0);
        for line in BufReader::new(file).lines() {
            let Ok(line) = line else { continue };
            let Ok(place) = serde_json::from_str::<Overture>(&line) else { continue };
            if place.status.as_deref() == Some("permanently_closed") {
                continue;
            }
            let Some(name) = place.name.clone().filter(|n| !n.trim().is_empty()) else { continue };
            let (cy, cx) = ((place.lat / 0.003).floor() as i32, (place.lon / 0.006).floor() as i32);
            let mut best: Option<(u32, f64)> = None;
            for dy in -1..=1 {
                for dx in -1..=1 {
                    for &id in grid.get(&(cy + dy, cx + dx)).map(Vec::as_slice).unwrap_or(&[]) {
                        let e = &entries[id as usize];
                        let m = metres(place.lat, place.lon, degrees(e.lat), degrees(e.lon));
                        if m <= OVERTURE_REACH_M && (similar(&e.name, &name) || place.brand.as_deref().map_or(false, |b| similar(&e.name, b))) && best.map_or(true, |(_, bm)| m < bm) {
                            best = Some((id, m));
                        }
                    }
                }
            }
            let contact = Detail {
                tags: Vec::new(),
                phones: place.phones.clone().unwrap_or_default(),
                websites: place.websites.clone().unwrap_or_default(),
                socials: place.socials.clone().unwrap_or_default(),
                emails: place.emails.clone().unwrap_or_default(),
                category: place.category.clone().unwrap_or_default(),
                ovt: place.id.clone(),
            };
            if let Some((id, _)) = best {
                let entry = &mut entries[id as usize];
                if entry.detail == NO_DETAIL {
                    details.push(contact);
                    entry.detail = (details.len() - 1) as u32;
                } else {
                    let d = &mut details[entry.detail as usize];
                    if d.ovt.is_empty() {
                        d.phones = contact.phones;
                        d.websites = contact.websites;
                        d.socials = contact.socials;
                        d.emails = contact.emails;
                        d.category = contact.category;
                        d.ovt = contact.ovt;
                    }
                }
                matched += 1;
                continue;
            }
            let (class, kind, rank) = overture_class(place.basic.as_deref().unwrap_or(""), place.category.as_deref().unwrap_or(""));
            let generic = class == "place:business" || class == "office:company";
            if place.confidence.unwrap_or(0.0) < if generic { OVERTURE_GENERIC_CONFIDENCE } else { OVERTURE_MIN_CONFIDENCE } {
                continue;
            }
            let city = cities.at(place.lat, place.lon);
            let mut district = district_at(place.lat, place.lon);
            if district != NONE && district == city {
                district = NONE;
            }
            details.push(contact);
            entries.push(Draft {
                name: name.trim().to_string(),
                alts: place.brand.iter().filter(|b| fold(b) != fold(&name)).cloned().collect(),
                searchable: true,
                lat: (place.lat * 1e7) as i32,
                lon: (place.lon * 1e7) as i32,
                kind,
                rank: rank + (place.confidence.unwrap_or(0.0) * 60.0) as u16,
                flags: 0,
                classes: vec![class_id(class)],
                city,
                region: regions.at(place.lat, place.lon),
                district,
                address: place.street.clone().unwrap_or_default(),
                osm: 0,
                houses: [0, 0],
                detail: (details.len() - 1) as u32,
                ovt: place.id.clone(),
            });
            added += 1;
        }
        eprintln!("overture: {matched} joined to OpenStreetMap, {added} added ({:?})", started.elapsed());
    }

    let mut dictionary: HashMap<String, u32> = HashMap::new();
    let mut word_lists: Vec<String> = Vec::new();
    let mut words_of = |name: &str| -> Vec<u32> {
        let mut list: Vec<String> = tokens(name);
        if list.len() >= 2 && list.len() <= 4 && (name.contains('-') || name.contains('.') || name.contains('\'') || list[0].chars().count() <= 2) {
            list.push(list.concat());
        }
        list.truncate(40);
        list.into_iter()
            .map(|w| {
                if let Some(&id) = dictionary.get(&w) {
                    return id;
                }
                let id = word_lists.len() as u32;
                word_lists.push(w.clone());
                dictionary.insert(w, id);
                id
            })
            .collect()
    };
    let drafted: Vec<(Vec<u32>, Vec<Vec<u32>>)> = entries
        .iter()
        .map(|e| if e.searchable { (words_of(&e.name), e.alts.iter().map(|a| words_of(a)).collect()) } else { (Vec::new(), Vec::new()) })
        .collect();
    let mut order: Vec<u32> = (0..word_lists.len() as u32).collect();
    order.sort_by(|&a, &b| word_lists[a as usize].cmp(&word_lists[b as usize]));
    let mut remap = vec![0u32; word_lists.len()];
    for (new, &old) in order.iter().enumerate() {
        remap[old as usize] = new as u32;
    }
    let mut token_text = String::new();
    let mut token_at = vec![0u32];
    for &old in &order {
        token_text.push_str(&word_lists[old as usize]);
        token_at.push(token_text.len() as u32);
    }
    let mut lists: Vec<Vec<u32>> = vec![Vec::new(); order.len()];
    let mut text = String::new();
    let mut compact = Vec::with_capacity(entries.len());
    let mut alts: Vec<Alt> = Vec::new();
    let mut words: Vec<u32> = Vec::new();
    let mut entry_classes: Vec<u16> = Vec::new();
    for (i, (e, (main, alt_words))) in entries.iter().zip(drafted.iter()).enumerate() {
        let ids: Vec<u32> = main.iter().map(|&x| remap[x as usize]).collect();
        for &t in &ids {
            lists[t as usize].push(i as u32);
        }
        let word_span = Span { at: words.len() as u32, len: ids.len() as u32 };
        words.extend(ids);
        let alt_start = alts.len() as u32;
        for (name, list) in e.alts.iter().zip(alt_words.iter()) {
            let ids: Vec<u32> = list.iter().map(|&x| remap[x as usize]).collect();
            for &t in &ids {
                lists[t as usize].push(i as u32);
            }
            let alt_span = Span { at: words.len() as u32, len: ids.len() as u32 };
            words.extend(ids);
            alts.push(Alt { name: span(&mut text, name), words: alt_span });
        }
        let class_span = Span { at: entry_classes.len() as u32, len: e.classes.len() as u32 };
        entry_classes.extend_from_slice(&e.classes);
        compact.push(Entry {
            name: span(&mut text, &e.name),
            address: span(&mut text, &e.address),
            ovt: span(&mut text, &e.ovt),
            alts: Span { at: alt_start, len: alts.len() as u32 - alt_start },
            words: word_span,
            classes: class_span,
            houses: Span { at: e.houses[0], len: e.houses[1] - e.houses[0] },
            lat: e.lat,
            lon: e.lon,
            osm: e.osm,
            detail: e.detail,
            rank: e.rank,
            city: e.city,
            region: e.region,
            district: e.district,
            kind: e.kind,
            flags: e.flags,
        });
    }
    drop(entries);
    let mut post_start = Vec::with_capacity(lists.len() + 1);
    let mut post = Vec::new();
    for mut list in lists {
        post_start.push(post.len() as u32);
        list.sort_unstable();
        list.dedup();
        post.extend(list);
    }
    post_start.push(post.len() as u32);

    let mut writer = BufWriter::new(std::fs::File::create(out.with_extension("details")).expect("cannot write details"));
    let mut detail_at = vec![0u64];
    for d in &details {
        let bytes = bincode::serialize(d).expect("detail");
        writer.write_all(&bytes).expect("cannot write details");
        detail_at.push(detail_at.last().unwrap() + bytes.len() as u64);
    }
    writer.flush().expect("cannot write details");

    let data = Data {
        built: std::env::var("RAITTA_BUILT").unwrap_or_default(),
        names: names.list,
        classes: class_list,
        text,
        entries: compact,
        alts,
        words,
        entry_classes,
        houses,
        numbers,
        token_text,
        token_at,
        post_start,
        post,
        detail_at,
    };
    eprintln!(
        "index: {} entries, {} words, {} houses, {} details ({:?})",
        data.entries.len(),
        data.token_at.len() - 1,
        data.houses.len(),
        details.len(),
        started.elapsed()
    );
    let file = std::io::BufWriter::new(std::fs::File::create(out).expect("cannot write index"));
    bincode::serialize_into(file, &data).expect("cannot write index");
}
