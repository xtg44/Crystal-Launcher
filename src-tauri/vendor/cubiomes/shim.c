/*
 * cubiomes 的 C 薄封装：只暴露「给定版本/维度/种子 → 群系采样」这一条最小接口，
 * 避免在 Rust 侧复刻 Generator 的结构体布局（里面有 union，跨语言不安全）。
 */
#include "generator.h"
#include "util.h"

#include <stdlib.h>

void *seedgen_create(int mc, int dim, unsigned long long seed, unsigned int flags)
{
    Generator *g = (Generator *)calloc(1, sizeof(Generator));
    if (!g)
        return NULL;
    setupGenerator(g, mc, flags);
    applySeed(g, dim, seed);
    return g;
}

void seedgen_free(void *ctx)
{
    free(ctx);
}

/* out 的索引方式：out[iy * sx * sz + iz * sx + ix] */
int seedgen_fill(void *ctx, int scale, int x, int z, int sx, int sz, int y, int sy, int *out)
{
    Range r;
    r.scale = scale;
    r.x = x;
    r.z = z;
    r.sx = sx;
    r.sz = sz;
    r.y = y;
    r.sy = sy;
    return genBiomes((const Generator *)ctx, out, r);
}

int seedgen_biome(void *ctx, int scale, int x, int y, int z)
{
    return getBiomeAt((const Generator *)ctx, scale, x, y, z);
}

/* 1.13+ 返回资源 id 名（如 minecraft:plains），更早的版本返回旧名字 */
const char *seedgen_biome_name(int mc, int id)
{
    return biome2str(mc, id);
}

/* 默认群系配色表：256 * RGB */
void seedgen_palette(unsigned char *out)
{
    initBiomeColors((unsigned char(*)[3])out);
}

int seedgen_str2mc(const char *s)
{
    return str2mc(s);
}

const char *seedgen_mc2str(int mc)
{
    return mc2str(mc);
}
