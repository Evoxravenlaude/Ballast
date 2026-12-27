// Sculpts a cloud and stores how it catches light: four grey panels (left light, right light, top light, cover).
// The website relights them for any sun. gcc -O3 -march=native -ffast-math -fopenmp bake.c -lm -o bake
// usage: bake <shape> <width> <height> <slices> <out.raw> [seed] [field.f32]
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define N 128
static float *W4, *W8, *W16, *PF;
static uint32_t rs = 1;
static float rnd(void) { rs = rs * 1664525u + 1013904223u; return (rs >> 8) / 16777216.f; }
static float cl(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static float ss(float a, float b, float x) { x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
static float *worley(int c) { // rounded bumps: 1 at a cell's heart, 0 between cells. Tiles.
  float *p = malloc(sizeof(float) * 3 * c * c * c), *o = malloc(sizeof(float) * N * N * N);
  for (int i = 0; i < 3 * c * c * c; i++) p[i] = rnd();
#pragma omp parallel for
  for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
    float fx = (float)x / N * c, fy = (float)y / N * c, fz = (float)z / N * c, m = 9; int ix = fx, iy = fy, iz = fz;
    for (int k = -1; k < 2; k++) for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) {
      int a = ix + i, b = iy + j, d = iz + k; float *q = p + 3 * (((d + c) % c) * c * c + ((b + c) % c) * c + (a + c) % c);
      float dx = a + q[0] - fx, dy = b + q[1] - fy, dz = d + q[2] - fz, e = dx * dx + dy * dy + dz * dz; if (e < m) m = e; }
    o[(z * N + y) * N + x] = cl(1 - sqrtf(m), 0, 1); }
  free(p); return o; }
static float *perlin(void) { // tiling value fbm, 0..1
  float *o = calloc(N * N * N, sizeof(float)), amp = .5, tot = 0;
  for (int c = 4; c <= 32; c *= 2, amp *= .5) { float *g = malloc(sizeof(float) * c * c * c); for (int i = 0; i < c * c * c; i++) g[i] = rnd(); tot += amp;
#pragma omp parallel for
    for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
      float f[3] = {(float)x / N * c, (float)y / N * c, (float)z / N * c}; int i[3]; for (int k = 0; k < 3; k++) { i[k] = f[k]; f[k] -= i[k]; f[k] = f[k] * f[k] * (3 - 2 * f[k]); }
#define G(a, b, d) g[((i[2] + d) % c * c + (i[1] + b) % c) * c + (i[0] + a) % c]
      float v = 0; for (int d = 0; d < 2; d++) for (int b = 0; b < 2; b++) for (int a = 0; a < 2; a++) v += G(a, b, d) * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]);
      o[(z * N + y) * N + x] += v * amp; }
    free(g); }
  for (int i = 0; i < N * N * N; i++) o[i] = cl((o[i] / tot - .5f) * 1.7f + .5f, 0, 1); return o; }
static inline float tx(const float *t, float x, float y, float z) {
  x = (x - floorf(x)) * N; y = (y - floorf(y)) * N; z = (z - floorf(z)) * N; int i = (int)x & 127, j = (int)y & 127, k = (int)z & 127, a = (i + 1) & 127, b = (j + 1) & 127, c = (k + 1) & 127; x -= (int)x; y -= (int)y; z -= (int)z;
#define V(p, q, r) t[((r) * N + (q)) * N + (p)]
  float u = V(i, j, k) + (V(a, j, k) - V(i, j, k)) * x, v = V(i, b, k) + (V(a, b, k) - V(i, b, k)) * x, m = V(i, j, c) + (V(a, j, c) - V(i, j, c)) * x, n = V(i, b, c) + (V(a, b, c) - V(i, b, c)) * x;
  u += (v - u) * y; m += (n - m) * y; return u + (m - u) * z; }
typedef struct { float x, y, z, r, q; } Ball; static Ball B[600]; static int nb;
static void ball(float x, float y, float z, float r, float q) { if (nb < 600) B[nb++] = (Ball){x, y, z, r, q}; }
static float wrapw = 0; // >0: the picture repeats every wrapw units
static float balls(float x, float y, float z, float k) { float s = 0; // smooth union
  for (int i = 0; i < nb; i++) { float dx = x - B[i].x, dy = (y - B[i].y) * B[i].q, dz = z - B[i].z; if (wrapw > 0) dx -= wrapw * roundf(dx / wrapw);
    float d = sqrtf(dx * dx + dy * dy + dz * dz) - B[i].r; if (d < k * 7) s += expf(-d / k); }
  return s > 0 ? -k * logf(s) : 9; }
static char *shape; static float asp, off, base_ = -9, NS = .62f; static float *field; static int FW, FH;
static float billow(float d, float x, float y, float z, float amt) { // cauliflower: big bumps carry small bumps
  float s = NS; if (d > .32f * amt || d < -.5f) return d; amt *= 1 - .92f * ss(.05f, .30f, d);
  float a = tx(W4, x * s + off, y * s, z * s), b = tx(W8, x * s * 1.0f, y * s + off, z * s + .3f), c = tx(W16, x * s * 1.0f + .2f, y * s, z * s + off), e = tx(W16, x * s * 2.f, y * s * 2.f + off, z * s * 2.f);
  return d + amt * (.34f * (.42f - a) + .17f * (.42f - b) + .085f * (.42f - c) + .04f * (.42f - e)); }
static float density(float x, float y, float z) {
  if (!strcmp(shape, "word")) {
    float u = (x / asp * .5f + .5f) * FW, v = (.5f - y * .5f) * FH; int i = cl(u, 0, FW - 1), j = cl(v, 0, FH - 1); float in = field[j * FW + i]; // >0 inside, in world units
    float R = .16f, h = in > 0 ? sqrtf(cl(in, 0, R) * (2 * R - cl(in, 0, R))) : 0, d = in > 0 ? (fabsf(z) - h) * .75f : sqrtf(in * in + z * z);
    d = billow(d, x * 1.9f, y * 1.9f, z * 1.9f, .30f); return ss(.0f, -.035f, d); }
  if (!strcmp(shape, "fractus")) {
    float w = tx(PF, x * .55f + off, y * .9f, z * .7f), w2 = tx(PF, x * 1.7f, y * 2.3f + off, z * 1.9f), d = balls(x + (w - .5f) * .5f, y + (w2 - .5f) * .22f, z, .05f);
    d = billow(d, x * 1.2f, y * 1.2f, z * 1.2f, .5f) + (w2 - .45f) * .34f; return ss(.04f, -.16f, d) * .55f * ss(.18f, .6f, w2 + .12f); }
  if (!strcmp(shape, "contrail")) {
    float a = -.33f, u = x * cosf(a) + y * sinf(a), v = -x * sinf(a) + y * cosf(a), age = cl((u + 1.75f) / 3.3f, 0, 1); // 1 at the young end
    if (u > 1.42f) return 0; float wd = .035f + .19f * powf(1 - age, 1.3f), sep = .05f + .10f * powf(1 - age, .8f), w = tx(PF, u * .9f + off, v * .9f, z), d = 9;
    v += (w - .5f) * .32f * (1 - age); for (int s = -1; s < 2; s += 2) { float q = sqrtf((v - s * sep) * (v - s * sep) + z * z * .8f) - wd * .62f; if (q < d) d = q; }
    d = billow(d, u * 1.5f, v * 1.5f, z * 1.5f, .12f + .62f * (1 - age)); return ss(.012f, -.05f, d) * (.4f + .6f * age) * ss(1.42f, 1.36f, u) * ss(-1.34f, -.7f, x + (w - .5f) * .5f); }
  if (!strcmp(shape, "fog")) {
    float w = tx(PF, x * .33f + off, y * .7f, z * .33f), w2 = tx(PF, x * .8f, y * 1.6f + off, z * .8f), top = -.02f + (w - .5f) * .75f - z * .22f;
    float a = ss(top + .12f, top - .28f, y + (w2 - .5f) * .3f); float b = ss(.12f, 0, fabsf(y - .42f - (w - .5f) * .25f) + (w2 - .5f) * .12f) * .35f; return cl(a * .34f + b * .3f, 0, 1) * (.45f + .55f * w2); }
  if (!strcmp(shape, "virga")) {
    float d = billow(balls(x, y, z, .06f), x, y, z, .8f), c = ss(.02f, -.07f, d) * ss(.24f, .36f, y + .1f * tx(PF, x, y, z));
    float sh = x - (.32f - y) * (.32f - y) * .42f, n = tx(PF, sh * 1.5f + off, y * .13f, z * 1.4f), m = tx(PF, sh * 4.2f, y * .22f + off, z * 3.f), f = ss(.4f, .25f, y) * ss(-.92f + .5f * n, .3f, y);
    float r = ss(.48f, .8f, n * .7f + m * .42f) * f * .2f * ss(1.15f, .7f, fabsf(sh + .05f)); return cl(c + r, 0, 1); }
  // cumulus family
  float d = balls(x, y, z, .055f); float w = tx(PF, x * .8f + off, y * .8f, z * .8f);
  if (!strcmp(shape, "cb")) { float an = ss(.42f, .66f, y); d = d + (1 - an) * 0; float e = billow(d, x, y, z, 1 - .72f * an); // the anvil is icy: smoother, with fibres
    e += an * (tx(PF, x * .5f, y * 3.2f + off, z * .5f) - .5f) * .16f; float bt = ss(base_ - .05f, base_ + .10f, y + (w - .5f) * .16f); return ss(.0f, -(.045f + .12f * an), e) * bt * (1 - .45f * an); }
  float e = billow(d, x, y, z, 1.f), low = ss(base_ + .34f, base_, y); // ragged and thin along the flat base
  float bt = ss(base_ - .07f, base_ + .13f, y + (w - .5f) * .26f); return ss(.02f * low, -(.042f + .10f * low), e + low * (w - .42f) * .16f) * bt; }
static void heap(int n, float w, float h, float zr, float r0, float r1) { // a heap of balls: tall in the middle, flat underneath
  for (int i = 0; i < n; i++) { float a = (rnd() + rnd()) - 1, x = a * w, t = powf(1 - fabsf(a), .75f), r = r0 + (r1 - r0) * rnd() * (.45f + .55f * t), y = base_ + r * .55f + rnd() * cl(h * t - r, 0, 9); ball(x, y, (rnd() * 2 - 1) * zr * (.35f + .65f * t), r, 1.05f); } }
int main(int c, char **v) {
  shape = v[1]; int W = atoi(v[2]), H = atoi(v[3]), Z = atoi(v[4]); int seed = c > 6 ? atoi(v[6]) : 7; rs = 99; W4 = worley(5); W8 = worley(10); W16 = worley(21); PF = perlin(); rs = seed * 7919 + 13; off = rnd(); asp = (float)W / H;
  float zr = 1, sig = 26, amb = 0; (void)amb;
  if (!strcmp(shape, "word")) { FW = W; FH = H; field = malloc(4 * W * H); FILE *f = fopen(v[7], "rb"); if (fread(field, 4, W * H, f)) {} fclose(f); zr = .3f; sig = 46; }
  else if (!strcmp(shape, "hero")) { base_ = -.62f; heap(46, asp * .86f, 1.12f, .55f, .16f, .33f); for (int i = 0; i < 10; i++) ball(-.42f + rnd() * .5f, -.2f + rnd() * .72f, rnd() * .5f - .25f, .2f + rnd() * .13f, 1); for (int i = 0; i < 6; i++) ball(.45f + rnd() * .35f, -.25f + rnd() * .45f, rnd() * .4f - .2f, .17f + rnd() * .1f, 1); zr = .95f; }
  else if (!strncmp(shape, "cu", 2)) { base_ = -.5f; heap(26, asp * .74f, shape[2] == '2' ? .8f : 1.15f, .45f, .15f, .30f); zr = .8f; }
  else if (!strcmp(shape, "bank")) { wrapw = 2 * asp; NS = 3.f / wrapw; base_ = -3; for (int i = 0; i < 130; i++) { float z = rnd() * 2 - 1, r = .13f + rnd() * .17f; ball((rnd() * 2 - 1) * asp, -.62f - z * .34f + (rnd() - .5f) * .16f + r * .4f, z * .9f, r, 1.f); } for (int i = 0; i < 40; i++) ball((rnd() * 2 - 1) * asp, -1.05f, rnd() * 2 - 1, .34f, 1); zr = 1.1f; sig = 20; }
  else if (!strcmp(shape, "cb")) { base_ = -.74f; for (int i = 0; i < 30; i++) { float t = rnd(); ball((rnd() - .5f) * (.62f - .1f * t) + .05f, -.72f + t * 1.25f, rnd() * .44f - .22f, .13f + rnd() * .11f, 1); } heap(20, .74f, .5f, .4f, .12f, .2f); for (int i = 0; i < 34; i++) { float a = rnd() * 2 - 1, q = 1 - .45f * fabsf(a); ball(.08f + a * .92f, .64f + (rnd() - .5f) * .05f + fabsf(a) * .05f, rnd() * .6f - .3f, (.17f + rnd() * .06f) * q, 2.1f); } zr = .85f; }
  else if (!strcmp(shape, "virga")) { for (int i = 0; i < 26; i++) { float a = rnd() * 2 - 1; ball(a * .92f, .46f + (rnd() - .5f) * .14f + .12f * (1 - fabsf(a)), rnd() * .5f - .25f, .11f + rnd() * .1f, 1.5f); } zr = .7f; sig = 20; }
  else if (!strcmp(shape, "fractus")) { for (int i = 0; i < 30; i++) { int g = i % 5; static const float gx[5] = {-.85f, -.25f, .42f, .98f, .1f}, gy[5] = {.18f, -.28f, .30f, -.12f, .62f}, gs[5] = {1, 1.15f, .9f, .75f, .5f}; ball(gx[g] + (rnd() - .5f) * .62f * gs[g], gy[g] + (rnd() - .5f) * .2f * gs[g], rnd() * .3f - .15f, (.07f + rnd() * .11f) * gs[g], 1.5f); } zr = .5f; sig = 15; }
  else if (!strcmp(shape, "contrail")) { zr = .45f; sig = 30; } else if (!strcmp(shape, "fog")) { zr = 1; sig = 7; }
  size_t P = (size_t)W * H; float *T = malloc(4 * P), *acc[3]; for (int k = 0; k < 3; k++) acc[k] = calloc(P, 4); for (size_t i = 0; i < P; i++) T[i] = 1;
  float *D = malloc(4 * P), *L[3]; for (int k = 0; k < 3; k++) L[k] = malloc(4 * P); float px = 2.f / H, dz = 2 * zr / Z;
  for (int s = 0; s < Z; s++) { float z = zr - (s + .5f) * dz;
#pragma omp parallel for schedule(dynamic, 8)
    for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) D[j * W + i] = density((i + .5f) * px - asp, 1 - (j + .5f) * px, z);
#pragma omp parallel sections
    {
#pragma omp section
      for (int k = 0; k < 2; k++) { float *t = calloc(H + 2, 4), *n = calloc(H + 2, 4); int laps = wrapw > 0 ? 2 : 1; // light from the upper left, then the upper right
        for (int l = 0; l < laps; l++) for (int a = 0; a < W; a++) { int i = k ? W - 1 - a : a; for (int j = 0; j < H; j++) { float y = j - .42f; int q = floorf(y); float f = y - q, u = q < 0 ? 0 : t[q + 1], w = q + 1 < 0 ? 0 : t[q + 2]; float o = u + (w - u) * f, up = j ? t[j] : 0, dn = t[j + 2 > H + 1 ? H + 1 : j + 2]; n[j + 1] = o * .86f + (up + dn) * .07f; L[k][j * W + i] = n[j + 1]; n[j + 1] += D[j * W + i] * sig * px * 1.08f; } n[H + 1] = n[H]; memcpy(t, n, 4 * (H + 2)); }
        free(t); free(n); }
#pragma omp section
      { float *t = calloc(W + 2, 4), *n = calloc(W + 2, 4); for (int j = 0; j < H; j++) { for (int i = 0; i < W; i++) { float o = t[i + 1] * .72f + (t[i] + t[i + 2]) * .14f; L[2][j * W + i] = o; n[i + 1] = o + D[j * W + i] * sig * px; } n[0] = wrapw > 0 ? n[W] : n[1]; n[W + 1] = wrapw > 0 ? n[1] : n[W]; memcpy(t, n, 4 * (W + 2)); } free(t); free(n); }
    }
#pragma omp parallel for
    for (size_t i = 0; i < P; i++) if (D[i] > 0 && T[i] > .002f) { float a = 1 - expf(-D[i] * sig * dz), w = T[i] * a; for (int k = 0; k < 3; k++) { float t = L[k][i]; acc[k][i] += w * (.52f * expf(-t) + .30f * expf(-t * .28f) + .18f * expf(-t * .07f)); } T[i] *= 1 - a; } }
  uint8_t *o = malloc(4 * P); for (size_t i = 0; i < P; i++) { float a = 1 - T[i]; for (int k = 0; k < 3; k++) o[k * P + i] = cl(a > .004f ? acc[k][i] / a : 0, 0, 1) * 255; o[3 * P + i] = cl(a, 0, 1) * 255; }
  FILE *f = fopen(v[5], "wb"); fwrite(o, 1, 4 * P, f); fclose(f); return 0; }
