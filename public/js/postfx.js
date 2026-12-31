import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FX } from './materials.js';

/**
 * How a frame is put together (medium graphics and up):
 *
 *   1. the floor's mirror image, drawn from below the floor       (planar reflection, high+)
 *   2. the scene, antialiased, in HDR, with its depth
 *   3. at half size, one pass that reads the depth and works out
 *        – ambient occlusion: how closed-in every point is
 *        – volumetric light: how much lamp light, moonlight and fire glow hangs in the air
 *      then a blur that respects edges
 *   4. scene × occlusion + light in the air
 *   5. bloom around everything brighter than white (bulbs, neon, embers)
 *   6. ACES filmic tone mapping to the screen
 */

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEPTH = /* glsl */`
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform vec2 uNearFar;
float rawDepth(vec2 uv) { return textureLod(tDepth, uv, 0.0).r; }
float viewDist(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
vec3 viewPos(vec2 uv, float d) { vec4 p = uProjInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
`;

const MAX_LAMPS = 3;
const MAX_GLOWS = 6;

const LIGHT_FRAG = /* glsl */`
#include <common>
#include <packing>
varying vec2 vUv;
${DEPTH}
uniform mat4 uProj;
uniform mat4 uCamWorld;
uniform vec2 uTexel;
uniform float uTime;
uniform float uAoRadius;

struct Lamp { vec3 pos; vec3 color; vec2 cone; mat4 shadow; };
uniform Lamp uLamps[${MAX_LAMPS}];
uniform sampler2D uLampMap[${MAX_LAMPS}];
uniform vec3 uGlowPos[${MAX_GLOWS}];
uniform vec3 uGlowColor[${MAX_GLOWS}];
uniform vec3 uMoonDir;   // towards the moon
uniform vec3 uMoonColor;
uniform mat4 uMoonShadow;
uniform sampler2D uMoonMap;
uniform vec3 uBoxMin;    // the part of the room moonlight can reach
uniform vec3 uBoxMax;

float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
/** Slow drifting haze: the light in the air isn't perfectly even. */
float haze(vec3 p) { return 0.55 + 0.9 * n3(p * 1.7 + vec3(uTime * 0.07, -uTime * 0.05, uTime * 0.04)); }
float litBy(sampler2D map, vec4 c) {
  vec3 p = c.xyz / c.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  return step(p.z - 0.0008, unpackRGBAToDepth(textureLod(map, p.xy, 0.0)));
}

float occlusion(vec3 P, float jitter) {
  // Surface normal from the depth of the closest neighbours on each side.
  vec2 dx = vec2(uTexel.x, 0.0), dy = vec2(0.0, uTexel.y);
  vec3 r = viewPos(vUv + dx, rawDepth(vUv + dx)) - P, l = P - viewPos(vUv - dx, rawDepth(vUv - dx));
  vec3 u = viewPos(vUv + dy, rawDepth(vUv + dy)) - P, d = P - viewPos(vUv - dy, rawDepth(vUv - dy));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float R = uAoRadius, R2 = R * R;
  float px = min(R * uProj[1][1] * 0.5 / -P.z, 0.25); // the radius on screen
  float aspect = uProj[0][0] / uProj[1][1];
  float sum = 0.0;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float a = (float(i) + jitter) / float(AO_SAMPLES);
    float t = a * 6.2831853 * 3.0 + jitter * 6.2831853;
    vec2 uv = vUv + vec2(cos(t) * aspect, sin(t)) * a * px;
    vec3 v = viewPos(uv, rawDepth(uv)) - P;
    float vv = dot(v, v);
    float f = max(R2 - vv, 0.0);
    sum += f * f * f * max((dot(v, n) - 0.012 - 0.0015 * -P.z) / (vv + 0.002), 0.0);
  }
  return pow(max(0.0, 1.0 - sum * 3.2 / (R2 * R2 * R2 * float(AO_SAMPLES)) * R), 1.35);
}

/** Light scattered towards the camera from a lamp's cone. */
vec3 shaft(int k, vec3 o, vec3 dir, float len, float j) {
  Lamp L = uLamps[0];
  if (k == 1) L = uLamps[1]; else if (k == 2) L = uLamps[2];
  if (L.color.r + L.color.g + L.color.b <= 0.0) return vec3(0.0);
  // Samples gather where the ray passes closest to the lamp.
  float mid = dot(L.pos - o, dir);
  float h = max(0.12, length(o + dir * mid - L.pos));
  if (h > 4.2) return vec3(0.0);
  float a0 = atan(-mid / h), a1 = atan((len - mid) / h);
  float sum = 0.0;
  for (int i = 0; i < SHAFT_STEPS; i++) {
    float a = mix(a0, a1, (float(i) + j) / float(SHAFT_STEPS));
    vec3 p = o + dir * (mid + h * tan(a));
    vec3 q = p - L.pos;
    float d = length(q);
    float cone = smoothstep(L.cone.x, L.cone.y, -q.y / d);
    if (cone <= 0.0 || p.y < 0.0) continue;
    vec4 sc = L.shadow * vec4(p, 1.0);
    float lit = k == 0 ? litBy(uLampMap[0], sc) : k == 1 ? litBy(uLampMap[1], sc) : litBy(uLampMap[2], sc);
    sum += cone * lit * haze(p) * smoothstep(3.9, 1.2, d);
  }
  return L.color * sum * (a1 - a0) / (float(SHAFT_STEPS) * h);
}

vec3 moonlight(vec3 o, vec3 dir, float len, float j) {
  if (uMoonColor.b <= 0.0) return vec3(0.0);
  vec3 inv = 1.0 / dir;
  vec3 a = (uBoxMin - o) * inv, b = (uBoxMax - o) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  float t0 = max(0.0, max(lo.x, max(lo.y, lo.z))), t1 = min(len, min(hi.x, min(hi.y, hi.z)));
  if (t1 <= t0) return vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < SHAFT_STEPS * 2; i++) {
    vec3 p = o + dir * mix(t0, t1, (float(i) + j) / float(SHAFT_STEPS * 2));
    sum += litBy(uMoonMap, uMoonShadow * vec4(p, 1.0)) * haze(p);
  }
  float phase = 0.55 + 0.45 * pow(saturate(dot(dir, uMoonDir) * 0.5 + 0.5), 2.0);
  return uMoonColor * sum * phase * (t1 - t0) / float(SHAFT_STEPS * 2);
}

void main() {
  float d = rawDepth(vUv);
  vec3 P = viewPos(vUv, d);
  float j = ign(gl_FragCoord.xy);
  float ao = d >= 1.0 ? 1.0 : occlusion(P, j);
  // Occlusion fades far away, where it would only be noise.
  ao = mix(ao, 1.0, smoothstep(14.0, 26.0, -P.z));

  vec3 air = vec3(0.0);
  vec3 o = uCamWorld[3].xyz;
  vec3 ray = mat3(uCamWorld) * P;
  float len = min(length(ray), 34.0);
  vec3 dir = normalize(ray);
  for (int k = 0; k < ${MAX_LAMPS}; k++) air += shaft(k, o, dir, len, j);
  air += moonlight(o, dir, len, j);
  // Glow around the fire, the neon and the wall lamps: this one has an exact solution.
  for (int k = 0; k < ${MAX_GLOWS}; k++) {
    float mid = dot(uGlowPos[k] - o, dir);
    float h = max(0.25, length(o + dir * mid - uGlowPos[k]));
    air += uGlowColor[k] * (atan((len - mid) / h) + atan(mid / h)) / h * exp(-h * 0.55);
  }
  gl_FragColor = vec4(air, ao);
}`;

const BLUR_FRAG = /* glsl */`
varying vec2 vUv;
${DEPTH}
uniform sampler2D tFx;
uniform vec2 uStep;
void main() {
  float z = viewDist(rawDepth(vUv));
  vec4 sum = texture2D(tFx, vUv) * 0.2;
  float w = 0.2;
  for (int i = 1; i <= 4; i++) {
    float g = exp(-float(i * i) * 0.11) * 0.2;
    for (int s = -1; s <= 1; s += 2) {
      vec2 uv = vUv + uStep * float(i * s);
      float k = g * exp(-abs(viewDist(rawDepth(uv)) - z) * 9.0 / (0.35 + z * 0.25));
      sum += textureLod(tFx, uv, 0.0) * k; w += k;
    }
  }
  gl_FragColor = sum / w;
}`;

const MIX_FRAG = /* glsl */`
#include <common>
varying vec2 vUv;
${DEPTH}
uniform sampler2D tScene;
uniform sampler2D tFx;
uniform vec2 uFxTexel;
uniform float uAo;
uniform float uAir;
uniform float uVignette;
void main() {
  vec4 c = texture2D(tScene, vUv);
  // Back to full size, taking only neighbours at the same depth (no halos around people).
  float z = viewDist(rawDepth(vUv));
  vec4 fx = vec4(0.0); float w = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(i == 0 || i == 2 ? -0.5 : 0.5, i < 2 ? -0.5 : 0.5)) * uFxTexel;
    float k = 1.0 / (0.02 + abs(viewDist(rawDepth(uv)) - z));
    fx += textureLod(tFx, uv, 0.0) * k; w += k;
  }
  fx /= w;
  // Lamps and neon aren't darkened by occlusion.
  float bright = smoothstep(0.8, 2.0, luminance(c.rgb));
  float ao = mix(1.0, fx.a, uAo * (1.0 - bright));
  // Darkened corners keep a little of the surface's colour.
  vec3 tint = mix(vec3(ao), vec3(1.0), (1.0 - ao) * 0.35 * saturate(c.rgb));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  vec3 col = c.rgb * tint + fx.rgb * uAir;
  // Vignette: the corners fall away a little, the middle is untouched.
  col *= pow(1.0 - smoothstep(0.35, 0.95, length((vUv - 0.5) * vec2(1.0, 0.82)) * 1.35) * uVignette, 2.2);
  gl_FragColor = vec4(max(vec3(0.0), col + grain * 0.0025), 1.0); // the grain hides banding in dark gradients
}`;

const quadMaterial = (fragmentShader, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false });

export class PostFX {
  /**
   * atmosphere: { lamps: [SpotLight with shadow], moon: DirectionalLight, glows: [{ light, k }] } from room.js.
   * hideInMirror: groups the floor can't see (cards, chips: the table is in the way).
   */
  constructor(renderer, scene, camera, { lamps, moon, glows, hideInMirror = [] }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.lamps = lamps.slice(0, MAX_LAMPS);
    this.moon = moon;
    this.glows = glows.slice(0, MAX_GLOWS);
    this.hideInMirror = hideInMirror;
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.blank.needsUpdate = true;
    const hdr = { type: THREE.HalfFloatType };
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, samples: 4 });
    this.sceneRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.fxA = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    this.fxB = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    this.mixRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    this.mirrorRT = new THREE.WebGLRenderTarget(1, 1, { ...hdr, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    FX.uReflTex.value = this.mirrorRT.texture;

    const depth = { tDepth: { value: this.sceneRT.depthTexture }, uProjInv: { value: camera.projectionMatrixInverse }, uNearFar: { value: new THREE.Vector2(camera.near, camera.far) } };
    this.light = quadMaterial(LIGHT_FRAG, {
      ...depth,
      uProj: { value: camera.projectionMatrix }, uCamWorld: { value: camera.matrixWorld }, uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 }, uAoRadius: { value: 0.55 },
      uLamps: { value: Array.from({ length: MAX_LAMPS }, () => ({ pos: new THREE.Vector3(), color: new THREE.Color(0, 0, 0), cone: new THREE.Vector2(), shadow: new THREE.Matrix4() })) },
      uLampMap: { value: Array(MAX_LAMPS).fill(this.blank) },
      uGlowPos: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3(0, -99, 0)) },
      uGlowColor: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Color(0, 0, 0)) },
      uMoonDir: { value: new THREE.Vector3() }, uMoonColor: { value: new THREE.Color(0, 0, 0) }, uMoonShadow: { value: new THREE.Matrix4() }, uMoonMap: { value: this.blank },
      uBoxMin: { value: new THREE.Vector3(7.5, 0, -11) }, uBoxMax: { value: new THREE.Vector3(15, 3.6, 11) },
    }, { AO_SAMPLES: 12, SHAFT_STEPS: 8 });
    this.blur = quadMaterial(BLUR_FRAG, { ...depth, tFx: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.mix = quadMaterial(MIX_FRAG, { ...depth, tScene: { value: this.sceneRT.texture }, tFx: { value: this.fxA.texture }, uFxTexel: { value: new THREE.Vector2() }, uAo: { value: 0.9 }, uAir: { value: 1 }, uVignette: { value: 0 } });
    this.quad = new FullScreenQuad(this.mix);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 1.05);
    this.output = new OutputPass();
    this.output.renderToScreen = true;

    this.mirrorCam = new THREE.PerspectiveCamera();
    this.mirrorPlane = new THREE.Plane();
    this.flip = new THREE.Matrix4().makeScale(1, -1, 1);
    this.level = null;
    this.size = new THREE.Vector2(1, 1);
  }

  /** Q: a level from perf.js. */
  configure(Q) {
    this.level = Q;
    if (this.sceneRT.samples !== Q.msaa) { this.sceneRT.samples = Q.msaa; this.sceneRT.dispose(); }
    const d = this.light.defines;
    if (d.AO_SAMPLES !== Q.ao || d.SHAFT_STEPS !== Q.shafts) { d.AO_SAMPLES = Q.ao || 8; d.SHAFT_STEPS = Q.shafts || 4; this.light.needsUpdate = true; }
    this.mix.uniforms.uVignette.value = Q.grade ? 0.34 : 0;
    FX.uReflOn.value = 0;
    this.setSize(this.size.x, this.size.y);
  }

  /** In real pixels. */
  setSize(w, h) {
    this.size.set(w, h);
    const Q = this.level;
    if (!Q || !Q.post) return;
    const s = Q.fxScale;
    const fw = Math.max(1, Math.round(w * s)), fh = Math.max(1, Math.round(h * s));
    this.sceneRT.setSize(w, h);
    this.mixRT.setSize(w, h);
    this.fxA.setSize(fw, fh);
    this.fxB.setSize(fw, fh);
    this.bloom.setSize(w, h);
    this.output.setSize(w, h);
    if (Q.mirror) this.mirrorRT.setSize(Math.max(1, Math.round(w * Q.mirror)), Math.max(1, Math.round(h * Q.mirror)));
    this.light.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.mix.uniforms.uFxTexel.value.set(1 / fw, 1 / fh);
  }

  /** The scene seen in the floor (y = 0), clipped at the floor. */
  renderMirror() {
    const cam = this.camera, m = this.mirrorCam, r = this.renderer;
    // Looking up at the ceiling: no floor on screen.
    const down = Math.asin(THREE.MathUtils.clamp(-cam.matrixWorld.elements[9], -1, 1)); // pitch
    const spread = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * Math.hypot(1, cam.aspect));
    if (cam.position.y <= 0.02 || down > spread) return false;
    m.near = cam.near; m.far = cam.far;
    m.matrixAutoUpdate = false;
    // Reflect the camera; flipping its own y as well keeps the triangle winding intact.
    m.matrixWorld.multiplyMatrices(this.flip, cam.matrixWorld).multiply(this.flip);
    m.matrix.copy(m.matrixWorld);
    m.matrixWorldAutoUpdate = false;
    m.matrixWorldInverse.copy(m.matrixWorld).invert();
    m.projectionMatrix.copy(cam.projectionMatrix);
    FX.uReflMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // Oblique near plane (Lengyel): nothing under the floor is drawn.
    this.mirrorPlane.set(new THREE.Vector3(0, 1, 0), -0.004).applyMatrix4(m.matrixWorldInverse);
    const c = new THREE.Vector4(this.mirrorPlane.normal.x, this.mirrorPlane.normal.y, this.mirrorPlane.normal.z, this.mirrorPlane.constant);
    const e = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();

    const was = this.hideInMirror.map((g) => g.visible);
    this.hideInMirror.forEach((g) => { g.visible = false; });
    FX.uReflOn.value = 0;
    r.setRenderTarget(this.mirrorRT);
    r.render(this.scene, m);
    this.hideInMirror.forEach((g, i) => { g.visible = was[i]; });
    return true;
  }

  updateLights(time) {
    const u = this.light.uniforms;
    u.uTime.value = time;
    this.lamps.forEach((l, i) => {
      const L = u.uLamps.value[i];
      const on = l.shadow.map && l.visible;
      L.color.copy(l.color).multiplyScalar(on ? l.intensity * (l.userData.haze ?? 0.008) : 0);
      L.pos.setFromMatrixPosition(l.matrixWorld);
      // The visible beam is narrower than the light itself.
      L.cone.set(Math.cos(Math.min(l.angle, 0.92)), Math.cos(l.angle * 0.35));
      L.shadow.copy(l.shadow.matrix);
      u.uLampMap.value[i] = on ? l.shadow.map.texture : this.blank;
    });
    this.glows.forEach(({ light, k }, i) => {
      u.uGlowPos.value[i].setFromMatrixPosition(light.matrixWorld);
      u.uGlowColor.value[i].copy(light.color).multiplyScalar(light.intensity * k);
    });
    const m = this.moon;
    const on = m && m.visible && m.castShadow && m.shadow.map;
    u.uMoonColor.value.setScalar(0);
    if (on) {
      u.uMoonColor.value.copy(m.color).multiplyScalar(m.intensity * 0.022);
      u.uMoonDir.value.copy(m.position).sub(m.target.position).normalize();
      u.uMoonShadow.value.copy(m.shadow.matrix);
    }
    u.uMoonMap.value = on ? m.shadow.map.texture : this.blank;
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(time) {
    const r = this.renderer, Q = this.level, b = this.blur.uniforms;
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    // The mirror render also refreshes the shadow maps when they're due (the flag is one-shot).
    FX.uReflOn.value = 0;
    const mirrored = Q.mirror && this.renderMirror();
    FX.uReflOn.value = mirrored ? 1 : 0;
    r.setRenderTarget(this.sceneRT);
    r.render(this.scene, this.camera);

    this.updateLights(time);
    this.pass(this.light, this.fxA);
    b.tFx.value = this.fxA.texture; b.uStep.value.set(1 / this.fxA.width, 0);
    this.pass(this.blur, this.fxB);
    b.tFx.value = this.fxB.texture; b.uStep.value.set(0, 1 / this.fxA.height);
    this.pass(this.blur, this.fxA);
    this.pass(this.mix, this.mixRT);
    if (Q.bloom) this.bloom.render(r, null, this.mixRT, 0, false);
    this.output.render(r, null, this.mixRT, 0, false);
  }
}
