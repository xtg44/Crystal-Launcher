# Third-party data

## cubiomes（种子地图）

`src-tauri/vendor/cubiomes/` 是 cubiomes 的源码快照，用于在本地还原 Java 版
Minecraft 的群系生成算法（实验室「种子地图」功能）。

- Source: https://github.com/Cubitect/cubiomes
- License: MIT（完整文本见 `src-tauri/vendor/cubiomes/LICENSE`）
- Usage: 通过 `src-tauri/vendor/cubiomes/shim.c` 暴露最小接口，由
  `src-tauri/src/seedmap.rs` 调用；未修改算法本身，只增加了一层封装。

## MC百科 mod names

`src-tauri/resources/mcmod_names.tsv` is a Chinese/English mod-name alias index
derived from MC百科 (mcmod.cn), the largest Chinese Minecraft mod wiki.

- Source: https://www.mcmod.cn/
- License: CC BY-NC-SA 3.0 (https://creativecommons.org/licenses/by-nc-sa/3.0/)
- Snapshot basis: the `WikiEntries` dataset shipped with PCL, used only as a
  data snapshot. No PCL source code is included.
- Usage: local Chinese-name → English-name lookup for Modrinth/CurseForge
  search. The data is not modified beyond normalization into a TSV index.

If you redistribute this project, keep this notice and the MC百科 attribution.
