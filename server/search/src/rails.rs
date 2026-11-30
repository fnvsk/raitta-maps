use crate::pbf::{scan, Coords};
use std::collections::HashMap;
use std::path::Path;

const KINDS: &[&str] = &["tram", "light_rail", "subway", "rail", "narrow_gauge"];
const SKIPPED_SERVICE: &[&str] = &["yard", "spur"];

pub fn run(pbf: &Path, out: &Path) {
    let ways: Vec<(String, bool, Vec<i64>)> = scan(pbf, |block, out| {
        for group in block.groups() {
            for way in group.ways() {
                let mut kind = None;
                let mut skipped = false;
                let mut tunnel = false;
                for (key, value) in way.tags() {
                    if key == "railway" && KINDS.contains(&value) {
                        kind = Some(value);
                    }
                    if key == "service" && SKIPPED_SERVICE.contains(&value) {
                        skipped = true;
                    }
                    if (key == "tunnel" && value != "no") || (key == "location" && value == "underground") {
                        tunnel = true;
                    }
                }
                if let (Some(kind), false) = (kind, skipped) {
                    out.push((kind.to_string(), tunnel, way.refs().collect()));
                }
            }
        }
    });
    let coords = Coords::load(pbf, ways.iter().flat_map(|(_, _, refs)| refs.iter().copied()).collect());
    let mut nodes: Vec<[f64; 2]> = Vec::new();
    let mut slot: HashMap<usize, usize> = HashMap::new();
    let mut lines = Vec::new();
    for (kind, tunnel, refs) in &ways {
        let path: Vec<usize> = refs
            .iter()
            .filter_map(|&id| coords.index(id))
            .map(|i| {
                *slot.entry(i).or_insert_with(|| {
                    let (lat, lon) = coords.at(i);
                    nodes.push([round(lon), round(lat)]);
                    nodes.len() - 1
                })
            })
            .collect();
        if path.len() >= 2 {
            lines.push(if *tunnel { serde_json::json!({ "k": kind, "n": path, "t": 1 }) } else { serde_json::json!({ "k": kind, "n": path }) });
        }
    }
    let json = serde_json::json!({ "nodes": nodes, "ways": lines });
    std::fs::write(out, serde_json::to_vec(&json).unwrap()).expect("cannot write rails");
    eprintln!("rails: {} ways, {} nodes", lines.len(), nodes.len());
}

fn round(decimicro: i32) -> f64 {
    (decimicro as f64 / 10.0).round() / 1e6
}
