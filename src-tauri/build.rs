fn main() {
    // cubiomes（MIT）：真正的 Minecraft 群系生成算法，种子地图功能依赖它。
    // 只编译需要的源文件，tests.c 有 main() 要排除。
    let mut build = cc::Build::new();
    build
        .include("vendor/cubiomes")
        .warnings(false)
        .flag_if_supported("-Wno-unused-function")
        .flag_if_supported("-Wno-unused-variable")
        .flag_if_supported("-Wno-unused-but-set-variable");
    for name in [
        "biomenoise",
        "biomes",
        "finders",
        "generator",
        "layers",
        "noise",
        "quadbase",
        "util",
        "shim",
    ] {
        build.file(format!("vendor/cubiomes/{}.c", name));
    }
    build.compile("cubiomes");
    println!("cargo:rerun-if-changed=vendor/cubiomes");

    tauri_build::build()
}
