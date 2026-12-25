import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const MODEL_URL = '/models/barista.glb?v=6';
const MODEL_FRONT_YAW = 0;

// Measured anatomical pivots in the GLB's local coordinate frame (Y in [-0.50, +0.50])
const NECK_PIVOT = { x: 0, y: 0.23, z: -0.035 };
const SHOULDER_PIVOT_X = 0.112;
const SHOULDER_PIVOT_Y = 0.165;
const SHOULDER_PIVOT_Z = -0.032;
const HIP_PIVOT_Y = -0.21;
const HIP_PIVOT_Z = -0.048;
const KNEE_PIVOT_Y = -0.37;

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes silky, area-weighted smooth vertex normals welded across coincident 3D positions
 * (including across UV seams and non-indexed triangles) WITHOUT deleting vertices or breaking UVs.
 * Fixes the faceted/blocky look on meshes exported without a NORMAL attribute or with split UV seams.
 */
function computeWeldedSmoothNormals(geometry) {
  const posAttr = geometry.attributes?.position;
  if (!posAttr || posAttr.count === 0) return;

  const count = posAttr.count;
  const pos = posAttr.array;
  const index = geometry.index ? geometry.index.array : null;
  const triCount = index ? Math.floor(index.length / 3) : Math.floor(count / 3);

  // Group coincident vertex positions (1e-4 precision preserves fine detail while welding UV seams)
  const bucketNormals = new Map();
  const vertKeys = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const key = `${Math.round(pos[i * 3] * 10000)},${Math.round(pos[i * 3 + 1] * 10000)},${Math.round(pos[i * 3 + 2] * 10000)}`;
    vertKeys[i] = key;
    if (!bucketNormals.has(key)) {
      bucketNormals.set(key, [0, 0, 0]);
    }
  }

  // Accumulate area-weighted face normals into every coincident vertex position bucket
  for (let t = 0; t < triCount; t += 1) {
    const i0 = index ? index[t * 3] : t * 3;
    const i1 = index ? index[t * 3 + 1] : t * 3 + 1;
    const i2 = index ? index[t * 3 + 2] : t * 3 + 2;

    const ax = pos[i0 * 3];
    const ay = pos[i0 * 3 + 1];
    const az = pos[i0 * 3 + 2];
    const bx = pos[i1 * 3];
    const by = pos[i1 * 3 + 1];
    const bz = pos[i1 * 3 + 2];
    const cx = pos[i2 * 3];
    const cy = pos[i2 * 3 + 1];
    const cz = pos[i2 * 3 + 2];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;

    // Cross product magnitude is proportional to triangle area -> natural area-weighted smoothing
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    const k0 = bucketNormals.get(vertKeys[i0]);
    const k1 = bucketNormals.get(vertKeys[i1]);
    const k2 = bucketNormals.get(vertKeys[i2]);
    if (k0) { k0[0] += nx; k0[1] += ny; k0[2] += nz; }
    if (k1) { k1[0] += nx; k1[1] += ny; k1[2] += nz; }
    if (k2) { k2[0] += nx; k2[1] += ny; k2[2] += nz; }
  }

  // Normalize accumulated smooth normals and assign to every vertex
  const normals = new Float32Array(count * 3);
  bucketNormals.forEach((acc) => {
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    acc[0] /= len;
    acc[1] /= len;
    acc[2] /= len;
  });

  for (let i = 0; i < count; i += 1) {
    const n = bucketNormals.get(vertKeys[i]);
    normals[i * 3] = n[0];
    normals[i * 3 + 1] = n[1];
    normals[i * 3 + 2] = n[2];
  }

  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.attributes.normal.needsUpdate = true;
}

/**
 * Smoothly recolors washed-out mint/teal apron pixels in a baked GLB color texture
 * into Brew House's rich terracotta (#C84B31) while preserving 100% of baked fabric
 * shadows, highlights, skin tones, hair, white shirt, and dark trousers.
 */
function recolorMintApronToTerracotta(srcMap, maxAniso) {
  if (!srcMap || !srcMap.image || typeof document === 'undefined') return srcMap;
  const img = srcMap.image;
  const w = img.width || img.naturalWidth || 0;
  const h = img.height || img.naturalHeight || 0;
  if (!w || !h) return srcMap;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return srcMap;
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    // Target Brew House terracotta (#C84B31 -> RGB 200, 75, 49)
    const targetR = 200;
    const targetG = 75;
    const targetB = 49;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 10) continue;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const delta = max - min;
      if (delta < 0.04) continue;

      const lum = (max + min) * 0.5;
      const sat = delta / (1 - Math.abs(2 * lum - 1) || 1);
      if (sat < 0.14) continue;

      let hue = 0;
      if (max === g) hue = 60 * ((b - r) / delta + 2);
      else if (max === b) hue = 60 * ((r - g) / delta + 4);
      else hue = 60 * (((g - b) / delta) % 6);
      if (hue < 0) hue += 360;

      // Mint / green-teal range (apron only — never touches warm skin, hair, brown cup, or red collar)
      if (hue >= 110 && hue <= 200) {
        const hueWeight =
          smoothstep(110, 128, hue) * (1 - smoothstep(182, 200, hue));
        const satWeight = smoothstep(0.14, 0.26, sat);
        const blend = hueWeight * satWeight;
        if (blend > 0.01) {
          // Preserve baked fabric shading luminance relative to mid-mint (~0.62)
          const shade = THREE.MathUtils.clamp(lum / 0.62, 0.42, 1.18);
          const nr = Math.min(255, targetR * shade);
          const ng = Math.min(255, targetG * shade);
          const nb = Math.min(255, targetB * shade);
          data[i] = Math.round(data[i] * (1 - blend) + nr * blend);
          data[i + 1] = Math.round(data[i + 1] * (1 - blend) + ng * blend);
          data[i + 2] = Math.round(data[i + 2] * (1 - blend) + nb * blend);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    const nextTex = new THREE.CanvasTexture(canvas);
    nextTex.flipY = srcMap.flipY;
    nextTex.wrapS = srcMap.wrapS;
    nextTex.wrapT = srcMap.wrapT;
    nextTex.repeat.copy(srcMap.repeat);
    nextTex.offset.copy(srcMap.offset);
    nextTex.colorSpace = THREE.SRGBColorSpace;
    nextTex.anisotropy = maxAniso;
    nextTex.minFilter = THREE.LinearMipmapLinearFilter;
    nextTex.magFilter = THREE.LinearFilter;
    nextTex.needsUpdate = true;
    return nextTex;
  } catch {
    return srcMap;
  }
}

/**
 * Upgrades a loaded GLB material to a crisp, natural café-studio MeshPhysicalMaterial:
 *  - Forces flatShading = false (overrides GLTFLoader auto-flatShading when GLB lacks normals)
 *  - Preserves exact Blender textures & colors with balanced non-showy studio calibration
 */
function upgradeToSmoothPixarMaterial(srcMat, maxAniso, meshName = '') {
  if (!srcMat) return srcMat;
  const matName = String(srcMat.name || '');
  const isBlenderAuthored = /^Mat_(Skin|Eyes|Apron|Outfit)/i.test(matName);
  const isEyes = /^Mat_Eyes/i.test(matName);
  const isNamedApron = /apron/i.test(meshName) || /apron/i.test(matName);

  const map = srcMat.map || null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
  }

  // Exact balanced natural studio PBR calibration (matching the reference figure look)
  if (isBlenderAuthored) {
    srcMat.flatShading = false;
    srcMat.envMapIntensity = isEyes ? 0.65 : 0.35;
    srcMat.metalness = isEyes ? 0.0 : 0.05;
    if (isEyes && 'clearcoat' in srcMat) {
      srcMat.roughness = 0.1;
      srcMat.clearcoat = 0.85;
      srcMat.clearcoatRoughness = 0.05;
    } else {
      srcMat.roughness = 0.65;
    }
    srcMat.needsUpdate = true;
    return srcMat;
  }

  const baseColor = isNamedApron
    ? new THREE.Color('#C84B31')
    : (srcMat.color ? srcMat.color.clone() : new THREE.Color('#ffffff'));

  const smoothMat = new THREE.MeshPhysicalMaterial({
    name: matName || 'BrewHouseStudioSmooth',
    color: baseColor,
    map,
    normalMap: srcMat.normalMap || null,
    roughnessMap: srcMat.roughnessMap || null,
    aoMap: srcMat.aoMap || null,
    emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color('#000000'),
    emissiveMap: srcMat.emissiveMap || null,
    emissiveIntensity: srcMat.emissiveIntensity ?? 1,
    flatShading: false,
    roughness: 0.65,
    metalness: 0.05,
    sheen: 0.12,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#FFF5EA'),
    clearcoat: 0.02,
    clearcoatRoughness: 0.78,
    envMapIntensity: 0.35,
    side: srcMat.side ?? THREE.FrontSide,
    transparent: Boolean(srcMat.transparent),
    opacity: srcMat.opacity ?? 1,
  });

  smoothMat.needsUpdate = true;
  if (srcMat.dispose) srcMat.dispose();
  return smoothMat;
}

/**
 * Builds sculpted, warm 3D facial expression overlays anchored strictly to the GLB's
 * exact measured eye, eyebrow, and mouth surface coordinates, pivoting in 100% lockstep
 * around the neck joint:
 *  - Glossy dark espresso clearcoat eyes with dual white catchlight sparkles
 *  - Animated warm peach upper eyelids for natural periodic blinking & happy squints
 *  - Expressive chestnut-brown eyebrows (lift when greeting/speaking, tilt when listening)
 *  - 60fps voice-amplitude-synced 3D mouth (natural smile when idle, opens smoothly when talking)
 */
function buildFacialExpressionsRig() {
  const neckGroup = new THREE.Group();
  neckGroup.position.set(NECK_PIVOT.x, NECK_PIVOT.y, NECK_PIVOT.z);

  const faceLocal = new THREE.Group();
  // Offset children back into GLB local space so rotations happen around NECK_PIVOT
  faceLocal.position.set(-NECK_PIVOT.x, -NECK_PIVOT.y, -NECK_PIVOT.z);
  neckGroup.add(faceLocal);

  const matEye = new THREE.MeshPhysicalMaterial({
    color: '#1C110C',
    roughness: 0.08,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const matGlint = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
  const matLid = new THREE.MeshStandardMaterial({
    color: '#D89E79',
    roughness: 0.82,
    metalness: 0.0,
  });
  const matBrow = new THREE.MeshStandardMaterial({
    color: '#432113',
    roughness: 0.68,
    metalness: 0.0,
  });
  const matMouthDark = new THREE.MeshStandardMaterial({
    color: '#3A1812',
    roughness: 0.78,
    metalness: 0.0,
    flatShading: false,
  });
  const matCheek = new THREE.MeshStandardMaterial({
    color: '#EB8774',
    roughness: 0.78,
    metalness: 0.0,
    transparent: true,
    opacity: 0.28,
  });

  const eyeGeo = new THREE.SphereGeometry(0.0122, 16, 14);
  const glintBigGeo = new THREE.SphereGeometry(0.0038, 10, 8);
  const glintSmallGeo = new THREE.SphereGeometry(0.002, 8, 6);
  const lidGeo = new THREE.SphereGeometry(0.0135, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54);

  function createEye(side) {
    const group = new THREE.Group();
    group.position.set(side * 0.0365, 0.356, 0.058);

    const pupil = new THREE.Mesh(eyeGeo, matEye);
    pupil.scale.set(0.95, 1.08, 0.58);
    group.add(pupil);

    const g1 = new THREE.Mesh(glintBigGeo, matGlint);
    g1.position.set(0.0038, 0.0044, 0.0072);
    group.add(g1);

    const g2 = new THREE.Mesh(glintSmallGeo, matGlint);
    g2.position.set(-0.0032, -0.0034, 0.007);
    group.add(g2);

    const lid = new THREE.Mesh(lidGeo, matLid);
    lid.scale.set(1.02, 1.08, 0.68);
    lid.rotation.x = -1.25;
    group.add(lid);

    return { group, lid };
  }

  const leftEye = createEye(-1);
  const rightEye = createEye(1);
  faceLocal.add(leftEye.group, rightEye.group);

  // Warm subtle rosy cheeks (gently lift when smiling/speaking)
  const cheekGeo = new THREE.SphereGeometry(0.014, 12, 10);
  const leftCheek = new THREE.Mesh(cheekGeo, matCheek);
  leftCheek.position.set(-0.052, 0.326, 0.054);
  leftCheek.scale.set(1.1, 0.68, 0.35);
  const rightCheek = new THREE.Mesh(cheekGeo, matCheek);
  rightCheek.position.set(0.052, 0.326, 0.054);
  rightCheek.scale.set(1.1, 0.68, 0.35);
  faceLocal.add(leftCheek, rightCheek);

  // Expressive sculpted eyebrows (clearly visible forward contour for dynamic speech emphasis)
  const browGeo = new THREE.CapsuleGeometry(0.005, 0.022, 6, 10);
  const leftBrow = new THREE.Mesh(browGeo, matBrow);
  leftBrow.position.set(-0.036, 0.391, 0.0565);
  leftBrow.rotation.z = Math.PI / 2 - 0.12;
  leftBrow.scale.set(1, 1, 0.58);

  const rightBrow = new THREE.Mesh(browGeo, matBrow);
  rightBrow.position.set(0.036, 0.391, 0.0565);
  rightBrow.rotation.z = Math.PI / 2 + 0.12;
  rightBrow.scale.set(1, 1, 0.58);
  faceLocal.add(leftBrow, rightBrow);

  // Subtle dark-interior curved mouth tucked flush right under the mustache (hidden when silent, ZERO white chin artifacts!)
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(0.0, 0.313, 0.0635);

  const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 16, 12), matMouthDark);
  mouthCavity.scale.set(0.88, 0.12, 0.22);
  mouthCavity.visible = false;
  mouthGroup.add(mouthCavity);

  faceLocal.add(mouthGroup);

  return {
    neckGroup,
    leftEye,
    rightEye,
    leftCheek,
    rightCheek,
    leftBrow,
    rightBrow,
    mouthGroup,
    mouthCavity,
  };
}

/**
 * Interactive 60fps Three.js WebGL stage for the color-graded 3D Barista GLB model:
 *  - Balanced warm café studio lighting (zero face glare or washed-out brightness)
 *  - Real articulated skeletal-style deformation on the GLB mesh:
 *      • True hip-pivoted bipedal leg swing + knee bend during walking (zero penguin wobble!)
 *      • Independent neck-pivoted head tracking, nodding & tilting
 *      • Grounded spine counter-twist & calm breathing
 *  - Live 3D facial expressions locked to the neck pivot (glossy blinking eyes, eyebrows, 60fps voice-synced mouth)
 *  - 360° drag-to-orbit & clean `visibilitychange` rAF pause/resume
 */
export function Barista3DCanvas({
  action = 'idle',
  facing = 1,
  voiceLevelRef,
  onTap,
  onProximityWave,
  onReady,
}) {
  const wrapRef = useRef(null);
  const hostRef = useRef(null);
  const actionRef = useRef(action);
  const facingRef = useRef(facing);
  const onTapRef = useRef(onTap);
  const onProximityWaveRef = useRef(onProximityWave);
  const onReadyRef = useRef(onReady);
  const [ready, setReady] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);

  actionRef.current = action;
  facingRef.current = facing;
  onTapRef.current = onTap;
  onProximityWaveRef.current = onProximityWave;
  onReadyRef.current = onReady;

  useEffect(() => {
    const container = hostRef.current;
    const wrapEl = wrapRef.current || container;
    if (!container) return undefined;

    let disposed = false;
    let rafId = 0;
    let readySignaled = false;

    const activateFallback = () => {
      if (disposed || readySignaled) return;
      readySignaled = true;
      setFallbackMode(true);
      setReady(true);
      onReadyRef.current?.();
    };

    // 5-second graceful fallback watchdog: never leave .hb-bruno-drop-stage stuck invisible or "Loading 3D…"
    const fallbackWatchdog = window.setTimeout(() => {
      if (!disposed && !readySignaled) {
        activateFallback();
      }
    }, 5000);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      window.clearTimeout(fallbackWatchdog);
      activateFallback();
      return undefined;
    }

    // Crisp mobile Retina pixel density (up to 3x DPR) + balanced ACES exposure (0.85)
    const getCrispDpr = () => Math.min(window.devicePixelRatio || 1, 3);
    renderer.setPixelRatio(getCrispDpr());
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setClearColor(0x000000, 0);

    const w0 = wrapEl.clientWidth || container.clientWidth || 186;
    const h0 = wrapEl.clientHeight || container.clientHeight || 204;
    renderer.setSize(w0, h0, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Controlled RoomEnvironment IBL (0.25 intensity -> exact original reference look!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 0.25;
    }

    // Clean portrait framing (fov: 32) matching the reference screenshot
    const CAM_BASE_Y = 0.12;
    const CAM_BASE_Z = 3.68;
    const camera = new THREE.PerspectiveCamera(32, w0 / h0, 0.1, 30);
    camera.position.set(0, CAM_BASE_Y, CAM_BASE_Z);
    camera.lookAt(0, -0.02, 0);

    // Exact Balanced Café Studio 3-Point Rig
    scene.add(new THREE.HemisphereLight('#fffaf2', '#5c3a2a', 0.25));

    // 1. Warm Key DirectionalLight (front-top-left)
    const keyLight = new THREE.DirectionalLight('#fff1e0', 1.35);
    keyLight.position.set(2.5, 4, 3.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -1.8;
    keyLight.shadow.camera.right = 1.8;
    keyLight.shadow.camera.top = 1.8;
    keyLight.shadow.camera.bottom = -1.8;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 3;
    scene.add(keyLight);

    // 2. Subtle Cool Fill DirectionalLight (front-right)
    const fillLight = new THREE.DirectionalLight('#dce8ff', 0.3);
    fillLight.position.set(-2.5, 1.5, 2);
    scene.add(fillLight);

    // 3. Crisp Warm Rim DirectionalLight (behind)
    const rimLight = new THREE.DirectionalLight('#ffd2a6', 0.75);
    rimLight.position.set(0, 3, -3.5);
    scene.add(rimLight);

    // Soft floor contact shadow
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 58);
      grad.addColorStop(0, 'rgba(42, 22, 14, 0.38)');
      grad.addColorStop(0.55, 'rgba(42, 22, 14, 0.16)');
      grad.addColorStop(1, 'rgba(42, 22, 14, 0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 128, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(1.38, 0.58),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.set(0, -1.12, 0);
    scene.add(shadowDisc);

    // Clean voice-reactive pistachio aura ring beneath Hasan (pulses strictly with real audio amplitude while speaking)
    const voiceRingMat = new THREE.MeshBasicMaterial({
      color: '#9EC37A',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const voiceRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 48), voiceRingMat);
    voiceRing.rotation.x = -Math.PI / 2;
    voiceRing.position.set(0, -1.11, 0);
    scene.add(voiceRing);

    // 3D Landing Impact Shockwave Ring + Radial Dust Puff Particles (triggered on squat_land!)
    const impactRingMat = new THREE.MeshBasicMaterial({
      color: '#FBF4E8',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const impactRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.42, 40), impactRingMat);
    impactRing.rotation.x = -Math.PI / 2;
    impactRing.position.set(0, -1.095, 0);
    impactRing.visible = false;
    scene.add(impactRing);

    const puffCanvas = document.createElement('canvas');
    puffCanvas.width = 64;
    puffCanvas.height = 64;
    const pCtx = puffCanvas.getContext('2d');
    if (pCtx) {
      const pGrad = pCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
      pGrad.addColorStop(0, 'rgba(251, 244, 232, 0.92)');
      pGrad.addColorStop(0.5, 'rgba(226, 200, 168, 0.52)');
      pGrad.addColorStop(1, 'rgba(226, 200, 168, 0)');
      pCtx.fillStyle = pGrad;
      pCtx.fillRect(0, 0, 64, 64);
    }
    const puffTex = new THREE.CanvasTexture(puffCanvas);
    const dustPuffs = [];
    const PUFF_COUNT = 10;
    const puffGeo = new THREE.PlaneGeometry(0.28, 0.28);
    for (let p = 0; p < PUFF_COUNT; p += 1) {
      const mat = new THREE.MeshBasicMaterial({
        map: puffTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      const angle = (p / PUFF_COUNT) * Math.PI * 2 + (p % 2 === 0 ? 0.14 : -0.14);
      dustPuffs.push({
        mesh,
        mat,
        angle,
        speed: 0.52 + (p % 3) * 0.16,
        lift: 0.18 + (p % 4) * 0.055,
        baseScale: 0.72 + (p % 3) * 0.24,
      });
    }
    let impactFxTimer = -1;

    // Clean transform hierarchy
    const characterPivot = new THREE.Group();
    const bodyRig = new THREE.Group();
    characterPivot.add(bodyRig);
    scene.add(characterPivot);

    // Skeletal AnimationMixer + real Blender bones + dynamic lower-body leg rig
    let loadedModel = null;
    let faceRig = null;
    let mixer = null;
    let idleAction = null;
    let talkingAction = null;
    let activeClip = 'idle';
    let rootBone = null;
    let spineBone = null;
    let neckBone = null;
    let headBone = null;
    let armLBone = null;
    let armRBone = null;
    const rigMeshes = [];
    const skinnedLegMeshes = [];
    const morphMeshes = [];
    let hasRealJawMorph = false;
    let hasRealEyeBlink = false;

    const disposeObjectTree = (root) => {
      if (!root) return;
      root.traverse((obj) => {
        if (obj.geometry?.dispose) obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        mats.forEach((mat) => {
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'].forEach((k) => {
            if (mat?.[k]?.dispose) mat[k].dispose();
          });
          if (mat?.dispose) mat.dispose();
        });
      });
    };

    const onContextLost = (e) => {
      e.preventDefault();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      activateFallback();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.load(
      MODEL_URL,
      (gltf) => {
        if (disposed) {
          disposeObjectTree(gltf?.scene);
          return;
        }
        const model = gltf.scene;

        const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 8;
        model.traverse((obj) => {
          if (obj.isBone) {
            if (obj.name === 'Root') rootBone = obj;
            else if (obj.name === 'Spine') spineBone = obj;
            else if (obj.name === 'Neck') neckBone = obj;
            else if (obj.name === 'Head') headBone = obj;
            else if (obj.name === 'Arm_L') armLBone = obj;
            else if (obj.name === 'Arm_R') armRBone = obj;
          }
          if (!obj.isMesh || !obj.geometry) return;

          // Only recompute welded normals if the GLB lacks exported smooth normals
          if (!obj.geometry.attributes?.normal) {
            computeWeldedSmoothNormals(obj.geometry);
          }

          // Detect real Blender glTF morph targets (jawOpen, mouthSmile, mouthWide, browUp, browFurrow, eyeBlink)
          if (obj.morphTargetDictionary && Array.isArray(obj.morphTargetInfluences)) {
            morphMeshes.push({
              dict: obj.morphTargetDictionary,
              influences: obj.morphTargetInfluences,
            });
            if (typeof obj.morphTargetDictionary.jawOpen === 'number' || typeof obj.morphTargetDictionary.mouthOpen === 'number') {
              hasRealJawMorph = true;
            }
            if (typeof obj.morphTargetDictionary.eyeBlink === 'number') {
              hasRealEyeBlink = true;
            }
          }

          // Preserve Blender per-slot PBR materials (glossy Mat_Eyes, soft Mat_Skin, matte Mat_Apron/Mat_Outfit)
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((mat) => upgradeToSmoothPixarMaterial(mat, maxAniso, obj.name || ''));
          } else {
            obj.material = upgradeToSmoothPixarMaterial(obj.material, maxAniso, obj.name || '');
          }

          // For GPU SkinnedMeshes (whose armature only drives upper-body bones Root/Spine/Neck/Head/Arm_L/Arm_R),
          // build a fast pre-indexed lower-body leg rig ONLY on the trouser/shoe mesh (Mat_Outfit, minY ≈ -0.499)
          // and strictly below the apron hem (y < -0.258) so Mat_Skin (hands/arms), Mat_Eyes, and Mat_Apron
          // are NEVER touched or distorted!
          if (obj.isSkinnedMesh) {
            const posAttr = obj.geometry.attributes?.position;
            if (posAttr && posAttr.count > 0) {
              obj.geometry.computeBoundingBox();
              const bb = obj.geometry.boundingBox;
              // Only meshes that actually contain the character's feet/legs (y < -0.35) qualify!
              if (bb && bb.min.y < -0.35) {
                const hipPivotY = -0.245;
                const kneePivotY = -0.375;
                const legBlendHigh = -0.258; // strictly below Mat_Apron minY (-0.253) and Mat_Skin minY (-0.017)
                const legBlendLow = -0.315;
                const kneeBlendLow = -0.425;

                const count = posAttr.count;
                const baseArr = new Float32Array(posAttr.array);
                // Measure exact Z center of leg vertices so hip/knee pivots sit squarely inside the legs
                let zSum = 0;
                let zCount = 0;
                for (let i = 0; i < count; i += 1) {
                  const y = baseArr[i * 3 + 1];
                  if (y < legBlendHigh) {
                    zSum += baseArr[i * 3 + 2];
                    zCount += 1;
                  }
                }
                const hipPivotZ = zCount > 0 ? zSum / zCount : 0;

                const indices = [];
                const legWeights = [];
                const kneeWeights = [];
                const legSides = [];

                for (let i = 0; i < count; i += 1) {
                  const x = baseArr[i * 3];
                  const y = baseArr[i * 3 + 1];
                  if (y < legBlendHigh) {
                    const absX = Math.abs(x);
                    const lw = 1 - smoothstep(legBlendLow, legBlendHigh, y);
                    const sideMask = smoothstep(0.006, 0.022, absX);
                    const w = lw * sideMask;
                    if (w > 0.002) {
                      indices.push(i);
                      legWeights.push(w);
                      legSides.push(x >= 0 ? 1 : -1);
                      const kw = y < kneePivotY
                        ? (1 - smoothstep(kneeBlendLow, kneePivotY, y)) * sideMask
                        : 0;
                      kneeWeights.push(kw);
                    }
                  }
                }

                if (indices.length > 0) {
                  skinnedLegMeshes.push({
                    posAttr,
                    baseArr,
                    indices: new Uint32Array(indices),
                    legWeights: new Float32Array(legWeights),
                    kneeWeights: new Float32Array(kneeWeights),
                    legSides: new Int8Array(legSides),
                    hipPivotY,
                    hipPivotZ,
                    kneePivotY,
                    dirty: false,
                  });
                }
              }
            }
            return;
          }

          const posAttr = obj.geometry.attributes?.position;
          const normAttr = obj.geometry.attributes?.normal;
          if (posAttr && posAttr.count > 0) {
            const count = posAttr.count;
            const baseArr = new Float32Array(posAttr.array);
            const baseNormArr = normAttr ? new Float32Array(normAttr.array) : null;
            const headWeights = new Float32Array(count);
            const torsoWeights = new Float32Array(count);
            const armWeights = new Float32Array(count);
            const armSides = new Int8Array(count);
            const legWeights = new Float32Array(count);
            const kneeWeights = new Float32Array(count);
            const legSides = new Int8Array(count);

            for (let i = 0; i < count; i++) {
              const x = baseArr[i * 3];
              const y = baseArr[i * 3 + 1];

              // Head region (smooth neck transition between Y=0.205 and Y=0.255)
              const hw = smoothstep(0.205, 0.255, y);
              headWeights[i] = hw;

              // Left & right arms/sleeves outside torso core (|x| > 0.105, Y in [-0.07, 0.21])
              const absX = Math.abs(x);
              const armXMask = smoothstep(0.105, 0.145, absX);
              const armYMask = smoothstep(-0.075, -0.015, y) * (1 - smoothstep(0.185, 0.225, y));
              const aw = (1 - hw) * armXMask * armYMask;
              armWeights[i] = aw;
              if (aw > 0.001) armSides[i] = x >= 0 ? 1 : -1;

              // Upper torso / shoulders region (Y in [-0.14, 0.22], excluding head)
              const tw = (1 - hw) * smoothstep(-0.18, -0.02, y);
              torsoWeights[i] = tw;

              // Legs region (strictly below apron hem; smooth blend from Y=-0.22 to Y=-0.30)
              if (y < -0.22) {
                const lw = 1 - smoothstep(-0.30, -0.22, y);
                const sideMask = smoothstep(0.005, 0.024, absX);
                legWeights[i] = lw * sideMask;
                legSides[i] = x >= 0 ? 1 : -1;
                if (y < KNEE_PIVOT_Y) {
                  kneeWeights[i] = (1 - smoothstep(-0.44, KNEE_PIVOT_Y, y)) * sideMask;
                }
              }
            }

            rigMeshes.push({
              posAttr,
              baseArr,
              normAttr,
              baseNormArr,
              count,
              headWeights,
              torsoWeights,
              armWeights,
              armSides,
              legWeights,
              kneeWeights,
              legSides,
            });
          }
        });

        // Initialize Three.js AnimationMixer for Blender's Idle (90f) and Talking (60f) NLA clips
        if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
          const talkClip = THREE.AnimationClip.findByName(gltf.animations, 'Talking') || null;
          if (idleClip) {
            idleAction = mixer.clipAction(idleClip);
            idleAction.setLoop(THREE.LoopRepeat, Infinity);
            idleAction.play();
            activeClip = 'idle';
          }
          if (talkClip) {
            talkingAction = mixer.clipAction(talkClip);
            talkingAction.setLoop(THREE.LoopRepeat, Infinity);
          }
        }

        // Only attach legacy procedural faceRig overlays if the GLB lacks real Blender eyeBlink + jawOpen morph targets
        if (!hasRealEyeBlink || !hasRealJawMorph) {
          faceRig = buildFacialExpressionsRig();
          model.add(faceRig.neckGroup);
        }

        // Scale cleanly and rest feet squarely on contact shadow with top headroom
        model.rotation.y = MODEL_FRONT_YAW;
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);

        const targetHeight = 2.02;
        const scale = size.y > 0.001 ? targetHeight / size.y : 1;
        model.scale.setScalar(scale);

        model.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(model);
        const scaledCenter = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        model.position.x -= scaledCenter.x;
        model.position.z -= scaledCenter.z;
        model.position.y -= scaledBox.min.y + 1.09;

        bodyRig.add(model);
        loadedModel = model;
        window.clearTimeout(fallbackWatchdog);
        readySignaled = true;
        setFallbackMode(false);
        setReady(true);
        onReadyRef.current?.();
      },
      undefined,
      () => {
        window.clearTimeout(fallbackWatchdog);
        activateFallback();
      },
    );

    const handleResize = () => {
      if (disposed || !wrapEl) return;
      const w = wrapEl.clientWidth || container.clientWidth || 186;
      const h = wrapEl.clientHeight || container.clientHeight || 204;
      if (w <= 0 || h <= 0) return;
      renderer.setPixelRatio(getCrispDpr());
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResize);
      ro.observe(wrapEl);
    }

    // Smooth cursor tracking & 360° drag-to-orbit
    let pointerLookX = 0;
    let pointerLookY = 0;
    let smoothLookX = 0;
    let smoothLookY = 0;
    let userOrbitY = 0;
    let userOrbitX = 0;
    let smoothOrbitY = 0;
    let smoothOrbitX = 0;
    let isDragging = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let dragDist = 0;
    let releaseTimer = null;
    let hoverCooldown = 0;

    const dom = renderer.domElement;

    const onPointerDown = (e) => {
      isDragging = true;
      dragDist = 0;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (releaseTimer) { window.clearTimeout(releaseTimer); releaseTimer = null; }
      try { dom.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    };

    const onPointerMoveCanvas = (e) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      dragDist += Math.hypot(dx, dy);
      userOrbitY += dx * 0.015;
      userOrbitX = THREE.MathUtils.clamp(userOrbitX + dy * 0.01, -0.55, 0.55);
    };

    const onPointerUp = (e) => {
      if (!isDragging) return;
      isDragging = false;
      try { dom.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
      if (dragDist < 7 && Math.hypot(e.clientX - downX, e.clientY - downY) < 9) {
        userOrbitY = 0;
        userOrbitX = 0;
        onTapRef.current?.();
      } else {
        releaseTimer = window.setTimeout(() => {
          userOrbitY = 0;
          userOrbitX = 0;
        }, 3200);
      }
    };

    const onGlobalPointerMove = (e) => {
      if (isDragging) return;
      const rect = container.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.42;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      pointerLookX = THREE.MathUtils.clamp(dx / 380, -1, 1);
      pointerLookY = THREE.MathUtils.clamp(dy / 300, -1, 1);

      const dist = Math.hypot(dx, dy);
      const now = Date.now();
      if (e.pointerType === 'mouse' && dist < 115 && actionRef.current === 'idle' && now - hoverCooldown > 5500) {
        hoverCooldown = now;
        onProximityWaveRef.current?.();
      }
    };

    const onMouseLeaveDoc = () => {
      pointerLookX = 0;
      pointerLookY = 0;
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMoveCanvas);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeaveDoc);

    // Smoothed articulated pose state (including squash-and-stretch + mid-air leg kicks + squat bend!)
    const pose = {
      bodyYaw: 0,
      bodyPitch: 0,
      bodyRoll: 0,
      bodyY: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      torsoTwist: 0,
      walkBlend: 0,
      fallKickBlend: 0,
      fallPrepBlend: 0,
      squatBlend: 0,
      armSpread: 0,
      armFlail: 0,
      mouthOpen: 0,
      mouthWidth: 1,
      voiceGlow: 0,
      eyeWide: 1,
      browLift: 0,
      browTilt: 0,
      shadowScale: 1,
    };

    let lastMs = performance.now();
    let elapsed = 0;
    let prevAction = actionRef.current;
    let actionPhase = 0;
    let nextBlinkAt = 2.4;
    let blinkProgress = 0;

    // Reusable Euler/Quat/Vec3 for zero-GC 60fps neck rotation
    const headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const headQuat = new THREE.Quaternion();
    const tmpVec = new THREE.Vector3();

    const animate = (nowMs) => {
      if (disposed || document.hidden) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min((nowMs - lastMs) / 1000, 0.05);
      lastMs = nowMs;
      elapsed += dt;

      const act = actionRef.current;
      if (act !== prevAction) {
        if (act === 'squat_land') {
          impactFxTimer = 0;
        }
        prevAction = act;
        actionPhase = 0;
      }
      actionPhase += dt;

      smoothLookX += (pointerLookX - smoothLookX) * 0.1;
      smoothLookY += (pointerLookY - smoothLookY) * 0.1;
      smoothOrbitY += (userOrbitY - smoothOrbitY) * 0.14;
      smoothOrbitX += (userOrbitX - smoothOrbitX) * 0.14;

      const voiceAmp = voiceLevelRef?.current || 0;

      // Natural random 3–5s blinking cadence driving Blender's real eyeBlink shape key
      if (elapsed >= nextBlinkAt) {
        blinkProgress += dt * 16.5;
        if (blinkProgress >= Math.PI) {
          blinkProgress = 0;
          nextBlinkAt = elapsed + 3.0 + Math.random() * 2.0;
        }
      }
      const blinkAmt = Math.sin(blinkProgress);

      // Default calm, grounded breathing idle targets
      let tBodyYaw = smoothLookX * 0.1;
      let tBodyPitch = 0;
      let tBodyRoll = Math.sin(elapsed * 1.2) * 0.012;
      let tBodyY = Math.sin(elapsed * 2.0) * 0.014;
      let tScaleY = 1;
      let tScaleXZ = 1;
      let tHeadYaw = smoothLookX * 0.34;
      let tHeadPitch = smoothLookY * 0.16 + Math.sin(elapsed * 1.6) * 0.02;
      let tHeadRoll = Math.sin(elapsed * 1.1) * 0.025;
      let tTorsoTwist = smoothLookX * 0.04;
      let tWalkBlend = 0;
      let tFallKickBlend = 0;
      let tFallPrepBlend = 0;
      let tSquatBlend = 0;
      let tArmSpread = 0;
      let tArmFlail = 0;
      let tMouthOpen = 0;
      let tMouthWidth = 1.0;
      let tVoiceGlow = 0;
      let tEyeWide = 1.0;
      let tBrowLift = 0;
      let tBrowTilt = 0;
      let tShadowScale = Math.max(0.76, 1 - pose.bodyY * 1.15);

      if (act === 'falling') {
        // BEAT 1 (Mixamo Falling Idle -> Feet-First Touchdown Prep):
        // Arms wide & lifted out for mid-air balance, knees tucked asymmetrically up, torso pitched forward looking down!
        const flail = elapsed * 9.5;
        const fallProg = Math.min(1, actionPhase / 1.08);
        // Last 20% of fall smoothly extends legs downward so BOTH FEET reach the floor cleanly first!
        const landingPrep = smoothstep(0.76, 1.0, fallProg);
        tBodyYaw = Math.sin(flail * 0.42) * 0.12 * (1 - landingPrep * 0.7);
        tBodyPitch = 0.34 - landingPrep * 0.14; // classic forward mid-air falling pitch -> levels slightly for touchdown
        tBodyRoll = Math.sin(flail * 0.5) * 0.13 * (1 - landingPrep * 0.8);
        tBodyY = 0.05;
        tScaleY = 1.02;
        tScaleXZ = 0.99;
        tTorsoTwist = Math.cos(flail * 0.45) * 0.09 * (1 - landingPrep * 0.7);
        tHeadYaw = Math.sin(flail * 0.35) * 0.08;
        tHeadPitch = 0.24 - landingPrep * 0.08; // looking down at his landing spot!
        tHeadRoll = -tBodyRoll * 0.4;
        tFallKickBlend = 1 - landingPrep;
        tFallPrepBlend = landingPrep;
        tArmSpread = 0.96 - landingPrep * 0.32; // wide stretched arms like the reference video!
        tArmFlail = Math.sin(flail * 0.85) * 0.14 * (1 - landingPrep * 0.6);
        tMouthOpen = 0.62 * (1 - landingPrep * 0.4); // focused surprised expression
        tMouthWidth = 0.74;
        tEyeWide = 1.18;
        tBrowLift = 0.012;
        tBrowTilt = -0.09;
        tShadowScale = 0.12 + fallProg * fallProg * 0.86; // contact shadow tightens rapidly as feet near floor
      } else if (act === 'squat_land') {
        // BEAT 2: Clean feet-first touchdown! Cushioned athletic knee-bend absorption on both feet + arm balance!
        const impact = Math.sin(Math.min(actionPhase * 5.2, Math.PI * 0.5));
        const cushionEase = Math.exp(-actionPhase * 1.45);
        tBodyYaw = 0;
        tBodyPitch = 0.26 * impact; // leans naturally forward over bent knees
        tBodyRoll = 0;
        tBodyY = -0.23 * impact; // drops cleanly into knee-bend crouch
        tScaleY = 1 - 0.07 * impact * cushionEase; // subtle realistic weight absorption (not rubbery!)
        tScaleXZ = 1 + 0.05 * impact * cushionEase;
        tHeadYaw = smoothLookX * 0.06;
        tHeadPitch = 0.16 * impact; // eyes down toward landing, then beginning to lift
        tHeadRoll = 0;
        tSquatBlend = impact;
        tArmSpread = 0.44 * impact; // arms swing outward slightly for landing balance
        tArmFlail = 0;
        tMouthOpen = Math.max(0.06, 0.26 * Math.exp(-actionPhase * 4.5));
        tMouthWidth = 0.92 + 0.14 * impact;
        tEyeWide = 1.06;
        tBrowLift = 0.006 * cushionEase;
        tShadowScale = 1.24; // wide, firmly grounded shadow right beneath both shoes!
      } else if (act === 'recover_smile') {
        // BEAT 3: Smooth athletic stand-up cleanly onto both feet -> arms settle -> warm welcoming smile!
        const standProg = Math.min(1, actionPhase / 0.78);
        const riseEase = smoothstep(0, 1, standProg);
        const gentleLift = Math.sin(riseEase * Math.PI);
        tBodyYaw = smoothLookX * 0.12;
        tBodyPitch = (1 - riseEase) * 0.12 - 0.02 * gentleLift;
        tBodyRoll = 0.018 * gentleLift;
        tBodyY = -(1 - riseEase) * 0.1 + 0.022 * gentleLift; // rises smoothly up onto full standing height!
        tScaleY = 1 + 0.02 * gentleLift;
        tScaleXZ = 1 - 0.01 * gentleLift;
        tSquatBlend = Math.max(0, (1 - riseEase) * 0.55); // legs smoothly straighten onto both feet!
        tArmSpread = (1 - riseEase) * 0.24; // arms settle smoothly back down to café stance
        tHeadYaw = smoothLookX * 0.22;
        tHeadPitch = (1 - riseEase) * 0.08 - 0.03 * gentleLift; // lifts chin up to greet guest
        tHeadRoll = 0.065 * Math.sin(Math.min(actionPhase * 3.0, Math.PI * 0.7));
        tMouthOpen = 0.22 * Math.sin(Math.min(actionPhase * 2.8, Math.PI));
        tMouthWidth = 1.22;
        tEyeWide = 1.04;
        tBrowLift = 0.005 * gentleLift;
        tShadowScale = 1.0 + (1 - riseEase) * 0.16;
      } else if (act === 'walking') {
        // Crisp, balanced Pixar-style stroll synced with horizontal corner movement (zero rubbery distortion!)
        const walkPhase = elapsed * 6.8;
        const stride = Math.sin(walkPhase);
        const dir = facingRef.current === -1 ? 1 : -1;

        // Clean 3/4 turn toward direction of travel, steady upright posture holding coffee cup
        tBodyYaw = dir * 0.56;
        tBodyPitch = 0.032; // subtle forward momentum
        tBodyRoll = stride * 0.022; // gentle weight shift
        tBodyY = Math.abs(stride) * 0.036; // natural crisp step bounce
        tTorsoTwist = -stride * 0.045; // subtle shoulder counter-turn
        // Head stays level & looks warmly toward the guest
        tHeadYaw = -dir * 0.24 + smoothLookX * 0.14;
        tHeadPitch = -0.015 + Math.abs(stride) * 0.012;
        tHeadRoll = -stride * 0.012;
        tWalkBlend = 1;
        tMouthOpen = 0.05;
        tBrowLift = 0.002;
      } else if (act === 'landing') {
        // Silky touchdown cushion -> welcoming smile & friendly head nod right after sky-drop
        const cushion = Math.sin(Math.min(actionPhase * 5.2, Math.PI)) * Math.exp(-actionPhase * 1.4);
        const nod = actionPhase > 0.32 ? Math.sin(Math.min((actionPhase - 0.32) * 5.5, Math.PI)) : 0;
        tBodyYaw = smoothLookX * 0.1;
        tBodyPitch = 0.06 * cushion;
        tBodyRoll = 0;
        tBodyY = -0.055 * cushion + 0.015 * nod;
        tHeadYaw = smoothLookX * 0.2;
        tHeadPitch = -0.06 * cushion + 0.08 * nod;
        tHeadRoll = -0.04 * nod;
        tMouthOpen = 0.12 + 0.22 * nod;
        tBrowLift = 0.005 * (cushion + nod);
      } else if (act === 'waving') {
        // Ultra-smooth, single gentle welcome nod (zero repetitive bounce or sideways wobble)
        const nod = Math.sin(Math.min(actionPhase * 3.8, Math.PI));
        tBodyYaw = smoothLookX * 0.08;
        tBodyPitch = 0.015 * nod;
        tBodyRoll = 0;
        tBodyY = 0.01 * nod;
        tHeadYaw = smoothLookX * 0.2;
        tHeadPitch = 0.055 * nod;
        tHeadRoll = -0.025 * nod;
        tMouthOpen = 0.14 * nod;
        tBrowLift = 0.0035 * nod;
      } else if (act === 'listening') {
        // Subtle attentive forward lean + pulsing pistachio mic ring
        tBodyYaw = smoothLookX * 0.1;
        tBodyPitch = 0.052;
        tBodyRoll = 0;
        tHeadYaw = smoothLookX * 0.2;
        tHeadPitch = 0.045 + Math.sin(elapsed * 2.2) * 0.014;
        tHeadRoll = 0.075 + Math.sin(elapsed * 1.8) * 0.015;
        tMouthOpen = 0.03;
        tVoiceGlow = 0.36 + Math.sin(elapsed * 5.2) * 0.22;
        tBrowLift = 0.003;
        tBrowTilt = 0.08;
      } else if (act === 'thinking') {
        // Starts the instant the user finishes speaking -> gentle curious head tilt (zero dead freeze!)
        tBodyYaw = smoothLookX * 0.08 + Math.sin(elapsed * 1.6) * 0.03;
        tBodyPitch = 0.018;
        tBodyRoll = -0.018;
        tBodyY = Math.sin(elapsed * 2.4) * 0.008;
        tHeadYaw = smoothLookX * 0.15 + Math.sin(elapsed * 1.8) * 0.045;
        tHeadPitch = -0.045 + Math.sin(elapsed * 2.1) * 0.016;
        tHeadRoll = -0.095 + Math.sin(elapsed * 1.9) * 0.02;
        tMouthOpen = 0.02;
        tVoiceGlow = 0.22 + Math.sin(elapsed * 4.0) * 0.12;
        tBrowLift = 0.004;
        tBrowTilt = -0.06;
      } else if (act === 'speaking') {
        // Driven purely from live Web Audio AnalyserNode amplitude (0.0 -> 1.0) so pauses & syllables match speech!
        const liveAmp = THREE.MathUtils.clamp(voiceAmp, 0, 1);
        tBodyYaw = smoothLookX * 0.12 + Math.sin(elapsed * 2.0) * 0.045 * (0.35 + liveAmp * 0.65);
        tBodyPitch = 0.012 + liveAmp * 0.025;
        tBodyRoll = Math.sin(elapsed * 2.1) * 0.018 * (0.3 + liveAmp * 0.7);
        tBodyY = liveAmp * 0.026; // subtle lively torso/cup bobbing synced to spoken words!
        tTorsoTwist = Math.sin(elapsed * 2.5) * 0.04 * (0.25 + liveAmp * 0.75);
        tHeadYaw = smoothLookX * 0.2 + Math.sin(elapsed * 2.3) * 0.085 * (0.3 + liveAmp * 0.7);
        tHeadPitch = -0.015 + Math.sin(elapsed * 4.4) * 0.055 * liveAmp; // nods organically on accented syllables
        tHeadRoll = Math.sin(elapsed * 2.1) * 0.05 * (0.35 + liveAmp * 0.65);
        tMouthOpen = liveAmp; // strictly 0 when silent -> opens cleanly on voice energy
        tVoiceGlow = 0.22 + liveAmp * 0.78;
        tBrowLift = 0.003 + liveAmp * 0.009;
        tBrowTilt = Math.sin(elapsed * 2.6) * 0.085 * (0.3 + liveAmp * 0.7);
      } else if (act === 'celebrating') {
        // Subtle proud nod & warm smile when suggesting a pick — clean & composed
        const lift = Math.sin(Math.min(actionPhase * 4.2, Math.PI));
        tBodyYaw = smoothLookX * 0.12;
        tBodyPitch = 0.015;
        tBodyRoll = 0;
        tBodyY = lift * 0.032;
        tHeadPitch = -0.04 * lift;
        tHeadRoll = 0.04 * lift;
        tMouthOpen = 0.26 + lift * 0.2;
        tBrowLift = 0.0045;
      }

      // Silky critically-damped interpolation (slightly snappier during falling/landing impact!)
      const fastPose = act === 'falling' || act === 'squat_land';
      const k = 1 - Math.exp(-dt * (fastPose ? 14.5 : 7.5));
      pose.bodyYaw += (tBodyYaw - pose.bodyYaw) * k;
      pose.bodyPitch += (tBodyPitch - pose.bodyPitch) * k;
      pose.bodyRoll += (tBodyRoll - pose.bodyRoll) * k;
      pose.bodyY += (tBodyY - pose.bodyY) * k;
      pose.scaleY += (tScaleY - pose.scaleY) * k;
      pose.scaleX += (tScaleXZ - pose.scaleX) * k;
      pose.scaleZ += (tScaleXZ - pose.scaleZ) * k;
      pose.headYaw += (tHeadYaw - pose.headYaw) * k;
      pose.headPitch += (tHeadPitch - pose.headPitch) * k;
      pose.headRoll += (tHeadRoll - pose.headRoll) * k;
      pose.torsoTwist += (tTorsoTwist - pose.torsoTwist) * k;
      pose.walkBlend += (tWalkBlend - pose.walkBlend) * (1 - Math.exp(-dt * 8));
      pose.fallKickBlend += (tFallKickBlend - pose.fallKickBlend) * (1 - Math.exp(-dt * 12));
      pose.fallPrepBlend += (tFallPrepBlend - pose.fallPrepBlend) * (1 - Math.exp(-dt * 14));
      pose.squatBlend += (tSquatBlend - pose.squatBlend) * (1 - Math.exp(-dt * 12));
      pose.armSpread += (tArmSpread - pose.armSpread) * (1 - Math.exp(-dt * 12));
      pose.armFlail += (tArmFlail - pose.armFlail) * (1 - Math.exp(-dt * 14));
      pose.mouthOpen += (tMouthOpen - pose.mouthOpen) * (1 - Math.exp(-dt * 20));
      pose.mouthWidth += (tMouthWidth - pose.mouthWidth) * (1 - Math.exp(-dt * 14));
      pose.voiceGlow += (tVoiceGlow - pose.voiceGlow) * (1 - Math.exp(-dt * 14));
      pose.eyeWide += (tEyeWide - pose.eyeWide) * k;
      pose.browLift += (tBrowLift - pose.browLift) * k;
      pose.browTilt += (tBrowTilt - pose.browTilt) * k;
      pose.shadowScale += (tShadowScale - pose.shadowScale) * (1 - Math.exp(-dt * 10));

      characterPivot.rotation.y = smoothOrbitY;
      characterPivot.rotation.x = smoothOrbitX;

      bodyRig.position.y = pose.bodyY;
      bodyRig.rotation.set(pose.bodyPitch, pose.bodyYaw, pose.bodyRoll);
      bodyRig.scale.set(pose.scaleX, pose.scaleY, pose.scaleZ);

      // Update articulated head, spine twist, shoulder-pivoted arms & real hip/knee legs!
      if (loadedModel && rigMeshes.length > 0) {
        const walkPhase = elapsed * 6.4;
        const airPaddle = elapsed * 8.5;
        // Asymmetric tucked knees in air (matching reference video!) -> extend feet cleanly down -> deep landing crouch
        const leftLegAngle =
          (Math.sin(walkPhase) * 0.46 * pose.walkBlend)
          + ((0.84 + Math.sin(airPaddle) * 0.14) * pose.fallKickBlend)
          + (0.16 * pose.fallPrepBlend)
          + (0.62 * pose.squatBlend);
        const rightLegAngle =
          (-Math.sin(walkPhase) * 0.46 * pose.walkBlend)
          + ((0.62 - Math.sin(airPaddle) * 0.14) * pose.fallKickBlend)
          + (0.14 * pose.fallPrepBlend)
          + (0.62 * pose.squatBlend);
        const leftKneeBend =
          (Math.max(0, Math.cos(walkPhase)) * 0.34 * pose.walkBlend)
          + ((-1.05 - Math.cos(airPaddle) * 0.12) * pose.fallKickBlend)
          + (-0.22 * pose.fallPrepBlend)
          + (-0.78 * pose.squatBlend);
        const rightKneeBend =
          (Math.max(0, -Math.cos(walkPhase)) * 0.34 * pose.walkBlend)
          + ((-0.86 + Math.cos(airPaddle) * 0.12) * pose.fallKickBlend)
          + (-0.2 * pose.fallPrepBlend)
          + (-0.78 * pose.squatBlend);
        const legActive =
          pose.walkBlend > 0.002
          || pose.fallKickBlend > 0.002
          || pose.fallPrepBlend > 0.002
          || pose.squatBlend > 0.002;
        const armActive = Math.abs(pose.armSpread) > 0.002 || Math.abs(pose.armFlail) > 0.002;

        const leftArmRoll = -(pose.armSpread + pose.armFlail);
        const rightArmRoll = pose.armSpread - pose.armFlail;
        const cosArmL = Math.cos(leftArmRoll);
        const sinArmL = Math.sin(leftArmRoll);
        const cosArmR = Math.cos(rightArmRoll);
        const sinArmR = Math.sin(rightArmRoll);

        const cosL = Math.cos(leftLegAngle);
        const sinL = Math.sin(leftLegAngle);
        const cosR = Math.cos(rightLegAngle);
        const sinR = Math.sin(rightLegAngle);

        const cosKL = Math.cos(leftKneeBend);
        const sinKL = Math.sin(leftKneeBend);
        const cosKR = Math.cos(rightKneeBend);
        const sinKR = Math.sin(rightKneeBend);

        const cosTwist = Math.cos(pose.torsoTwist);
        const sinTwist = Math.sin(pose.torsoTwist);

        headEuler.set(pose.headPitch, pose.headYaw, pose.headRoll);
        headQuat.setFromEuler(headEuler);

        for (let m = 0; m < rigMeshes.length; m++) {
          const {
            posAttr,
            baseArr,
            normAttr,
            baseNormArr,
            count,
            headWeights,
            torsoWeights,
            armWeights,
            armSides,
            legWeights,
            kneeWeights,
            legSides,
          } = rigMeshes[m];
          const arr = posAttr.array;
          const nArr = normAttr ? normAttr.array : null;

          for (let i = 0; i < count; i++) {
            const vi = i * 3;
            let x = baseArr[vi];
            let y = baseArr[vi + 1];
            let z = baseArr[vi + 2];

            const hw = headWeights[i];
            if (hw > 0.001) {
              // Rotate smoothly around NECK_PIVOT so head moves independently of torso!
              tmpVec.set(x - NECK_PIVOT.x, y - NECK_PIVOT.y, z - NECK_PIVOT.z);
              tmpVec.applyQuaternion(headQuat);
              const nx = tmpVec.x + NECK_PIVOT.x;
              const ny = tmpVec.y + NECK_PIVOT.y;
              const nz = tmpVec.z + NECK_PIVOT.z;
              x = x + (nx - x) * hw;
              y = y + (ny - y) * hw;
              z = z + (nz - z) * hw;

              // Rotate welded smooth normals alongside head turns so lighting stays silky!
              if (nArr && baseNormArr) {
                tmpVec.set(baseNormArr[vi], baseNormArr[vi + 1], baseNormArr[vi + 2]).applyQuaternion(headQuat);
                nArr[vi] = baseNormArr[vi] + (tmpVec.x - baseNormArr[vi]) * hw;
                nArr[vi + 1] = baseNormArr[vi + 1] + (tmpVec.y - baseNormArr[vi + 1]) * hw;
                nArr[vi + 2] = baseNormArr[vi + 2] + (tmpVec.z - baseNormArr[vi + 2]) * hw;
              }
            } else {
              const aw = armWeights[i];
              if (aw > 0.001 && armActive) {
                // Shoulder-pivoted arm abduction in the X-Y plane (wide arms out & up during fall!)
                const isRightArm = armSides[i] > 0;
                const px = isRightArm ? SHOULDER_PIVOT_X : -SHOULDER_PIVOT_X;
                const dxA = x - px;
                const dyA = y - SHOULDER_PIVOT_Y;
                const cA = isRightArm ? cosArmR : cosArmL;
                const sA = isRightArm ? sinArmR : sinArmL;
                const ax = px + (dxA * cA - dyA * sA);
                const ay = SHOULDER_PIVOT_Y + (dxA * sA + dyA * cA);
                // Slight backward sweep in mid-air so arms spread dramatically wide
                const az = z - 0.025 * pose.armSpread;
                x = x + (ax - x) * aw;
                y = y + (ay - y) * aw;
                z = z + (az - z) * aw;
              }

              const tw = torsoWeights[i];
              if (tw > 0.001) {
                // Subtle natural shoulder counter-twist around vertical spine axis
                const tx = x * cosTwist + z * sinTwist;
                const tz = -x * sinTwist + z * cosTwist;
                x = x + (tx - x) * tw;
                z = z + (tz - z) * tw;
              }

              const lw = legWeights[i];
              if (lw > 0.001 && legActive) {
                const isRight = legSides[i] > 0;
                // Natural athletic knee splay during mid-air tuck & landing crouch
                const kneeOut = Math.max(pose.squatBlend, pose.fallKickBlend * 0.7);
                if (kneeOut > 0.01) {
                  x += (isRight ? 1 : -1) * 0.026 * kneeOut * lw;
                }
                // 1. Optional knee bend for lower shin/shoe (rotates around KNEE_PIVOT_Y)
                const kw = kneeWeights[i];
                if (kw > 0.001) {
                  const dyK = y - KNEE_PIVOT_Y;
                  const dzK = z - HIP_PIVOT_Z;
                  const cK = isRight ? cosKR : cosKL;
                  const sK = isRight ? sinKR : sinKL;
                  const ky = KNEE_PIVOT_Y + (dyK * cK - dzK * sK);
                  const kz = HIP_PIVOT_Z + (dyK * sK + dzK * cK);
                  y = y + (ky - y) * kw;
                  z = z + (kz - z) * kw;
                }

                // 2. True hip-pivot leg swing in the Y-Z plane!
                const dyH = y - HIP_PIVOT_Y;
                const dzH = z - HIP_PIVOT_Z;
                const cH = isRight ? cosR : cosL;
                const sH = isRight ? sinR : sinL;
                const hy = HIP_PIVOT_Y + (dyH * cH - dzH * sH);
                const hz = HIP_PIVOT_Z + (dyH * sH + dzH * cH);
                y = y + (hy - y) * lw;
                z = z + (hz - z) * lw;
              }
            }

            arr[vi] = x;
            arr[vi + 1] = y;
            arr[vi + 2] = z;
          }

          posAttr.needsUpdate = true;
          if (normAttr) normAttr.needsUpdate = true;
        }
      }

      // Fast lower-body leg + knee articulation for GPU SkinnedMesh (strictly below apron hem -> zero mesh distortion!)
      if (loadedModel && skinnedLegMeshes.length > 0) {
        const walkPhase = elapsed * 6.8;
        const airPaddle = elapsed * 8.5;
        const legActive =
          pose.walkBlend > 0.002
          || pose.fallKickBlend > 0.002
          || pose.fallPrepBlend > 0.002
          || pose.squatBlend > 0.002;

        if (legActive) {
          // Tight, solid Pixar bipedal stride (±0.26 rad fits stylized leg length without splitting or stretching!)
          const leftLegAngle =
            (Math.sin(walkPhase) * 0.26 * pose.walkBlend)
            + ((0.38 + Math.sin(airPaddle) * 0.12) * pose.fallKickBlend)
            + (0.08 * pose.fallPrepBlend)
            + (0.28 * pose.squatBlend);
          const rightLegAngle =
            (-Math.sin(walkPhase) * 0.26 * pose.walkBlend)
            + ((0.26 - Math.sin(airPaddle) * 0.12) * pose.fallKickBlend)
            + (0.06 * pose.fallPrepBlend)
            + (0.28 * pose.squatBlend);
          // Natural backward knee bend ONLY on swing lift (positive angle rotates lower shin cleanly toward -Z!)
          const leftKneeBend =
            (Math.max(0, -Math.cos(walkPhase)) * 0.22 * pose.walkBlend)
            + ((0.34 + Math.cos(airPaddle) * 0.08) * pose.fallKickBlend)
            + (0.06 * pose.fallPrepBlend)
            + (0.32 * pose.squatBlend);
          const rightKneeBend =
            (Math.max(0, Math.cos(walkPhase)) * 0.22 * pose.walkBlend)
            + ((0.28 - Math.cos(airPaddle) * 0.08) * pose.fallKickBlend)
            + (0.06 * pose.fallPrepBlend)
            + (0.32 * pose.squatBlend);

          const cosL = Math.cos(leftLegAngle);
          const sinL = Math.sin(leftLegAngle);
          const cosR = Math.cos(rightLegAngle);
          const sinR = Math.sin(rightLegAngle);
          const cosKL = Math.cos(leftKneeBend);
          const sinKL = Math.sin(leftKneeBend);
          const cosKR = Math.cos(rightKneeBend);
          const sinKR = Math.sin(rightKneeBend);
          const kneeOut = Math.max(pose.squatBlend, pose.fallKickBlend * 0.45);

          for (let m = 0; m < skinnedLegMeshes.length; m += 1) {
            const rig = skinnedLegMeshes[m];
            const { posAttr, baseArr, indices, legWeights, kneeWeights, legSides, hipPivotY, hipPivotZ, kneePivotY } = rig;
            const arr = posAttr.array;

            for (let k = 0; k < indices.length; k += 1) {
              const vi = indices[k] * 3;
              let x = baseArr[vi];
              let y = baseArr[vi + 1];
              let z = baseArr[vi + 2];
              const lw = legWeights[k];
              const isRight = legSides[k] > 0;

              if (kneeOut > 0.01) {
                x += (isRight ? 1 : -1) * 0.008 * kneeOut * lw;
              }

              const kw = kneeWeights[k];
              if (kw > 0.001) {
                const dyK = y - kneePivotY;
                const dzK = z - hipPivotZ;
                const cK = isRight ? cosKR : cosKL;
                const sK = isRight ? sinKR : sinKL;
                const ky = kneePivotY + (dyK * cK - dzK * sK);
                const kz = hipPivotZ + (dyK * sK + dzK * cK);
                y += (ky - y) * kw;
                z += (kz - z) * kw;
              }

              const dyH = y - hipPivotY;
              const dzH = z - hipPivotZ;
              const cH = isRight ? cosR : cosL;
              const sH = isRight ? sinR : sinL;
              const hy = hipPivotY + (dyH * cH - dzH * sH);
              const hz = hipPivotZ + (dyH * sH + dzH * cH);
              y += (hy - y) * lw;
              z += (hz - z) * lw;

              arr[vi] = x;
              arr[vi + 1] = y;
              arr[vi + 2] = z;
            }
            posAttr.needsUpdate = true;
            rig.dirty = true;
          }
        } else {
          // Cleanly restore rest positions once legs return to idle
          for (let m = 0; m < skinnedLegMeshes.length; m += 1) {
            const rig = skinnedLegMeshes[m];
            if (!rig.dirty) continue;
            const { posAttr, baseArr, indices } = rig;
            const arr = posAttr.array;
            for (let k = 0; k < indices.length; k += 1) {
              const vi = indices[k] * 3;
              arr[vi] = baseArr[vi];
              arr[vi + 1] = baseArr[vi + 1];
              arr[vi + 2] = baseArr[vi + 2];
            }
            posAttr.needsUpdate = true;
            rig.dirty = false;
          }
        }
      }

      // Step Blender Armature AnimationMixer (cross-fades smoothly between 'Idle' and 'Talking' NLA clips!)
      if (mixer) {
        const wantClip = act === 'speaking' && talkingAction ? 'talking' : 'idle';
        if (wantClip !== activeClip) {
          if (wantClip === 'talking' && talkingAction) {
            talkingAction.reset().setEffectiveWeight(1).play();
            if (idleAction) idleAction.crossFadeTo(talkingAction, 0.22, false);
          } else if (idleAction) {
            idleAction.reset().setEffectiveWeight(1).play();
            if (talkingAction) talkingAction.crossFadeTo(idleAction, 0.28, false);
          }
          activeClip = wantClip;
        }
        mixer.update(dt);

        // Keep Arm_L and Arm_R 100% driven by Blender's authored Idle/Talking clips so hands stay locked naturally on the coffee cup!
        if (spineBone) {
          spineBone.rotation.y += pose.torsoTwist;
          spineBone.rotation.x += pose.squatBlend * 0.12 + pose.fallKickBlend * 0.08;
        }
        if (neckBone) {
          neckBone.rotation.y += pose.headYaw * 0.35;
        }
        if (headBone) {
          headBone.rotation.y += smoothLookX * 0.24 + (act === 'walking' ? pose.headYaw * 0.45 : 0);
          headBone.rotation.x += smoothLookY * 0.1 + (act === 'thinking' ? -0.05 : act === 'listening' ? 0.04 : 0);
          headBone.rotation.z += act === 'thinking' ? -0.085 : act === 'listening' ? 0.06 : 0;
        }
      }

      // Drive real Blender glTF Shape Keys (GPU morph targets!) synced to Fish Audio AnalyserNode & 3–5s random blink
      if (morphMeshes.length > 0) {
        const mOpen = act === 'speaking'
          ? THREE.MathUtils.clamp(pose.mouthOpen * 1.05, 0, 1)
          : (act === 'celebrating' ? 0.28 : 0);
        const mWide = act === 'speaking'
          ? THREE.MathUtils.clamp((0.25 + 0.55 * Math.abs(Math.sin(elapsed * 9.2))) * mOpen, 0, 0.85)
          : 0;
        const mSmile = act === 'celebrating' || act === 'recover_smile' || act === 'waving'
          ? 0.85
          : act === 'speaking'
            ? THREE.MathUtils.clamp(0.32 + mOpen * 0.28, 0, 0.8)
            : act === 'falling'
              ? 0.0
              : 0.24;
        const bUp = act === 'falling'
          ? 0.9
          : act === 'waving' || act === 'recover_smile' || act === 'celebrating'
            ? 0.55
            : act === 'speaking'
              ? THREE.MathUtils.clamp(0.18 + mOpen * 0.45, 0, 0.78)
              : 0.06;
        const bFurrow = act === 'listening' ? 0.48 : (act === 'thinking' ? 0.38 : 0.0);
        const eBlink = act === 'falling' ? 0.0 : THREE.MathUtils.clamp(blinkAmt, 0, 1);

        for (let k = 0; k < morphMeshes.length; k += 1) {
          const { dict, influences } = morphMeshes[k];
          if (typeof dict.jawOpen === 'number') influences[dict.jawOpen] = mOpen;
          if (typeof dict.mouthOpen === 'number') influences[dict.mouthOpen] = mOpen;
          if (typeof dict.mouthWide === 'number') influences[dict.mouthWide] = mWide;
          if (typeof dict.mouthSmile === 'number') influences[dict.mouthSmile] = mSmile;
          if (typeof dict.browUp === 'number') influences[dict.browUp] = bUp;
          if (typeof dict.browFurrow === 'number') influences[dict.browFurrow] = bFurrow;
          if (typeof dict.eyeBlink === 'number') influences[dict.eyeBlink] = eBlink;
        }
      }

      // Sync clearly visible 3D facial expressions in 100% lockstep with the neck pivot
      if (faceRig) {
        faceRig.neckGroup.rotation.set(pose.headPitch, pose.headYaw, pose.headRoll, 'YXZ');

        // Eyelid blink + warm happy smile squint when speaking/smiling/celebrating
        const happySquint = act === 'celebrating' || act === 'recover_smile' || act === 'waving' ? 0.2 : (act === 'speaking' ? 0.08 : 0);
        const activeBlink = act === 'falling' ? 0 : blinkAmt;
        const lidAngle = -1.25 + (activeBlink * 1.25) + happySquint;
        faceRig.leftEye.lid.rotation.x = lidAngle;
        faceRig.rightEye.lid.rotation.x = lidAngle;

        // Wide surprised eyes during free-fall, attentive when listening, expressive when talking
        const eyeScale = act === 'falling' || act === 'squat_land'
          ? pose.eyeWide
          : act === 'listening'
            ? 1.07
            : (act === 'speaking' ? 1 + pose.mouthOpen * 0.055 : pose.eyeWide);
        faceRig.leftEye.group.scale.setScalar(eyeScale);
        faceRig.rightEye.group.scale.setScalar(eyeScale);

        // Dynamic expressive eyebrows
        faceRig.leftBrow.position.y = 0.391 + pose.browLift;
        faceRig.rightBrow.position.y = 0.391 + pose.browLift + (pose.browTilt > 0.02 ? 0.003 : 0);
        faceRig.leftBrow.rotation.z = Math.PI / 2 - 0.12 - pose.browTilt * 0.65;
        faceRig.rightBrow.rotation.z = Math.PI / 2 + 0.12 - pose.browTilt * 0.5;

        // Warm rosy cheeks lift subtly as Hasan smiles & talks
        const cheekLift = pose.mouthOpen * 0.004;
        faceRig.leftCheek.position.y = 0.326 + cheekLift;
        faceRig.rightCheek.position.y = 0.326 + cheekLift;

        // When real Blender jawOpen morph target exists, hide procedural mouth overlay completely!
        if (hasRealJawMorph) {
          faceRig.mouthCavity.visible = false;
        } else {
          const mOpen = act === 'speaking' ? pose.mouthOpen : 0;
          const showMouth = act === 'speaking' && mOpen > 0.06;
          faceRig.mouthCavity.visible = showMouth;
          if (showMouth) {
            faceRig.mouthCavity.scale.set(
              0.78 + mOpen * 0.22,
              0.12 + mOpen * 0.34,
              0.22,
            );
            faceRig.mouthGroup.position.y = 0.313 - mOpen * 0.002;
          }
        }
      }

      shadowDisc.scale.set(pose.shadowScale, pose.shadowScale, 1);

      // Grounded, subtle landing dust & gentle camera settle on touchdown
      if (impactFxTimer >= 0) {
        impactFxTimer += dt;
        const fxDur = 0.56;
        if (impactFxTimer >= fxDur) {
          impactFxTimer = -1;
          impactRing.visible = false;
          for (let p = 0; p < dustPuffs.length; p += 1) dustPuffs[p].mesh.visible = false;
          camera.position.set(0, CAM_BASE_Y, CAM_BASE_Z);
        } else {
          const pNorm = impactFxTimer / fxDur;
          const easeOut = 1 - Math.pow(1 - pNorm, 3);

          // Subtle grounded shockwave ring around shoes
          impactRing.visible = true;
          const rScale = 0.38 + easeOut * 1.35;
          impactRing.scale.set(rScale, rScale, 1);
          impactRingMat.opacity = Math.max(0, (1 - pNorm) * (1 - pNorm) * 0.28);

          // Subtle natural dust wisps at touchdown
          for (let p = 0; p < dustPuffs.length; p += 1) {
            const d = dustPuffs[p];
            d.mesh.visible = true;
            const dist = 0.14 + easeOut * d.speed * 0.72;
            d.mesh.position.set(
              Math.cos(d.angle) * dist,
              -1.07 + Math.sin(pNorm * Math.PI * 0.85) * d.lift * 0.65,
              Math.sin(d.angle) * dist * 0.45,
            );
            const s = d.baseScale * (0.48 + easeOut * 0.85);
            d.mesh.scale.set(s, s, 1);
            d.mat.opacity = Math.max(0, (1 - pNorm) * 0.36);
          }

          // Subtle realistic camera settle on touchdown (first 0.22s)
          if (impactFxTimer < 0.22) {
            const decay = Math.exp(-impactFxTimer * 16);
            camera.position.y = CAM_BASE_Y + Math.sin(impactFxTimer * 48) * decay * 0.032;
            camera.position.x = Math.cos(impactFxTimer * 36) * decay * 0.012;
          } else {
            camera.position.set(0, CAM_BASE_Y, CAM_BASE_Z);
          }
        }
      }

      // Voice-reactive floor ring pulse while Hasan speaks
      const ringStrength = pose.voiceGlow;
      voiceRing.visible = ringStrength > 0.01;
      if (voiceRing.visible) {
        const ringScale = 0.92 + ringStrength * 0.34;
        voiceRing.scale.set(ringScale, ringScale, 1);
        voiceRingMat.opacity = Math.min(0.65, ringStrength * 0.62);
      }

      renderer.render(scene, camera);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!disposed && !rafId) {
        lastMs = performance.now();
        pointerLookX = 0;
        pointerLookY = 0;
        rafId = window.requestAnimationFrame(animate);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(animate);
    }

    return () => {
      disposed = true;
      window.clearTimeout(fallbackWatchdog);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (releaseTimer) window.clearTimeout(releaseTimer);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      dom.removeEventListener('webglcontextlost', onContextLost, false);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMoveCanvas);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('pointermove', onGlobalPointerMove);
      document.removeEventListener('mouseleave', onMouseLeaveDoc);
      if (mixer) mixer.stopAllAction();
      disposeObjectTree(loadedModel);
      shadowDisc.geometry.dispose();
      shadowDisc.material.dispose();
      dracoLoader.dispose();
      envRT.dispose();
      pmrem.dispose();
      shadowTex.dispose();
      puffTex.dispose();
      puffGeo.dispose();
      impactRing.geometry.dispose();
      impactRingMat.dispose();
      for (let p = 0; p < dustPuffs.length; p += 1) dustPuffs[p].mat.dispose();
      voiceRing.geometry.dispose();
      voiceRingMat.dispose();
      renderer.dispose();
    };
  }, [voiceLevelRef]);

  return (
    <div ref={wrapRef} className={`hb-bruno-3d-canvas-wrap is-${action} ${fallbackMode ? 'is-fallback' : ''}`}>
      {!fallbackMode ? (
        <div
          ref={hostRef}
          className="hb-bruno-webgl-host"
          role="button"
          tabIndex={0}
          aria-label="Drag to rotate Hasan 360 degrees or tap to talk to your 3D AI Barista"
          title="Drag to spin 360° · Tap to talk to Hasan"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onTap?.();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="hb-hasan-avatar-fallback"
          onClick={() => onTap?.()}
          aria-label="Open Hasan AI Barista"
          title="Tap to talk to Hasan"
        >
          <span className="hb-hasan-avatar-ring" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
              <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
              <line x1="6" y1="2" x2="6" y2="4" />
              <line x1="10" y1="2" x2="10" y2="4" />
              <line x1="14" y1="2" x2="14" y2="4" />
            </svg>
            <span className="hb-hasan-avatar-dot" />
          </span>
          <span className="hb-hasan-avatar-label">Hasan</span>
        </button>
      )}
    </div>
  );
}
