import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * The air in the room. Everything here is cheap and additive on top of the room itself:
 *
 *   reflections   – the reflection map is captured once from the actual room (neon, fire, lamps),
 *                   so brass, chrome, marble and the polished floor reflect the club, not a studio
 *   contact       – soft dark patches where furniture meets the floor and where floor meets wall
 *                   (one draw call; stands in for ambient occlusion on every graphics level)
 *   dust          – motes drifting through the lamp light (one draw call, animated on the GPU)
 *   cones         – faint light cones under the table lamps
 *   grade         – the last screen pass: vignette and a little dither against banding in the dark
 *
 * Dust, cones and the grade pass follow the graphics level (perf.js).
 */

const FLOOR_Y = 0.012; // above the rugs (0.006 / 0.007)

// ---------------- contact shadows ----------------
/** One texture, two shapes: left half a round blob, right half a soft rounded box. */
function contactTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S * 2; c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S * 2, S);
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1;
      // round: dark in the middle, gone at the rim
      const round = 1 - smooth(0.25, 1, Math.hypot(u, v));
      // box: flat inside, soft at the edges (rounded corners)
      const qx = Math.max(0, Math.abs(u) - 0.55), qy = Math.max(0, Math.abs(v) - 0.55);
      const box = 1 - smooth(0, 0.45, Math.hypot(qx, qy));
      [[x, round], [x + S, box]].forEach(([px, a]) => {
        const i = (y * S * 2 + px) * 4;
        img.data[i] = 0; img.data[i + 1] = 0; img.data[i + 2] = 0;
        img.data[i + 3] = Math.round(255 * a * a);
      });
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * spots: [{ x, z, w, d, ry = 0, round = false, a = 1 }] — a footprint on the floor, w × d metres
 * (the soft edge reaches a little past it), a = how dark.
 */
function buildContact(spots) {
  const pos = [], uv = [], col = [], idx = [];
  spots.forEach((s, n) => {
    const hw = s.w / 2, hd = s.d / 2;
    const cos = Math.cos(s.ry || 0), sin = Math.sin(s.ry || 0);
    const u0 = s.round ? 0 : 0.5, u1 = u0 + 0.5;
    [[-hw, -hd, u0, 0], [hw, -hd, u1, 0], [hw, hd, u1, 1], [-hw, hd, u0, 1]].forEach(([lx, lz, u, v]) => {
      pos.push(s.x + lx * cos + lz * sin, FLOOR_Y + n * 0.00002, s.z - lx * sin + lz * cos);
      uv.push(u, v);
      const a = s.a === undefined ? 1 : s.a;
      col.push(a, a, a, a);
    });
    const o = n * 4;
    idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    map: contactTexture(), transparent: true, depthWrite: false, vertexColors: true, opacity: 0.45,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.name = 'contact-shadows';
  return mesh;
}

// ---------------- dust ----------------
const DUST_VS = /* glsl */`
  attribute vec4 aSeed;   // phase, speed, size, glow
  uniform float uTime;
  uniform float uScale;
  uniform float uHeight;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float t = uTime * aSeed.y;
    p.x += sin(t * 0.21 + aSeed.x * 6.28) * 0.35 + sin(t * 0.07 + aSeed.x * 17.0) * 0.5;
    p.z += cos(t * 0.17 + aSeed.x * 9.42) * 0.35 + cos(t * 0.05 + aSeed.x * 11.0) * 0.5;
    p.y = mod(p.y + t * 0.035, uHeight - 0.3) + 0.15;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = -mv.z;
    gl_PointSize = clamp(aSeed.z * uScale / dist, 0.0, 6.0);
    // Not in your face, not across the whole room; a slow twinkle as the mote turns in the light.
    float nearFade = smoothstep(0.5, 1.6, dist);
    float farFade = 1.0 - smoothstep(5.0, 10.0, dist);
    float twinkle = 0.55 + 0.45 * sin(t * 1.3 + aSeed.x * 40.0);
    vAlpha = aSeed.w * nearFade * farFade * twinkle;
  }
`;
const DUST_FS = /* glsl */`
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = 1.0 - smoothstep(0.1, 0.5, length(c));
    gl_FragColor = vec4(uColor * d * vAlpha * uOpacity, 1.0);
  }
`;

/** lamps: [{ x, y, z, r }] — motes are placed around the lamps and glow by how close they are. */
function buildDust(max, lamps, room) {
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const pos = new Float32Array(max * 3);
  const sd = new Float32Array(max * 4);
  for (let i = 0; i < max; i++) {
    const L = lamps[i % lamps.length];
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * L.r;
    const x = THREE.MathUtils.clamp(L.x + Math.cos(a) * r, -room.halfX + 0.5, room.halfX - 0.5);
    const z = THREE.MathUtils.clamp(L.z + Math.sin(a) * r, -room.halfZ + 0.5, room.halfZ - 0.5);
    pos[i * 3] = x; pos[i * 3 + 1] = rnd() * 3.1; pos[i * 3 + 2] = z;
    sd[i * 4] = rnd();
    sd[i * 4 + 1] = 0.5 + rnd();
    sd[i * 4 + 2] = 0.7 + rnd() * 1.1;
    sd[i * 4 + 3] = (1 - (r / L.r) * 0.75) * (L.glow || 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: DUST_VS, fragmentShader: DUST_FS,
    uniforms: { uTime: { value: 0 }, uScale: { value: 30 }, uHeight: { value: 3.1 }, uColor: { value: new THREE.Color('#ffd9a6') }, uOpacity: { value: 0.24 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.name = 'dust';
  return pts;
}

// ---------------- light cones ----------------
const CONE_VS = /* glsl */`
  varying vec3 vN;
  varying vec3 vV;
  varying float vH;
  void main() {
    vH = uv.y; // 1 at the lamp, 0 at the bottom
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const CONE_FS = /* glsl */`
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vN;
  varying vec3 vV;
  varying float vH;
  void main() {
    // Brightest looking through the middle of the cone, nothing at its silhouette (no hard edge);
    // strongest near the lamp, gone before it reaches the table.
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float body = smoothstep(0.0, 0.85, facing);
    float fall = smoothstep(0.0, 0.45, vH) * (0.35 + 0.65 * vH * vH);
    gl_FragColor = vec4(uColor * body * body * fall * uOpacity, 1.0);
  }
`;

function buildCone({ x, z, top, bottom, rTop, rBottom, sx = 1 }, uniforms) {
  const h = top - bottom;
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, 40, 1, true);
  const mat = new THREE.ShaderMaterial({
    vertexShader: CONE_VS, fragmentShader: CONE_FS, uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, bottom + h / 2, z);
  m.scale.x = sx;
  m.renderOrder = 2;
  return m;
}

// ---------------- final grade ----------------
const GradeShader = {
  name: 'GradeShader',
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.34 }, uDither: { value: 1 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uDither;
    varying vec2 vUv;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Vignette: the corners fall away a little, the middle is untouched.
      vec2 d = vUv - 0.5;
      float v = smoothstep(0.35, 0.95, length(d * vec2(1.0, 0.82)) * 1.35);
      c.rgb *= 1.0 - v * uVignette;
      // Dither: less than one 8-bit step of noise, enough to break up banding in dark gradients.
      float n = hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5;
      c.rgb += n * uDither * (1.5 / 255.0);
      gl_FragColor = c;
    }
  `,
};

export class Atmosphere {
  /**
   * @param scene, renderer
   * @param opts.room      ROOM ({ halfX, halfZ, height })
   * @param opts.contacts  footprints for the contact shadows (see buildContact)
   * @param opts.lamps     [{ x, y, z, r, glow }] where dust catches the light
   * @param opts.cones     [{ x, z, top, bottom, rTop, rBottom, sx }] table lamps
   */
  constructor(scene, renderer, { room, contacts, lamps, cones }) {
    this.scene = scene;
    this.renderer = renderer;
    this.room = room;
    this.lamps = lamps;
    this.group = new THREE.Group();
    this.group.name = 'atmosphere';
    scene.add(this.group);

    this.contact = buildContact(contacts);
    this.group.add(this.contact);

    this.fx = new THREE.Group(); // hidden while the reflection map is captured
    this.group.add(this.fx);
    this.dust = null;
    this.dustCount = 0;
    this.coneUniforms = { uColor: { value: new THREE.Color('#ffdfae') }, uOpacity: { value: 0.06 } };
    this.cones = cones.map((c) => buildCone(c, this.coneUniforms));
    this.cones.forEach((c) => this.fx.add(c));

    this.grade = new ShaderPass(GradeShader);
    this.env = null;
    this.envSize = 0;
  }

  /** Dust, cones and the grade pass for a graphics level (perf.js LEVELS). */
  applyQuality(Q) {
    if (Q.dust !== this.dustCount) {
      if (this.dust) { this.fx.remove(this.dust); this.dust.geometry.dispose(); this.dust.material.dispose(); this.dust = null; }
      if (Q.dust > 0) { this.dust = buildDust(Q.dust, this.lamps, this.room); this.fx.add(this.dust); }
      this.dustCount = Q.dust;
    }
    this.cones.forEach((c) => { c.visible = Q.cones; });
    this.grade.enabled = Q.grade;
    if (Q.envSize !== this.envSize && this.env) this.captureEnvironment(Q.envSize);
    else this.envSize = Q.envSize;
  }

  /** Tint the air for a room theme: the colour of the lamps. */
  setTint(color) {
    this.coneUniforms.uColor.value.set(color);
    if (this.dust) this.dust.material.uniforms.uColor.value.set(color).lerp(new THREE.Color('#ffffff'), 0.25);
    this.tint = color;
  }

  /**
   * Render the room into a cube map from the middle of the floor and use it for reflections and
   * soft bounce light. Call again when the lighting changes (a new room theme).
   * `hide`: objects that must not end up in the reflections (the players).
   */
  captureEnvironment(size = this.envSize || 128, hide = []) {
    const r = this.renderer;
    const shown = hide.filter((o) => o.visible);
    shown.forEach((o) => { o.visible = false; });
    this.fx.visible = false;
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(0.1, 60, rt);
    cam.position.set(0, 1.7, 1.2);
    this.scene.add(cam);
    const shadowUpdate = r.shadowMap.needsUpdate;
    r.shadowMap.needsUpdate = true;
    cam.update(r, this.scene);
    r.shadowMap.needsUpdate = shadowUpdate || r.shadowMap.enabled;
    this.scene.remove(cam);
    const pmrem = new THREE.PMREMGenerator(r);
    // Keep the render target, not just its texture: disposing only the texture leaves the target
    // (and a texture slot) behind on every capture, i.e. on every graphics level change.
    const envTarget = pmrem.fromCubemap(rt.texture);
    const env = envTarget.texture;
    pmrem.dispose();
    rt.dispose();
    const old = this.env, oldTarget = this.envTarget;
    this.env = env;
    this.envTarget = envTarget;
    this.envSize = size;
    if (this.scene.environment !== null || !old) this.scene.environment = env; // reflections may be switched off
    if (oldTarget) oldTarget.dispose();
    else if (old) old.dispose();
    this.fx.visible = true;
    shown.forEach((o) => { o.visible = true; });
    return env;
  }

  update(t) {
    if (this.dust) this.dust.material.uniforms.uTime.value = t;
    if (this.grade.enabled) this.grade.uniforms.uTime.value = t;
  }
}
