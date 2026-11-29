# Third-party data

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
