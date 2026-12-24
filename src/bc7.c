/**
 * Packs pictures into BC7, for bc7.ts, which says what that is. `npm run packer` makes bc7.wasm of this.
 *
 * Each block of 4 by 4 pixels is stored in one of eight ways, called modes, of which this uses four. Mode 6
 * has 16 steps along the line between two colours, which is exact for one colour and very close for two with
 * a soft edge. The others split the block in two, each part with a line of its own, for where a road, its
 * verge and the ground meet. All 16 pixels, and both parts, are worked out side by side.
 */
#include <stdint.h>
#include <wasm_simd128.h>

#define EXPORT(name) __attribute__((export_name(#name))) name
#define EACH(i, n) for (int i = 0; i < (n); i++)
typedef v128_t V;

typedef struct {
  /** What says which mode it is, and how many bits that takes. */
  int start, length;
  /** How many bits each end has for each channel, and which channels. */
  int bits, channels;
  /** One more bit, the lowest, is common to the channels of an end, or of both ends. */
  int shared;
  /** Bits for the step of each pixel. */
  int fine;
  /** How far along the line each step is, of 64, for one part and then the other. */
  uint8_t steps[16];
} Mode;
static const Mode WHOLE = {64, 7, 7, 4, 0, 4, {0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64}};
static const Mode SPLIT[2] = {
  {2, 2, 6, 3, 1, 3, {0, 9, 18, 27, 37, 46, 55, 64, 0, 9, 18, 27, 37, 46, 55, 64}},
  {8, 4, 7, 3, 0, 2, {0, 21, 43, 64, 0, 21, 43, 64}},
};
static const Mode SPLIT_CLEAR = {128, 8, 5, 4, 0, 2, {0, 21, 43, 64, 0, 21, 43, 64}};

/** The ways to split a block, with a bit for each pixel that is in the second part. */
static const uint16_t PARTS[64] = {
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
  0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
  0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
  0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22};
/** The pixel of the second part whose step is stored with a bit less, for each. In the first it is always pixel 0. */
static const uint8_t ANCHORS[64] = {
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
  15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15};
#define TRIED 4 // ways of splitting to try in full, of those that look best
#define FINE_ENOUGH (16 * 4 * 2 * 2) // squared error of a block that is not worth improving: 2 of 255 off, or so
#define ROUNDS 4 // times to move the ends of a line to suit the steps along it
#define FAR 1e30f

static inline int sum(V v) {
  v = wasm_i32x4_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1));
  return wasm_i32x4_extract_lane(wasm_i32x4_add(v, wasm_i32x4_shuffle(v, v, 1, 0, 3, 2)), 0);
}
static inline float sumf(V v) {
  v = wasm_f32x4_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1));
  return wasm_f32x4_extract_lane(wasm_f32x4_add(v, wasm_i32x4_shuffle(v, v, 1, 0, 3, 2)), 0);
}
static inline V pick(V yes, V no, V mask) { return wasm_v128_bitselect(yes, no, mask); }
static inline V clamped(V v) { return wasm_f32x4_min(wasm_f32x4_max(v, wasm_f32x4_const_splat(0)), wasm_f32x4_const_splat(255)); }

/* The block being packed. */

/** Its pixels as 16-bit numbers: red and green of four at a time, blue and alpha of four, and each channel of eight. */
static V rg[4], ba[4], plane[4][2];

/** Sums over some of the pixels: of each channel, of its square, and of red-green, red-blue, green-blue and then red, green and blue with alpha. */
typedef struct { V one, square, cross, clear; int n; } Sums;
static Sums all, rows[4][16]; // of any of the four pixels in a row

static inline Sums plus(Sums a, Sums b) {
  return (Sums){wasm_i32x4_add(a.one, b.one), wasm_i32x4_add(a.square, b.square), wasm_i32x4_add(a.cross, b.cross), wasm_i32x4_add(a.clear, b.clear), a.n + b.n};
}
static inline Sums less(Sums a, Sums b) {
  return (Sums){wasm_i32x4_sub(a.one, b.one), wasm_i32x4_sub(a.square, b.square), wasm_i32x4_sub(a.cross, b.cross), wasm_i32x4_sub(a.clear, b.clear), a.n - b.n};
}
static inline Sums second(int part) {
  return plus(plus(rows[0][part & 15], rows[1][part >> 4 & 15]), plus(rows[2][part >> 8 & 15], rows[3][part >> 12]));
}

static void add_up(const uint8_t *block) {
  EACH(j, 4) {
    rows[j][0] = (Sums){0};
    EACH(i, 4) {
      const uint8_t *p = block + (j * 4 + i) * 4;
      V v = wasm_i32x4_make(p[0], p[1], p[2], p[3]);
      Sums *one = &rows[j][1 << i];
      one->one = v;
      one->square = wasm_i32x4_mul(v, v);
      one->cross = wasm_i32x4_mul(wasm_i32x4_shuffle(v, v, 0, 0, 1, 1), wasm_i32x4_make(p[1], p[2], p[2], 0));
      one->clear = wasm_i32x4_mul(v, wasm_i32x4_make(p[3], p[3], p[3], 0));
      one->n = 1;
      for (int k = 1; k < 1 << i; k++) rows[j][k | 1 << i] = plus(rows[j][k], *one);
    }
  }
  all = second(0xffff);
}

/** How they are spread about their middle, times their number: along each channel, and between them. */
typedef struct { V along, cross, clear; } Spread;
static inline Spread spread(const Sums *s) {
  V n = wasm_i32x4_splat(s->n), v = s->one;
  return (Spread){
    wasm_f32x4_convert_i32x4(wasm_i32x4_sub(wasm_i32x4_mul(n, s->square), wasm_i32x4_mul(v, v))),
    wasm_f32x4_convert_i32x4(wasm_i32x4_sub(wasm_i32x4_mul(n, s->cross), wasm_i32x4_mul(wasm_i32x4_shuffle(v, v, 0, 0, 1, 3), wasm_i32x4_shuffle(v, wasm_i32x4_const_splat(0), 1, 2, 2, 4)))),
    wasm_f32x4_convert_i32x4(wasm_i32x4_sub(wasm_i32x4_mul(n, s->clear), wasm_i32x4_mul(wasm_i32x4_shuffle(v, wasm_i32x4_const_splat(0), 0, 1, 2, 4), wasm_i32x4_shuffle(v, v, 3, 3, 3, 3)))),
  };
}

/** About how far some pixels are, in all, from the line they are nearest to. Never more than they are. */
static inline float scatter(const Sums *s) {
  Spread it = spread(s);
  V twice = wasm_f32x4_add(wasm_f32x4_mul(it.cross, it.cross), wasm_f32x4_mul(it.clear, it.clear));
  V size = wasm_f32x4_add(wasm_f32x4_mul(it.along, it.along), wasm_f32x4_add(twice, twice));
  float off = sumf(it.along) - __builtin_sqrtf(sumf(size));
  return off > 0 ? off / s->n : 0;
}

/** The way that line runs. All 0 if they are of one colour. */
static V axis_of(const Sums *s) {
  Spread it = spread(s);
  float all = sumf(it.along);
  if (all <= 0) return wasm_f32x4_const_splat(0);
  V scale = wasm_f32x4_splat(1 / all);
  float d[4], c[4], a[4];
  wasm_v128_store(d, wasm_f32x4_mul(it.along, scale));
  wasm_v128_store(c, wasm_f32x4_mul(it.cross, scale));
  wasm_v128_store(a, wasm_f32x4_mul(it.clear, scale));
  V m[4] = {wasm_f32x4_make(d[0], c[0], c[1], a[0]), wasm_f32x4_make(c[0], d[1], c[2], a[1]), wasm_f32x4_make(c[1], c[2], d[2], a[2]), wasm_f32x4_make(a[0], a[1], a[2], d[3])};
  int most = 0;
  EACH(k, 4) if (d[k] > d[most]) most = k;
  V v = m[most];
  EACH(turn, 5) {
    V to = wasm_f32x4_mul(m[0], wasm_i32x4_shuffle(v, v, 0, 0, 0, 0));
    to = wasm_f32x4_add(to, wasm_f32x4_mul(m[1], wasm_i32x4_shuffle(v, v, 1, 1, 1, 1)));
    to = wasm_f32x4_add(to, wasm_f32x4_mul(m[2], wasm_i32x4_shuffle(v, v, 2, 2, 2, 2)));
    v = wasm_f32x4_add(to, wasm_f32x4_mul(m[3], wasm_i32x4_shuffle(v, v, 3, 3, 3, 3)));
  }
  return wasm_f32x4_div(v, wasm_f32x4_splat(__builtin_sqrtf(sumf(wasm_f32x4_mul(v, v)))));
}

/* Which pixels are in the second part: as four 32-bit masks, and one of bytes. */
static V later[4], later8;
static Sums part_sums[2];

static void divide(int part) {
  EACH(j, 4) later[j] = wasm_i32x4_ne(wasm_v128_and(wasm_i32x4_splat(part >> j * 4), wasm_i32x4_const(1, 2, 4, 8)), wasm_i32x4_const_splat(0));
  later8 = wasm_i8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(later[0], later[1]), wasm_i16x8_narrow_i32x4(later[2], later[3]));
  part_sums[1] = second(part);
  part_sums[0] = less(all, part_sums[1]);
}

/** Two channels of a colour, over and over, to multiply with those of the pixels. */
static inline V twos(V colour, int from) {
  return from ? wasm_i16x8_shuffle(colour, colour, 4, 6, 4, 6, 4, 6, 4, 6) : wasm_i16x8_shuffle(colour, colour, 0, 2, 0, 2, 0, 2, 0, 2);
}

/** The ends of the line through each part: the furthest that any of its pixels are along it. */
static void ends_of(int parts, V *a, V *b) {
  const float UNIT = 8192;
  V way[2], on_rg[2], on_ba[2], low[2], high[2];
  EACH(s, 2) {
    way[s] = s < parts ? axis_of(&part_sums[s]) : wasm_f32x4_const_splat(0);
    V whole = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_mul(way[s], wasm_f32x4_splat(UNIT))));
    on_rg[s] = twos(whole, 0);
    on_ba[s] = twos(whole, 1);
    low[s] = wasm_i32x4_const_splat(INT32_MAX);
    high[s] = wasm_i32x4_const_splat(INT32_MIN);
  }
  EACH(j, 4) {
    V t = wasm_i32x4_add(wasm_i32x4_dot_i16x8(rg[j], pick(on_rg[1], on_rg[0], later[j])), wasm_i32x4_dot_i16x8(ba[j], pick(on_ba[1], on_ba[0], later[j])));
    low[0] = wasm_i32x4_min(low[0], pick(wasm_i32x4_const_splat(INT32_MAX), t, later[j]));
    high[0] = wasm_i32x4_max(high[0], pick(wasm_i32x4_const_splat(INT32_MIN), t, later[j]));
    low[1] = wasm_i32x4_min(low[1], pick(t, wasm_i32x4_const_splat(INT32_MAX), later[j]));
    high[1] = wasm_i32x4_max(high[1], pick(t, wasm_i32x4_const_splat(INT32_MIN), later[j]));
  }
  EACH(s, parts) {
    V mean = wasm_f32x4_div(wasm_f32x4_convert_i32x4(part_sums[s].one), wasm_f32x4_splat(part_sums[s].n));
    float middle = sumf(wasm_f32x4_mul(mean, way[s]));
    int l[4], h[4], least, most;
    wasm_v128_store(l, low[s]);
    wasm_v128_store(h, high[s]);
    least = l[0], most = h[0];
    EACH(k, 4) {
      if (l[k] < least) least = l[k];
      if (h[k] > most) most = h[k];
    }
    a[s] = clamped(wasm_f32x4_add(mean, wasm_f32x4_mul(way[s], wasm_f32x4_splat(least / UNIT - middle))));
    b[s] = clamped(wasm_f32x4_add(mean, wasm_f32x4_mul(way[s], wasm_f32x4_splat(most / UNIT - middle))));
  }
}

/** Ends as stored, with the lowest bit in place, a step for each pixel, and how far off each part is. */
typedef struct { V from[2], to[2], steps; float error[2]; } Fit;

/** The nearest that can be stored to an end, given its lowest bit. */
static inline V settle(V end, int low, const Mode *mode) {
  V v = wasm_f32x4_mul(end, wasm_f32x4_splat(((2 << mode->bits) - 1) / 255.0f));
  v = wasm_f32x4_floor(wasm_f32x4_add(wasm_f32x4_mul(wasm_f32x4_sub(v, wasm_f32x4_splat(low)), wasm_f32x4_const_splat(0.5f)), wasm_f32x4_const_splat(0.5f)));
  V whole = wasm_i32x4_min(wasm_i32x4_max(wasm_i32x4_trunc_sat_f32x4(v), wasm_i32x4_const_splat(0)), wasm_i32x4_splat((1 << mode->bits) - 1));
  return wasm_v128_or(wasm_i32x4_shl(whole, 1), wasm_i32x4_splat(low));
}

/** What is made of a stored value when it is read. */
static inline V read(V value, const Mode *mode) {
  if (mode->bits < 7) value = wasm_v128_or(wasm_i32x4_shl(value, 7 - mode->bits), wasm_u32x4_shr(value, 2 * mode->bits - 6));
  return mode->channels < 4 ? wasm_i32x4_replace_lane(value, 3, 255) : value;
}

/** How far off each pixel is, given the colour it gets. */
static inline void differ(const V *colours, V which, V *off) {
  V c[4];
  EACH(k, 4) c[k] = wasm_i8x16_swizzle(colours[k], which);
  EACH(h, 2) {
    V x = h ? wasm_i8x16_shuffle(c[0], c[1], 8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31) : wasm_i8x16_shuffle(c[0], c[1], 0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23);
    V y = h ? wasm_i8x16_shuffle(c[2], c[3], 8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31) : wasm_i8x16_shuffle(c[2], c[3], 0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23);
    V p = wasm_i16x8_sub(wasm_u16x8_extend_low_u8x16(x), rg[h * 2]), q = wasm_i16x8_sub(wasm_u16x8_extend_low_u8x16(y), ba[h * 2]);
    off[h * 2] = wasm_i32x4_add(wasm_i32x4_dot_i16x8(p, p), wasm_i32x4_dot_i16x8(q, q));
    p = wasm_i16x8_sub(wasm_u16x8_extend_high_u8x16(x), rg[h * 2 + 1]), q = wasm_i16x8_sub(wasm_u16x8_extend_high_u8x16(y), ba[h * 2 + 1]);
    off[h * 2 + 1] = wasm_i32x4_add(wasm_i32x4_dot_i16x8(p, p), wasm_i32x4_dot_i16x8(q, q));
  }
}

/** Choose the nearest step for each pixel, and add up how far off they are. */
static void measure(int parts, const Mode *mode, Fit *it) {
  const int last = (1 << mode->fine) - 1;
  V from[2], to[2], way_rg[2], way_ba[2], base[2], scale[2];
  EACH(s, 2) {
    const int k = s < parts ? s : 0;
    from[s] = read(it->from[k], mode);
    to[s] = read(it->to[k], mode);
    V way = wasm_i32x4_sub(to[s], from[s]);
    way_rg[s] = twos(way, 0);
    way_ba[s] = twos(way, 1);
    base[s] = wasm_i32x4_splat(sum(wasm_i32x4_mul(way, from[s])));
    int length = sum(wasm_i32x4_mul(way, way));
    scale[s] = wasm_f32x4_splat(length ? (float)last / length : 0);
  }
  // The colour at each step, those of the first part and then of the second.
  V steps = wasm_v128_load(mode->steps), near = wasm_u16x8_extend_low_u8x16(steps), far = wasm_u16x8_extend_high_u8x16(steps), colours[4];
  int f[2][4], t[2][4];
  EACH(s, 2) {
    wasm_v128_store(f[s], from[s]);
    wasm_v128_store(t[s], wasm_i32x4_sub(to[s], from[s]));
  }
  EACH(c, 4) {
    V f0 = wasm_i16x8_splat(f[0][c]), f1 = wasm_i16x8_splat(f[1][c]), t0 = wasm_i16x8_splat(t[0][c]), t1 = wasm_i16x8_splat(t[1][c]);
    if (mode->fine == 2) {
      f0 = wasm_i64x2_shuffle(f0, f1, 0, 2);
      t0 = wasm_i64x2_shuffle(t0, t1, 0, 2);
    }
    const V half = wasm_i16x8_const_splat(32);
    V low = wasm_i16x8_add(wasm_i16x8_add(wasm_i16x8_shl(f0, 6), wasm_i16x8_mul(near, t0)), half);
    V high = wasm_i16x8_add(wasm_i16x8_add(wasm_i16x8_shl(f1, 6), wasm_i16x8_mul(far, t1)), half);
    colours[c] = wasm_u8x16_narrow_i16x8(wasm_i16x8_shr(low, 6), wasm_i16x8_shr(high, 6));
  }
  // The steps are all but even, so it is one of those either side of how far along the line this is.
  V below[4], off[4], other[4];
  EACH(j, 4) {
    V along = wasm_i32x4_add(wasm_i32x4_dot_i16x8(rg[j], pick(way_rg[1], way_rg[0], later[j])), wasm_i32x4_dot_i16x8(ba[j], pick(way_ba[1], way_ba[0], later[j])));
    along = wasm_i32x4_sub(along, pick(base[1], base[0], later[j]));
    V at = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_mul(wasm_f32x4_convert_i32x4(along), pick(scale[1], scale[0], later[j])));
    below[j] = wasm_i32x4_min(wasm_i32x4_max(at, wasm_i32x4_const_splat(0)), wasm_i32x4_splat(last - 1));
  }
  V step = wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(below[0], below[1]), wasm_i16x8_narrow_i32x4(below[2], below[3]));
  V which = wasm_i8x16_add(step, wasm_v128_and(later8, wasm_i8x16_splat(last + 1)));
  differ(colours, which, off);
  differ(colours, wasm_i8x16_add(which, wasm_i8x16_const_splat(1)), other);
  V up[4], one = wasm_i32x4_const_splat(0), two = one;
  EACH(j, 4) {
    up[j] = wasm_i32x4_lt(other[j], off[j]);
    V least = wasm_i32x4_min(other[j], off[j]);
    one = wasm_i32x4_add(one, wasm_v128_andnot(least, later[j]));
    two = wasm_i32x4_add(two, wasm_v128_and(least, later[j]));
  }
  // A mask is -1, so taking it away adds 1.
  it->steps = wasm_i8x16_sub(step, wasm_i8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(up[0], up[1]), wasm_i16x8_narrow_i32x4(up[2], up[3])));
  it->error[0] = sum(one);
  it->error[1] = sum(two);
}

/** The ends that would do best for the steps chosen. False if any would. */
static int improve(int s, const Mode *mode, V steps, V *a, V *b) {
  V t = wasm_i8x16_swizzle(wasm_v128_load(mode->steps), steps);
  t = s ? wasm_v128_and(t, later8) : wasm_v128_andnot(t, later8);
  V low = wasm_u16x8_extend_low_u8x16(t), high = wasm_u16x8_extend_high_u8x16(t);
  const V ones = wasm_i16x8_const_splat(1);
  int64_t n = part_sums[s].n, to = sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, ones), wasm_i32x4_dot_i16x8(high, ones)));
  int64_t bb = sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, low), wasm_i32x4_dot_i16x8(high, high)));
  int64_t ab = 64 * to - bb, aa = 4096 * n - 128 * to + bb, size = aa * bb - ab * ab;
  if (size < 17) return 0;
  V q = wasm_i32x4_make(
    sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, plane[0][0]), wasm_i32x4_dot_i16x8(high, plane[0][1]))),
    sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, plane[1][0]), wasm_i32x4_dot_i16x8(high, plane[1][1]))),
    sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, plane[2][0]), wasm_i32x4_dot_i16x8(high, plane[2][1]))),
    sum(wasm_i32x4_add(wasm_i32x4_dot_i16x8(low, plane[3][0]), wasm_i32x4_dot_i16x8(high, plane[3][1]))));
  V p = wasm_f32x4_convert_i32x4(wasm_i32x4_sub(wasm_i32x4_shl(part_sums[s].one, 6), q));
  q = wasm_f32x4_convert_i32x4(q);
  V scale = wasm_f32x4_splat(64.0f / size), faa = wasm_f32x4_splat(aa), fab = wasm_f32x4_splat(ab), fbb = wasm_f32x4_splat(bb);
  *a = clamped(wasm_f32x4_mul(wasm_f32x4_sub(wasm_f32x4_mul(p, fbb), wasm_f32x4_mul(q, fab)), scale));
  *b = clamped(wasm_f32x4_mul(wasm_f32x4_sub(wasm_f32x4_mul(q, faa), wasm_f32x4_mul(p, fab)), scale));
  return 1;
}

/** Fit a line to each part, given its ends, and move them to suit the steps along it. */
static void fit(int parts, const Mode *mode, V *a, V *b, Fit *best) {
  int going[2] = {1, parts > 1};
  best->error[0] = FAR;
  best->error[1] = parts > 1 ? FAR : 0;
  best->steps = wasm_i8x16_const_splat(0);
  EACH(round, ROUNDS) {
    // Every choice of the shared bits.
    float least[2] = {FAR, FAR};
    EACH(low, 4) {
      if (mode->shared && (low == 1 || low == 2)) continue;
      Fit it;
      EACH(s, parts) {
        it.from[s] = settle(a[s], low & 1, mode);
        it.to[s] = settle(b[s], low >> 1, mode);
      }
      measure(parts, mode, &it);
      EACH(s, parts) {
        if (it.error[s] < least[s]) least[s] = it.error[s];
        if (it.error[s] >= best->error[s]) continue;
        best->error[s] = it.error[s];
        best->from[s] = it.from[s];
        best->to[s] = it.to[s];
        best->steps = s ? pick(it.steps, best->steps, later8) : pick(best->steps, it.steps, later8);
      }
    }
    if (round == ROUNDS - 1) return;
    EACH(s, parts) if (going[s]) going[s] = best->error[s] > 0 && least[s] <= best->error[s] && improve(s, mode, best->steps, &a[s], &b[s]);
    if (!going[0] && !going[1]) return;
  }
}

/* Writing it out. */
static uint64_t words[2];
static int filled;
static inline void put(uint64_t value, int bits) {
  const int word = filled >> 6, shift = filled & 63;
  words[word] |= value << shift;
  if (shift + bits > 64) words[word + 1] |= value >> (64 - shift);
  filled += bits;
}

/** Write out the ends and the steps. The step of each anchor lacks its highest bit, so has to be in the lower half. */
static void write(const Fit *it, int parts, const Mode *mode, int part) {
  const int last = (1 << mode->fine) - 1, split = parts > 1 ? PARTS[part] : 0, anchors[2] = {0, parts > 1 ? ANCHORS[part] : 0};
  uint8_t steps[16];
  int ends[4][4], turn[2];
  wasm_v128_store(steps, it->steps);
  put(mode->start, mode->length);
  if (parts > 1) put(part, 6);
  EACH(s, parts) {
    turn[s] = steps[anchors[s]] > last >> 1;
    wasm_v128_store(ends[s * 2 + turn[s]], it->from[s]);
    wasm_v128_store(ends[s * 2 + !turn[s]], it->to[s]);
  }
  EACH(c, mode->channels) EACH(e, parts * 2) put(ends[e][c] >> 1, mode->bits);
  EACH(e, parts * 2) if (!mode->shared || !(e & 1)) put(ends[e][0] & 1, 1);
  EACH(i, 16) {
    const int s = split >> i & 1;
    put(turn[s] ? last - steps[i] : steps[i], anchors[s] == i ? mode->fine - 1 : mode->fine);
  }
}

/** One colour. The ends either side of it meet it exactly at the seventh step, unless it has both a 0 and a 255. */
static void even(const uint8_t *colour, Fit *it) {
  const int odd = colour[0] && colour[1] && colour[2] && colour[3];
  int from[4], to[4];
  EACH(c, 4) {
    const int v = colour[c], on = (v & 1) == odd;
    from[c] = on ? v : v ? v - 1 : 1;
    to[c] = on ? v : v < 255 ? v + 1 : 254;
  }
  it->from[0] = wasm_v128_load(from);
  it->to[0] = wasm_v128_load(to);
  it->steps = wasm_i8x16_const_splat(7);
}

static void pack(const uint8_t *block) {
  words[0] = words[1] = 0;
  filled = 0;
  Fit whole, best, it;
  V first = wasm_v128_load32_splat(block), same = wasm_i8x16_const_splat(-1), solid = same;
  EACH(j, 4) {
    V v = wasm_v128_load(block + j * 16);
    same = wasm_v128_and(same, wasm_i32x4_eq(v, first));
    solid = wasm_v128_and(solid, v);
    V pairs = wasm_i8x16_shuffle(v, v, 0, 1, 4, 5, 8, 9, 12, 13, 2, 3, 6, 7, 10, 11, 14, 15);
    rg[j] = wasm_u16x8_extend_low_u8x16(pairs);
    ba[j] = wasm_u16x8_extend_high_u8x16(pairs);
  }
  if (wasm_i32x4_all_true(same)) {
    even(block, &whole);
    write(&whole, 1, &WHOLE, 0);
    return;
  }
  EACH(h, 2) {
    plane[0][h] = wasm_i16x8_shuffle(rg[h * 2], rg[h * 2 + 1], 0, 2, 4, 6, 8, 10, 12, 14);
    plane[1][h] = wasm_i16x8_shuffle(rg[h * 2], rg[h * 2 + 1], 1, 3, 5, 7, 9, 11, 13, 15);
    plane[2][h] = wasm_i16x8_shuffle(ba[h * 2], ba[h * 2 + 1], 0, 2, 4, 6, 8, 10, 12, 14);
    plane[3][h] = wasm_i16x8_shuffle(ba[h * 2], ba[h * 2 + 1], 1, 3, 5, 7, 9, 11, 13, 15);
  }
  add_up(block);
  V a[2], b[2];
  divide(0);
  ends_of(1, a, b);
  fit(1, &WHOLE, a, b, &whole);
  if (whole.error[0] <= FINE_ENOUGH) {
    write(&whole, 1, &WHOLE, 0);
    return;
  }

  // Store it in two parts, if that comes closer.
  int likely[TRIED];
  float rough[TRIED], least = whole.error[0];
  EACH(k, TRIED) rough[k] = FAR;
  EACH(p, 64) {
    Sums two = second(PARTS[p]), one = less(all, two);
    float off = scatter(&two);
    if (off >= rough[TRIED - 1]) continue;
    off += scatter(&one);
    if (off >= rough[TRIED - 1]) continue;
    int k = TRIED - 1;
    for (; k && rough[k - 1] > off; k--) rough[k] = rough[k - 1], likely[k] = likely[k - 1];
    rough[k] = off;
    likely[k] = p;
  }
  // Alpha is 255 throughout if every bit of it is on.
  const int clear = wasm_i8x16_bitmask(wasm_i8x16_eq(solid, wasm_i8x16_const_splat(-1))) & 0x8888 ^ 0x8888;
  const Mode *modes = clear ? &SPLIT_CLEAR : SPLIT, *mode = 0;
  int part = 0;
  EACH(k, TRIED) {
    if (rough[k] >= least) break;
    divide(PARTS[likely[k]]);
    V from[2], to[2];
    ends_of(2, from, to);
    EACH(m, clear ? 1 : 2) {
      a[0] = from[0], a[1] = from[1], b[0] = to[0], b[1] = to[1];
      fit(2, &modes[m], a, b, &it);
      if (it.error[0] + it.error[1] >= least) continue;
      least = it.error[0] + it.error[1];
      best = it;
      mode = &modes[m];
      part = likely[k];
    }
  }
  if (mode) write(&best, 2, mode, part);
  else write(&whole, 1, &WHOLE, 0);
}

/* The picture. */

/** Brightness of each sRGB value, and back again in fine steps. bc7.ts fills these in. */
static float linear[256];
static uint8_t encoded[65536];
static uint8_t *bytes, *out;
static float *light;
static int side, level, row;
extern uint8_t __heap_base;

float *EXPORT(brightness)(void) { return linear; }
uint8_t *EXPORT(shades)(void) { return encoded; }

/** Make room for a square picture. Returns where to put it, as it comes from a canvas. 0 if there is no memory left. */
uint8_t *EXPORT(room)(int pixels) {
  side = pixels;
  bytes = (uint8_t *)(((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15);
  light = (float *)(bytes + side * side * 4);
  out = (uint8_t *)(light + side * side);
  // The smaller versions take a third as much again, and a block each for the last two.
  uintptr_t end = (uintptr_t)out + side * side / 3 * 4 + 64;
  int pages = (end + 65535) / 65536 - __builtin_wasm_memory_size(0);
  if (pages > 0 && __builtin_wasm_memory_grow(0, pages) == (unsigned long)-1) return 0;
  return bytes;
}

/** Turn it the right way up for a texture, with alpha multiplied in. Returns where it will be packed to. */
uint8_t *EXPORT(begin)(void) {
  EACH(y, side / 2) {
    uint32_t *up = (uint32_t *)bytes + y * side, *down = (uint32_t *)bytes + (side - 1 - y) * side;
    for (int x = 0; x < side; x += 4) {
      V a = wasm_v128_load(up + x);
      wasm_v128_store(up + x, wasm_v128_load(down + x));
      wasm_v128_store(down + x, a);
    }
  }
  for (uint8_t *p = bytes; p < bytes + side * side * 4; p += 4) if (p[3] != 255) EACH(c, 3) p[c] = (p[c] * p[3] * 2 + 255) / 510;
  level = row = 0;
  return out;
}

/** Average each four pixels, as light rather than as numbers. Each lands no later than those it is made of, so it can go over them. */
static void halve(int s) {
  float *to = light;
  uint8_t *shown = bytes;
  EACH(y, s) EACH(x, s) {
    const int i = (y * 4 * s + x * 2) * 4, across = s * 8;
    V v;
    if (level == 1) {
      const uint8_t *p = bytes + i, *q = p + across;
#define LIT(p) wasm_f32x4_make(linear[(p)[0]], linear[(p)[1]], linear[(p)[2]], (p)[3] / 255.0f)
      v = wasm_f32x4_add(wasm_f32x4_add(LIT(p), LIT(p + 4)), wasm_f32x4_add(LIT(q), LIT(q + 4)));
    } else {
      const float *p = light + i, *q = p + across;
      v = wasm_f32x4_add(wasm_f32x4_add(wasm_v128_load(p), wasm_v128_load(p + 4)), wasm_f32x4_add(wasm_v128_load(q), wasm_v128_load(q + 4)));
    }
    v = wasm_f32x4_mul(v, wasm_f32x4_const_splat(0.25f));
    wasm_v128_store(to, v);
    V k = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_add(wasm_f32x4_mul(v, wasm_f32x4_const(65535, 65535, 65535, 255)), wasm_f32x4_const_splat(0.5f)));
    shown[0] = encoded[wasm_i32x4_extract_lane(k, 0) & 65535];
    shown[1] = encoded[wasm_i32x4_extract_lane(k, 1) & 65535];
    shown[2] = encoded[wasm_i32x4_extract_lane(k, 2) & 65535];
    shown[3] = wasm_i32x4_extract_lane(k, 3);
    to += 4;
    shown += 4;
  }
}

/** Pack the next row of blocks. Returns 0 once the picture and all its smaller versions are done. */
int EXPORT(next)(void) {
  const int s = side >> level, across = s > 4 ? s / 4 : 1;
  uint32_t block[16];
  EACH(u, across) {
    if (s < 4) EACH(i, 16) block[i] = ((uint32_t *)bytes)[(i / 4 < s ? i / 4 : s - 1) * s + (i % 4 < s ? i % 4 : s - 1)];
    else EACH(j, 4) wasm_v128_store(block + j * 4, wasm_v128_load((uint32_t *)bytes + (row * 4 + j) * s + u * 4));
    pack((uint8_t *)block);
    *(uint64_t *)out = words[0];
    ((uint64_t *)out)[1] = words[1];
    out += 16;
  }
  if (++row < across) return 1;
  row = 0;
  if (s == 1) return 0;
  level++;
  halve(side >> level);
  return 1;
}
