use crate::text::{fold, tokens, within_one};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const KINDS: [&str; 10] = ["place", "street", "address", "school", "university", "shop", "food", "landmark", "station", "airport"];
pub const K_PLACE: u8 = 0;
pub const K_STREET: u8 = 1;
pub const K_ADDRESS: u8 = 2;
pub const K_SCHOOL: u8 = 3;
pub const K_UNIVERSITY: u8 = 4;
pub const K_SHOP: u8 = 5;
pub const K_FOOD: u8 = 6;
pub const K_LANDMARK: u8 = 7;
pub const K_STATION: u8 = 8;
pub const K_AIRPORT: u8 = 9;

pub const NONE: u16 = u16::MAX;
pub const NO_DETAIL: u32 = u32::MAX;
pub const CASH_IN: u8 = 1;
pub const NO_CASH_IN: u8 = 2;
pub const SETTLEMENT: u8 = 4;

#[derive(Serialize, Deserialize, Clone, Copy, Default)]
pub struct Span {
    pub at: u32,
    pub len: u32,
}

impl Span {
    pub fn is_empty(self) -> bool {
        self.len == 0
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Default)]
pub struct Entry {
    pub name: Span,
    pub address: Span,
    pub ovt: Span,
    pub alts: Span,
    pub words: Span,
    pub classes: Span,
    pub houses: Span,
    pub lat: i32,
    pub lon: i32,
    pub osm: u64,
    pub detail: u32,
    pub rank: u16,
    pub city: u16,
    pub region: u16,
    pub district: u16,
    pub kind: u8,
    pub flags: u8,
}

#[derive(Serialize, Deserialize, Clone, Copy, Default)]
pub struct Alt {
    pub name: Span,
    pub words: Span,
}

#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct House {
    pub lat: i32,
    pub lon: i32,
    pub at: u32,
    pub len: u8,
}

#[derive(Serialize, Deserialize, Default)]
pub struct Data {
    pub built: String,
    pub names: Vec<String>,
    pub classes: Vec<String>,
    pub text: String,
    pub entries: Vec<Entry>,
    pub alts: Vec<Alt>,
    pub words: Vec<u32>,
    pub entry_classes: Vec<u16>,
    pub houses: Vec<House>,
    pub numbers: String,
    pub token_text: String,
    pub token_at: Vec<u32>,
    pub post_start: Vec<u32>,
    pub post: Vec<u32>,
    pub detail_at: Vec<u64>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Detail {
    pub tags: Vec<(String, String)>,
    pub phones: Vec<String>,
    pub websites: Vec<String>,
    pub socials: Vec<String>,
    pub emails: Vec<String>,
    pub category: String,
    pub ovt: String,
}

pub fn osm_key(kind: u8, id: i64) -> u64 {
    ((id as u64) << 2) | kind as u64
}

pub fn osm_text(key: u64) -> Option<String> {
    if key == 0 {
        return None;
    }
    let kind = ["node", "way", "relation"][(key & 3) as usize % 3];
    Some(format!("{}/{}", kind, key >> 2))
}

pub fn degrees(v: i32) -> f64 {
    v as f64 / 1e7
}

pub fn metres(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let k = ((lat1 + lat2) / 2.0).to_radians().cos();
    ((lat2 - lat1).powi(2) + ((lon2 - lon1) * k).powi(2)).sqrt() * 111_320.0
}

const CELL_LAT: f64 = 0.02;
const CELL_LON: f64 = 0.04;
const BROAD: usize = 40_000;
const LOCAL_CELLS: i32 = 7;
const TOP: usize = 3000;
const FUZZY_CAP: usize = 60_000;
const DISTANCE_WEIGHT: f64 = 150.0;
const RANK_WEIGHT: f64 = 0.45;
const TRIED_WORDS: usize = 3;

fn cell(lat: f64, lon: f64) -> (i32, i32) {
    ((lat / CELL_LAT).floor() as i32, (lon / CELL_LON).floor() as i32)
}

pub struct Hit {
    pub entry: u32,
    pub house: Option<u32>,
    pub alt: Option<u32>,
    pub score: f64,
    pub metres: Option<f64>,
    pub complete: bool,
}

const FAR_M: f64 = 80_000.0;
const MAJOR_RANK: u16 = 850;
const SYNONYMS: &[(&str, &str)] = &[
    ("автовокзал", "linja-autoasema"),
    ("автостанция", "linja-autoasema"),
    ("вокзал", "rautatieasema"),
    ("аэропорт", "lentoasema"),
    ("больница", "sairaala"),
    ("поликлиника", "terveysasema"),
    ("аптека", "apteekki"),
    ("университет", "yliopisto"),
    ("школа", "koulu"),
    ("библиотека", "kirjasto"),
    ("церковь", "kirkko"),
    ("собор", "tuomiokirkko"),
    ("музей", "museo"),
    ("театр", "teatteri"),
    ("кинотеатр", "elokuvateatteri"),
    ("стадион", "stadion"),
    ("бассейн", "uimahalli"),
    ("парк", "puisto"),
    ("озеро", "järvi"),
    ("остров", "saari"),
    ("пляж", "uimaranta"),
    ("рынок", "kauppahalli"),
    ("площадь", "tori"),
    ("центр", "keskusta"),
    ("порт", "satama"),
    ("гостиница", "hotelli"),
    ("отель", "hotelli"),
    ("магазин", "kauppa"),
    ("торговый", "kauppakeskus"),
    ("почта", "posti"),
    ("полиция", "poliisi"),
    ("ратуша", "raatihuone"),
    ("мост", "silta"),
    ("кафе", "kahvila"),
    ("ресторан", "ravintola"),
    ("баня", "sauna"),
    ("сауна", "sauna"),
    ("каток", "jäähalli"),
    ("зоопарк", "eläintarha"),
];

pub struct Index {
    pub data: Data,
    name_words: Vec<Vec<String>>,
    class_of: HashMap<String, u16>,
    by_class: Vec<Vec<u32>>,
    cells: HashMap<(i32, i32), Vec<u32>>,
    top: Vec<u32>,
    by_osm: HashMap<u64, u32>,
    by_ovt: HashMap<String, u32>,
}

struct Matched {
    score: f64,
    alt: Option<u32>,
}

fn is_house_number(token: &str) -> bool {
    let digits = token.chars().take_while(|c| c.is_ascii_digit()).count();
    (1..=4).contains(&digits) && token.chars().skip(digits).all(|c| c.is_alphabetic()) && token.chars().count() - digits <= 1
}

fn has_cyrillic(text: &str) -> bool {
    text.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c))
}

impl Index {
    pub fn new(data: Data) -> Index {
        let name_words = data.names.iter().map(|name| tokens(name)).collect();
        let class_of: HashMap<String, u16> = data.classes.iter().enumerate().map(|(i, c)| (c.clone(), i as u16)).collect();
        let mut by_class = vec![Vec::new(); data.classes.len()];
        let mut cells: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        let mut by_osm = HashMap::new();
        let mut by_ovt = HashMap::new();
        for (i, entry) in data.entries.iter().enumerate() {
            for &c in &data.entry_classes[entry.classes.at as usize..(entry.classes.at + entry.classes.len) as usize] {
                by_class[c as usize].push(i as u32);
            }
            if !entry.words.is_empty() {
                cells.entry(cell(degrees(entry.lat), degrees(entry.lon))).or_default().push(i as u32);
            }
            if entry.osm != 0 {
                by_osm.insert(entry.osm, i as u32);
            } else if !entry.ovt.is_empty() {
                by_ovt.insert(data.text[entry.ovt.at as usize..(entry.ovt.at + entry.ovt.len) as usize].to_string(), i as u32);
            }
        }
        let mut top: Vec<u32> = (0..data.entries.len() as u32).filter(|&i| !data.entries[i as usize].words.is_empty()).collect();
        top.sort_unstable_by_key(|&i| std::cmp::Reverse(data.entries[i as usize].rank));
        top.truncate(TOP);
        Index { data, name_words, class_of, by_class, cells, top, by_osm, by_ovt }
    }

    pub fn text(&self, span: Span) -> &str {
        &self.data.text[span.at as usize..(span.at + span.len) as usize]
    }

    fn word_ids(&self, span: Span) -> &[u32] {
        &self.data.words[span.at as usize..(span.at + span.len) as usize]
    }

    pub fn alts(&self, entry: &Entry) -> &[Alt] {
        &self.data.alts[entry.alts.at as usize..(entry.alts.at + entry.alts.len) as usize]
    }

    pub fn classes(&self, entry: &Entry) -> &[u16] {
        &self.data.entry_classes[entry.classes.at as usize..(entry.classes.at + entry.classes.len) as usize]
    }

    pub fn name(&self, entry: &Entry) -> &str {
        self.text(entry.name)
    }

    fn token_count(&self) -> usize {
        self.data.token_at.len() - 1
    }

    fn token(&self, id: u32) -> &str {
        let at = self.data.token_at[id as usize] as usize;
        let end = self.data.token_at[id as usize + 1] as usize;
        &self.data.token_text[at..end]
    }

    fn token_range(&self, prefix: &str) -> (usize, usize) {
        let (mut lo, mut hi) = (0, self.token_count());
        while lo < hi {
            let mid = (lo + hi) / 2;
            if self.token(mid as u32) < prefix {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        let start = lo;
        let mut end = start;
        while end < self.token_count() && self.token(end as u32).starts_with(prefix) {
            end += 1;
        }
        (start, end)
    }

    fn exact_token(&self, word: &str) -> Option<usize> {
        let (a, _) = self.token_range(word);
        (a < self.token_count() && self.token(a as u32) == word).then_some(a)
    }

    fn postings(&self, from: usize, to: usize) -> &[u32] {
        &self.data.post[self.data.post_start[from] as usize..self.data.post_start[to] as usize]
    }

    fn score_words(&self, words: &[u32], query: &[String], context: &[&str], fuzzy: bool) -> Option<f64> {
        let mut used = [false; 48];
        let mut matched = 0usize;
        let mut exact = 0usize;
        let mut typos = 0usize;
        let mut from_context = 0usize;
        let mut positions = Vec::with_capacity(query.len());
        for q in query {
            let mut found: Option<(usize, bool)> = None;
            for (wi, &w) in words.iter().enumerate().take(48) {
                if used[wi] {
                    continue;
                }
                let token = self.token(w);
                if token == q {
                    found = Some((wi, true));
                    break;
                }
                if found.is_none() && token.starts_with(q.as_str()) {
                    found = Some((wi, false));
                }
            }
            if found.is_none() && fuzzy && q.chars().count() >= 4 {
                if let Some(wi) = words.iter().take(48).enumerate().position(|(wi, &w)| !used[wi] && within_one(q, self.token(w))) {
                    used[wi] = true;
                    typos += 1;
                    positions.push(wi);
                    continue;
                }
            }
            match found {
                Some((wi, is_exact)) => {
                    used[wi] = true;
                    matched += 1;
                    if is_exact {
                        exact += 1;
                    }
                    positions.push(wi);
                }
                None => {
                    if q.len() >= 3 && context.iter().any(|c| c.starts_with(q.as_str())) {
                        from_context += 1;
                    } else {
                        return None;
                    }
                }
            }
        }
        if matched + typos == 0 {
            return None;
        }
        let named = matched + typos;
        let in_order = positions.iter().enumerate().all(|(i, &p)| p == i);
        let base = if in_order && named == words.len() && exact == matched && typos == 0 {
            1000.0
        } else if in_order {
            if exact + 1 >= named && typos == 0 {
                if exact == named { 930.0 } else { 890.0 }
            } else {
                820.0
            }
        } else {
            720.0
        };
        Some(base - 150.0 * typos as f64 - 6.0 * (words.len().saturating_sub(named)).min(10) as f64 + 35.0 * from_context as f64)
    }

    fn context(&self, entry: &Entry) -> Vec<&str> {
        let mut out = Vec::new();
        for id in [entry.city, entry.district, entry.region] {
            if id != NONE {
                out.extend(self.name_words[id as usize].iter().map(String::as_str));
            }
        }
        out
    }

    fn match_entry(&self, entry: &Entry, query: &[String], fuzzy: bool, cyrillic: bool) -> Option<Matched> {
        let context = self.context(entry);
        let main = self.score_words(self.word_ids(entry.words), query, &context, fuzzy);
        let mut best = main.map(|score| Matched { score, alt: None });
        for (i, alt) in self.alts(entry).iter().enumerate() {
            if has_cyrillic(self.text(alt.name)) != cyrillic && has_cyrillic(self.text(alt.name)) {
                continue;
            }
            if let Some(score) = self.score_words(self.word_ids(alt.words), query, &context, fuzzy) {
                let score = score - if score >= 1000.0 { 20.0 } else { 120.0 };
                if best.as_ref().map_or(true, |b| score > b.score) {
                    best = Some(Matched { score, alt: if main.is_some() { None } else { Some(entry.alts.at + i as u32) } });
                }
            }
        }
        best
    }

    fn total(&self, entry: &Entry, text: f64, near: Option<(f64, f64)>, local: f64) -> (f64, Option<f64>) {
        let rank = entry.rank as f64;
        let mut score = text + rank * RANK_WEIGHT;
        let mut away = None;
        if let Some((lat, lon)) = near {
            let m = metres(lat, lon, degrees(entry.lat), degrees(entry.lon));
            let unfinished = text < 930.0;
            let reach = (1.0 - (rank / 1250.0).powi(2)).max(0.12);
            score -= DISTANCE_WEIGHT * local * if unfinished { 1.4 } else { 1.0 } * (1.0 + m / 2000.0).ln() * reach;
            score += local * if unfinished { 90.0 } else { 40.0 } * (-m / 6000.0).exp();
            away = Some(m);
        }
        (score, away)
    }

    fn ranges(&self, query: &[String]) -> Vec<(usize, usize, usize)> {
        let mut list: Vec<(usize, usize, usize)> = query
            .iter()
            .map(|q| {
                let (a, b) = self.token_range(q);
                (a, b, (self.data.post_start[b] - self.data.post_start[a]) as usize)
            })
            .filter(|r| r.2 > 0)
            .collect();
        list.sort_by_key(|r| r.2);
        list
    }

    fn candidates(&self, range: (usize, usize, usize), near: Option<(f64, f64)>) -> Vec<u32> {
        let (a, b, size) = range;
        let mut out: Vec<u32> = if size <= BROAD {
            self.postings(a, b).to_vec()
        } else {
            let mut local = self.top.clone();
            if let Some((lat, lon)) = near {
                let (cy, cx) = cell(lat, lon);
                for dy in -LOCAL_CELLS..=LOCAL_CELLS {
                    for dx in -LOCAL_CELLS..=LOCAL_CELLS {
                        if let Some(list) = self.cells.get(&(cy + dy, cx + dx)) {
                            local.extend_from_slice(list);
                        }
                    }
                }
            }
            local
        };
        out.sort_unstable();
        out.dedup();
        out
    }

    fn fuzzy_candidates(&self, query: &[String]) -> Vec<u32> {
        let mut out = Vec::new();
        let Some(longest) = query.iter().filter(|q| q.chars().count() >= 4).max_by_key(|q| q.len()) else { return out };
        let first: String = longest.chars().take(1).collect();
        let (a, b) = self.token_range(&first);
        for t in a..b {
            if within_one(longest, self.token(t as u32)) {
                out.extend_from_slice(self.postings(t, t + 1));
                if out.len() > FUZZY_CAP {
                    break;
                }
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }

    fn house_text(&self, house: &House) -> &str {
        &self.data.numbers[house.at as usize..house.at as usize + house.len as usize]
    }

    fn house_in(&self, entry: &Entry, number: &str) -> Option<u32> {
        let mut loose = None;
        for h in entry.houses.at..entry.houses.at + entry.houses.len {
            let text = self.house_text(&self.data.houses[h as usize]);
            if text == number {
                return Some(h);
            }
            if loose.is_none() && text.starts_with(number) && text[number.len()..].chars().all(|c| c.is_alphabetic()) {
                loose = Some(h);
            }
        }
        loose
    }

    fn has_word(&self, entry: &Entry, word: &str) -> bool {
        self.word_ids(entry.words).iter().any(|&w| self.token(w) == word) || self.alts(entry).iter().any(|a| self.word_ids(a.words).iter().any(|&w| self.token(w) == word))
    }

    fn score_all(&self, list: &[u32], query: &[String], near: Option<(f64, f64)>, fuzzy: bool, cyrillic: bool, hits: &mut Vec<Hit>) {
        let typed: usize = query.iter().map(|q| q.chars().count()).sum();
        let local = if typed <= 2 { 2.0 } else { 1.0 };
        let last = query.last().map(String::as_str).unwrap_or("");
        for &id in list {
            let entry = &self.data.entries[id as usize];
            if let Some(m) = self.match_entry(entry, query, fuzzy, cyrillic) {
                let (score, away) = self.total(entry, m.score, near, local);
                hits.push(Hit { entry: id, house: None, alt: m.alt, score, metres: away, complete: !fuzzy && self.has_word(entry, last) });
            }
        }
    }

    fn collect(&self, query: &[String], near: Option<(f64, f64)>, fuzzy: bool, cyrillic: bool, hits: &mut Vec<Hit>) {
        if fuzzy {
            let list = self.fuzzy_candidates(query);
            self.score_all(&list, query, near, true, cyrillic, hits);
            return;
        }
        let mut seen: std::collections::HashSet<u32> = std::collections::HashSet::new();
        for range in self.ranges(query).into_iter().take(TRIED_WORDS) {
            let list: Vec<u32> = self.candidates(range, near).into_iter().filter(|id| !seen.contains(id)).collect();
            let before = hits.len();
            self.score_all(&list, query, near, false, cyrillic, hits);
            seen.extend(list);
            if hits.len() > before || query.len() == 1 {
                break;
            }
        }
    }

    pub fn search(&self, text: &str, near: Option<(f64, f64)>, limit: usize) -> Vec<Hit> {
        let query = tokens(text);
        if query.is_empty() {
            return Vec::new();
        }
        let cyrillic = has_cyrillic(text);
        let mut hits = Vec::new();
        self.collect(&query, near, false, cyrillic, &mut hits);

        let number = query.iter().enumerate().skip(1).find(|(_, q)| is_house_number(q)).map(|(i, q)| {
            let mut value = q.clone();
            let mut used = 1;
            if let Some(next) = query.get(i + 1) {
                if next.chars().count() == 1 && next.chars().all(char::is_alphabetic) && value.chars().all(|c| c.is_ascii_digit()) {
                    value.push_str(next);
                    used = 2;
                }
            }
            (i, value, used)
        });
        if let Some((i, value, used)) = number {
            let street: Vec<String> = query.iter().enumerate().filter(|(j, _)| *j < i || *j >= i + used).map(|(_, q)| q.clone()).collect();
            let mut streets = Vec::new();
            self.collect(&street, near, false, cyrillic, &mut streets);
            if streets.is_empty() {
                self.collect(&street, near, true, cyrillic, &mut streets);
            }
            for hit in streets {
                let entry = &self.data.entries[hit.entry as usize];
                match (!entry.houses.is_empty()).then(|| self.house_in(entry, &value)).flatten() {
                    Some(h) => {
                        let house = &self.data.houses[h as usize];
                        let away = near.map(|(lat, lon)| metres(lat, lon, degrees(house.lat), degrees(house.lon)));
                        hits.push(Hit { entry: hit.entry, house: Some(h), alt: hit.alt, score: hit.score + 120.0, metres: away, complete: true });
                    }
                    None if entry.kind == K_STREET => hits.push(Hit { score: hit.score - 80.0, ..hit }),
                    None => {}
                }
            }
        }

        if cyrillic {
            let mut variants: Vec<Vec<String>> = Vec::new();
            for (i, q) in query.iter().enumerate() {
                if q.chars().count() < 3 {
                    continue;
                }
                for (word, finnish) in SYNONYMS {
                    if fold(word).starts_with(q.as_str()) && variants.len() < 3 {
                        let mut variant = query.clone();
                        variant.splice(i..i + 1, tokens(finnish));
                        if !variants.contains(&variant) {
                            variants.push(variant);
                        }
                    }
                }
            }
            for variant in variants {
                let mut more = Vec::new();
                self.collect(&variant, near, false, false, &mut more);
                hits.extend(more.into_iter().map(|h| Hit { score: h.score - 30.0, complete: true, ..h }));
            }
        }

        if near.is_some() {
            hits.retain(|h| h.complete || h.metres.map_or(true, |m| m <= FAR_M) || self.data.entries[h.entry as usize].rank >= MAJOR_RANK);
        }

        if hits.len() < limit {
            let mut more = Vec::new();
            self.collect(&query, near, true, cyrillic, &mut more);
            if near.is_some() {
                more.retain(|h| h.metres.map_or(true, |m| m <= FAR_M) || self.data.entries[h.entry as usize].rank >= MAJOR_RANK);
            }
            let known: std::collections::HashSet<u32> = hits.iter().filter(|h| h.house.is_none()).map(|h| h.entry).collect();
            hits.extend(more.into_iter().filter(|h| !known.contains(&h.entry)));
        }

        hits.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
        let mut kept: Vec<Hit> = Vec::new();
        let mut labels: Vec<(String, f64, f64)> = Vec::new();
        for hit in hits {
            if kept.len() >= limit {
                break;
            }
            let (name, lat, lon) = self.label(&hit);
            let folded = fold(&name);
            if labels.iter().any(|(other, olat, olon)| *other == folded && metres(lat, lon, *olat, *olon) < 400.0) {
                continue;
            }
            labels.push((folded, lat, lon));
            kept.push(hit);
        }
        kept
    }

    pub fn label(&self, hit: &Hit) -> (String, f64, f64) {
        let entry = &self.data.entries[hit.entry as usize];
        let street = hit.alt.map_or(self.name(entry), |a| self.text(self.data.alts[a as usize].name));
        if let Some(h) = hit.house {
            let house = &self.data.houses[h as usize];
            return (format!("{} {}", street, self.house_text(house).to_uppercase()), degrees(house.lat), degrees(house.lon));
        }
        (street.to_string(), degrees(entry.lat), degrees(entry.lon))
    }

    pub fn name_of(&self, id: u16) -> Option<&str> {
        (id != NONE).then(|| self.data.names[id as usize].as_str())
    }

    pub fn nearby(&self, tags: &[String], names: &[String], lat: f64, lon: f64, radius_m: f64, limit: usize) -> Vec<(u32, f64)> {
        let mut list: Vec<u32> = Vec::new();
        for tag in tags {
            if let Some(&c) = self.class_of.get(tag.as_str()) {
                list.extend_from_slice(&self.by_class[c as usize]);
            } else if !tag.contains(':') {
                for (name, &c) in &self.class_of {
                    if name.split(':').next() == Some(tag.as_str()) {
                        list.extend_from_slice(&self.by_class[c as usize]);
                    }
                }
            }
        }
        for name in names {
            let prefix = fold(name).split_whitespace().collect::<Vec<_>>().join(" ");
            if prefix.is_empty() {
                continue;
            }
            let rarest = prefix
                .split(' ')
                .filter_map(|w| self.exact_token(w).map(|t| (t, self.postings(t, t + 1).len())))
                .min_by_key(|(_, n)| *n);
            if let Some((t, _)) = rarest {
                let joined = prefix.replace(' ', "");
                list.extend(self.postings(t, t + 1).iter().copied().filter(|&id| {
                    let name = fold(self.name(&self.data.entries[id as usize]));
                    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
                    name.starts_with(prefix.as_str()) || name.replace(' ', "").starts_with(&joined)
                }));
            }
        }
        list.sort_unstable();
        list.dedup();
        let mut out: Vec<(u32, f64)> = list
            .into_iter()
            .map(|id| {
                let e = &self.data.entries[id as usize];
                (id, metres(lat, lon, degrees(e.lat), degrees(e.lon)))
            })
            .filter(|(_, m)| *m <= radius_m)
            .collect();
        out.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        out.truncate(limit);
        out
    }

    pub fn by_osm(&self, kind: u8, id: i64) -> Option<u32> {
        self.by_osm.get(&osm_key(kind, id)).copied()
    }

    pub fn by_ovt(&self, id: &str) -> Option<u32> {
        self.by_ovt.get(id).copied()
    }

    pub fn class_name(&self, id: u16) -> &str {
        &self.data.classes[id as usize]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_house_numbers() {
        assert!(is_house_number("5"));
        assert!(is_house_number("12a"));
        assert!(!is_house_number("12ab"));
        assert!(!is_house_number("lidl"));
    }

    #[test]
    fn spots_cyrillic() {
        assert!(has_cyrillic("Тампере"));
        assert!(!has_cyrillic("Tampere"));
    }
}
