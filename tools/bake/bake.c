// Lightmap baker: path-traces diffuse light in a room made of boxes. Direct light is sampled per lamp,
// bounced light by random walks.
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define MB 512
static float X0[MB], X1[MB], Y0[MB], Y1[MB], Z0[MB], Z1[MB], AL[MB][3];
static int nb, nbp, nl, nf, W, H, SPP;
typedef struct {
  float o[3], u[3], v[3], c[3];
  int g;
  float n[3], area;
} Lt;
static Lt L[64];
static int gi[2][64], gn[2];
static float gp[2][64];
static int F[4096][6];
static float* out;  // 8 floats a lumel: direct rgb + glow, bounced rgb + glow
static inline float hit(const float* o, const float* d, int* id, int any) {
  float ix = 1.f / (fabsf(d[0]) < 1e-7f ? 1e-7f : d[0]), iy = 1.f / (fabsf(d[1]) < 1e-7f ? 1e-7f : d[1]),
        iz = 1.f / (fabsf(d[2]) < 1e-7f ? 1e-7f : d[2]);
  float T[MB] __attribute__((aligned(64)));
  for (int i = 0; i < nbp; i++) {
    float a = (X0[i] - o[0]) * ix, b = (X1[i] - o[0]) * ix, c = (Y0[i] - o[1]) * iy, e = (Y1[i] - o[1]) * iy,
          f = (Z0[i] - o[2]) * iz, g = (Z1[i] - o[2]) * iz;
    float lo = fmaxf(fmaxf(fminf(a, b), fminf(c, e)), fminf(f, g)),
          hi = fminf(fminf(fmaxf(a, b), fmaxf(c, e)), fmaxf(f, g));
    T[i] = (lo <= hi && lo > 1e-4f) ? lo : 1e9f;
  }
  float m = 1e9f;
  for (int i = 0; i < nbp; i++) m = fminf(m, T[i]);
  if (!any && m < 1e8f)
    for (int i = 0; i < nbp; i++)
      if (T[i] == m) {
        *id = i;
        break;
      }
  return m;
}
static inline float rn(uint32_t* s) {
  *s ^= *s << 13;
  *s ^= *s >> 17;
  *s ^= *s << 5;
  return (*s >> 8) * (1.f / 16777216.f);
}
static float lamp(const float* p, const float* n, const Lt* l, float a,
                  float b) {  // geometry term to one point of one lamp
  float d[3], q = 0;
  for (int i = 0; i < 3; i++) {
    d[i] = l->o[i] + a * l->u[i] + b * l->v[i] - p[i];
    q += d[i] * d[i];
  }
  float t = sqrtf(q);
  for (int i = 0; i < 3; i++) d[i] /= t;
  float cs = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  if (cs <= 0) return 0;
  float cl = fabsf(d[0] * l->n[0] + d[1] * l->n[1] + d[2] * l->n[2]);
  float w = cs * cl / (q + .004f) * l->area / 3.14159f;
  if (w < 1e-7f) return 0;
  int id;
  return hit(p, d, &id, 1) < t - 1.5e-2f ? 0 : w;
}
static int nextf = 0;
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static void lumel(int fi, int x, int y, float* o) {
  int *f = F[fi], i = f[0], a = f[1] / 2;
  int u = a == 0 ? 2 : 0, v = a == 1 ? 2 : 1;
  float lo[3] = {X0[i], Y0[i], Z0[i]}, hi[3] = {X1[i], Y1[i], Z1[i]};
  uint32_t s = (uint32_t)(fi * 7919 + x * 104729 + y * 1299709 + 12345) * 2654435761u | 1;
  for (int k = 0; k < 4; k++) rn(&s);
  double A[8] = {0};
  float P[64][3];
  int np = 0;  // points inside this lumel that are not buried in another box
  for (int k = 0; k < 64; k++) {
    float p[3];
    p[a] = (f[1] % 2 ? lo[a] - 2e-3f : hi[a] + 2e-3f);
    float su = (x + ((k % 8) + rn(&s)) / 8 - .5f) / (f[2] - 1),
          sv = (y + ((k / 8) + rn(&s)) / 8 - .5f) / (f[3] - 1);
    su = fminf(fmaxf(su, .002f), .998f);
    sv = fminf(fmaxf(sv, .002f), .998f);
    p[u] = lo[u] + su * (hi[u] - lo[u]);
    p[v] = lo[v] + sv * (hi[v] - lo[v]);
    int in = 0;
    for (int j = 0; j < nb; j++)
      in |= p[0] > X0[j] && p[0] < X1[j] && p[1] > Y0[j] && p[1] < Y1[j] && p[2] > Z0[j] && p[2] < Z1[j];
    if (!in) {
      for (int j = 0; j < 3; j++) P[np][j] = p[j];
      np++;
    }
  }
  if (np < 6) {
    for (int c = 0; c < 8; c++) o[c] = -1;
    return;
  }
  float N[3] = {0};
  N[a] = f[1] % 2 ? -1 : 1;
  for (int k = 0; k < nl; k++) {
    const Lt* l = L + k;
    float cx = 0, q = 0;
    for (int j = 0; j < 3; j++) {
      float d = l->o[j] + .5f * (l->u[j] + l->v[j]) - P[0][j];
      q += d * d;
    }
    cx = l->c[1] * l->area / (q + .05f);
    int g = cx > .12f ? 8 : cx > .02f ? 6 : cx > .003f ? 4 : 2;
    float w = 0;
    for (int j = 0; j < g * g; j++) {
      int r = (int)(rn(&s) * np);
      w += lamp(P[r], N, l, ((j % g) + rn(&s)) / g, ((j / g) + rn(&s)) / g);
    }
    w /= g * g;
    if (l->g)
      A[3] += w * l->c[0];
    else
      for (int c = 0; c < 3; c++) A[c] += w * l->c[c];
  }
  for (int k = 0; k < SPP; k++) {
    float p[3], n[3], th[3] = {1, 1, 1};
    int r = k % np;
    for (int c = 0; c < 3; c++) {
      p[c] = P[r][c];
      n[c] = N[c];
    }
    for (int b = 0; b < 4; b++) {
      float r1 = rn(&s) * 6.2831853f, r2 = rn(&s), sr = sqrtf(r2), d[3];
      int ax = n[0] != 0 ? 0 : n[1] != 0 ? 1 : 2;
      d[ax] = n[ax] * sqrtf(1 - r2);
      d[(ax + 1) % 3] = cosf(r1) * sr;
      d[(ax + 2) % 3] = sinf(r1) * sr;
      int id = -1;
      float t = hit(p, d, &id, 0);
      if (id < 0 || id >= nb) break;
      for (int c = 0; c < 3; c++) {
        p[c] += d[c] * t;
        th[c] *= AL[id][c];
        n[c] = 0;
      }
      float e[6] = {fabsf(p[0] - X0[id]), fabsf(p[0] - X1[id]), fabsf(p[1] - Y0[id]),
                    fabsf(p[1] - Y1[id]), fabsf(p[2] - Z0[id]), fabsf(p[2] - Z1[id])};
      int m = 0;
      for (int c = 1; c < 6; c++)
        if (e[c] < e[m]) m = c;
      n[m / 2] = m % 2 ? 1 : -1;
      p[m / 2] += n[m / 2] * 2e-3f;
      for (int g = 0; g < 2; g++) {
        float z = rn(&s), c = 0;
        int j = 0;
        for (; j < gn[g] - 1; j++) {
          if (z < c + gp[g][j]) break;
          c += gp[g][j];
        }
        const Lt* l = &L[gi[g][j]];
        float w = lamp(p, n, l, rn(&s), rn(&s)) / gp[g][j];
        if (g)
          A[7] += fminf(th[1] * w * l->c[0], 4);
        else {
          float mx = th[0] * w * l->c[0];
          float cl = mx > 5 ? 5 / mx : 1;
          for (int c2 = 0; c2 < 3; c2++) A[4 + c2] += th[c2] * w * l->c[c2] * cl;
        }
      }
    }
  }
  for (int c = 0; c < 4; c++) {
    o[c] = A[c];
    o[4 + c] = A[4 + c] / SPP;
  }
}
static void* work(void* z) {
  (void)z;
  for (;;) {
    pthread_mutex_lock(&mu);
    int f = nextf++;
    pthread_mutex_unlock(&mu);
    if (f >= nf) return 0;
    int w = F[f][2], h = F[f][3];
#define AT(X, Y) (out + 8 * ((size_t)(F[f][5] + (Y)) * W + F[f][4] + (X)))
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w; x++) lumel(f, x, y, AT(x, y));
    for (int it = 0; it < 60; it++) {
      int ch = 0;
      for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
          float* o = AT(x, y);
          if (o[0] != -1) continue;
          float a[8] = {0};
          int c = 0;  // spread light under buried lumels
          for (int k = 0; k < 4; k++) {
            int X = x + (k == 0) - (k == 1), Y = y + (k == 2) - (k == 3);
            if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
            float* q = AT(X, Y);
            if (q[0] < 0) continue;
            for (int j = 0; j < 8; j++) a[j] += q[j];
            c++;
          }
          if (c) {
            o[0] = -2 - a[0] / c;
            for (int j = 1; j < 8; j++) o[j] = a[j] / c;
            ch = 1;
          }
        }
      for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
          float* o = AT(x, y);
          if (o[0] <= -2) o[0] = -2 - o[0];
        }
      if (!ch) break;
    }
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w; x++) {
        float* o = AT(x, y);
        if (o[0] < 0)
          for (int j = 0; j < 8; j++) o[j] = 0;
      }
  }
}
int main(int ac, char** av) {
  (void)ac;
  char nm[256];
  snprintf(nm, 256, "%s.txt", av[1]);
  FILE* f = fopen(nm, "r");
  if (!f || fscanf(f, "%d%d%d%d%d%d", &nb, &nl, &nf, &W, &H, &SPP) != 6) return 1;
  for (int i = 0; i < nb; i++)
    if (fscanf(f, "%f%f%f%f%f%f%f%f%f", X0 + i, X1 + i, Y0 + i, Y1 + i, Z0 + i, Z1 + i, AL[i], AL[i] + 1,
               AL[i] + 2) != 9)
      return 1;
  nbp = (nb + 15) / 16 * 16;
  for (int i = nb; i < nbp; i++) X0[i] = X1[i] = Y0[i] = Y1[i] = Z0[i] = Z1[i] = 1e6;
  float tot[2] = {0};
  for (int i = 0; i < nl; i++) {
    Lt* l = L + i;
    float* q = (float*)l;
    for (int k = 0; k < 12; k++)
      if (fscanf(f, "%f", q + k) != 1) return 1;
    if (fscanf(f, "%d", &l->g) != 1) return 1;
    float *u = l->u, *v = l->v,
          c[3] = {u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]};
    l->area = sqrtf(c[0] * c[0] + c[1] * c[1] + c[2] * c[2]);
    for (int k = 0; k < 3; k++) l->n[k] = c[k] / l->area;
    int g = l->g;
    gi[g][gn[g]] = i;
    gp[g][gn[g]] = sqrtf(l->area * l->c[1]);
    tot[g] += gp[g][gn[g]++];
  }
  for (int g = 0; g < 2; g++)
    for (int k = 0; k < gn[g]; k++) gp[g][k] /= tot[g];
  for (int i = 0; i < nf; i++)
    for (int k = 0; k < 6; k++)
      if (fscanf(f, "%d", &F[i][k]) != 1) return 1;
  out = calloc((size_t)W * H * 8, 4);
  pthread_t t[2];
  for (int i = 0; i < 2; i++) pthread_create(t + i, 0, work, 0);
  for (int i = 0; i < 2; i++) pthread_join(t[i], 0);
  snprintf(nm, 256, "%s.bin", av[1]);
  f = fopen(nm, "wb");
  fwrite(out, 4, (size_t)W * H * 8, f);
  fclose(f);
  return 0;
}
