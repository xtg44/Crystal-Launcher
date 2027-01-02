//! 种子地图：把 cubiomes（MIT，还原 Java 版群系生成算法的 C 库）包成 Tauri 命令。
//!
//! 用途：输入种子 + 游戏版本，得到该世界真实的群系分布（2D 平面图 / 3D 体素图）。
//! 这里不做任何「估算」或噪声近似 —— 群系结果与游戏内一致，但**不是**方块级地形。

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::os::raw::{c_char, c_int, c_uchar, c_ulonglong, c_void};

extern "C" {
    fn seedgen_create(mc: c_int, dim: c_int, seed: c_ulonglong, flags: u32) -> *mut c_void;
    fn seedgen_free(ctx: *mut c_void);
    fn seedgen_fill(
        ctx: *mut c_void,
        scale: c_int,
        x: c_int,
        z: c_int,
        sx: c_int,
        sz: c_int,
        y: c_int,
        sy: c_int,
        out: *mut c_int,
    ) -> c_int;
    fn seedgen_biome_name(mc: c_int, id: c_int) -> *const c_char;
    fn seedgen_palette(out: *mut c_uchar);
    fn seedgen_str2mc(s: *const c_char) -> c_int;
}

/// 界面上可选的版本（cubiomes 只保证每个大版本的最新补丁是准确的）
pub const SUPPORTED_VERSIONS: &[&str] = &[
    "1.21", "1.20", "1.19.4", "1.19", "1.18", "1.17", "1.16.5", "1.15.2", "1.14.4", "1.13.2",
    "1.12.2", "1.8.9", "1.7.10", "1.6.4",
];

/// 1.18 起群系是三维的，采样时需要指定高度；更早版本忽略 y
fn has_3d_biomes(version: &str) -> bool {
    let mut it = version.split('.');
    let major: i32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor: i32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor) >= (1, 18)
}

pub struct SeedGen {
    ctx: *mut c_void,
}

impl SeedGen {
    pub fn new(version: &str, dimension: i32, seed: u64) -> Result<Self, String> {
        let mc = version_to_mc(version)
            .ok_or_else(|| format!("不支持的版本：{version}"))?;
        let ctx = unsafe { seedgen_create(mc, dimension, seed as c_ulonglong, 0) };
        if ctx.is_null() {
            return Err("初始化群系生成器失败".to_string());
        }
        Ok(Self { ctx })
    }

    /// 采样一片二维区域，坐标为方块坐标；scale 为每个采样点代表的方块数（4/16/64/256）
    fn fill(
        &self,
        scale: i32,
        x: i32,
        z: i32,
        sx: i32,
        sz: i32,
        y: i32,
        sy: i32,
    ) -> Result<Vec<i32>, String> {
        let mut out = vec![0i32; (sx * sz * sy.max(1)) as usize];
        let ret = unsafe {
            seedgen_fill(
                self.ctx,
                scale,
                x,
                z,
                sx,
                sz,
                y,
                sy,
                out.as_mut_ptr(),
            )
        };
        if ret != 0 {
            return Err(format!("群系采样失败（code {ret}）"));
        }
        Ok(out)
    }
}

impl Drop for SeedGen {
    fn drop(&mut self) {
        unsafe { seedgen_free(self.ctx) }
    }
}

/// 把 "1.21.4" 这类完整版本号收敛到 cubiomes 认识的写法（逐级去尾部）
fn version_to_mc(version: &str) -> Option<i32> {
    let v = version.trim();
    let mut candidates: Vec<String> = vec![v.to_string()];
    let mut parts: Vec<&str> = v.split('.').collect();
    while parts.len() > 1 {
        parts.pop();
        candidates.push(parts.join("."));
    }
    for c in candidates {
        if let Ok(cs) = std::ffi::CString::new(c.clone()) {
            let mc = unsafe { seedgen_str2mc(cs.as_ptr()) };
            if mc >= 0 {
                return Some(mc);
            }
        }
    }
    None
}

/// Minecraft 的种子解析规则：能当整数就当整数，否则用 Java 的 String.hashCode()
pub fn parse_seed(input: &str) -> u64 {
    let s = input.trim();
    if s.is_empty() {
        return 0;
    }
    if let Ok(v) = s.parse::<i64>() {
        return v as u64;
    }
    let mut h: i32 = 0;
    for unit in s.encode_utf16() {
        h = h.wrapping_mul(31).wrapping_add(unit as i32);
    }
    h as i64 as u64
}

fn palette() -> Vec<[u8; 3]> {
    let mut raw = vec![0u8; 256 * 3];
    unsafe { seedgen_palette(raw.as_mut_ptr()) };
    raw.chunks(3)
        .map(|c| [c[0], c[1], c[2]])
        .collect::<Vec<_>>()
}

/// 只收集本次结果里出现过的群系名，避免把 256 条全塞给前端
fn names_for(mc: c_int, biomes: &[i32]) -> HashMap<i32, String> {
    let mut seen = std::collections::HashSet::new();
    let mut map = HashMap::new();
    for &id in biomes {
        if id < 0 || !seen.insert(id) {
            continue;
        }
        let name = unsafe {
            let p = seedgen_biome_name(mc, id);
            if p.is_null() {
                None
            } else {
                std::ffi::CStr::from_ptr(p).to_str().ok().map(|s| s.to_string())
            }
        };
        map.insert(id, name.unwrap_or_else(|| format!("biome_{id}")));
    }
    map
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedMapRequest {
    pub seed: String,
    pub version: String,
    #[serde(default)]
    pub dimension: i32,
    #[serde(default)]
    pub center_x: i32,
    #[serde(default)]
    pub center_z: i32,
    /// 每边的采样点数（横向）
    #[serde(default = "default_size")]
    pub size_x: i32,
    /// 纵向采样点数，缺省跟随 size_x（二维图按视口长宽比采样，避免只铺中间一块）
    #[serde(default = "default_size")]
    pub size_z: i32,
    /// 每个采样点代表的方块数（4/16/64）
    #[serde(default = "default_step")]
    pub step: i32,
}

fn default_size() -> i32 {
    160
}
fn default_step() -> i32 {
    4
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedMapResult {
    pub width: i32,
    pub height: i32,
    /// 采样步长（方块/像素）
    pub step: i32,
    /// 左上角对应的方块坐标
    pub origin_x: i32,
    pub origin_z: i32,
    pub seed_value: String,
    /// 行优先：z * width + x
    pub biomes: Vec<i32>,
    pub palette: Vec<[u8; 3]>,
    pub names: HashMap<i32, String>,
}

pub fn generate_map(req: &SeedMapRequest) -> Result<SeedMapResult, String> {
    let mc = version_to_mc(&req.version).ok_or_else(|| format!("不支持的版本：{}", req.version))?;
    let step = match req.step {
        1 | 4 | 16 | 64 | 256 => req.step,
        _ => 4,
    };
    let size_x = req.size_x.clamp(16, 1024);
    let size_z = req.size_z.clamp(16, 1024);
    let seed = parse_seed(&req.seed);

    let gen = SeedGen::new(&req.version, req.dimension, seed)?;

    // 采样区域以中心点为准，对齐到采样网格
    let half_x = size_x * step / 2;
    let half_z = size_z * step / 2;
    let origin_x = ((req.center_x - half_x) / step) * step;
    let origin_z = ((req.center_z - half_z) / step) * step;

    let scale = step;
    let x0 = origin_x / scale;
    let z0 = origin_z / scale;

    // 1.18+ 需要指定取样高度（取海平面附近），更早的版本会忽略 y
    let y = if has_3d_biomes(&req.version) { 63 / 4 } else { 63 };

    let biomes = gen.fill(scale, x0, z0, size_x, size_z, y, 1)?;

    Ok(SeedMapResult {
        width: size_x,
        height: size_z,
        step,
        origin_x,
        origin_z,
        seed_value: seed.to_string(),
        palette: palette(),
        names: names_for(mc, &biomes),
        biomes,
    })
}

#[tauri::command]
pub async fn seed_map_generate(req: SeedMapRequest) -> Result<SeedMapResult, String> {
    tokio::task::spawn_blocking(move || generate_map(&req))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn seed_map_versions() -> Vec<&'static str> {
    SUPPORTED_VERSIONS.to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(version: &str) -> SeedMapRequest {
        SeedMapRequest {
            seed: "1".to_string(),
            version: version.to_string(),
            dimension: 0,
            center_x: 0,
            center_z: 0,
            size_x: 64,
            size_z: 64,
            step: 4,
        }
    }

    #[test]
    fn text_seed_matches_java_hashcode() {
        // Java: "hello".hashCode() == 99162322
        assert_eq!(parse_seed("hello"), 99162322u64);
        assert_eq!(parse_seed("  -42 "), (-42i64) as u64);
    }

    #[test]
    fn modern_version_produces_biome_grid() {
        let r = generate_map(&req("1.21")).unwrap();
        assert_eq!(r.biomes.len(), 64 * 64);
        assert!(r.names.len() > 1, "应出现多种群系");
    }

    #[test]
    fn legacy_version_produces_biome_grid() {
        let r = generate_map(&req("1.12.2")).unwrap();
        assert_eq!(r.biomes.len(), 64 * 64);
    }

    #[test]
    fn non_square_request_is_honoured() {
        let mut r = req("1.21");
        r.size_x = 128;
        r.size_z = 64;
        let m = generate_map(&r).unwrap();
        assert_eq!((m.width, m.height), (128, 64));
        assert_eq!(m.biomes.len(), 128 * 64);
    }
}
