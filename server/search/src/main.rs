mod build;
mod index;
mod pbf;
mod rails;
#[cfg(feature = "serve")]
mod serve;
mod text;

use std::path::Path;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |i: usize| args.get(i).map(String::as_str).unwrap_or_else(|| usage());
    match arg(1) {
        "rails" => rails::run(Path::new(arg(2)), Path::new(arg(3))),
        "build" => build::run(Path::new(arg(2)), args.get(4).map(Path::new), Path::new(arg(3))),
        "classes" => classes(Path::new(arg(2)), &args[3..]),
        "query" => query(Path::new(arg(2)), arg(3), args.get(4).and_then(|v| v.parse().ok()), args.get(5).and_then(|v| v.parse().ok())),
        #[cfg(feature = "serve")]
        "serve" => {
            let runtime = tokio::runtime::Runtime::new().expect("runtime");
            runtime.block_on(serve::run(arg(2).into(), args.get(3).cloned().unwrap_or_else(|| "127.0.0.1:8003".to_string()), args.get(4).map(Into::into).unwrap_or_else(|| "/var/lib/raitta-search".into())));
        }
        _ => usage(),
    }
}

fn query(data: &Path, text: &str, lat: Option<f64>, lon: Option<f64>) {
    let started = std::time::Instant::now();
    let file = std::io::BufReader::new(std::fs::File::open(data).expect("cannot open index"));
    let loaded: index::Data = bincode::deserialize_from(file).expect("cannot read index");
    let idx = index::Index::new(loaded);
    eprintln!("loaded in {:?}", started.elapsed());
    let started = std::time::Instant::now();
    let hits = idx.search(text, lat.zip(lon), 10);
    let took = started.elapsed();
    for hit in &hits {
        let entry = &idx.data.entries[hit.entry as usize];
        let (name, la, lo) = idx.label(hit);
        println!(
            "{:7.0}  {:<40} {:<10} {:<18} {:<16} {:.5},{:.5} {}",
            hit.score,
            name,
            index::KINDS[entry.kind as usize],
            idx.name_of(entry.city).unwrap_or("-"),
            idx.name_of(entry.district).unwrap_or("-"),
            la,
            lo,
            hit.metres.map(|m| format!("{:.1} km", m / 1000.0)).unwrap_or_default()
        );
    }
    eprintln!("search took {:?}", took);
}

fn classes(data: &Path, wanted: &[String]) {
    let file = std::io::BufReader::new(std::fs::File::open(data).expect("cannot open index"));
    let loaded: index::Data = bincode::deserialize_from(file).expect("cannot read index");
    let idx = index::Index::new(loaded);
    for entry in &idx.data.entries {
        let names: Vec<&str> = idx.classes(entry).iter().map(|&c| idx.class_name(c)).collect();
        if !names.iter().any(|n| wanted.iter().any(|w| w == n)) || idx.name(entry).is_empty() {
            continue;
        }
        println!(
            "{}",
            serde_json::json!({
                "name": idx.name(entry),
                "cls": names,
                "city": idx.name_of(entry.city),
                "lat": index::degrees(entry.lat),
                "lon": index::degrees(entry.lon),
                "osm": index::osm_text(entry.osm),
                "ovt": idx.text(entry.ovt),
                "rank": entry.rank,
            })
        );
    }
}

fn usage() -> ! {
    eprintln!("raitta-search rails <extract.osm.pbf> <out.json>");
    eprintln!("raitta-search build <extract.osm.pbf> <out.bin> [overture.jsonl]");
    eprintln!("raitta-search query <index.bin> <text> [lat] [lon]");
    eprintln!("raitta-search serve <index.bin> [address] [state dir]");
    std::process::exit(2)
}
