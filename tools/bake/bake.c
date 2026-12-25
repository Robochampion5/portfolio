// Lightmap baker: path-traces diffuse light in a building made of boxes, which may be turned around the vertical axis.
// Three kinds of light are kept apart, so the page can mix them: 0 the sky, 1 the lamps, 2 the sculptures.
// Direct light is sampled per lamp, bounced light by random walks.
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define GROUPS 3
#define MAX_BOXES 4096
#define MAX_LAMPS 512
#define WIDE 8  // children per tree node, so that one instruction can test them all
#define FAR 1e9f

typedef struct {
  float cx, cz, hx, hz, y0, y1, c, s, colour[3];
  float low[3], high[3];  // bounds in the world
} Box;
typedef struct {
  float o[3], u[3], v[3], c, n[3], area;
  int group;
} Lamp;
typedef struct {
  float low[3][WIDE], high[3][WIDE];
  int child[WIDE];  // a node, or ~box
  int count;
} Node;
typedef struct {
  int box, side, w, h, x, y;
} Face;

static Box B[MAX_BOXES];
static Lamp L[MAX_LAMPS];
static Node T[MAX_BOXES];
static Face* F;
static float* out;  // six floats a lumel: direct light of each group, then bounced light
static int boxes, lamps, faces, W, H, samples, nodes;
static int in_group[GROUPS][MAX_LAMPS], group_size[GROUPS];

/* ---------- the tree ---------- */

static int axis_now;
static int by_middle(const void* a, const void* b) {
  const Box *p = &B[*(const int*)a], *q = &B[*(const int*)b];
  float d = p->low[axis_now] + p->high[axis_now] - q->low[axis_now] - q->high[axis_now];
  return d < 0 ? -1 : d > 0;
}
static void bounds(const int* list, int n, float* low, float* high) {
  for (int k = 0; k < 3; k++) {
    low[k] = FAR;
    high[k] = -FAR;
    for (int i = 0; i < n; i++) {
      low[k] = fminf(low[k], B[list[i]].low[k]);
      high[k] = fmaxf(high[k], B[list[i]].high[k]);
    }
  }
}
static int grow(int* list, int n) {
  int me = nodes++, start[WIDE + 1] = {0, n}, parts = 1;
  while (parts < WIDE) {  // keep halving the biggest part
    int big = -1, size = 1;
    for (int i = 0; i < parts; i++)
      if (start[i + 1] - start[i] > size) {
        size = start[i + 1] - start[i];
        big = i;
      }
    if (big < 0) break;
    float low[3], high[3];
    bounds(list + start[big], size, low, high);
    axis_now = 0;
    for (int k = 1; k < 3; k++)
      if (high[k] - low[k] > high[axis_now] - low[axis_now]) axis_now = k;
    qsort(list + start[big], size, sizeof(int), by_middle);
    memmove(start + big + 2, start + big + 1, sizeof(int) * (parts - big));
    start[big + 1] = start[big] + size / 2;
    parts++;
  }
  Node* t = &T[me];
  t->count = parts;
  for (int i = 0; i < WIDE; i++) {
    float low[3] = {FAR, FAR, FAR}, high[3] = {-FAR, -FAR, -FAR};
    if (i < parts) bounds(list + start[i], start[i + 1] - start[i], low, high);
    for (int k = 0; k < 3; k++) {
      T[me].low[k][i] = low[k];
      T[me].high[k][i] = high[k];
    }
    if (i < parts) {
      int size = start[i + 1] - start[i], child = size == 1 ? ~list[start[i]] : grow(list + start[i], size);
      T[me].child[i] = child;
    }
  }
  return me;
}

/* ---------- rays ---------- */

static inline float touch(const Box* b, const float* o, const float* d) {
  float dx = o[0] - b->cx, dz = o[2] - b->cz;
  float p[3] = {dx * b->c - dz * b->s, o[1], dx * b->s + dz * b->c};
  float q[3] = {d[0] * b->c - d[2] * b->s, d[1], d[0] * b->s + d[2] * b->c};
  float low[3] = {-b->hx, b->y0, -b->hz}, high[3] = {b->hx, b->y1, b->hz}, in = -FAR, far = FAR;
  for (int k = 0; k < 3; k++) {
    float i = 1.f / (fabsf(q[k]) < 1e-7f ? 1e-7f : q[k]), a = (low[k] - p[k]) * i, e = (high[k] - p[k]) * i;
    in = fmaxf(in, fminf(a, e));
    far = fminf(far, fmaxf(a, e));
  }
  return in <= far && in > 1e-4f ? in : FAR;
}
/* distance to the first box, or with "limit" whether anything is nearer than that */
static float cast(const float* o, const float* d, float limit, int any, int* id) {
  float i[3], best = limit;
  for (int k = 0; k < 3; k++) i[k] = 1.f / (fabsf(d[k]) < 1e-7f ? 1e-7f : d[k]);
  int stack[96], top = 0;
  float reach[96];
  stack[top] = 0;
  reach[top++] = 0;
  while (top) {
    top--;
    if (reach[top] > best) continue;
    const Node* t = &T[stack[top]];
    float in[WIDE], far[WIDE];
    for (int c = 0; c < WIDE; c++) {
      float a = (t->low[0][c] - o[0]) * i[0], b = (t->high[0][c] - o[0]) * i[0];
      float e = (t->low[1][c] - o[1]) * i[1], f = (t->high[1][c] - o[1]) * i[1];
      float g = (t->low[2][c] - o[2]) * i[2], h = (t->high[2][c] - o[2]) * i[2];
      in[c] = fmaxf(fmaxf(fminf(a, b), fminf(e, f)), fmaxf(fminf(g, h), 0.f));
      far[c] = fminf(fminf(fmaxf(a, b), fmaxf(e, f)), fminf(fmaxf(g, h), best));
    }
    int first = top;
    for (int c = 0; c < t->count; c++) {
      if (in[c] > far[c]) continue;
      int child = t->child[c];
      if (child < 0) {
        float m = touch(&B[~child], o, d);
        if (m < best) {
          best = m;
          if (id) *id = ~child;
          if (any) return m;
        }
      } else {  // nearest child on top
        int k = top++;
        while (k > first && reach[k - 1] < in[c]) {
          reach[k] = reach[k - 1];
          stack[k] = stack[k - 1];
          k--;
        }
        reach[k] = in[c];
        stack[k] = child;
      }
    }
  }
  return best;
}

static inline float rnd(uint32_t* s) {
  *s ^= *s << 13;
  *s ^= *s >> 17;
  *s ^= *s << 5;
  return (*s >> 8) * (1.f / 16777216.f);
}

/* light that reaches p, with normal n, from one point of a lamp */
static float shine(const float* p, const float* n, const Lamp* l, float a, float b) {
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
  if (w * l->c < 1e-6f) return 0;
  return cast(p, d, t - 1.5e-2f, 1, 0) < t - 1.5e-2f ? 0 : w * l->c;
}

/* ---------- one lumel ---------- */

static inline void to_world(const Box* b, const float* q, float* p) {
  p[0] = b->cx + q[0] * b->c + q[2] * b->s;
  p[1] = q[1];
  p[2] = b->cz - q[0] * b->s + q[2] * b->c;
}
static int buried(const float* p) {
  for (int j = 0; j < boxes; j++) {
    const Box* b = &B[j];
    if (p[1] <= b->y0 || p[1] >= b->y1 || p[0] <= b->low[0] || p[0] >= b->high[0] || p[2] <= b->low[2] || p[2] >= b->high[2])
      continue;
    float dx = p[0] - b->cx, dz = p[2] - b->cz;
    if (fabsf(dx * b->c - dz * b->s) < b->hx && fabsf(dx * b->s + dz * b->c) < b->hz) return 1;
  }
  return 0;
}

static void lumel(int fi, int x, int y, float* o) {
  const Face* f = &F[fi];
  const Box* b = &B[f->box];
  int a = f->side / 2, u = a == 0 ? 2 : 0, v = a == 1 ? 2 : 1;
  float low[3] = {-b->hx, b->y0, -b->hz}, high[3] = {b->hx, b->y1, b->hz};
  uint32_t s = (uint32_t)(fi * 7919 + x * 104729 + y * 1299709 + 12345) * 2654435761u | 1;
  for (int k = 0; k < 4; k++) rnd(&s);
  float P[36][3];
  int n = 0;  // points inside this lumel that are not buried in another box
  for (int k = 0; k < 36; k++) {
    float q[3], su = (x + ((k % 6) + rnd(&s)) / 6 - .5f) / (f->w - 1), sv = (y + ((k / 6) + rnd(&s)) / 6 - .5f) / (f->h - 1);
    q[a] = f->side % 2 ? low[a] - 2e-3f : high[a] + 2e-3f;
    q[u] = low[u] + fminf(fmaxf(su, .002f), .998f) * (high[u] - low[u]);
    q[v] = low[v] + fminf(fmaxf(sv, .002f), .998f) * (high[v] - low[v]);
    to_world(b, q, P[n]);
    if (!buried(P[n])) n++;
  }
  if (n < 4) {
    for (int c = 0; c < 6; c++) o[c] = -1;
    return;
  }
  float local[3] = {0}, N[3];
  local[a] = f->side % 2 ? -1 : 1;
  N[0] = local[0] * b->c + local[2] * b->s;
  N[1] = local[1];
  N[2] = -local[0] * b->s + local[2] * b->c;

  double sum[6] = {0};
  for (int k = 0; k < lamps; k++) {
    const Lamp* l = &L[k];
    float q = 0;
    for (int j = 0; j < 3; j++) {
      float d = l->o[j] + .5f * (l->u[j] + l->v[j]) - P[0][j];
      q += d * d;
    }
    float size = l->u[0] * l->u[0] + l->u[1] * l->u[1] + l->u[2] * l->u[2] + l->v[0] * l->v[0] + l->v[1] * l->v[1] + l->v[2] * l->v[2];
    float most = l->c * l->area / (fmaxf(q - size * .25f, 0) + .05f) / 3.14159f;
    if (most < .0012f) continue;
    int g = most > .06f ? 8 : most > .01f ? 6 : 4;
    float w = 0;
    for (int j = 0; j < 4; j++) w += shine(P[(int)(rnd(&s) * n)], N, l, ((j % 2) + rnd(&s)) / 2, ((j / 2) + rnd(&s)) / 2);
    if (w == 0 && most < .06f) continue;  // probably in another room
    w = 0;
    for (int j = 0; j < g * g; j++) w += shine(P[(int)(rnd(&s) * n)], N, l, ((j % g) + rnd(&s)) / g, ((j / g) + rnd(&s)) / g);
    sum[l->group] += w / (g * g);
  }

  for (int k = 0; k < samples; k++) {
    float p[3], m[3], through = 1;
    for (int c = 0; c < 3; c++) {
      p[c] = P[k % n][c];
      m[c] = N[c];
    }
    for (int bounce = 0; bounce < 5; bounce++) {
      /* a direction around the normal */
      float r1 = rnd(&s) * 6.2831853f, r2 = rnd(&s), sr = sqrtf(r2), up = sqrtf(1 - r2);
      float t1[3], t2[3];
      if (fabsf(m[1]) > .5f) {
        t1[0] = 1, t1[1] = 0, t1[2] = 0;
      } else {
        t1[0] = 0, t1[1] = 1, t1[2] = 0;
      }
      t2[0] = m[1] * t1[2] - m[2] * t1[1];
      t2[1] = m[2] * t1[0] - m[0] * t1[2];
      t2[2] = m[0] * t1[1] - m[1] * t1[0];
      float d[3], cr = cosf(r1) * sr, ci = sinf(r1) * sr;
      for (int c = 0; c < 3; c++) d[c] = t1[c] * cr + t2[c] * ci + m[c] * up;
      int id = -1;
      float t = cast(p, d, FAR, 0, &id);
      if (id < 0 || t > 200) break;
      const Box* h = &B[id];
      for (int c = 0; c < 3; c++) p[c] += d[c] * t;
      float dx = p[0] - h->cx, dz = p[2] - h->cz, q[3] = {dx * h->c - dz * h->s, p[1], dx * h->s + dz * h->c};
      float e[6] = {fabsf(q[0] - h->hx), fabsf(q[0] + h->hx), fabsf(q[1] - h->y1), fabsf(q[1] - h->y0), fabsf(q[2] - h->hz), fabsf(q[2] + h->hz)};
      int side = 0;
      for (int c = 1; c < 6; c++)
        if (e[c] < e[side]) side = c;
      float w = side % 2 ? -1 : 1;
      m[0] = side / 2 == 0 ? w * h->c : side / 2 == 2 ? w * h->s : 0;
      m[1] = side / 2 == 1 ? w : 0;
      m[2] = side / 2 == 0 ? -w * h->s : side / 2 == 2 ? w * h->c : 0;
      for (int c = 0; c < 3; c++) p[c] += m[c] * 2e-3f;
      through *= .3f * h->colour[0] + .6f * h->colour[1] + .1f * h->colour[2];
      if (bounce > 1) {  // most long walks stop early
        float stay = fminf(.9f, through * 2.5f);
        if (rnd(&s) > stay) break;
        through /= stay;
      }
      /* one lamp of each group, picked by how much it could matter here */
      for (int g = 0; g < GROUPS; g++) {
        float chance[MAX_LAMPS], total = 0;
        for (int j = 0; j < group_size[g]; j++) {
          const Lamp* l = &L[in_group[g][j]];
          float ax = l->o[0] + .5f * (l->u[0] + l->v[0]) - p[0], ay = l->o[1] + .5f * (l->u[1] + l->v[1]) - p[1],
                az = l->o[2] + .5f * (l->u[2] + l->v[2]) - p[2], qq = ax * ax + ay * ay + az * az;
          float facing = fmaxf(ax * m[0] + ay * m[1] + az * m[2], 0) / sqrtf(qq + .01f);
          chance[j] = l->c * l->area * (facing + .08f) / (qq + .3f);
          total += chance[j];
        }
        if (total <= 0) continue;
        float z = rnd(&s) * total, c = 0;
        int j = 0;
        for (; j < group_size[g] - 1; j++) {
          c += chance[j];
          if (z < c) break;
        }
        if (chance[j] <= 0) continue;
        float got = shine(p, m, &L[in_group[g][j]], rnd(&s), rnd(&s)) * total / chance[j];
        sum[3 + g] += fminf(through * got, 4);
      }
    }
  }
  for (int c = 0; c < 3; c++) {
    o[c] = sum[c];
    o[3 + c] = sum[3 + c] / samples;
  }
}

/* ---------- all of them ---------- */

static int next_face = 0;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
#define AT(X, Y) (out + 6 * ((size_t)(F[f].y + (Y)) * W + F[f].x + (X)))
static void* work(void* unused) {
  (void)unused;
  for (;;) {
    pthread_mutex_lock(&lock);
    int f = next_face++;
    pthread_mutex_unlock(&lock);
    if (f >= faces) return 0;
    if (f % 200 == 0) fprintf(stderr, "face %d of %d\n", f, faces);
    int w = F[f].w, h = F[f].h;
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w; x++) lumel(f, x, y, AT(x, y));
    for (int pass = 0; pass < 60; pass++) {  // spread light under buried lumels
      int changed = 0;
      for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
          float* o = AT(x, y);
          if (o[0] != -1) continue;
          float a[6] = {0};
          int c = 0;
          for (int k = 0; k < 4; k++) {
            int X = x + (k == 0) - (k == 1), Y = y + (k == 2) - (k == 3);
            if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
            float* q = AT(X, Y);
            if (q[0] < 0) continue;
            for (int j = 0; j < 6; j++) a[j] += q[j];
            c++;
          }
          if (c) {
            o[0] = -2 - a[0] / c;
            for (int j = 1; j < 6; j++) o[j] = a[j] / c;
            changed = 1;
          }
        }
      for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
          float* o = AT(x, y);
          if (o[0] <= -2) o[0] = -2 - o[0];
        }
      if (!changed) break;
    }
    for (int y = 0; y < h; y++)
      for (int x = 0; x < w; x++) {
        float* o = AT(x, y);
        if (o[0] < 0)
          for (int j = 0; j < 6; j++) o[j] = 0;
      }
  }
}

int main(int count, char** args) {
  char name[512];
  if (count < 2) return 1;
  snprintf(name, sizeof name, "%s.txt", args[1]);
  FILE* f = fopen(name, "r");
  if (!f || fscanf(f, "%d%d%d%d%d%d", &boxes, &lamps, &faces, &W, &H, &samples) != 6) return 1;
  if (boxes > MAX_BOXES || lamps > MAX_LAMPS) return 2;
  static int list[MAX_BOXES];
  for (int i = 0; i < boxes; i++) {
    Box* b = &B[i];
    float yaw;
    if (fscanf(f, "%f%f%f%f%f%f%f%f%f%f", &b->cx, &b->cz, &b->hx, &b->hz, &b->y0, &b->y1, &yaw, b->colour, b->colour + 1, b->colour + 2) != 10)
      return 1;
    b->c = cosf(yaw);
    b->s = sinf(yaw);
    float ex = fabsf(b->c) * b->hx + fabsf(b->s) * b->hz + 1e-4f, ez = fabsf(b->s) * b->hx + fabsf(b->c) * b->hz + 1e-4f;
    b->low[0] = b->cx - ex, b->high[0] = b->cx + ex;
    b->low[1] = b->y0, b->high[1] = b->y1;
    b->low[2] = b->cz - ez, b->high[2] = b->cz + ez;
    list[i] = i;
  }
  for (int i = 0; i < lamps; i++) {
    Lamp* l = &L[i];
    float c[3];
    for (int k = 0; k < 9; k++)
      if (fscanf(f, "%f", (k < 3 ? l->o : k < 6 ? l->u : l->v) + k % 3) != 1) return 1;
    if (fscanf(f, "%f%d", &l->c, &l->group) != 2) return 1;
    for (int k = 0; k < 3; k++) c[k] = l->u[(k + 1) % 3] * l->v[(k + 2) % 3] - l->u[(k + 2) % 3] * l->v[(k + 1) % 3];
    l->area = sqrtf(c[0] * c[0] + c[1] * c[1] + c[2] * c[2]);
    for (int k = 0; k < 3; k++) l->n[k] = c[k] / l->area;
    in_group[l->group][group_size[l->group]++] = i;
  }
  F = malloc(sizeof(Face) * faces);
  for (int i = 0; i < faces; i++)
    if (fscanf(f, "%d%d%d%d%d%d", &F[i].box, &F[i].side, &F[i].w, &F[i].h, &F[i].x, &F[i].y) != 6) return 1;
  fclose(f);
  grow(list, boxes);
  out = calloc((size_t)W * H * 6, sizeof(float));
  int threads = count > 2 ? atoi(args[2]) : 2;
  pthread_t t[64];
  for (int i = 0; i < threads; i++) pthread_create(t + i, 0, work, 0);
  for (int i = 0; i < threads; i++) pthread_join(t[i], 0);
  snprintf(name, sizeof name, "%s.bin", args[1]);
  f = fopen(name, "wb");
  fwrite(out, sizeof(float), (size_t)W * H * 6, f);
  fclose(f);
  return 0;
}
