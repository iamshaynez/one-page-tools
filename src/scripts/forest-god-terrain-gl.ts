/** 《森林之神》WebGL 地形与天幕：地形场数据纹理 + 全屏片段着色器。
 *
 * 2D 层只负责生命、结构与天气粒子；地形、水面、光照与天空全部由 GPU 程序化生成。
 * 地形场（海拔/湿度/积水/火/兽径）每帧打包为两张 RGBA8 纹理上传，片段着色器按
 * 世界坐标程序化着色：多八度细节噪声、biome 边缘过渡、坡向光照、水深与岸沫、
 * 昼夜天幕与极光。世界种子进入全部哈希，视觉与模拟一样具有确定性。
 */
import { WORLD_H, WORLD_W, clamp } from './forest-god-content';
import type { Environment, World } from './forest-god-core';
import type { WeatherVisual } from './forest-god-motion';

export interface TerrainGLCamera { x: number; y: number; scale: number; shakeX: number; shakeY: number }

const VERTEX_SRC = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;

#define RGB(r,g,b) vec3(float(r), float(g), float(b)) / 255.0
#define BIOME_FOREST 2.0
#define BIOME_BANK 3.0
#define BIOME_ROCK 5.0

uniform vec2 uRes;
uniform vec2 uCam;
uniform float uScale;
uniform vec2 uShake;
uniform float uSeed;
uniform float uTime;      // 视觉秒（暂停时仍流动，与旧 2D 水面一致）
uniform float uDay;
uniform float uDaylight;
uniform float uSeason;
uniform vec4 uWeather;    // cloud, rain, mist, storm
uniform float uViewScale; // 每格设备像素数，驱动颗粒度 LOD：远景概括防闪斑，近景细密
uniform float uGust;
uniform float uAurora;
uniform float uSnow;
uniform float uSunBoost;
uniform float uRainbow;
uniform sampler2D uFields;        // R=elevation G=moisture B=water A=fire（NEAREST，逐格）
uniform sampler2D uFieldsSmooth;  // 同一数据，LINEAR 过滤：供坡向光照做双线性平滑
uniform sampler2D uMarks;         // R=biome G=trail B=succession A=canopy

out vec4 fragColor;

const vec2 WORLD = vec2(${WORLD_W}.0, ${WORLD_H}.0);
const float TAU = 6.28318530718;

// 季节地面色板：草甸 / 林地 / 河岸 / 岩石。春嫩绿、夏浓绿、秋金黄、冬冷灰。
vec3 groundColor(float season, float kind) {
  if (season < 0.5) {
    if (kind < 0.5) return RGB(122, 151, 96);
    if (kind < 1.5) return RGB(105, 138, 90);
    if (kind < 2.5) return RGB(158, 157, 116);
    return RGB(137, 135, 122);
  }
  if (season < 1.5) {
    if (kind < 0.5) return RGB(112, 146, 78);
    if (kind < 1.5) return RGB(100, 132, 74);
    if (kind < 2.5) return RGB(172, 158, 104);
    return RGB(139, 133, 116);
  }
  if (season < 2.5) {
    if (kind < 0.5) return RGB(172, 146, 72);
    if (kind < 1.5) return RGB(126, 128, 70);
    if (kind < 2.5) return RGB(180, 150, 96);
    return RGB(138, 123, 112);
  }
  if (kind < 0.5) return RGB(167, 175, 160);
  if (kind < 1.5) return RGB(143, 158, 145);
  if (kind < 2.5) return RGB(181, 181, 163);
  return RGB(142, 146, 144);
}

vec3 landKindColor(float biome) {
  return groundColor(uSeason, biome == BIOME_FOREST ? 1.0 : biome == BIOME_BANK ? 2.0 : biome == BIOME_ROCK ? 4.0 : 0.0);
}

vec3 waterSeason(float season) {
  if (season < 0.5) return RGB(94, 152, 155);
  if (season < 1.5) return RGB(96, 154, 152);
  if (season < 2.5) return RGB(92, 142, 150);
  return RGB(96, 126, 145);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + uSeed);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  return vnoise(p) * 0.68 + vnoise(p * 2.33 + 7.3) * 0.32;
}

vec2 screen2d() {
  return vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
}

vec2 worldPos() {
  vec2 s = screen2d();
  return vec2(
    (s.x - uRes.x * 0.5 - uShake.x) / uScale + uCam.x,
    (s.y - uRes.y * 0.5 - uShake.y) / uScale + uCam.y
  );
}

vec4 fieldsAt(vec2 tile) {
  return texture(uFields, (tile + 0.5) / WORLD);
}

vec4 marksAt(vec2 tile) {
  return texture(uMarks, (tile + 0.5) / WORLD);
}

float biomeAt(vec2 tile) {
  return marksAt(tile).r * 255.0;
}

bool inside(vec2 tile) {
  return tile.x >= 0.0 && tile.y >= 0.0 && tile.x < WORLD.x && tile.y < WORLD.y;
}

// 天幕：底色、暮色、星空、日 / 月、虹与极光，全部屏幕空间（与旧 2D 版一致）。
vec3 skyColor(vec2 s, float night, float px) {
  vec3 day = RGB(222, 223, 210);
  vec3 dark = RGB(23, 27, 39);
  vec3 col = mix(day, dark, night);
  float twilight = clamp(1.0 - abs(uDaylight - 0.28) * 4.0, 0.0, 1.0) * (1.0 - night * 0.45);
  if (twilight > 0.02) col = mix(col, RGB(217, 167, 125), twilight * 0.16);
  if (night > 0.48) {
    for (int i = 0; i < 70; i++) {
      vec2 star = vec2(hash(vec2(float(i), 1.0) + uSeed + 2000.0), hash(vec2(float(i), 2.0) + uSeed + 2000.0)) * uRes;
      float dist = distance(star, s);
      if (dist < 0.75 * px) {
        float blink = fract(sin(dot(vec2(float(i), floor(uTime * 2.0)), vec2(12.9898, 78.233))) * 43758.5453);
        col = mix(col, RGB(154, 167, 180), blink > 0.14 ? 0.9 : 0.45);
      }
    }
  }
  float angle = (uDay - 0.25) * TAU;
  vec2 sunPos = vec2(
    uRes.x * 0.5 - cos(angle) * uRes.x * 0.38,
    uRes.y * 0.58 - sin(angle) * uRes.y * 0.52
  );
  float size = (uDaylight > 0.05 ? 8.0 : 6.0) * px;
  if (abs(s.x - sunPos.x) < size * 0.5 && abs(s.y - sunPos.y) < size * 0.5) {
    col = uDaylight > 0.05 ? RGB(241, 206, 128) : RGB(215, 216, 200);
    if (abs(s.y - sunPos.y) < 1.0 * px && abs(s.x - sunPos.x) < (size - 2.0 * px) * 0.5) {
      col = uDaylight > 0.05 ? RGB(247, 223, 164) : RGB(238, 240, 223);
    }
  }
  if (uRainbow > 0.001 && uDaylight > 0.15) {
    vec2 arcCenter = vec2(uRes.x * 0.78, uRes.y * 0.22);
    vec2 d = s - arcCenter;
    vec3 bands[4];
    bands[0] = RGB(199, 122, 120);
    bands[1] = RGB(214, 184, 120);
    bands[2] = RGB(142, 173, 139);
    bands[3] = RGB(129, 157, 178);
    if (d.y < 0.0) {
      float r = length(vec2(d.x, d.y / 0.55));
      for (int band = 0; band < 4; band++) {
        float radius = (56.0 + float(band) * 2.0) * px;
        if (abs(r - radius) < 1.3 * px) col = mix(col, bands[band], uRainbow * 0.48);
      }
    }
  }
  if (uAurora > 0.01 && night > 0.3) {
    vec3 auroraBands[3];
    auroraBands[0] = RGB(121, 196, 165);
    auroraBands[1] = RGB(128, 159, 196);
    auroraBands[2] = RGB(162, 139, 184);
    for (int band = 0; band < 3; band++) {
      float fy = 0.1 + float(band) * 0.035;
      float wave = sin(s.x * 0.035 / px + uTime * 0.32 + float(band)) * 10.0 * px;
      float bandY = uRes.y * fy + wave;
      if (abs(s.y - bandY) < (3.0 + float(band)) * px) {
        col = mix(col, auroraBands[band], uAurora * night * (0.22 - float(band) * 0.04));
      }
    }
  }
  if (uWeather.x > 0.03) col = mix(col, RGB(78, 88, 104), uWeather.x * 0.08);
  return col;
}

float cloudShadowAt(vec2 world) {
  float alpha = 0.025 + uWeather.x * 0.14;
  float shadow = 0.0;
  for (int n = 0; n < 5; n++) {
    float fn = float(n);
    vec2 pos = vec2(
      mod(uTime * (0.5 + fn * 0.06 + uGust * 0.9) + fn * 31.0, 160.0) - 20.0,
      12.0 + fn * 15.0
    );
    vec2 d = abs(world - pos);
    if (d.x < 7.5 && d.y < 2.0) shadow = 1.0;
    vec2 d2 = abs(world - (pos + vec2(4.0, -3.0)));
    if (d2.x < 4.0 && d2.y < 1.5) shadow = 1.0;
  }
  return shadow * alpha;
}

// 太阳方位的 2D 光方向（指向太阳）；树影、坡向光照与水面反光共用同一来源。
vec2 sunDir2D() {
  float angle = (uDay - 0.25) * TAU;
  return normalize(vec2(cos(angle), sin(angle) * 0.5 + 0.55));
}

// 坡向光照：海拔场经 LINEAR 采样平滑求梯度（逐像素连续，无格台阶），太阳方位随昼夜转动。
float slopeShade(vec2 world, float night) {
  vec2 grad = vec2(
    texture(uFieldsSmooth, (world + vec2(0.75, 0.0)) / WORLD).r - texture(uFieldsSmooth, (world - vec2(0.75, 0.0)) / WORLD).r,
    texture(uFieldsSmooth, (world + vec2(0.0, 0.75)) / WORLD).r - texture(uFieldsSmooth, (world - vec2(0.0, 0.75)) / WORLD).r
  );
  if (grad.x == 0.0 && grad.y == 0.0) return 1.0;
  vec3 normal = normalize(vec3(-grad.x, -grad.y, 0.4));
  vec2 lightDir = sunDir2D();
  float shade = clamp(dot(normal.xy, lightDir) * 0.5 + 0.62, 0.7, 1.16);
  return mix(shade, 1.0, night * 0.72);
}

// 树冠实时投影：沿太阳反方向步进采样树冠覆盖通道（marks.a）。
// 清晨与黄昏影子被拉长，正午收拢到树底；夜晚无影。
float canopyShadow(vec2 world) {
  if (uDaylight < 0.07) return 0.0;
  vec2 dir = -sunDir2D();
  float len = mix(7.0, 2.0, clamp(uDaylight * 1.35, 0.0, 1.0));
  float shade = 0.0;
  for (int i = 1; i <= 6; i++) {
    float t = len * (float(i) + 0.35) / 6.35;
    vec2 p = world + dir * t;
    if (p.x < 0.0 || p.y < 0.0 || p.x >= WORLD.x || p.y >= WORLD.y) break;
    float c = texture(uMarks, p / WORLD).a;
    shade = max(shade, c * (1.0 - float(i) / 7.0));
  }
  return clamp(shade, 0.0, 1.0) * clamp(uDaylight * 1.25, 0.0, 1.0);
}

// 火焰照亮：向周围采样火场强度，夜晚把邻近地面染成跳动的暖橙。
float fireGlow(vec2 world) {
  vec2 c = (world + 0.5) / WORLD;
  vec2 d1 = vec2(1.7, 0.0) / WORLD, d2 = vec2(0.0, 1.7) / WORLD;
  vec2 d3 = vec2(3.2, 0.0) / WORLD, d4 = vec2(0.0, 3.2) / WORLD;
  float glow = texture(uFields, c).a * 0.75;
  glow += texture(uFields, c + d1).a * 0.45;
  glow += texture(uFields, c - d1).a * 0.45;
  glow += texture(uFields, c + d2).a * 0.45;
  glow += texture(uFields, c - d2).a * 0.45;
  glow += texture(uFields, c + d3).a * 0.25;
  glow += texture(uFields, c - d3).a * 0.25;
  glow += texture(uFields, c + d4).a * 0.25;
  glow += texture(uFields, c - d4).a * 0.25;
  float flicker = 0.82 + 0.18 * sin(uTime * 7.3 + world.x * 2.7 + world.y * 1.9);
  return clamp(glow, 0.0, 1.0) * flicker * mix(0.3, 1.0, clamp((0.42 - uDaylight) / 0.42, 0.0, 1.0));
}

vec3 landColor(vec2 tile, vec2 world, vec4 fields, vec4 marks, float night, float px) {
  float biome = marks.r * 255.0;
  vec2 f = fract(world);
  // 颗粒度 LOD：远景淡出高频颗粒（防摩尔纹闪斑），近景解锁更细的纹理层。
  float lodFar = clamp((uViewScale - 10.0) / 6.0, 0.0, 1.0);
  float lodNear = clamp((uViewScale - 30.0) / 16.0, 0.0, 1.0);
  vec3 col = landKindColor(biome);
  float wet = fields.g;
  float waterLevel = fields.b * 1.25;
  if (wet > 0.68 && biome != BIOME_BANK && biome != BIOME_ROCK) {
    vec3 wetCol = uSeason > 2.5 ? RGB(146, 159, 145) : RGB(95, 125, 92);
    // 积雪时压平湿地对比，避免雪原出现格子被。
    col = mix(col, wetCol, 1.0 - uSnow * 0.9);
  }
  // 地表细节：低频起伏恒定；高频噪声与像素颗粒只在够近时浮现。
  float detail = fbm(world * 2.7) * (0.55 + lodFar * 0.45) * 0.14;
  detail += (vnoise(world * 8.3 + 3.1) * 0.62 + vnoise(world * 17.1 + 9.7) * 0.38) * lodNear * 0.1;
  col *= 0.94 + detail;
  col *= 0.97 + hash(floor(world * 3.0) + 3.7) * (0.02 + 0.04 * lodFar);
  float speck = hash(floor(world) + 1.3);
  if (lodFar > 0.2) {
    // 斑点落在格内随机亚格点上（对应旧版格内 1-2 像素小点），避免整格色块。
    vec2 speckPos = vec2(hash(floor(world) + 7.7), hash(floor(world) + 3.1));
    float dSpeck = length(fract(world) - speckPos);
    if (biome != BIOME_ROCK) {
      if (speck > 0.82 && dSpeck < 0.13) {
        vec3 speckCol = uSeason > 1.5 && uSeason < 2.5 ? RGB(208, 163, 96)
          : uSeason > 2.5 ? RGB(213, 216, 200) : RGB(169, 173, 118);
        col = mix(col, speckCol, smoothstep(0.13, 0.03, dSpeck) * 0.9);
      }
      if (speck < 0.07 && dSpeck < 0.11) col = mix(col, RGB(75, 102, 83), smoothstep(0.11, 0.02, dSpeck));
    } else {
      if (speck > 0.55 && dSpeck < 0.16) col = mix(col, RGB(165, 161, 143), smoothstep(0.16, 0.05, dSpeck));
      if (speck < 0.3 && dSpeck < 0.14) col = mix(col, RGB(92, 91, 100), smoothstep(0.14, 0.04, dSpeck));
    }
  }
  // 近景专属：草甸与河岸的小草簇、林地与河岸的碎石，够近时地面才"长出"细节。
  if (lodNear > 0.05 && biome < 3.5 && biome > 0.5) {
    float tuftSeed = hash(floor(world) + 12.9);
    if (biome < 1.5 || biome > 2.5) {
      // 草簇：两三根受光草叶立在暗色基座上。
      if (tuftSeed > 0.56) {
        vec2 tuftPos = vec2(hash(floor(world) + 4.7), hash(floor(world) + 6.1)) * 0.76 + 0.12;
        vec2 dT = fract(world) - tuftPos;
        float blade = step(abs(dT.x + dT.y * 0.3), 0.05) * step(dT.y, 0.02) * step(-0.3, dT.y);
        float tip = step(abs(dT.x + dT.y * 0.3), 0.05) * step(abs(dT.y + 0.28), 0.07);
        float greener = tuftSeed > 0.8 ? 1.0 : 0.55;
        col = mix(col, RGB(58, 88, 56), blade * lodNear * 0.6);
        col = mix(col, mix(RGB(110, 142, 76), RGB(136, 164, 84), greener), tip * lodNear * 0.85);
      }
    } else if (tuftSeed > 0.74) {
      // 林地碎石：一小一大的两粒石子与暗影。
      vec2 stonePos = vec2(hash(floor(world) + 13.7), hash(floor(world) + 17.9)) * 0.68 + 0.16;
      float dSt = length(fract(world) - stonePos);
      col = mix(col, RGB(94, 92, 88), smoothstep(0.13, 0.1, dSt) * lodNear * 0.45);
      col = mix(col, RGB(146, 142, 128), smoothstep(0.09, 0.05, dSt) * lodNear * 0.8);
    }
  }
  // 兽径。
  col = mix(col, RGB(183, 163, 123), clamp(marks.g, 0.0, 1.0) * 0.76);
  // biome 边缘过渡：向不同邻居渗色，并随噪声深浅不一。格中心的像素跳过邻格采样。
  bool nearEdge = f.x < 0.34 || f.x > 0.66 || f.y < 0.34 || f.y > 0.66;
  if (nearEdge) {
    float bN = tile.y > 0.5 ? biomeAt(tile + vec2(0.0, -1.0)) : 0.0;
    float bS = tile.y < WORLD.y - 1.5 ? biomeAt(tile + vec2(0.0, 1.0)) : 0.0;
    float bW = tile.x > 0.5 ? biomeAt(tile + vec2(-1.0, 0.0)) : 0.0;
    float bE = tile.x < WORLD.x - 1.5 ? biomeAt(tile + vec2(1.0, 0.0)) : 0.0;
    float edgeSeed = hash(floor(world * 2.0) + 9.1) * 0.35;
    if (bW != biome && f.x < 0.32) col = mix(col, landKindColor(bW), smoothstep(0.32, 0.04, f.x) * (0.45 + edgeSeed));
    if (bE != biome && f.x > 0.68) col = mix(col, landKindColor(bE), smoothstep(0.68, 0.96, f.x) * (0.45 + edgeSeed));
    if (bN != biome && f.y < 0.32) col = mix(col, landKindColor(bN), smoothstep(0.32, 0.04, f.y) * (0.45 + edgeSeed));
    if (bS != biome && f.y > 0.68) col = mix(col, landKindColor(bS), smoothstep(0.68, 0.96, f.y) * (0.45 + edgeSeed));
    // 岛屿边界描边：外缘上亮下暗。
    bool edgeTop = tile.y < 0.5 || bN < 0.5 || bW < 0.5;
    bool edgeBottom = tile.y > WORLD.y - 1.5 || bS < 0.5 || bE < 0.5;
    if (edgeTop && f.y < 0.18) col = uSeason > 2.5 ? RGB(212, 215, 198) : RGB(193, 189, 139);
    if (edgeBottom && f.y > 0.7) col = RGB(73, 71, 90);
  }
  // 火的焦土色。
  float fire = fields.a;
  if (fire > 0.02) col = mix(col, RGB(52, 38, 38), clamp(fire * 0.6, 0.0, 0.55));
  // 坡向光照与晴光暖调。
  col *= slopeShade(world, night);
  col = mix(col, col * vec3(1.07, 1.03, 0.92), uSunBoost * 0.5);
  // 积雪：覆盖度带噪声起伏，让雪线有机而非整格一致。
  float snowNoise = 0.72 + vnoise(world * 0.9 + 4.2) * 0.28;
  col = mix(col, RGB(215, 222, 212), clamp(uSnow * snowNoise * 1.1, 0.0, 0.94));
  // 地面天气：雨后湿洼点与残雪点（亚格点，避免逐格规律感）。
  float wetSpot = hash(floor(world) + 5.7);
  vec2 spotPos = vec2(hash(floor(world) + 2.9), hash(floor(world) + 8.4));
  float dSpot = length(fract(world) - spotPos);
  if (uWeather.y > 0.08 && wet > 0.74 && wetSpot > 0.62 && dSpot < 0.2) {
    col = mix(col, RGB(118, 155, 154), uWeather.y * smoothstep(0.2, 0.05, dSpot));
  }
  if (uSnow > 0.08 && wetSpot > 0.4 && dSpot < 0.17) {
    col = mix(col, RGB(228, 232, 221), uSnow * smoothstep(0.17, 0.04, dSpot) * 0.7);
  }
  // 积水漫过陆地。
  if (waterLevel > 0.28) {
    float flood = clamp(waterLevel * 0.72, 0.0, 0.9);
    vec3 floodCol = mix(RGB(110, 158, 156), RGB(81, 127, 137), clamp((waterLevel - 0.3) * 1.4, 0.0, 1.0));
    float ripple = sin(world.x * 2.1 + world.y * 1.4 + uTime * 1.6) * 0.5 + 0.5;
    col = mix(col, floodCol * (0.94 + ripple * 0.12), flood);
  }
  // 树冠实时投影：随太阳方位移动、清晨黄昏拉长（略偏冷的天光色）。
  float canopy = canopyShadow(world);
  if (canopy > 0.004) col = mix(col, col * vec3(0.55, 0.62, 0.8), canopy * 0.75);
  // 火焰照亮：黑夜里的火场把周围地面染成跳动的暖橙。
  float fireLit = fireGlow(world);
  if (fireLit > 0.004) {
    col = mix(col, RGB(232, 128, 62), clamp(fireLit * 0.7, 0.0, 0.8));
    col = min(col + vec3(0.5, 0.22, 0.06) * fireLit * 0.4, vec3(1.0));
  }
  // 云影。
  col *= 1.0 - cloudShadowAt(world);
  return col;
}

vec3 waterColor(vec2 tile, vec2 world, vec4 fields, float night) {
  float depth = fields.b * 1.25;
  vec3 shallow = waterSeason(uSeason);
  vec3 deep = RGB(81, 127, 137);
  vec3 col = mix(shallow, deep, clamp((depth - 0.6) * 0.9, 0.0, 0.65));
  // 流动波纹：沿河向移动 + 阵风扰动。
  float flow = sin(world.x * 2.3 + world.y * 1.15 - uTime * (1.35 + uGust * 0.9) + hash(floor(world) + 2.2) * 5.0);
  col *= 0.94 + flow * 0.09;
  float sparkle = hash(floor(world * 2.0) + floor(uTime * (4.0 + uGust * 3.0)) * 0.37);
  if (sparkle > 0.9) col = mix(col, mix(RGB(180, 208, 193), RGB(244, 222, 160), uDaylight), 0.75);
  // 日 / 月光的水面镜面反光带：沿太阳方位穿过水面的一条闪烁亮轴。
  vec2 sunDir = sunDir2D();
  vec2 toSun = world - uCam;
  float across = dot(toSun, vec2(-sunDir.y, sunDir.x));
  float band = exp(-across * across * 0.09);
  float shimmer = vnoise(world * 3.1 + vec2(0.0, uTime * (1.6 + uGust))) * 0.65 + hash(floor(world * 2.0) + floor(uTime * 6.0) * 0.13) * 0.35;
  vec3 glareColor = mix(RGB(172, 198, 224), RGB(255, 216, 132), uDaylight);
  float glare = clamp(band * shimmer * (0.35 + uDaylight * 0.55), 0.0, 0.8);
  col = mix(col, glareColor, glare);
  // 岸沫：邻接陆地的一侧泛起呼吸般的浅色带。
  float bN = tile.y > 0.5 ? biomeAt(tile + vec2(0.0, -1.0)) : 0.0;
  float bS = tile.y < WORLD.y - 1.5 ? biomeAt(tile + vec2(0.0, 1.0)) : 0.0;
  float bW = tile.x > 0.5 ? biomeAt(tile + vec2(-1.0, 0.0)) : 0.0;
  float bE = tile.x < WORLD.x - 1.5 ? biomeAt(tile + vec2(1.0, 0.0)) : 0.0;
  vec2 f = fract(world);
  float foamMask = 0.0;
  if (bW > 0.5 && bW != 4.0 && f.x < 0.3) foamMask = smoothstep(0.3, 0.02, f.x);
  if (bE > 0.5 && bE != 4.0 && f.x > 0.7) foamMask = max(foamMask, smoothstep(0.7, 0.98, f.x));
  if (bN > 0.5 && bN != 4.0 && f.y < 0.3) foamMask = max(foamMask, smoothstep(0.3, 0.02, f.y));
  if (bS > 0.5 && bS != 4.0 && f.y > 0.7) foamMask = max(foamMask, smoothstep(0.7, 0.98, f.y));
  float breath = 0.55 + 0.45 * sin(uTime * 2.2 + world.x * 2.0 + world.y * 3.0);
  col = mix(col, RGB(178, 205, 196), foamMask * breath * 0.75);
  // 水面倒一点天色。
  vec3 skyTint = mix(RGB(34, 42, 66), RGB(178, 200, 214), uDaylight);
  col = mix(col, skyTint, 0.14 + uWeather.x * 0.06);
  // 夜晚压暗。
  col *= mix(1.0, 0.82, night * 0.5);
  return col;
}

void main() {
  vec2 s = screen2d();
  float px = uRes.y / 450.0;
  float night = clamp((0.42 - uDaylight) / 0.42, 0.0, 1.0);
  vec3 col = skyColor(s, night, px);
  vec2 world = worldPos();
  vec2 tile = floor(world);
  if (inside(tile)) {
    vec4 fields = fieldsAt(tile);
    vec4 marks = marksAt(tile);
    float biome = marks.r * 255.0;
    if (biome >= 0.5) {
      if (biome == 4.0 || fields.b * 1.25 > 0.28) col = waterColor(tile, world, fields, night);
      else col = landColor(tile, world, fields, marks, night, px);
      // 晨雾贴地聚集：低海拔与远离视线中心处更浓，雾漫过河谷。
      if (uWeather.z > 0.01) {
        float mistLift = clamp(1.0 - fields.r * 1.6, 0.0, 1.0);
        float r = length((s - uRes * 0.5) / uRes.y);
        col = mix(col, RGB(200, 212, 201), uWeather.z * (0.05 + mistLift * 0.26) * smoothstep(0.25, 0.9, r));
      }
      // 黄金时刻：日出日落把大地染成暖金。
      float golden = clamp(1.0 - abs(uDaylight - 0.18) * 3.2, 0.0, 1.0);
      if (golden > 0.01) col *= mix(vec3(1.0), vec3(1.17, 1.0, 0.76), golden * 0.75);
    }
  }
  fragColor = vec4(col, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? '未知着色器错误';
    gl.deleteShader(shader);
    throw new Error(`森林着色器编译失败：${log}`);
  }
  return shader;
}

export interface TerrainGL {
  failed(): boolean;
  resize(width: number, height: number): void;
  render(world: World, camera: TerrainGLCamera, env: Environment, weather: WeatherVisual, visualTime: number): void;
  dispose(): void;
}

export function createTerrainGL(canvas: HTMLCanvasElement): TerrainGL | null {
  const fail = (reason: string): null => {
    // 供诊断读取：为什么这片森林退回了 2D 地形。
    (globalThis as { __terrainGLError?: string }).__terrainGLError = reason;
    return null;
  };
  const gl = canvas.getContext('webgl2', {
    alpha: false, depth: false, stencil: false, antialias: false, powerPreference: 'high-performance',
  });
  if (!gl) return fail('此浏览器不提供 WebGL2 上下文');
  try {
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SRC));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SRC));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`森林着色器链接失败：${gl.getProgramInfoLog(program) ?? ''}`);
    }
    gl.useProgram(program);

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tileCount = WORLD_W * WORLD_H;
    const fieldsData = new Uint8Array(tileCount * 4);
    const marksData = new Uint8Array(tileCount * 4);
    // 树冠覆盖度图（喂给 marks.a 供实时投影 march 采样）；乔木生长缓慢，间隔重建即可。
    const canopyMap = new Uint8Array(tileCount);
    let canopyTick = 0;
    function rebuildCanopy(world: World): void {
      canopyMap.fill(0);
      for (const plant of world.plants) {
        if (!plant.alive || (plant.species !== 'oak' && plant.species !== 'pine') || plant.growth < 0.5) continue;
        const cx = Math.floor(plant.x), cy = Math.floor(plant.y);
        const radius = (plant.species === 'oak' ? 5.6 : 4.6) * Math.sqrt(clamp(plant.growth, 0, 1));
        const strength = clamp(plant.growth * (0.45 + plant.health * 0.55), 0, 1) * 255;
        const r = Math.ceil(radius);
        for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
          const x = cx + ox, y = cy + oy;
          if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) continue;
          const d = Math.hypot(ox, oy);
          if (d > radius) continue;
          const i = y * WORLD_W + x;
          const v = strength * (1 - d / radius);
          if (v > canopyMap[i]) canopyMap[i] = Math.round(v);
        }
      }
    }
    const makeTexture = (filter: number): WebGLTexture => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, WORLD_W, WORLD_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return tex;
    };
    const fieldsTex = makeTexture(gl.NEAREST);
    const marksTex = makeTexture(gl.NEAREST);
    const fieldsSmoothTex = makeTexture(gl.LINEAR);
    gl.uniform1i(gl.getUniformLocation(program, 'uFields'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uMarks'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'uFieldsSmooth'), 2);

    const u = (name: string) => gl.getUniformLocation(program, name)!;
    const loc = {
      res: u('uRes'), cam: u('uCam'), scale: u('uScale'), shake: u('uShake'), viewScale: u('uViewScale'),
      seed: u('uSeed'), time: u('uTime'), day: u('uDay'), daylight: u('uDaylight'), season: u('uSeason'),
      weather: u('uWeather'), gust: u('uGust'), aurora: u('uAurora'), snow: u('uSnow'),
      sunBoost: u('uSunBoost'), rainbow: u('uRainbow'),
    };

    function packFields(world: World): void {
      const { terrain } = world;
      if (++canopyTick % 12 === 0) rebuildCanopy(world);
      for (let i = 0; i < tileCount; i++) {
        const o = i * 4;
        fieldsData[o] = Math.round(clamp(terrain.elevation[i], 0, 1) * 255);
        fieldsData[o + 1] = Math.round(clamp(terrain.moisture[i], 0, 1) * 255);
        fieldsData[o + 2] = Math.round(clamp(terrain.water[i] / 1.25, 0, 1) * 255);
        fieldsData[o + 3] = Math.round(clamp(terrain.fire[i], 0, 1) * 255);
        marksData[o] = terrain.biome[i];
        marksData[o + 1] = terrain.trail[i];
        marksData[o + 2] = terrain.succession[i];
        marksData[o + 3] = canopyMap[i];
      }
    }

    let lost = false;
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      lost = true;
    });

    return {
      failed: () => lost || gl.isContextLost(),
      resize(width: number, height: number) {
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        gl.viewport(0, 0, width, height);
      },
      render(world, camera, env, weather, visualTime) {
        if (lost || gl.isContextLost()) return;
        packFields(world);
        // texSubImage2D 写入当前激活纹理单元上的绑定纹理；场数据同时喂给逐格与平滑两个采样器。
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fieldsTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WORLD_W, WORLD_H, gl.RGBA, gl.UNSIGNED_BYTE, fieldsData);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, fieldsSmoothTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WORLD_W, WORLD_H, gl.RGBA, gl.UNSIGNED_BYTE, fieldsData);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, marksTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WORLD_W, WORLD_H, gl.RGBA, gl.UNSIGNED_BYTE, marksData);
        gl.uniform2f(loc.res, canvas.width, canvas.height);
        gl.uniform2f(loc.cam, camera.x, camera.y);
        gl.uniform1f(loc.scale, camera.scale);
        gl.uniform1f(loc.viewScale, camera.scale);
        gl.uniform2f(loc.shake, camera.shakeX, camera.shakeY);
        gl.uniform1f(loc.seed, (world.seed % 997) + 0.5);
        gl.uniform1f(loc.time, visualTime);
        gl.uniform1f(loc.day, env.day);
        gl.uniform1f(loc.daylight, env.daylight);
        gl.uniform1f(loc.season, env.seasonIndex);
        gl.uniform4f(loc.weather, weather.cloud, weather.rain, weather.mist, weather.storm);
        gl.uniform1f(loc.gust, weather.gust);
        gl.uniform1f(loc.aurora, weather.aurora);
        gl.uniform1f(loc.snow, weather.snow);
        gl.uniform1f(loc.sunBoost, world.sunBoost);
        gl.uniform1f(loc.rainbow, world.rainbow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose() {
        gl.deleteTexture(fieldsTex);
        gl.deleteTexture(marksTex);
        gl.deleteTexture(fieldsSmoothTex);
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      },
    };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}
