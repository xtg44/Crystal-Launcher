//! Reads vanilla blockstates / models from a user-selected client jar.
//! Only the subset needed by the schematic preview is implemented: variants,
//! multipart conditions, parent models, elements and face textures.

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;

#[derive(Deserialize)]
pub struct BlockStateInput {
    pub name: String,
    #[serde(default)]
    pub properties: HashMap<String, String>,
}

#[derive(Serialize, Clone)]
pub struct ModelFace {
    pub texture: String,
}

#[derive(Serialize, Clone)]
pub struct ModelElement {
    pub from: [f32; 3],
    pub to: [f32; 3],
    pub faces: HashMap<String, ModelFace>,
}

#[derive(Serialize, Clone)]
pub struct BlockModel {
    pub elements: Vec<ModelElement>,
}

struct Loader {
    zip: zip::ZipArchive<std::fs::File>,
    json_cache: HashMap<String, Option<Value>>,
    texture_cache: HashMap<String, Option<String>>,
}

impl Loader {
    fn json(&mut self, path: &str) -> Option<Value> {
        if let Some(cached) = self.json_cache.get(path) {
            return cached.clone();
        }
        let mut text = String::new();
        let value = self
            .zip
            .by_name(path)
            .ok()
            .and_then(|mut f| f.read_to_string(&mut text).ok())
            .and_then(|_| serde_json::from_str(&text).ok());
        self.json_cache.insert(path.to_string(), value.clone());
        value
    }

    fn texture(&mut self, path: &str) -> Option<String> {
        if let Some(cached) = self.texture_cache.get(path) {
            return cached.clone();
        }
        let clean = path
            .strip_prefix("minecraft:")
            .unwrap_or(path)
            .trim_start_matches('/');
        let candidates = if clean.contains('/') {
            vec![format!("assets/minecraft/textures/{}.png", clean)]
        } else {
            vec![
                format!("assets/minecraft/textures/block/{}.png", clean),
                format!("assets/minecraft/textures/blocks/{}.png", clean),
            ]
        };
        let mut result = None;
        for candidate in candidates {
            let Ok(mut file) = self.zip.by_name(&candidate) else {
                continue;
            };
            let mut bytes = Vec::new();
            if file.read_to_end(&mut bytes).is_ok() && !bytes.is_empty() {
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                result = Some(format!("data:image/png;base64,{}", b64));
                break;
            }
        }
        self.texture_cache.insert(path.to_string(), result.clone());
        result
    }
}

fn matches_condition(props: &HashMap<String, String>, condition: &Value) -> bool {
    let Some(condition) = condition.as_object() else {
        return true;
    };
    if let Some(or) = condition.get("OR").and_then(|v| v.as_array()) {
        return or.iter().any(|c| matches_condition(props, c));
    }
    for (key, expected) in condition {
        let Some(expected) = expected.as_str() else { continue };
        let Some(actual) = props.get(key) else { return false };
        if !expected.split('|').any(|v| v == actual) {
            return false;
        }
    }
    true
}

fn models_from_value(value: &Value) -> Vec<String> {
    let mut out = Vec::new();
    match value {
        Value::String(s) => out.push(s.clone()),
        Value::Array(items) => {
            for item in items {
                if let Some(model) = item.get("model").and_then(|v| v.as_str()) {
                    out.push(model.to_string());
                }
            }
        }
        Value::Object(obj) => {
            if let Some(model) = obj.get("model").and_then(|v| v.as_str()) {
                out.push(model.to_string());
            }
        }
        _ => {}
    }
    out
}

fn pick_variant<'a>(variants: &'a serde_json::Map<String, Value>, props: &HashMap<String, String>) -> Option<&'a Value> {
    let mut best: Option<(usize, &Value)> = None;
    for (key, value) in variants {
        if key.is_empty() {
            if best.is_none() {
                best = Some((0, value));
            }
            continue;
        }
        let mut ok = true;
        let mut conditions = 0;
        for part in key.split(',') {
            let Some((k, v)) = part.split_once('=') else {
                ok = false;
                break;
            };
            conditions += 1;
            if props.get(k).map(|s| s == v).unwrap_or(false) == false {
                ok = false;
                break;
            }
        }
        if ok && best.as_ref().map(|(n, _)| conditions > *n).unwrap_or(true) {
            best = Some((conditions, value));
        }
    }
    best.map(|(_, v)| v)
}

fn model_ids(blockstate: &Value, props: &HashMap<String, String>) -> Vec<String> {
    if let Some(variants) = blockstate.get("variants").and_then(|v| v.as_object()) {
        return pick_variant(variants, props)
            .map(models_from_value)
            .unwrap_or_default();
    }
    if let Some(parts) = blockstate.get("multipart").and_then(|v| v.as_array()) {
        let mut out = Vec::new();
        for part in parts {
            let matches = part
                .get("when")
                .map(|when| matches_condition(props, when))
                .unwrap_or(true);
            if !matches {
                continue;
            }
            if let Some(apply) = part.get("apply") {
                out.extend(models_from_value(apply));
            }
        }
        return out;
    }
    Vec::new()
}

fn model_path(id: &str) -> String {
    let clean = id.strip_prefix("minecraft:").unwrap_or(id);
    format!("assets/minecraft/models/{}.json", clean)
}

fn resolve_texture_ref(
    value: &str,
    textures: &HashMap<String, String>,
    depth: usize,
) -> Option<String> {
    if depth > 8 {
        return None;
    }
    if let Some(key) = value.strip_prefix('#') {
        let next = textures.get(key)?;
        return resolve_texture_ref(next, textures, depth + 1);
    }
    Some(value.to_string())
}

fn collect_model(
    loader: &mut Loader,
    id: &str,
    depth: usize,
    elements: &mut Vec<Value>,
    textures: &mut HashMap<String, String>,
) {
    if depth > 12 {
        return;
    }
    let Some(json) = loader.json(&model_path(id)) else {
        return;
    };
    if let Some(parent) = json.get("parent").and_then(|v| v.as_str()) {
        collect_model(loader, parent, depth + 1, elements, textures);
    }
    if let Some(tex) = json.get("textures").and_then(|v| v.as_object()) {
        for (key, value) in tex {
            if let Some(value) = value.as_str() {
                textures.insert(key.clone(), value.to_string());
            }
        }
    }
    if let Some(arr) = json.get("elements").and_then(|v| v.as_array()) {
        elements.clear();
        elements.extend(arr.iter().cloned());
    }
}

fn build_model(loader: &mut Loader, ids: &[String]) -> Option<BlockModel> {
    let mut raw_elements = Vec::new();
    let mut textures = HashMap::new();
    for id in ids {
        collect_model(loader, id, 0, &mut raw_elements, &mut textures);
    }
    if raw_elements.is_empty() {
        return None;
    }
    let mut elements = Vec::new();
    for element in raw_elements {
        let from = element.get("from")?.as_array()?;
        let to = element.get("to")?.as_array()?;
        if from.len() < 3 || to.len() < 3 {
            continue;
        }
        let mut faces = HashMap::new();
        if let Some(face_map) = element.get("faces").and_then(|v| v.as_object()) {
            for (face_name, face) in face_map {
                let Some(texture_ref) = face.get("texture").and_then(|v| v.as_str()) else {
                    continue;
                };
                let Some(path) = resolve_texture_ref(texture_ref, &textures, 0) else {
                    continue;
                };
                if let Some(url) = loader.texture(&path) {
                    faces.insert(face_name.clone(), ModelFace { texture: url });
                }
            }
        }
        if faces.is_empty() {
            continue;
        }
        elements.push(ModelElement {
            from: [
                from[0].as_f64().unwrap_or(0.0) as f32,
                from[1].as_f64().unwrap_or(0.0) as f32,
                from[2].as_f64().unwrap_or(0.0) as f32,
            ],
            to: [
                to[0].as_f64().unwrap_or(16.0) as f32,
                to[1].as_f64().unwrap_or(16.0) as f32,
                to[2].as_f64().unwrap_or(16.0) as f32,
            ],
            faces,
        });
    }
    if elements.is_empty() {
        None
    } else {
        Some(BlockModel { elements })
    }
}

pub fn load_models(jar_path: &Path, states: &[BlockStateInput]) -> Vec<Option<BlockModel>> {
    let Ok(file) = std::fs::File::open(jar_path) else {
        return vec![None; states.len()];
    };
    let Ok(zip) = zip::ZipArchive::new(file) else {
        return vec![None; states.len()];
    };
    let mut loader = Loader {
        zip,
        json_cache: HashMap::new(),
        texture_cache: HashMap::new(),
    };
    states
        .iter()
        .map(|state| {
            let name = state.name.strip_prefix("minecraft:").unwrap_or(&state.name);
            let mut ids = Vec::new();
            if let Some(blockstate) = loader.json(&format!("assets/minecraft/blockstates/{}.json", name)) {
                ids = model_ids(&blockstate, &state.properties);
            }
            if ids.is_empty() {
                ids.push(format!("block/{}", name));
            }
            build_model(&mut loader, &ids)
        })
        .collect()
}
