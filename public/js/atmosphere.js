import * as THREE from 'three';

/**
 * The air in the room. Everything here is cheap and additive on top of the room itself:
 *
 *   reflections   – the reflection map is captured once from the actual room (neon, fire, lamps),
 *                   so brass, chrome, marble and the polished floor reflect the club, not a studio
 *   contact       – soft dark patches where furniture meets the floor and where floor meets wall
 *                   (one draw call; for the levels without real ambient occlusion, see postfx.js)
 *   dust          – motes drifting through the lamp light (one draw call, animated on the GPU)
 *
 * They follow the graphics level (perf.js). The light in the air, the vignette and the glow are in
 * postfx.js.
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

export class Atmosphere {
  /**
   * @param scene, renderer
   * @param opts.room      ROOM ({ halfX, halfZ, height })
   * @param opts.contacts  footprints for the contact shadows (see buildContact)
   * @param opts.lamps     [{ x, y, z, r, glow }] where dust catches the light
   */
  constructor(scene, renderer, { room, contacts, lamps }) {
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
    this.env = null;
    this.envSize = 0;
  }

  /** Dust and contact shadows for a graphics level (perf.js LEVELS). */
  applyQuality(Q) {
    if (Q.dust !== this.dustCount) {
      if (this.dust) { this.fx.remove(this.dust); this.dust.geometry.dispose(); this.dust.material.dispose(); this.dust = null; }
      if (Q.dust > 0) { this.dust = buildDust(Q.dust, this.lamps, this.room); this.fx.add(this.dust); }
      this.dustCount = Q.dust;
    }
    this.contact.visible = !Q.ao;
  }

  /** Tint the air for a room theme: the colour of the lamps. */
  setTint(color) {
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
    this.scene.environment = env;
    if (oldTarget) oldTarget.dispose();
    else if (old) old.dispose();
    this.fx.visible = true;
    shown.forEach((o) => { o.visible = true; });
    return env;
  }

  update(t) {
    if (this.dust) this.dust.material.uniforms.uTime.value = t;
  }
}
