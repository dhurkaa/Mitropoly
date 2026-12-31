import * as THREE from 'three';

/**
 * Surface quality for the whole game: everything here is generated, there are no image files.
 *
 *   surface(material)          – gives a textured material a normal map and a roughness map worked
 *                                out from its own picture (wood grain, brick joints, leather cells…)
 *   enhance(material, options) – adds shader effects to a standard/physical material:
 *       noise    procedural 3D noise that breaks up colour and roughness (0..1)
 *       bump     how much that noise also dents the surface, scale: noise cells per metre
 *       sss      subsurface scattering tint (skin, leaves, lamp shades): light bleeds past the
 *                shadow edge and glows through from behind
 *       rim      Fresnel rim light strength (characters, chairs)
 *       reflect  samples the planar floor reflection (postfx.js draws it)
 *   upgrade(root)              – both of the above for every plain material below `root`
 *   installSoftShadows()       – shadows that are sharp at the contact and get softer with distance
 */

/** Uniforms shared by every enhanced material (changing one here changes them all). */
export const FX = {
  uRimColor: { value: new THREE.Color('#ffd9b0') },
  uNoiseOn: { value: 1 },
  uReflOn: { value: 0 },
  uReflTex: { value: null },
  uReflMatrix: { value: new THREE.Matrix4() },
};

let detailed = true;
/** Off (low graphics, phones): materials stay plain, with no extra maps or shader work. Set before anything is built. */
export function setSurfaces(on) { detailed = on; }
export const surfacesOn = () => detailed;

// ---------------- generated maps ----------------
const N = 256;
let baseNoise = null;

/** Tileable fractal noise, N×N, 0..1. */
export function fbmTile() {
  if (baseNoise) return baseNoise;
  let seed = 90210;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = new Float32Array(N * N);
  let amp = 0.5;
  let total = 0;
  for (let period = 8; period <= 128; period *= 2) {
    const lattice = Float32Array.from({ length: period * period }, rnd);
    const k = period / N;
    for (let y = 0; y < N; y++) {
      const fy = y * k, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % period) * period, r1 = ((y0 + 1) % period) * period;
      for (let x = 0; x < N; x++) {
        const fx = x * k, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const a = x0 % period, b = (x0 + 1) % period;
        const top = lattice[r0 + a] + (lattice[r0 + b] - lattice[r0 + a]) * sx;
        const bot = lattice[r1 + a] + (lattice[r1 + b] - lattice[r1 + a]) * sx;
        out[y * N + x] += (top + (bot - top) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  baseNoise = out;
  return out;
}

/** Leather: rounded cells with creases between them (Worley noise), N×N, 0..1. */
function leatherCells() {
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const C = 40;
  const px = Float32Array.from({ length: C * C }, rnd), py = Float32Array.from({ length: C * C }, rnd);
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * C, fy = (y / N) * C, cx = Math.floor(fx), cy = Math.floor(fy);
      let f1 = 9, f2 = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = ((cy + j + C) % C) * C + ((cx + i + C) % C);
          const d = Math.hypot(cx + i + px[k] - fx, cy + j + py[k] - fy);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      out[y * N + x] = Math.min(1, (f2 - f1) * 2.6);
    }
  }
  return out;
}

/** Height field → normal map + roughness map textures (tileable). */
function mapsFromHeight(h, w, { strength, lo, hi, smudge = 0.25 }) {
  const noise = fbmTile();
  const nrm = new Uint8Array(w * w * 4);
  const rgh = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) {
    const up = ((y + w - 1) % w) * w, dn = ((y + 1) % w) * w, row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const dx = (h[row + ((x + w - 1) % w)] - h[row + ((x + 1) % w)]) * strength;
      const dy = (h[up + x] - h[dn + x]) * strength;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nrm[i * 4] = (dx * l * 0.5 + 0.5) * 255;
      nrm[i * 4 + 1] = (dy * l * 0.5 + 0.5) * 255;
      nrm[i * 4 + 2] = (l * 0.5 + 0.5) * 255;
      nrm[i * 4 + 3] = 255;
      const n = noise[(Math.floor((y * N) / w) % N) * N + (Math.floor((x * N) / w) % N)];
      const r = Math.max(0, Math.min(1, hi - (hi - lo) * h[i] + (n - 0.5) * smudge));
      rgh[i * 4] = 255; rgh[i * 4 + 1] = r * 255; rgh[i * 4 + 2] = 0; rgh[i * 4 + 3] = 255;
    }
  }
  const tex = (data) => {
    const t = new THREE.DataTexture(data, w, w);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.flipY = false;
    t.needsUpdate = true;
    return t;
  };
  return { normal: tex(nrm), rough: tex(rgh) };
}

/** Brightness of a painted texture as a height field (dark joints and grain lie deeper). */
function heightFromCanvas(canvas, noiseAmount) {
  const w = canvas.width;
  const px = canvas.getContext('2d').getImageData(0, 0, w, w).data;
  const h = new Float32Array(w * w);
  const noise = fbmTile();
  // DataTextures aren't flipped like canvas textures, so read the picture bottom-up.
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((w - 1 - y) * w + x) * 4;
      const n = noise[(Math.floor((y * N) / w) % N) * N + (Math.floor((x * N) / w) % N)];
      h[y * w + x] = (px[s] * 0.35 + px[s + 1] * 0.5 + px[s + 2] * 0.15) / 255 + (n - 0.5) * noiseAmount;
    }
  }
  return h;
}

/** How each kind of picture turns into a surface. `rough` is the material's new base roughness. */
const KINDS = {
  wood: { strength: 5, noise: 0.12, lo: 0.55, hi: 1, scale: 0.7, rough: 0.62 },
  plank: { strength: 3.2, noise: 0.1, lo: 0.4, hi: 0.95, smudge: 0.55, scale: 0.8, rough: 0.62 },
  brick: { strength: 5, noise: 0.35, lo: 0.8, hi: 1, scale: 1.4 },
  wallpaper: { strength: 4, noise: 0.05, lo: 0.45, hi: 1, scale: 0.7 },
  fabric: { strength: 7, noise: 0.05, lo: 0.85, hi: 1, scale: 0.8 },
  marble: { strength: 0, noise: 0.05, lo: 0.6, hi: 1, smudge: 0.7, scale: 0, rough: 0.2 },
  leather: { strength: 1.5, lo: 0.6, hi: 1, smudge: 0.4, scale: 0.75, rough: 0.58, repeat: 1.6, cells: true },
};
const shared = new Map(); // picture (or kind) → { normal, rough }
const tiled = new Map();  // …the same, cloned per repeat

function mapsFor(tex, kind) {
  const K = KINDS[kind];
  const id = K.cells ? kind : tex.source.uuid;
  if (!shared.has(id)) {
    const h = K.cells ? leatherCells() : heightFromCanvas(tex.image, K.noise);
    shared.set(id, mapsFromHeight(h, K.cells ? N : tex.image.width, K));
  }
  const f = K.repeat || 1;
  const rx = tex.repeat.x * f, ry = tex.repeat.y * f;
  const key = `${id}|${rx}|${ry}`;
  if (!tiled.has(key)) {
    const m = shared.get(id);
    const at = (t) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
    tiled.set(key, { normal: at(m.normal), rough: at(m.rough) });
  }
  return tiled.get(key);
}

/** Normal and roughness maps for a material whose texture says what it is (userData.kind). */
export function surface(m) {
  if (!detailed) return m;
  const kind = m.map && m.map.userData.kind;
  const K = KINDS[kind];
  if (!K || m.normalMap || m.roughnessMap) return m;
  const { normal, rough } = mapsFor(m.map, kind);
  if (K.scale) { m.normalMap = normal; m.normalScale = new THREE.Vector2(K.scale, K.scale); }
  m.roughnessMap = rough;
  if (K.rough) m.roughness = Math.min(1, Math.max(K.rough, m.roughness * 1.2));
  return m;
}

// ---------------- shader effects ----------------
const NOISE_GLSL = /* glsl */`
uniform float uNoiseOn;
float fxHash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fxNoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fxHash(i), fxHash(i + vec3(1,0,0)), f.x), mix(fxHash(i + vec3(0,1,0)), fxHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fxHash(i + vec3(0,0,1)), fxHash(i + vec3(1,0,1)), f.x), mix(fxHash(i + vec3(0,1,1)), fxHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/** Skin: light wraps past the terminator with a red tint and shines through thin parts from behind. */
const sssChunk = (tint, amount) => THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  /* glsl */`reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
  {
    const vec3 sssTint = vec3(${tint});
    float ndl = dot( geometryNormal, directLight.direction );
    float wrapped = saturate( ( ndl + 0.5 ) / 1.5 );
    vec3 bleed = max( 0.0, wrapped * wrapped - saturate( ndl ) ) * sssTint;
    float through = pow( saturate( dot( geometryViewDir, - normalize( directLight.direction + geometryNormal * 0.35 ) ) ), 3.0 );
    reflectedLight.directDiffuse += ( bleed * 1.3 + through * 0.9 * sssTint ) * ${amount} * directLight.color * BRDF_Lambert( material.diffuseColor );
  }`,
);

const f = (x) => { const s = String(x); return /[.e]/.test(s) ? s : `${s}.0`; };

/** A copy that looks the same: clone() alone forgets the shader additions and the phones' matte lighting. */
export function cloneLook(m) {
  const c = m.clone();
  if (m.userData.fx) { c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; }
  if (m.userData.lite) matte(c);
  return c;
}

/** Turns a PBR material into a matte one in place (phones, see lite.js). */
export function matte(m) {
  m.userData.lite = true;
  m.isMeshStandardMaterial = false;
  m.isMeshLambertMaterial = true;
  m.type = 'MeshLambertMaterial';
  Object.assign(m, { specularMap: null, envMap: null, combine: THREE.MultiplyOperation, reflectivity: 1, refractionRatio: 0.98 });
  m.normalMap = m.roughnessMap = m.metalnessMap = m.bumpMap = null;
  m.needsUpdate = true;
}

/**
 * Add effects to a MeshStandardMaterial / MeshPhysicalMaterial. Options are baked into the shader,
 * so materials with the same options share one program.
 */
export function enhance(m, o = {}) {
  if (!detailed || m.userData.fx || !m.isMeshStandardMaterial) return m;
  const { noise = 0, scale = 40, bump = 0, sss = null, sssAmount = 1, rim = 0, reflect = false } = o;
  m.userData.fx = true;
  const tint = sss ? new THREE.Color(sss).toArray().map((v) => f(Number(v.toFixed(3)))).join(', ') : '';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNoiseOn: FX.uNoiseOn, uRimColor: FX.uRimColor });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFxPos;\nvarying vec3 vFxWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFxPos = position;\nvFxWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    let fs = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vFxPos;
varying vec3 vFxWorld;
uniform vec3 uRimColor;
${NOISE_GLSL}
${reflect ? 'uniform sampler2D uReflTex;\nuniform mat4 uReflMatrix;\nuniform float uReflOn;' : ''}`);
    if (noise) {
      // Fine noise fades out with distance, before it could shimmer.
      fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float fxH = 0.0;
float fxFade = uNoiseOn * (1.0 - smoothstep(3.0, 11.0, length(vViewPosition)));
{
  vec3 q = vFxPos * ${f(scale)};
  float coarse = fxNoise(q * 0.13);
  float fine = 0.5;
  if (fxFade > 0.01) { fine = fxNoise(q) * 0.65 + fxNoise(q * 2.7) * 0.35; fxH = fine * fxFade; }
  float n = (coarse - 0.5) * 0.7 * uNoiseOn + (fine - 0.5) * fxFade;
  diffuseColor.rgb *= 1.0 + n * ${f(noise)};
  roughnessFactor = clamp(roughnessFactor * (1.0 + n * ${f(noise * 1.6)}), 0.04, 1.0);
}`);
      if (bump) {
        fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (fxFade > 0.01) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec2 dh = clamp(vec2(dFdx(fxH), dFdy(fxH)), -0.4, 0.4) * ${f(bump)} / ${f(scale)};
  normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
}`);
      }
    }
    if (sss) fs = fs.replace('#include <lights_physical_pars_fragment>', sssChunk(tint, f(sssAmount)));
    if (reflect) {
      Object.assign(sh.uniforms, { uReflOn: FX.uReflOn, uReflTex: FX.uReflTex, uReflMatrix: FX.uReflMatrix });
      fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (uReflOn > 0.0) {
  // The varnish: a mirror image, broken up by the grain (normal map) and blurred by roughness.
  vec4 rc = uReflMatrix * vec4(vFxWorld, 1.0);
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  vec2 ruv = rc.xy / rc.w + wn.xz * 0.035;
  float lod = 0.6 + roughnessFactor * 3.4;
  vec2 o = exp2(lod) * 0.9 / vec2(textureSize(uReflTex, 0));
  vec3 refl = ( textureLod(uReflTex, ruv + o * vec2(0.5, 0.9), lod).rgb + textureLod(uReflTex, ruv + o * vec2(-0.9, 0.4), lod).rgb
              + textureLod(uReflTex, ruv + o * vec2(0.9, -0.5), lod).rgb + textureLod(uReflTex, ruv + o * vec2(-0.4, -0.9), lod).rgb ) * 0.25;
  float fr = 0.05 + 0.95 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
  float gloss = 1.0 - smoothstep(0.25, 0.95, roughnessFactor) * 0.75;
  reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, min(refl, vec3(6.0)) * saturate(fr * 1.6 + 0.1) * gloss, uReflOn);
}`);
    }
    if (rim) {
      fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float edge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  float up = 0.35 + 0.65 * saturate(inverseTransformDirection(normal, viewMatrix).y * 0.5 + 0.5);
  totalEmissiveRadiance += uRimColor * mix(vec3(0.35), diffuseColor.rgb, 0.65) * edge * up * ${f(rim)};
}`);
    }
    sh.fragmentShader = fs;
  };
  const key = `fx|${noise}|${scale}|${bump}|${tint}|${sssAmount}|${rim}|${reflect}`;
  m.customProgramCacheKey = () => key;
  return m;
}

/** Give every plain material below `root` its maps and a little procedural noise. */
export function upgrade(root, { rim = 0 } = {}) {
  if (!detailed) return;
  const seen = new Set();
  root.traverse((o) => {
    [].concat(o.material || []).forEach((m) => {
      if (seen.has(m)) return;
      seen.add(m);
      // Materials with their own shader (cards, chips), see-through ones and screens stay as they are.
      if (!m.isMeshStandardMaterial || m.transparent || m.userData.fx || m.userData.plain || m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) return;
      surface(m);
      if (m.map && !m.map.userData.kind) return; // posters, boards, dials
      const metal = m.metalness > 0.6;
      const cloth = m.map && m.map.userData.kind === 'fabric';
      enhance(m, { noise: metal ? 0.3 : m.map ? 0.22 : 0.3, scale: metal ? 60 : 45, bump: m.map || metal ? 0 : 0.08, rim: cloth ? 0 : rim });
    });
  });
}

// ---------------- soft shadows ----------------
/**
 * Replaces three's PCF-soft filter with percentage-closer soft shadows: look for what blocks the
 * light around this point, and blur more the further away it is. light.shadow.radius is the size of
 * the lamp, in texels of a 2048 map.
 */
export function installSoftShadows() {
  const C = THREE.ShaderChunk;
  if (C.shadowmap_pars_fragment.includes('pcssShadow')) return;
  const from = C.shadowmap_pars_fragment.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  const to = C.shadowmap_pars_fragment.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  const anchor = 'float getShadow( sampler2D shadowMap';
  if (from < 0 || to < 0 || !C.shadowmap_pars_fragment.includes(anchor)) return; // another three version: keep its own filter
  const src = `${C.shadowmap_pars_fragment.slice(0, from)}#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			shadow = pcssShadow( shadowMap, shadowCoord.xyz, pcssPersp, shadowRadius );

		${C.shadowmap_pars_fragment.slice(to)}`;
  // Surfaces turned away from a light don't need its shadow (skin does, a little past the edge).
  C.lights_fragment_begin = C.lights_fragment_begin.replaceAll('( directLight.visible && receiveShadow )', '( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > - 0.4 )');
  C.shadowmap_pars_fragment = src
    .replace(anchor, /* glsl */`
  #if defined( SHADOWMAP_TYPE_PCF_SOFT )
  vec2 pcssDisk( int i, float n, float phi ) {
    float r = sqrt( ( float( i ) + 0.5 ) / n ), a = float( i ) * 2.399963 + phi;
    return vec2( cos( a ), sin( a ) ) * r;
  }
  /* Lamps use a perspective map (near 0.5, far 12): back to metres. */
  float pcssDepth( float z, bool persp ) { return persp ? 6.0 / ( 12.0 - z * 11.5 ) : z; }
  float pcssShadow( sampler2D map, vec3 c, bool persp, float size ) {
    float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
    float s = size / 2048.0;
    float blockers = 0.0, sum = 0.0;
    for ( int i = 0; i < 8; i ++ ) {
      float d = unpackRGBAToDepth( textureLod( map, c.xy + pcssDisk( i, 8.0, phi ) * s * 0.6, 0.0 ) );
      if ( d < c.z ) { blockers += 1.0; sum += d; }
    }
    if ( blockers < 0.5 ) return 1.0;
    float dr = pcssDepth( c.z, persp ), db = pcssDepth( sum / blockers, persp );
    float w = persp ? ( dr - db ) / db : ( dr - db ) * 4.0;
    float r = clamp( w, 0.03, 1.0 ) * s;
    float lit = 0.0;
    for ( int i = 0; i < 14; i ++ ) lit += step( c.z, unpackRGBAToDepth( textureLod( map, c.xy + pcssDisk( i, 14.0, phi ) * r, 0.0 ) ) );
    return lit / 14.0;
  }
  #endif

	${anchor}`)
    .replace('shadowCoord.xyz /= shadowCoord.w;', 'bool pcssPersp = abs( shadowCoord.w - 1.0 ) > 1e-5;\n\t\tshadowCoord.xyz /= shadowCoord.w;');
}
