//! .litematic preview parser.
//!
//! Litematica files are gzip-compressed NBT. We only need the first region's
//! palette and packed block states, so this contains a small, dependency-free
//! NBT reader instead of pulling in a full NBT crate.

use flate2::read::GzDecoder;
use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};

#[allow(dead_code)]
#[derive(Debug, Clone)]
enum Nbt {
    Byte(i8),
    Short(i16),
    Int(i32),
    Long(i64),
    Float(f32),
    Double(f64),
    ByteArray(Vec<u8>),
    String(String),
    List(Vec<Nbt>),
    Compound(HashMap<String, Nbt>),
    IntArray(Vec<i32>),
    LongArray(Vec<i64>),
}

impl Nbt {
    fn compound(&self) -> Option<&HashMap<String, Nbt>> {
        match self {
            Nbt::Compound(v) => Some(v),
            _ => None,
        }
    }
    fn string(&self) -> Option<&str> {
        match self {
            Nbt::String(v) => Some(v),
            _ => None,
        }
    }
    fn int_array(&self) -> Option<&[i32]> {
        match self {
            Nbt::IntArray(v) => Some(v),
            _ => None,
        }
    }
    fn long_array(&self) -> Option<&[i64]> {
        match self {
            Nbt::LongArray(v) => Some(v),
            _ => None,
        }
    }
    fn list(&self) -> Option<&[Nbt]> {
        match self {
            Nbt::List(v) => Some(v),
            _ => None,
        }
    }
}

fn vec3(value: &Nbt) -> Option<[i32; 3]> {
    if let Nbt::IntArray(arr) = value {
        if arr.len() >= 3 {
            return Some([arr[0], arr[1], arr[2]]);
        }
    }
    if let Nbt::Compound(map) = value {
        let x = match map.get("x")? { Nbt::Int(v) => *v, _ => return None };
        let y = match map.get("y")? { Nbt::Int(v) => *v, _ => return None };
        let z = match map.get("z")? { Nbt::Int(v) => *v, _ => return None };
        return Some([x, y, z]);
    }
    None
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }
    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self.pos.checked_add(n).ok_or("NBT 长度溢出")?;
        if end > self.data.len() {
            return Err("NBT 数据不完整".to_string());
        }
        let out = &self.data[self.pos..end];
        self.pos = end;
        Ok(out)
    }
    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }
    fn i8(&mut self) -> Result<i8, String> {
        Ok(self.u8()? as i8)
    }
    fn u16(&mut self) -> Result<u16, String> {
        let b = self.take(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }
    fn i16(&mut self) -> Result<i16, String> {
        Ok(self.u16()? as i16)
    }
    fn i32(&mut self) -> Result<i32, String> {
        let b = self.take(4)?;
        Ok(i32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn i64(&mut self) -> Result<i64, String> {
        let b = self.take(8)?;
        Ok(i64::from_be_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }
    fn f32(&mut self) -> Result<f32, String> {
        Ok(f32::from_bits(self.i32()? as u32))
    }
    fn f64(&mut self) -> Result<f64, String> {
        Ok(f64::from_bits(self.i64()? as u64))
    }
    fn string(&mut self) -> Result<String, String> {
        let len = self.u16()? as usize;
        let bytes = self.take(len)?;
        Ok(String::from_utf8_lossy(bytes).into_owned())
    }
}

fn read_payload(r: &mut Reader<'_>, tag: u8) -> Result<Nbt, String> {
    Ok(match tag {
        1 => Nbt::Byte(r.i8()?),
        2 => Nbt::Short(r.i16()?),
        3 => Nbt::Int(r.i32()?),
        4 => Nbt::Long(r.i64()?),
        5 => Nbt::Float(r.f32()?),
        6 => Nbt::Double(r.f64()?),
        7 => {
            let len = r.i32()?;
            if len < 0 {
                return Err("NBT ByteArray 长度为负".to_string());
            }
            Nbt::ByteArray(r.take(len as usize)?.to_vec())
        }
        8 => Nbt::String(r.string()?),
        9 => {
            let elem = r.u8()?;
            let len = r.i32()?;
            if len < 0 {
                return Err("NBT List 长度为负".to_string());
            }
            let mut v = Vec::with_capacity(len.min(4096) as usize);
            for _ in 0..len {
                if elem == 0 {
                    v.push(Nbt::Byte(0));
                } else {
                    v.push(read_payload(r, elem)?);
                }
            }
            Nbt::List(v)
        }
        10 => {
            let mut map = HashMap::new();
            loop {
                let child = r.u8()?;
                if child == 0 {
                    break;
                }
                let name = r.string()?;
                let value = read_payload(r, child)?;
                map.insert(name, value);
            }
            Nbt::Compound(map)
        }
        11 => {
            let len = r.i32()?;
            if len < 0 {
                return Err("NBT IntArray 长度为负".to_string());
            }
            let mut v = Vec::with_capacity(len.min(4096) as usize);
            for _ in 0..len {
                v.push(r.i32()?);
            }
            Nbt::IntArray(v)
        }
        12 => {
            let len = r.i32()?;
            if len < 0 {
                return Err("NBT LongArray 长度为负".to_string());
            }
            let mut v = Vec::with_capacity(len.min(4096) as usize);
            for _ in 0..len {
                v.push(r.i64()?);
            }
            Nbt::LongArray(v)
        }
        _ => return Err(format!("不支持的 NBT 标签类型: {}", tag)),
    })
}

fn read_root(data: &[u8]) -> Result<HashMap<String, Nbt>, String> {
    let mut r = Reader::new(data);
    let tag = r.u8()?;
    if tag != 10 {
        return Err("不是 NBT 根 Compound".to_string());
    }
    let _name = r.string()?;
    match read_payload(&mut r, 10)? {
        Nbt::Compound(map) => Ok(map),
        _ => Err("NBT 根不是 Compound".to_string()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LitematicaPreview {
    pub name: String,
    pub author: String,
    pub description: String,
    pub size: [i32; 3],
    pub region_count: usize,
    pub palette_size: usize,
    pub block_count: u64,
    pub width: i32,
    pub height: i32,
    pub pixels: Vec<u32>,
    pub blocks: Vec<BlockCount>,
    pub palette: Vec<String>,
    pub palette_properties: Vec<HashMap<String, String>>,
    pub voxels: Vec<Voxel>,
    pub voxel_stride: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockCount {
    pub name: String,
    pub count: u64,
    pub color: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Voxel {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub color: u32,
    pub block: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockTextures {
    pub top: String,
    pub side: String,
    pub bottom: String,
}

fn clean_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '§' {
            chars.next();
        } else if c == '\n' || c == '\r' {
            out.push(' ');
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

fn is_air(name: &str) -> bool {
    matches!(
        name.strip_prefix("minecraft:").unwrap_or(name),
        "air" | "cave_air" | "void_air" | "structure_void"
    )
}

fn rgb(r: u8, g: u8, b: u8, a: u8) -> u32 {
    ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
}

fn block_color(name: &str) -> u32 {
    let n = name.strip_prefix("minecraft:").unwrap_or(name);
    // Stairs/slabs/walls/fences inherit the base material's swatch.
    for suffix in ["_stairs", "_slab", "_wall", "_fence", "_fence_gate", "_door", "_trapdoor"] {
        if let Some(base) = n.strip_suffix(suffix) {
            let base = match base {
                "oak" | "spruce" | "birch" | "jungle" | "acacia" | "dark_oak" | "mangrove" | "cherry" => format!("{base}_planks"),
                _ => base.to_string(),
            };
            return block_color(&base);
        }
    }
    let c = match n {
        "redstone_wire" => (220, 30, 20, 255),
        "redstone_torch" | "redstone_wall_torch" => (190, 30, 20, 255),
        "repeater" | "comparator" => (120, 120, 120, 255),
        "air" | "cave_air" | "void_air" | "structure_void" | "barrier" | "light" => return 0,
        "grass_block" | "grass" => (106, 153, 74, 255),
        "dirt" | "coarse_dirt" | "rooted_dirt" | "mud" => (138, 90, 59, 255),
        "podzol" | "mycelium" => (103, 82, 49, 255),
        "stone" | "smooth_stone" => (138, 138, 138, 255),
        "cobblestone" | "mossy_cobblestone" => (119, 119, 119, 255),
        "andesite" => (160, 160, 160, 255),
        "diorite" => (207, 207, 207, 255),
        "granite" => (154, 106, 89, 255),
        "deepslate" | "cobbled_deepslate" | "tuff" => (78, 78, 84, 255),
        "sand" | "sandstone" | "smooth_sandstone" => (216, 205, 154, 255),
        "red_sand" | "red_sandstone" => (188, 105, 52, 255),
        "gravel" => (130, 126, 122, 255),
        "clay" => (159, 164, 177, 255),
        "snow" | "snow_block" | "powder_snow" => (242, 247, 250, 255),
        "ice" | "packed_ice" | "blue_ice" => (155, 190, 232, 230),
        "water" => (55, 112, 201, 220),
        "lava" => (226, 103, 31, 255),
        "netherrack" => (111, 54, 52, 255),
        "soul_sand" | "soul_soil" => (82, 61, 48, 255),
        "basalt" | "blackstone" => (62, 57, 65, 255),
        "end_stone" => (219, 222, 158, 255),
        "obsidian" => (23, 20, 33, 255),
        "bedrock" => (45, 45, 45, 255),
        "oak_log" | "spruce_log" | "birch_log" | "jungle_log" | "acacia_log" | "dark_oak_log" | "mangrove_log" | "cherry_log" => (107, 79, 50, 255),
        "oak_planks" | "spruce_planks" | "birch_planks" | "jungle_planks" | "acacia_planks" | "dark_oak_planks" | "mangrove_planks" | "cherry_planks" => (181, 139, 90, 255),
        "oak_leaves" | "spruce_leaves" | "birch_leaves" | "jungle_leaves" | "acacia_leaves" | "dark_oak_leaves" | "mangrove_leaves" | "cherry_leaves" | "azalea_leaves" => (77, 124, 59, 235),
        "glass" | "glass_pane" | "tinted_glass" => (207, 232, 240, 155),
        "bricks" | "brick" => (150, 77, 62, 255),
        "terracotta" => (152, 94, 67, 255),
        "white_wool" | "white_concrete" | "white_terracotta" => (233, 236, 236, 255),
        "black_wool" | "black_concrete" => (25, 25, 30, 255),
        "red_wool" | "red_concrete" => (161, 39, 34, 255),
        "orange_wool" | "orange_concrete" => (240, 118, 19, 255),
        "yellow_wool" | "yellow_concrete" => (248, 198, 39, 255),
        "lime_wool" | "lime_concrete" => (112, 185, 25, 255),
        "green_wool" | "green_concrete" => (84, 109, 27, 255),
        "cyan_wool" | "cyan_concrete" => (21, 137, 145, 255),
        "light_blue_wool" | "light_blue_concrete" => (58, 175, 217, 255),
        "blue_wool" | "blue_concrete" => (53, 57, 157, 255),
        "purple_wool" | "purple_concrete" => (121, 42, 172, 255),
        "magenta_wool" | "magenta_concrete" => (189, 68, 179, 255),
        "pink_wool" | "pink_concrete" => (238, 141, 172, 255),
        "brown_wool" | "brown_concrete" => (114, 71, 40, 255),
        "gray_wool" | "gray_concrete" => (62, 68, 71, 255),
        "light_gray_wool" | "light_gray_concrete" => (142, 142, 134, 255),
        "copper_block" | "oxidized_copper" | "weathered_copper" => (192, 107, 79, 255),
        "gold_block" => (246, 208, 61, 255),
        "iron_block" => (220, 220, 220, 255),
        "diamond_block" => (98, 219, 214, 255),
        "emerald_block" => (42, 203, 87, 255),
        "netherite_block" => (68, 64, 64, 255),
        "sculk" | "sculk_catalyst" | "sculk_shrieker" => (20, 48, 53, 255),
        "amethyst_block" => (132, 97, 186, 255),
        _ => {
            // Stable muted fallback for modded / unknown blocks.
            let mut h: u32 = 2166136261;
            for b in n.bytes() {
                h ^= b as u32;
                h = h.wrapping_mul(16777619);
            }
            let r = 80 + (h & 0x7f) as u8;
            let g = 80 + ((h >> 8) & 0x7f) as u8;
            let b = 80 + ((h >> 16) & 0x7f) as u8;
            (r, g, b, 255)
        }
    };
    rgb(c.0, c.1, c.2, c.3)
}

fn packed_value(longs: &[i64], bits: u32, index: usize) -> Option<u64> {
    if bits == 0 || bits > 32 {
        return None;
    }
    let bit_index = (index as u64).checked_mul(bits as u64)?;
    let long_index = (bit_index / 64) as usize;
    let offset = (bit_index % 64) as u32;
    if long_index >= longs.len() {
        return None;
    }
    let mut value = (longs[long_index] as u64) >> offset;
    if offset + bits > 64 {
        if long_index + 1 >= longs.len() {
            return None;
        }
        value |= (longs[long_index + 1] as u64) << (64 - offset);
    }
    let mask = if bits == 64 { u64::MAX } else { (1u64 << bits) - 1 };
    Some(value & mask)
}

pub fn parse(path: &Path) -> Result<LitematicaPreview, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("读取投影文件失败: {}", e))?;
    let raw = if bytes.starts_with(&[0x1f, 0x8b]) {
        let mut decoder = GzDecoder::new(bytes.as_slice());
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .map_err(|e| format!("解压投影文件失败: {}", e))?;
        out
    } else {
        bytes
    };
    let root = read_root(&raw)?;

    let metadata = root.get("Metadata").and_then(|v| v.compound());
    let regions = root.get("Regions").and_then(|v| v.compound());
    let region_count = regions.map(|r| r.len()).unwrap_or(0);
    let fallback_name = path
        .file_stem()
        .and_then(|v| v.to_str())
        .unwrap_or("未命名投影")
        .to_string();

    let name = metadata
        .and_then(|m| m.get("Name"))
        .and_then(|v| v.string())
        .map(clean_text)
        .filter(|v| !v.is_empty())
        .unwrap_or(fallback_name.clone());
    let author = metadata
        .and_then(|m| m.get("Author"))
        .and_then(|v| v.string())
        .map(clean_text)
        .unwrap_or_default();
    let description = metadata
        .and_then(|m| m.get("Description"))
        .and_then(|v| v.string())
        .map(clean_text)
        .unwrap_or_default();

    let mut chosen: Option<(&String, &HashMap<String, Nbt>, i64)> = None;
    if let Some(regions) = regions {
        for (region_name, value) in regions {
            let Some(compound) = value.compound() else { continue };
            if !compound.contains_key("BlockStates") || !compound.contains_key("BlockStatePalette") {
                continue;
            }
            let volume = compound
                .get("Size")
                .and_then(vec3)
                .map(|arr| {
                    (arr[0].abs() as i64)
                        .saturating_mul(arr[1].abs() as i64)
                        .saturating_mul(arr[2].abs() as i64)
                })
                .unwrap_or(0);
            // 多区域结构里，第一个区域可能是空的占位区域；选体积最大的主区域。
            if chosen.as_ref().map(|(_, _, best)| volume > *best).unwrap_or(true) {
                chosen = Some((region_name, compound, volume));
            }
        }
    }
    let Some((region_name, region, _)) = chosen else {
        return Err("投影里没有可读取的区域（缺少 BlockStates / BlockStatePalette）".to_string());
    };
    let _ = region_name;

    let palette_entries: Vec<(String, HashMap<String, String>)> = region
        .get("BlockStatePalette")
        .and_then(|v| v.list())
        .map(|list| {
            list.iter()
                .filter_map(|entry| {
                    let compound = entry.compound()?;
                    let name = compound
                        .get("Name")
                        .and_then(|v| v.string())
                        .map(|s| s.to_string())?;
                    let mut props = HashMap::new();
                    if let Some(properties) = compound.get("Properties").and_then(|v| v.compound()) {
                        for (key, value) in properties {
                            if let Some(value) = value.string() {
                                props.insert(key.clone(), value.to_string());
                            }
                        }
                    }
                    Some((name, props))
                })
                .collect()
        })
        .unwrap_or_default();
    if palette_entries.is_empty() {
        return Err("投影的方块调色板为空".to_string());
    }
    let palette: Vec<String> = palette_entries.iter().map(|(name, _)| name.clone()).collect();
    let palette_properties: Vec<HashMap<String, String>> =
        palette_entries.into_iter().map(|(_, props)| props).collect();

    let mut size = [1i32, 1, 1];
    if let Some(arr) = region.get("Size").and_then(vec3) {
        size = [arr[0].abs().max(1), arr[1].abs().max(1), arr[2].abs().max(1)];
    }
    let block_states = region
        .get("BlockStates")
        .and_then(|v| v.long_array())
        .unwrap_or(&[]);

    let palette_len = palette.len();
    let mut bits = 2u32;
    while bits < 32 && (1u64 << bits) < palette_len as u64 {
        bits += 1;
    }
    let total_entries = (size[0] as u64)
        .saturating_mul(size[1] as u64)
        .saturating_mul(size[2] as u64);
    let mut block_count = 0u64;
    let mut counts = vec![0u64; palette_len];
    for i in 0..total_entries {
        if let Some(idx) = packed_value(block_states, bits, i as usize) {
            let idx = idx as usize;
            if idx < palette_len && !is_air(&palette[idx]) {
                block_count += 1;
                counts[idx] += 1;
            }
        }
    }

    // Full block-name counts. Different block states of the same block are
    // merged so the list reads as "smooth_stone_slab 199", not six rows.
    let mut by_name: HashMap<String, u64> = HashMap::new();
    for (idx, &count) in counts.iter().enumerate() {
        if count == 0 {
            continue;
        }
        let name = palette[idx]
            .strip_prefix("minecraft:")
            .unwrap_or(&palette[idx])
            .to_string();
        *by_name.entry(name).or_default() += count;
    }
    let mut blocks: Vec<BlockCount> = by_name
        .into_iter()
        .map(|(name, count)| BlockCount {
            color: block_color(&name),
            name,
            count,
        })
        .collect();
    blocks.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));

    // 3D voxels are capped; the list above always keeps the full counts.
    const MAX_VOXELS: u64 = 80_000;
    let voxel_stride = if block_count > MAX_VOXELS {
        ((block_count + MAX_VOXELS - 1) / MAX_VOXELS) as u32
    } else {
        1
    };
    let mut voxels = Vec::with_capacity(block_count.min(MAX_VOXELS) as usize);
    let mut seen = 0u64;
    if voxel_stride == 1 {
        for i in 0..total_entries {
            if let Some(idx) = packed_value(block_states, bits, i as usize) {
                let idx = idx as usize;
                if idx >= palette_len || is_air(&palette[idx]) {
                    continue;
                }
                let i = i as i32;
                let sx = size[0];
                let sz = size[2];
                voxels.push(Voxel {
                    x: i % sx,
                    y: i / (sx * sz),
                    z: (i / sx) % sz,
                    color: block_color(&palette[idx]),
                    block: idx,
                });
            }
        }
    } else {
        for i in 0..total_entries {
            if let Some(idx) = packed_value(block_states, bits, i as usize) {
                let idx = idx as usize;
                if idx >= palette_len || is_air(&palette[idx]) {
                    continue;
                }
                if seen % voxel_stride as u64 == 0 {
                    let i = i as i32;
                    let sx = size[0];
                    let sz = size[2];
                    voxels.push(Voxel {
                        x: i % sx,
                        y: i / (sx * sz),
                        z: (i / sx) % sz,
                        color: block_color(&palette[idx]),
                        block: idx,
                    });
                }
                seen += 1;
            }
        }
    }

    // Keep JSON small and the preview readable: cap the longer side at 256.
    let max_side = 256i32;
    let step = ((size[0].max(size[2]) as f64) / max_side as f64).ceil().max(1.0) as i32;
    let width = (size[0] + step - 1) / step;
    let height = (size[2] + step - 1) / step;
    let mut pixels = vec![0u32; (width * height) as usize];
    for pz in 0..height {
        let z = (pz * step).min(size[2] - 1);
        for px in 0..width {
            let x = (px * step).min(size[0] - 1);
            let mut color = 0u32;
            for y in (0..size[1]).rev() {
                let index = (x + z * size[0] + y * size[0] * size[2]) as usize;
                let Some(block) = packed_value(block_states, bits, index) else {
                    continue;
                };
                let block = block as usize;
                if block >= palette_len || is_air(&palette[block]) {
                    continue;
                }
                let c = block_color(&palette[block]);
                if c != 0 {
                    color = c;
                    break;
                }
            }
            pixels[(pz * width + px) as usize] = color;
        }
    }

    Ok(LitematicaPreview {
        name,
        author,
        description,
        size,
        region_count,
        palette_size: palette_len,
        block_count,
        width,
        height,
        pixels,
        blocks,
        palette,
        palette_properties,
        voxels,
        voxel_stride,
    })
}


pub fn find_client_jar(game_dir: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(game_dir.join("versions")).ok()?;
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let jar = path.join(format!(
            "{}.jar",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("")
        ));
        if !jar.is_file() {
            continue;
        }
        let modified = std::fs::metadata(&jar)
            .and_then(|m| m.modified())
            .unwrap_or(std::time::UNIX_EPOCH);
        if best.as_ref().map(|(t, _)| modified > *t).unwrap_or(true) {
            best = Some((modified, jar));
        }
    }
    best.map(|(_, p)| p)
}

fn texture_candidates(name: &str) -> Vec<String> {
    let n = name.strip_prefix("minecraft:").unwrap_or(name);
    let mut out = Vec::new();
    let mut push = |s: String| {
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    };
    push(n.to_string());
    // Beds/signs/etc. use a completely different texture family.
    if let Some(base) = n.strip_suffix("_bed") {
        push(format!("{base}_wool"));
    }
    for suffix in ["_wall_sign", "_hanging_sign", "_sign"] {
        if let Some(base) = n.strip_suffix(suffix) {
            push(format!("{base}_planks"));
            push(base.to_string());
        }
    }
    // Stairs/slabs/walls/etc. use their base material texture.
    for suffix in [
        "_stairs", "_slab", "_wall", "_fence", "_fence_gate", "_door", "_trapdoor",
        "_button", "_pressure_plate", "_sign", "_hanging_sign",
    ] {
        if let Some(base) = n.strip_suffix(suffix) {
            push(base.to_string());
            // Brick walls/stairs are named stone_brick but the texture is stone_bricks.
            let plural = match base {
                "stone_brick" => Some("stone_bricks"),
                "brick" => Some("bricks"),
                "nether_brick" => Some("nether_bricks"),
                "red_nether_brick" => Some("red_nether_bricks"),
                "end_stone_brick" => Some("end_stone_bricks"),
                "deepslate_brick" => Some("deepslate_bricks"),
                "mud_brick" => Some("mud_bricks"),
                "tuff_brick" => Some("tuff_bricks"),
                "resin_brick" => Some("resin_bricks"),
                _ => None,
            };
            if let Some(p) = plural {
                push(p.to_string());
            }
            push(format!("{base}_planks"));
            break;
        }
    }
    if n.starts_with("oak_") || n.starts_with("spruce_") || n.starts_with("birch_") || n.starts_with("jungle_") || n.starts_with("acacia_") || n.starts_with("dark_oak_") || n.starts_with("mangrove_") || n.starts_with("cherry_") {
        push(n.to_string());
    }
    if n.ends_with("_chest") {
        push("chest".to_string());
    }
    if n == "hopper" {
        push("hopper_outside".to_string());
    }
    if n == "lightning_rod" {
        push("lightning_rod".to_string());
    }
    if n.ends_with("_block") {
        push(n.trim_end_matches("_block").to_string());
    }
    out
}

fn resolve_parts(name: &str) -> (Vec<String>, Vec<String>, Vec<String>) {
    let n = name.strip_prefix("minecraft:").unwrap_or(name);
    let candidates = texture_candidates(n);
    let mut top = Vec::new();
    let mut side = Vec::new();
    let mut bottom = Vec::new();
    match n {
        "grass_block" => {
            top.push("grass_block_top".to_string());
            side.push("grass_block_side".to_string());
            bottom.push("dirt".to_string());
        }
        "podzol" => {
            top.push("podzol_top".to_string());
            side.push("podzol_side".to_string());
            bottom.push("dirt".to_string());
        }
        "mycelium" => {
            top.push("mycelium_top".to_string());
            side.push("mycelium_side".to_string());
            bottom.push("dirt".to_string());
        }
        "farmland" => {
            top.push("farmland".to_string());
            side.push("dirt".to_string());
            bottom.push("dirt".to_string());
        }
        "dirt_path" | "grass_path" => {
            top.push("dirt_path_top".to_string());
            side.push("dirt_path_side".to_string());
            bottom.push("dirt".to_string());
        }
        "water" => {
            top.push("water_still".to_string());
            side.push("water_flow".to_string());
            bottom.push("water_still".to_string());
        }
        "lava" => {
            top.push("lava_still".to_string());
            side.push("lava_flow".to_string());
            bottom.push("lava_still".to_string());
        }
        "redstone_wire" => {
            top.push("redstone_dust_dot".to_string());
            side.push("redstone_dust_dot".to_string());
            bottom.push("redstone_dust_dot".to_string());
        }
        "redstone_torch" | "redstone_wall_torch" => {
            top.push("redstone_torch".to_string());
            side.push("redstone_torch".to_string());
            bottom.push("redstone_torch".to_string());
        }
        "repeater" => {
            top.push("repeater".to_string());
            side.push("stone".to_string());
            bottom.push("stone".to_string());
        }
        "comparator" => {
            top.push("comparator".to_string());
            side.push("stone".to_string());
            bottom.push("stone".to_string());
        }
        "rail" | "powered_rail" | "detector_rail" | "activator_rail" => {
            top.push(n.to_string());
            side.push(n.to_string());
            bottom.push(n.to_string());
        }
        _ if n.ends_with("_log") || n.ends_with("_wood") || n.ends_with("_stem") || n.ends_with("_hyphae") => {
            top.push(format!("{n}_top"));
            side.push(n.to_string());
            bottom.push(format!("{n}_top"));
        }
        _ => {
            side = candidates.clone();
            top = candidates.clone();
            bottom = candidates.clone();
        }
    }
    if top.is_empty() {
        top = candidates.clone();
    }
    if side.is_empty() {
        side = candidates.clone();
    }
    if bottom.is_empty() {
        bottom = candidates.clone();
    }
    (top, side, bottom)
}

enum TextureSource {
    Jar(zip::ZipArchive<std::fs::File>),
}

fn png_data_url(bytes: &[u8]) -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:image/png;base64,{}", b64)
}

fn read_png_from_zip(zip: &mut zip::ZipArchive<std::fs::File>, texture: &str) -> Option<String> {
    for dir in ["assets/minecraft/textures/block", "assets/minecraft/textures/blocks"] {
        let path = format!("{}/{}.png", dir, texture);
        let Ok(mut file) = zip.by_name(&path) else {
            continue;
        };
        let mut bytes = Vec::new();
        if file.read_to_end(&mut bytes).is_err() || bytes.is_empty() {
            continue;
        }
        return Some(png_data_url(&bytes));
    }
    None
}


/// Reads vanilla block textures from the user's own installed client jar.
/// Missing textures are returned empty and the renderer falls back to colors.
pub fn load_block_textures(jar_path: &Path, names: &[String]) -> HashMap<String, BlockTextures> {
    let mut out = HashMap::new();
    let mut source = std::fs::File::open(jar_path)
        .ok()
        .and_then(|file| zip::ZipArchive::new(file).ok())
        .map(TextureSource::Jar);
    let Some(source) = source.as_mut() else {
        return out;
    };
    let mut cache: HashMap<String, Option<String>> = HashMap::new();
    for name in names {
        let (top, side, bottom) = resolve_parts(name);
        let mut pick = |candidates: &[String], cache: &mut HashMap<String, Option<String>>, source: &mut TextureSource| -> String {
            for texture in candidates {
                let entry = cache
                    .entry(texture.clone())
                    .or_insert_with(|| match source {
                        TextureSource::Jar(zip) => read_png_from_zip(zip, texture),
                    });
                if let Some(url) = entry {
                    return url.clone();
                }
            }
            String::new()
        };
        let top_url = pick(&top, &mut cache, source);
        let side_url = pick(&side, &mut cache, source);
        let bottom_url = pick(&bottom, &mut cache, source);
        out.insert(
            name.clone(),
            BlockTextures {
                top: top_url,
                side: side_url,
                bottom: bottom_url,
            },
        );
    }
    out
}
