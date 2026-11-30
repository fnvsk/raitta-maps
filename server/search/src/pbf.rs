use osmpbf::{BlobDecode, BlobReader, PrimitiveBlock};
use rayon::prelude::*;
use std::path::Path;

pub fn scan<T, F>(path: &Path, f: F) -> Vec<T>
where
    T: Send,
    F: Fn(&PrimitiveBlock, &mut Vec<T>) + Sync + Send,
{
    let reader = BlobReader::from_path(path).expect("cannot open the extract");
    reader
        .par_bridge()
        .flat_map_iter(|blob| {
            let mut out = Vec::new();
            if let Ok(blob) = blob {
                if let Ok(BlobDecode::OsmData(block)) = blob.decode() {
                    f(&block, &mut out);
                }
            }
            out
        })
        .collect()
}

pub struct Coords {
    ids: Vec<i64>,
    lat: Vec<i32>,
    lon: Vec<i32>,
}

impl Coords {
    pub fn load(path: &Path, mut ids: Vec<i64>) -> Coords {
        ids.sort_unstable();
        ids.dedup();
        let found: Vec<(u32, i32, i32)> = scan(path, |block, out| {
            for group in block.groups() {
                for node in group.dense_nodes() {
                    if let Ok(i) = ids.binary_search(&node.id()) {
                        out.push((i as u32, node.decimicro_lat(), node.decimicro_lon()));
                    }
                }
                for node in group.nodes() {
                    if let Ok(i) = ids.binary_search(&node.id()) {
                        out.push((i as u32, node.decimicro_lat(), node.decimicro_lon()));
                    }
                }
            }
        });
        let mut lat = vec![i32::MIN; ids.len()];
        let mut lon = vec![i32::MIN; ids.len()];
        for (i, a, o) in found {
            lat[i as usize] = a;
            lon[i as usize] = o;
        }
        Coords { ids, lat, lon }
    }

    pub fn index(&self, id: i64) -> Option<usize> {
        let i = self.ids.binary_search(&id).ok()?;
        (self.lat[i] != i32::MIN).then_some(i)
    }

    pub fn get(&self, id: i64) -> Option<(i32, i32)> {
        self.index(id).map(|i| (self.lat[i], self.lon[i]))
    }

    pub fn at(&self, i: usize) -> (i32, i32) {
        (self.lat[i], self.lon[i])
    }
}
