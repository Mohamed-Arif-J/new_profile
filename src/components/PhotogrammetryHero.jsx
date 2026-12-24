import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Shared GLSL helpers for organic motion and scan wave illumination.
 */
const COMMON_GLSL = /* glsl */ `
  float easeOutQuint(float t) {
    return 1.0 - pow(1.0 - t, 5.0);
  }

  float easeInOutCubic(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
  }

  // Diagonal volumetric scan plane sweeping from bottom-left-near to top-right-far
  float scanWaveIntensity(vec3 pos, float scanPos, vec2 viewSize) {
    float nx = pos.x / max(1.0, viewSize.x);
    float ny = pos.y / max(1.0, viewSize.y);
    float nz = pos.z / 380.0;
    float diag = nx * 0.72 + ny * 0.58 + nz * 0.16;
    float center = mix(-1.15, 1.15, scanPos);
    float dist = abs(diag - center);
    float core = exp(-dist * dist * 26.0);
    float halo = exp(-dist * dist * 5.8) * 0.42;
    float envelope = smoothstep(0.0, 0.14, scanPos) * (1.0 - smoothstep(0.84, 1.0, scanPos));
    return (core + halo) * envelope;
  }
`;

/**
 * Layer 1: Dense true-color photogrammetry cloud (the points themselves form the background & portrait).
 */
const BASE_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uProjScale;
  uniform float uSettled;
  uniform float uScanPos;
  uniform float uScatter;
  uniform vec2 uViewSize;
  uniform float uCellWorld;

  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSizeFactor;
  attribute float aDelay;
  attribute float aSeed;
  attribute float aEdge;
  attribute float aLum;
  attribute float aMargin;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vWave;
  varying float vSoftness;
  varying float vEdge;

  ${COMMON_GLSL}

  void main() {
    float span = 0.68;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);

    // Subtle organic depth-axis glide rather than chaotic spin so the 3D scene reads immediately from frame 1
    vec3 pos = mix(aStartPos, aTargetPos, ease);

    // Theme-swap volumetric scatter pulse
    if (uScatter > 0.001) {
      float sWave = sin(uScatter * 3.14159265);
      pos.x += sin(aSeed * 19.3 + pos.y * 0.01) * sWave * 62.0;
      pos.y += cos(aSeed * 15.7 + pos.x * 0.01) * sWave * 42.0;
      pos.z += sin(aSeed * 31.1) * sWave * 140.0;
    }

    // Gentle living breathing drift (stronger while angled, calmer once settled)
    float driftScale = mix(1.0, 0.36, uSettled);
    float amp = mix(2.2, 5.2, 1.0 - aLum * 0.3) * driftScale;
    float t = uTime;
    pos.x += sin(t * (0.34 + aSeed * 0.38) + aSeed * 6.2831) * amp * 0.45;
    pos.y += cos(t * (0.30 + aSeed * 0.34) + aSeed * 4.7123) * amp * 0.45;
    pos.z += sin(t * (0.26 + aSeed * 0.32) + aSeed * 9.4247) * (amp * 1.4 + aEdge * 1.6);

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    // Slight forward pop right as the crystalline scan wave locks each plane
    pos.z += wave * (14.0 + aEdge * 12.0);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(35.0, -mvPosition.z);

    // Resolution-independent voxel sizing anchored to actual screen grid spacing
    float basePx = uCellWorld * (uProjScale / dist) * aSizeFactor;
    float arrivalScale = mix(1.18, 1.0, ease);
    float settledScale = mix(1.0, mix(0.62, 0.92, aEdge), uSettled);
    float waveScale = 1.0 + wave * 0.32;

    gl_PointSize = clamp(
      basePx * arrivalScale * settledScale * waveScale,
      1.15 * uPixelRatio,
      18.0 * uPixelRatio
    );
    gl_Position = projectionMatrix * mvPosition;

    // Preserve TRUE background RGB color so points literally build the portrait & environment
    vec3 waveHighlight = mix(aColor * 1.45 + vec3(0.14, 0.16, 0.19), vec3(0.86, 0.95, 1.0), 0.34);
    vec3 c = mix(aColor, waveHighlight, clamp(wave * 0.72, 0.0, 0.85));

    // Gentle optical depth-of-field softening for particles very near or far from focal plane
    float focalDist = 540.0;
    float dof = clamp(abs(dist - focalDist) / 380.0, 0.0, 1.0);

    float nearFade = smoothstep(28.0, 110.0, -mvPosition.z);
    // Strong dense coverage during the angled 3D reveal; pulls back smoothly once crisp photo resolves underneath
    float revealAlpha = mix(0.92, 0.98, 1.0 - aMargin * 0.35);
    float settledInterior = mix(0.08, 0.42, pow(aEdge, 1.3));
    // Margin overscan points exist only to seal the angled frame edges and fade gently once settled dead-on
    float marginFade = mix(1.0, 1.0 - aMargin * 0.92, uSettled);
    float finalAlpha = (mix(revealAlpha, settledInterior, uSettled) + wave * 0.25) * nearFade * marginFade;

    vColor = c;
    vAlpha = clamp(finalAlpha, 0.0, 1.0);
    vWave = wave;
    vSoftness = mix(0.14, 0.44, dof);
    vEdge = aEdge;
  }
`;

const BASE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWave;
  varying float vSoftness;
  varying float vEdge;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    // Rounded-square voxel SDF matching photogrammetry point splats (fades to 0 strictly inside quad)
    vec2 q = abs(p) - vec2(0.28);
    float boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);

    float upper = 0.12 + vSoftness * 0.16;
    float mask = 1.0 - smoothstep(-0.04 - vSoftness * 0.06, upper, boxDist);
    if (mask <= 0.01) discard;

    float coreBoost = 1.0 + smoothstep(0.38, 0.0, length(p)) * (0.06 + vWave * 0.35 + vEdge * 0.08);
    gl_FragColor = vec4(vColor * coreBoost, mask * vAlpha);
  }
`;

/**
 * Layer 2: Volumetric foreground & background color-matched voxel bokeh blocks
 * (recreates the square out-of-focus drifting depth cubes seen in the reference video).
 */
const VOXEL_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uProjScale;
  uniform float uSettled;
  uniform float uScanPos;
  uniform float uScatter;
  uniform vec2 uViewSize;
  uniform vec2 uFocusUV;

  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aDelay;
  attribute float aSeed;
  attribute float aDepthLayer; // 0 = background depth, 1 = close foreground bokeh

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWave;

  ${COMMON_GLSL}

  void main() {
    float span = 0.78;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);

    vec3 pos = mix(aStartPos, aTargetPos, ease);

    if (uScatter > 0.001) {
      float sWave = sin(uScatter * 3.14159265);
      pos.x += cos(aSeed * 21.3) * sWave * 80.0;
      pos.y += sin(aSeed * 17.9) * sWave * 55.0;
      pos.z += cos(aSeed * 37.1) * sWave * 160.0;
    }

    float t = uTime;
    float driftAmt = mix(10.0, 22.0, aDepthLayer);
    pos.x += sin(t * (0.28 + aSeed * 0.35) + aSeed * 6.2831) * driftAmt;
    pos.y += cos(t * (0.24 + aSeed * 0.3) + aSeed * 4.7123) * (driftAmt * 0.78);
    pos.z += sin(t * (0.20 + aSeed * 0.25) + aSeed * 9.4247) * (driftAmt * 1.15);

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(38.0, -mvPosition.z);

    // Real optical depth-of-field blur & expansion for close foreground voxel cubes
    float focalDist = 540.0;
    float dof = clamp(abs(dist - focalDist) / 260.0, 0.0, 1.0);
    float pointSize = aSize * (uProjScale / dist) * (1.0 + dof * 0.72 + wave * 0.25);

    gl_PointSize = clamp(pointSize, 2.0 * uPixelRatio, 46.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;

    vec3 waveHighlight = mix(aColor * 1.35 + vec3(0.18, 0.21, 0.24), vec3(0.90, 0.96, 1.0), 0.35);
    vec3 c = mix(aColor, waveHighlight, clamp(wave * 0.65, 0.0, 0.8));

    float nearFade = smoothstep(32.0, 125.0, -mvPosition.z);
    // Keep foreground bokeh cubes strongest framing the portrait rather than sitting on the eyes once settled
    vec2 focusWorld = (vec2(uFocusUV.x - 0.5, 0.5 - uFocusUV.y)) * uViewSize;
    float focusDist = length((aTargetPos.xy - focusWorld) / max(vec2(120.0), uViewSize * vec2(0.16, 0.24)));
    float faceClear = mix(1.0, smoothstep(0.45, 1.35, focusDist), uSettled * 0.85);
    // Very soft translucent blocks right next to the lens, crisp specks farther back
    float baseAlpha = mix(0.58, 0.38, dof) * mix(0.75, 1.0, aDepthLayer);
    float settledAlpha = mix(baseAlpha, baseAlpha * mix(0.48, 0.62, aDepthLayer), uSettled) * faceClear;

    vColor = c;
    vAlpha = clamp((settledAlpha + wave * 0.24) * nearFade, 0.0, 0.92);
    vSoftness = mix(0.10, 0.52, dof);
    vWave = wave;
  }
`;

const VOXEL_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWave;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    // Rounded-corner voxel block with optical DOF feathering
    vec2 q = abs(p) - vec2(0.28);
    float boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);

    float edge = 0.22 * (0.45 + vSoftness * 1.25);
    float mask = 1.0 - smoothstep(-edge * 0.25, edge, boxDist);
    if (mask <= 0.01) discard;

    gl_FragColor = vec4(vColor * (1.0 + vWave * 0.28), mask * vAlpha);
  }
`;

/**
 * Layer 3: Subtle additive crystalline highlight sparks sampled directly from bright/edge image pixels.
 */
const GLINT_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uProjScale;
  uniform float uSettled;
  uniform float uScanPos;
  uniform vec2 uViewSize;

  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aDelay;
  attribute float aSeed;

  varying vec3 vColor;
  varying float vAlpha;

  ${COMMON_GLSL}

  void main() {
    float span = 0.72;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);
    vec3 pos = mix(aStartPos, aTargetPos, ease);

    float t = uTime;
    pos.x += sin(t * (0.42 + aSeed * 0.5) + aSeed * 6.2831) * 7.0;
    pos.y += cos(t * (0.36 + aSeed * 0.44) + aSeed * 4.7123) * 6.0;
    pos.z += sin(t * (0.30 + aSeed * 0.40) + aSeed * 9.4247) * 14.0;

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(40.0, -mvPosition.z);

    float twinkle = 0.72 + 0.28 * sin(t * (1.6 + aSeed * 2.2) + aSeed * 18.0);
    float pointSize = aSize * (uProjScale / dist) * (0.9 + wave * 1.45);
    gl_PointSize = clamp(pointSize, 1.5 * uPixelRatio, 18.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;

    // Color-matched highlight lifted softly toward cool crystalline white during the scan wave
    vec3 c = mix(aColor * 1.15 + vec3(0.08), vec3(0.90, 0.96, 1.0), 0.38 + wave * 0.42);
    float nearFade = smoothstep(35.0, 120.0, -mvPosition.z);
    float alpha = (mix(0.32, 0.24, uSettled) * twinkle + wave * 0.78) * nearFade;

    vColor = c;
    vAlpha = clamp(alpha, 0.0, 0.95);
  }
`;

const GLINT_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float halo = pow(smoothstep(0.5, 0.0, d), 2.1);
    float core = smoothstep(0.18, 0.0, d);
    gl_FragColor = vec4(vColor, (halo * 0.65 + core * 0.55) * vAlpha);
  }
`;

function getPortraitConfig(theme) {
  const isMobile = window.innerWidth <= 860;
  if (theme === 'dark') {
    return {
      src: '/assets/profile.jpg',
      posX: isMobile ? 0.5 : 0.68,
      posY: isMobile ? 0.14 : 0.18,
      startCamX: isMobile ? -195 : -330,
      startCamY: isMobile ? 65 : 106,
      startCamZ: isMobile ? 430 : 400,
      startRoll: isMobile ? -0.055 : -0.075,
      startLookX: isMobile ? 22 : 48,
      startLookY: -8,
    };
  }
  return {
    src: '/assets/profile-light.jpg',
    posX: isMobile ? 0.5 : 0.54,
    posY: isMobile ? 0.14 : 0.18,
    startCamX: isMobile ? -185 : -305,
    startCamY: isMobile ? 62 : 98,
    startCamZ: isMobile ? 435 : 410,
    startRoll: isMobile ? -0.05 : -0.068,
    startLookX: isMobile ? 16 : 30,
    startLookY: -6,
  };
}

function deterministicRand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Samples the portrait image with border overscan so even at a 38-degree starting
 * camera angle, color-matched points fill 100% of the viewport seamlessly.
 */
function samplePhotogrammetryLayers({
  img,
  width,
  height,
  posX,
  posY,
  cameraFov,
  cameraZ,
  prevCompleted,
}) {
  const isMobile = width <= 640;
  const isTablet = width > 640 && width <= 860;
  const viewAspect = width / Math.max(1, height);

  // Adaptive density cap (desktop ~72k dense points + ~6k voxels/glints; fixes mobile over-sampling)
  const targetBasePoints = isMobile ? 25500 : isTablet ? 42000 : 72000;
  const sampleW = Math.max(88, Math.round(Math.sqrt(targetBasePoints * viewAspect)));
  const sampleH = Math.max(80, Math.round(targetBasePoints / sampleW));

  const offscreen = document.createElement('canvas');
  offscreen.width = sampleW;
  offscreen.height = sampleH;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // Compute CSS background-size: cover crop window
  const imgAspect = img.width / img.height;
  let coverSx = 0;
  let coverSy = 0;
  let coverSw = img.width;
  let coverSh = img.height;

  if (imgAspect > viewAspect) {
    coverSw = img.height * viewAspect;
    coverSx = (img.width - coverSw) * posX;
  } else {
    coverSh = img.width / viewAspect;
    coverSy = (img.height - coverSh) * posY;
  }

  // Overscan UV margins so side-angle views never reveal hard blank edges
  const marginX = isMobile ? 0.14 : 0.2;
  const marginY = isMobile ? 0.1 : 0.14;
  const totalSpanU = 1 + marginX * 2;
  const totalSpanV = 1 + marginY * 2;

  // Helper to sample actual image pixel clamped cleanly to image bounds for overscan
  const texCanvas = document.createElement('canvas');
  const texW = Math.min(640, img.width);
  const texH = Math.min(640, Math.round((texW / img.width) * img.height));
  texCanvas.width = texW;
  texCanvas.height = texH;
  const texCtx = texCanvas.getContext('2d', { willReadFrequently: true });
  if (!texCtx) return null;
  texCtx.drawImage(img, 0, 0, texW, texH);
  const texRgba = texCtx.getImageData(0, 0, texW, texH).data;

  const sampleRGB = (uNorm, vNorm) => {
    const srcX = coverSx + uNorm * coverSw;
    const srcY = coverSy + vNorm * coverSh;
    const tx = Math.max(0, Math.min(texW - 1, Math.round((srcX / img.width) * (texW - 1))));
    const ty = Math.max(0, Math.min(texH - 1, Math.round((srcY / img.height) * (texH - 1))));
    const idx4 = (ty * texW + tx) * 4;
    return [texRgba[idx4] / 255, texRgba[idx4 + 1] / 255, texRgba[idx4 + 2] / 255];
  };

  // Precompute luminance grid for Sobel edge detection & highlight glint seeding
  const rgbBuf = new Float32Array(sampleW * sampleH * 3);
  const lumBuf = new Float32Array(sampleW * sampleH);

  for (let y = 0; y < sampleH; y++) {
    const vExt = -marginY + (y / (sampleH - 1)) * totalSpanV;
    for (let x = 0; x < sampleW; x++) {
      const uExt = -marginX + (x / (sampleW - 1)) * totalSpanU;
      const i = y * sampleW + x;
      const i3 = i * 3;
      const [r, g, b] = sampleRGB(uExt, vExt);
      rgbBuf[i3] = r;
      rgbBuf[i3 + 1] = g;
      rgbBuf[i3 + 2] = b;
      lumBuf[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }

  const baseCount = sampleW * sampleH;
  const basePos = new Float32Array(baseCount * 3);
  const baseStart = new Float32Array(baseCount * 3);
  const baseTarget = new Float32Array(baseCount * 3);
  const baseColor = new Float32Array(baseCount * 3);
  const baseSizeFactor = new Float32Array(baseCount);
  const baseDelay = new Float32Array(baseCount);
  const baseSeed = new Float32Array(baseCount);
  const baseEdge = new Float32Array(baseCount);
  const baseLum = new Float32Array(baseCount);
  const baseMargin = new Float32Array(baseCount);

  const vFov = (cameraFov * Math.PI) / 180;
  const visibleHeight = 2 * Math.tan(vFov / 2) * cameraZ;
  const visibleWidth = visibleHeight * viewAspect;
  const cellWorldW = (visibleWidth * totalSpanU) / sampleW;
  const cellWorldH = (visibleHeight * totalSpanV) / sampleH;
  const cellWorld = Math.max(cellWorldW, cellWorldH);

  const focusU = posX;
  const focusV = 0.36;

  // Candidate pool for glint sparkles sampled from bright/edge points
  const glintCandidates = [];

  for (let y = 0; y < sampleH; y++) {
    const vExt = -marginY + (y / (sampleH - 1)) * totalSpanV;
    const outV = Math.max(0, -vExt, vExt - 1);

    for (let x = 0; x < sampleW; x++) {
      const uExt = -marginX + (x / (sampleW - 1)) * totalSpanU;
      const outU = Math.max(0, -uExt, uExt - 1);
      const isMargin = outU > 0 || outV > 0 ? Math.min(1, Math.hypot(outU / marginX, outV / marginY)) : 0;

      const i = y * sampleW + x;
      const i3 = i * 3;
      const r = rgbBuf[i3];
      const g = rgbBuf[i3 + 1];
      const b = rgbBuf[i3 + 2];
      const lum = lumBuf[i];

      let gx = 0;
      let gy = 0;
      if (x > 0 && x < sampleW - 1 && y > 0 && y < sampleH - 1) {
        gx =
          -lumBuf[i - sampleW - 1] +
          lumBuf[i - sampleW + 1] -
          2 * lumBuf[i - 1] +
          2 * lumBuf[i + 1] -
          lumBuf[i + sampleW - 1] +
          lumBuf[i + sampleW + 1];
        gy =
          -lumBuf[i - sampleW - 1] -
          2 * lumBuf[i - sampleW] -
          lumBuf[i - sampleW + 1] +
          lumBuf[i + sampleW - 1] +
          2 * lumBuf[i + sampleW] +
          lumBuf[i + sampleW + 1];
      }
      const edgeMag = Math.min(1, Math.hypot(gx, gy) * 1.45);

      const n1 = deterministicRand(i * 1.13 + 0.7);
      const n2 = deterministicRand(i * 2.41 + 3.1);
      const n3 = deterministicRand(i * 3.77 + 7.9);
      const n4 = deterministicRand(i * 5.03 + 11.2);

      // Organic jitter so points read like natural LiDAR/photogrammetry scatter
      const jitterX = (n1 - 0.5) * cellWorldW * 1.05;
      const jitterY = (n2 - 0.5) * cellWorldH * 1.05;

      // Sculpted 3D depth relief: foreground subject rises forward; background recedes deeply
      const du = (uExt - focusU) * 1.55;
      const dv = (vExt - focusV) * 1.25;
      const radialDist = Math.min(1.5, Math.hypot(du, dv));
      const subjectMask = Math.max(0, 1 - radialDist * 0.9);
      const macroRelief =
        Math.sin(uExt * 7.2 + vExt * 2.4) * 24.0 +
        Math.cos(vExt * 6.5 - uExt * 3.1) * 18.0;

      const tz =
        subjectMask * 145.0 +
        (lum - 0.36) * 96.0 +
        edgeMag * 48.0 +
        macroRelief * (1.0 - subjectMask * 0.6) -
        95.0 +
        (n3 - 0.5) * 18.0;

      // Exact perspective compensation guarantees pixel-for-pixel match when camera settles at (0, 0, cameraZ)
      const perspScale = (cameraZ - tz) / cameraZ;
      const tx = ((uExt - 0.5) * visibleWidth + jitterX) * perspScale;
      const ty = ((0.5 - vExt) * visibleHeight + jitterY) * perspScale;

      baseTarget[i3] = tx;
      baseTarget[i3 + 1] = ty;
      baseTarget[i3 + 2] = tz;

      // Keep starting positions mostly structured along their depth planes with gentle forward/backward scatter
      // so the angled camera immediately reveals a recognizable 3D point-cloud scene from frame 1!
      const depthScatter = (n4 - 0.48) * 210.0 + (1.0 - subjectMask) * (n3 - 0.5) * 120.0;
      const driftX = (n1 - 0.5) * 48.0 * (1.0 - subjectMask * 0.45);
      const driftY = (n2 - 0.5) * 40.0 * (1.0 - subjectMask * 0.45);

      const sx = tx + driftX;
      const sy = ty + driftY;
      const sz = tz + depthScatter;

      baseStart[i3] = sx;
      baseStart[i3 + 1] = sy;
      baseStart[i3 + 2] = sz;

      basePos[i3] = prevCompleted ? tx : sx;
      basePos[i3 + 1] = prevCompleted ? ty : sy;
      basePos[i3 + 2] = prevCompleted ? tz : sz;

      // Pure image-sampled RGB with subtle tactile tonal grain (NO forced neon lime tint)
      const toneJitter = (n4 - 0.5) * 0.045;
      baseColor[i3] = Math.max(0, Math.min(1, r * 1.04 + 0.01 + toneJitter));
      baseColor[i3 + 1] = Math.max(0, Math.min(1, g * 1.04 + 0.01 + toneJitter));
      baseColor[i3 + 2] = Math.max(0, Math.min(1, b * 1.03 + 0.01 + toneJitter));

      // Dense overlapping fill so points literally create the entire background & subject
      baseSizeFactor[i] = 2.05 + edgeMag * 0.65 + n3 * 0.55 + isMargin * 0.45;
      baseDelay[i] = Math.min(1, radialDist * 0.45 + n3 * 0.42 + isMargin * 0.13);
      baseSeed[i] = n4;
      baseEdge[i] = edgeMag;
      baseLum[i] = lum;
      baseMargin[i] = isMargin;

      if (isMargin === 0 && (edgeMag > 0.34 || lum > 0.52) && n1 > 0.72) {
        glintCandidates.push({
          tx,
          ty,
          tz,
          sx,
          sy,
          sz,
          r,
          g,
          b,
          edgeMag,
          lum,
          seed: n4,
        });
      }
    }
  }

  // Layer 2: Floating color-matched volumetric voxel bokeh cubes (foreground near lens + deep background)
  const voxelCount = isMobile ? 1250 : isTablet ? 2200 : 3600;
  const voxelPos = new Float32Array(voxelCount * 3);
  const voxelStart = new Float32Array(voxelCount * 3);
  const voxelTarget = new Float32Array(voxelCount * 3);
  const voxelColor = new Float32Array(voxelCount * 3);
  const voxelSize = new Float32Array(voxelCount);
  const voxelDelay = new Float32Array(voxelCount);
  const voxelSeed = new Float32Array(voxelCount);
  const voxelDepthLayer = new Float32Array(voxelCount);

  for (let j = 0; j < voxelCount; j++) {
    const k = baseCount + j;
    const j3 = j * 3;
    const n1 = deterministicRand(k * 1.71 + 2.3);
    const n2 = deterministicRand(k * 2.89 + 5.7);
    const n3 = deterministicRand(k * 4.19 + 8.1);
    const n4 = deterministicRand(k * 6.07 + 13.4);

    // 45% close foreground bokeh cubes drifting near the lens, 55% atmospheric deep background voxels
    const isForeground = n4 > 0.55;
    const u = n1 * (1 + marginX * 1.6) - marginX * 0.8;
    const v = n2 * (1 + marginY * 1.4) - marginY * 0.7;
    const [r, g, b] = sampleRGB(u, v);

    const tz = isForeground ? 110 + n3 * 255 : -260 + n3 * 185;
    const perspScale = (cameraZ - tz) / cameraZ;
    const tx = (u - 0.5) * visibleWidth * (isForeground ? 1.08 : 1.0) * perspScale;
    const ty = (0.5 - v) * visibleHeight * (isForeground ? 1.08 : 1.0) * perspScale;

    const sx = tx + (n1 - 0.5) * 160;
    const sy = ty + (n2 - 0.5) * 120;
    const sz = tz + (isForeground ? 90 + n3 * 140 : -90 - n3 * 130);

    voxelTarget[j3] = tx;
    voxelTarget[j3 + 1] = ty;
    voxelTarget[j3 + 2] = tz;

    voxelStart[j3] = sx;
    voxelStart[j3 + 1] = sy;
    voxelStart[j3 + 2] = sz;

    voxelPos[j3] = prevCompleted ? tx : sx;
    voxelPos[j3 + 1] = prevCompleted ? ty : sy;
    voxelPos[j3 + 2] = prevCompleted ? tz : sz;

    // Inherit true sampled background color with subtle luminance lift so dark zones carry rich tinted cubes
    const lift = isForeground ? 1.12 : 1.08;
    voxelColor[j3] = Math.min(1, r * lift + 0.025);
    voxelColor[j3 + 1] = Math.min(1, g * lift + 0.025);
    voxelColor[j3 + 2] = Math.min(1, b * lift + 0.03);

    // Varied mix of crisp micro-squares and larger out-of-focus bokeh cubes like frame_01/frame_05
    const bigCubeChance = n1 > 0.88 && isForeground ? 1.0 : 0.0;
    voxelSize[j] = isMobile
      ? 2.8 + n3 * 4.2 + bigCubeChance * 6.5
      : 3.4 + n3 * 5.2 + bigCubeChance * 9.5;
    voxelDelay[j] = 0.08 + n2 * 0.72;
    voxelSeed[j] = n4;
    voxelDepthLayer[j] = isForeground ? 1.0 : 0.0;
  }

  // Layer 3: Color-matched crystalline highlight sparks (sampled strictly from brightest/sharpest image keypoints)
  const targetGlints = isMobile ? 900 : isTablet ? 1600 : 2600;
  const glintCount = Math.min(targetGlints, glintCandidates.length);
  const glintPos = new Float32Array(glintCount * 3);
  const glintStart = new Float32Array(glintCount * 3);
  const glintTarget = new Float32Array(glintCount * 3);
  const glintColor = new Float32Array(glintCount * 3);
  const glintSize = new Float32Array(glintCount);
  const glintDelay = new Float32Array(glintCount);
  const glintSeed = new Float32Array(glintCount);

  const stride = Math.max(1, Math.floor(glintCandidates.length / Math.max(1, glintCount)));
  for (let gIdx = 0; gIdx < glintCount; gIdx++) {
    const c = glintCandidates[Math.min(glintCandidates.length - 1, gIdx * stride)];
    const i3 = gIdx * 3;
    const pz = c.tz + 8 + c.seed * 34;
    glintTarget[i3] = c.tx;
    glintTarget[i3 + 1] = c.ty;
    glintTarget[i3 + 2] = pz;

    glintStart[i3] = c.sx;
    glintStart[i3 + 1] = c.sy;
    glintStart[i3 + 2] = pz + (c.seed - 0.5) * 160;

    glintPos[i3] = prevCompleted ? c.tx : glintStart[i3];
    glintPos[i3 + 1] = prevCompleted ? c.ty : glintStart[i3 + 1];
    glintPos[i3 + 2] = prevCompleted ? pz : glintStart[i3 + 2];

    glintColor[i3] = Math.min(1, c.r * 1.15 + 0.06);
    glintColor[i3 + 1] = Math.min(1, c.g * 1.15 + 0.06);
    glintColor[i3 + 2] = Math.min(1, c.b * 1.12 + 0.08);

    glintSize[gIdx] = (isMobile ? 2.4 : 3.1) + c.edgeMag * 2.8 + c.lum * 1.6;
    glintDelay[gIdx] = 0.14 + c.seed * 0.68;
    glintSeed[gIdx] = c.seed;
  }

  return {
    cellWorld,
    viewSize: [visibleWidth, visibleHeight],
    base: {
      pos: basePos,
      start: baseStart,
      target: baseTarget,
      color: baseColor,
      sizeFactor: baseSizeFactor,
      delay: baseDelay,
      seed: baseSeed,
      edge: baseEdge,
      lum: baseLum,
      margin: baseMargin,
    },
    voxel: {
      pos: voxelPos,
      start: voxelStart,
      target: voxelTarget,
      color: voxelColor,
      size: voxelSize,
      delay: voxelDelay,
      seed: voxelSeed,
      depthLayer: voxelDepthLayer,
    },
    glint: {
      pos: glintPos,
      start: glintStart,
      target: glintTarget,
      color: glintColor,
      size: glintSize,
      delay: glintDelay,
      seed: glintSeed,
    },
  };
}

/**
 * PhotogrammetryHero
 *
 * Renders the hero portrait and background as a high-density, true-color 3D voxel/point-cloud
 * scene starting from a dramatic oblique 3/4 camera angle (matching the reference video).
 * Color-matched background voxel bokeh blocks drift in depth, and a diagonal crystalline
 * light-scan wave sweeps across before locking seamlessly onto the crisp hero photograph.
 */
export default function PhotogrammetryHero({ theme = 'light', onTransitionComplete }) {
  const containerRef = useRef(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onTransitionComplete);
  const stateRef = useRef({
    buildCloud: null,
    activeTheme: theme,
    scatterStart: null,
    scanStart: null,
    camOrbitBurstStart: null,
  });

  useEffect(() => {
    onCompleteRef.current = onTransitionComplete;
  }, [onTransitionComplete]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.();
      }
      return undefined;
    }

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setSize(width, height);
    renderer.setPixelRatio(pixelRatio);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const cameraFov = 46;
    const baseCameraZ = 540;
    const vFovRad = (cameraFov * Math.PI) / 180;
    let projScale = ((height * 0.5) / Math.tan(vFovRad * 0.5)) * pixelRatio;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(cameraFov, width / height, 1, 3200);

    let cloudGroup = null;
    let disposables = [];
    let uniformsList = [];
    let animFrameId = null;
    let isDisposed = false;
    let isInView = true;
    let startTime = performance.now();
    let imgVersion = 0;
    let activeCfg = getPortraitConfig(theme);

    const transitionDuration = prefersReduced ? 10 : 3400; // 3.4s angled 3D arrival
    const revealThreshold = 0.72; // Photo resolves smoothly right as camera & scan sweep align

    camera.position.set(
      prefersReduced ? 0 : activeCfg.startCamX,
      prefersReduced ? 0 : activeCfg.startCamY,
      prefersReduced ? baseCameraZ : activeCfg.startCamZ
    );

    const mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };

    const handlePointerMove = (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      mouse.targetX = nx * 28;
      mouse.targetY = ny * 17;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const fireComplete = () => {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.();
      }
    };

    const safetyTimer = setTimeout(fireComplete, prefersReduced ? 50 : 4100);

    const disposeCurrentCloud = () => {
      if (cloudGroup) {
        scene.remove(cloudGroup);
        cloudGroup = null;
      }
      disposables.forEach((item) => item?.dispose?.());
      disposables = [];
      uniformsList = [];
    };

    const createOrUpdateCloud = (targetTheme, isThemeSwap = false) => {
      const myVersion = ++imgVersion;
      const config = getPortraitConfig(targetTheme);
      activeCfg = config;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = config.src;

      img.onload = () => {
        if (isDisposed || myVersion !== imgVersion) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        projScale = ((h * 0.5) / Math.tan(vFovRad * 0.5)) * pixelRatio;

        const data = samplePhotogrammetryLayers({
          img,
          width: w,
          height: h,
          posX: config.posX,
          posY: config.posY,
          cameraFov,
          cameraZ: baseCameraZ,
          prevCompleted: completedRef.current,
        });
        if (!data) {
          fireComplete();
          return;
        }

        disposeCurrentCloud();
        cloudGroup = new THREE.Group();
        const initialProgress = isThemeSwap && completedRef.current ? 1.0 : 0.0;
        const initialSettled = isThemeSwap && completedRef.current ? 1.0 : 0.0;
        const viewVec = new THREE.Vector2(data.viewSize[0], data.viewSize[1]);

        // Layer 1: Dense true-color base point cloud (NormalBlending preserves exact dark/light tones)
        const baseGeo = new THREE.BufferGeometry();
        baseGeo.setAttribute('position', new THREE.BufferAttribute(data.base.pos, 3));
        baseGeo.setAttribute('aStartPos', new THREE.BufferAttribute(data.base.start, 3));
        baseGeo.setAttribute('aTargetPos', new THREE.BufferAttribute(data.base.target, 3));
        baseGeo.setAttribute('aColor', new THREE.BufferAttribute(data.base.color, 3));
        baseGeo.setAttribute('aSizeFactor', new THREE.BufferAttribute(data.base.sizeFactor, 1));
        baseGeo.setAttribute('aDelay', new THREE.BufferAttribute(data.base.delay, 1));
        baseGeo.setAttribute('aSeed', new THREE.BufferAttribute(data.base.seed, 1));
        baseGeo.setAttribute('aEdge', new THREE.BufferAttribute(data.base.edge, 1));
        baseGeo.setAttribute('aLum', new THREE.BufferAttribute(data.base.lum, 1));
        baseGeo.setAttribute('aMargin', new THREE.BufferAttribute(data.base.margin, 1));

        const baseMat = new THREE.ShaderMaterial({
          vertexShader: BASE_VERTEX_SHADER,
          fragmentShader: BASE_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: THREE.NormalBlending,
          uniforms: {
            uProgress: { value: initialProgress },
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uProjScale: { value: projScale },
            uSettled: { value: initialSettled },
            uScanPos: { value: 0.0 },
            uScatter: { value: 0.0 },
            uViewSize: { value: viewVec },
            uCellWorld: { value: data.cellWorld },
          },
        });
        cloudGroup.add(new THREE.Points(baseGeo, baseMat));
        disposables.push(baseGeo, baseMat);
        uniformsList.push(baseMat.uniforms);

        // Layer 2: Color-matched atmospheric voxel bokeh blocks
        const voxelGeo = new THREE.BufferGeometry();
        voxelGeo.setAttribute('position', new THREE.BufferAttribute(data.voxel.pos, 3));
        voxelGeo.setAttribute('aStartPos', new THREE.BufferAttribute(data.voxel.start, 3));
        voxelGeo.setAttribute('aTargetPos', new THREE.BufferAttribute(data.voxel.target, 3));
        voxelGeo.setAttribute('aColor', new THREE.BufferAttribute(data.voxel.color, 3));
        voxelGeo.setAttribute('aSize', new THREE.BufferAttribute(data.voxel.size, 1));
        voxelGeo.setAttribute('aDelay', new THREE.BufferAttribute(data.voxel.delay, 1));
        voxelGeo.setAttribute('aSeed', new THREE.BufferAttribute(data.voxel.seed, 1));
        voxelGeo.setAttribute('aDepthLayer', new THREE.BufferAttribute(data.voxel.depthLayer, 1));

        const voxelMat = new THREE.ShaderMaterial({
          vertexShader: VOXEL_VERTEX_SHADER,
          fragmentShader: VOXEL_FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: THREE.NormalBlending,
          uniforms: {
            uProgress: { value: initialProgress },
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uProjScale: { value: projScale },
            uSettled: { value: initialSettled },
            uScanPos: { value: 0.0 },
            uScatter: { value: 0.0 },
            uViewSize: { value: viewVec },
            uFocusUV: { value: new THREE.Vector2(config.posX, 0.34) },
          },
        });
        cloudGroup.add(new THREE.Points(voxelGeo, voxelMat));
        disposables.push(voxelGeo, voxelMat);
        uniformsList.push(voxelMat.uniforms);

        // Layer 3: Subtle additive crystalline keypoint highlights (sampled from bright/edge photo pixels)
        if (data.glint.size.length > 0) {
          const glintGeo = new THREE.BufferGeometry();
          glintGeo.setAttribute('position', new THREE.BufferAttribute(data.glint.pos, 3));
          glintGeo.setAttribute('aStartPos', new THREE.BufferAttribute(data.glint.start, 3));
          glintGeo.setAttribute('aTargetPos', new THREE.BufferAttribute(data.glint.target, 3));
          glintGeo.setAttribute('aColor', new THREE.BufferAttribute(data.glint.color, 3));
          glintGeo.setAttribute('aSize', new THREE.BufferAttribute(data.glint.size, 1));
          glintGeo.setAttribute('aDelay', new THREE.BufferAttribute(data.glint.delay, 1));
          glintGeo.setAttribute('aSeed', new THREE.BufferAttribute(data.glint.seed, 1));

          const glintMat = new THREE.ShaderMaterial({
            vertexShader: GLINT_VERTEX_SHADER,
            fragmentShader: GLINT_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
              uProgress: { value: initialProgress },
              uTime: { value: 0 },
              uPixelRatio: { value: pixelRatio },
              uProjScale: { value: projScale },
              uSettled: { value: initialSettled },
              uScanPos: { value: 0.0 },
              uViewSize: { value: viewVec },
            },
          });
          cloudGroup.add(new THREE.Points(glintGeo, glintMat));
          disposables.push(glintGeo, glintMat);
          uniformsList.push(glintMat.uniforms);
        }

        scene.add(cloudGroup);

        if (isThemeSwap && completedRef.current) {
          stateRef.current.scatterStart = performance.now();
          stateRef.current.scanStart = performance.now();
          stateRef.current.camOrbitBurstStart = performance.now();
        } else {
          startTime = performance.now();
        }
      };

      img.onerror = () => {
        if (!isDisposed) fireComplete();
      };
    };

    stateRef.current.buildCloud = (nextTheme) => {
      stateRef.current.activeTheme = nextTheme;
      createOrUpdateCloud(nextTheme, true);
    };

    createOrUpdateCloud(theme, false);

    // Pause WebGL render loop when hero scrolls out of view
    const observer = new IntersectionObserver(
      (entries) => {
        isInView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 }
    );
    observer.observe(container);

    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
    const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    const animate = (now) => {
      if (isDisposed) return;
      animFrameId = requestAnimationFrame(animate);
      if (!isInView) return;

      if (uniformsList.length > 0) {
        const elapsed = now - startTime;
        const rawProgress = Math.min(1, elapsed / transitionDuration);
        const progressVal = completedRef.current && rawProgress >= 1 ? 1.0 : rawProgress;

        if (rawProgress >= revealThreshold && !completedRef.current) {
          fireComplete();
        }

        const settledT =
          rawProgress <= revealThreshold
            ? 0
            : Math.min(1, (rawProgress - revealThreshold) / (1 - revealThreshold));
        let scatterVal = 0.0;
        if (stateRef.current.scatterStart !== null) {
          const sp = (now - stateRef.current.scatterStart) / 920;
          if (sp >= 1) {
            stateRef.current.scatterStart = null;
            scatterVal = 0.0;
          } else {
            scatterVal = sp;
          }
        }
        const swapPulse = !prefersReduced && scatterVal > 0 ? Math.sin(scatterVal * Math.PI) * 0.55 : 0;
        const settledVal = prefersReduced ? 1.0 : Math.max(0.25, easeOutCubic(settledT) - swapPulse);

        // Diagonal crystalline scan sweep timed to crest around t = 1.5s -> 3.0s (matching reference video!)
        let scanPos = 0.0;
        if (!prefersReduced) {
          if (stateRef.current.scanStart !== null) {
            const st = (now - stateRef.current.scanStart) / 1150;
            if (st >= 1) {
              stateRef.current.scanStart = null;
              scanPos = 0.0;
            } else {
              scanPos = st;
            }
          } else if (rawProgress > 0.44 && rawProgress < 0.88) {
            scanPos = (rawProgress - 0.44) / 0.44;
          }
        }

        for (let i = 0; i < uniformsList.length; i++) {
          const u = uniformsList[i];
          u.uProgress.value = progressVal;
          u.uTime.value = now * 0.001;
          u.uSettled.value = settledVal;
          u.uScanPos.value = scanPos;
          if (u.uScatter) u.uScatter.value = scatterVal;
        }

        // Dramatic sweeping 3/4 oblique camera arrival -> smooth lock onto straight-on hero portrait
        const camEase = prefersReduced ? 1 : easeInOutCubic(rawProgress);
        const rem = 1 - camEase;

        // Subtle curved orbit flourish on theme swap
        let swapArcX = 0;
        let swapArcY = 0;
        if (!prefersReduced && stateRef.current.camOrbitBurstStart !== null) {
          const ot = (now - stateRef.current.camOrbitBurstStart) / 1200;
          if (ot >= 1) {
            stateRef.current.camOrbitBurstStart = null;
          } else {
            const bell = Math.sin(ot * Math.PI);
            swapArcX = bell * (targetThemeSign(stateRef.current.activeTheme) * 110);
            swapArcY = bell * 28;
          }
        }

        mouse.x += (mouse.targetX - mouse.x) * 0.05;
        mouse.y += (mouse.targetY - mouse.y) * 0.05;

        const targetCamX = activeCfg.startCamX * rem + swapArcX + mouse.x * (0.35 + 0.65 * camEase);
        const targetCamY = activeCfg.startCamY * rem + swapArcY + mouse.y * (0.35 + 0.65 * camEase);
        const targetCamZ =
          baseCameraZ + (activeCfg.startCamZ - baseCameraZ) * rem;

        camera.position.set(targetCamX, targetCamY, targetCamZ);
        camera.up.set(
          Math.sin(activeCfg.startRoll * rem),
          Math.cos(activeCfg.startRoll * rem),
          0
        );
        camera.lookAt(activeCfg.startLookX * rem, activeCfg.startLookY * rem, 0);
      }

      renderer.render(scene, camera);
    };

    animFrameId = requestAnimationFrame(animate);

    const handleResize = () => {
      if (!container || isDisposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      projScale = ((h * 0.5) / Math.tan(vFovRad * 0.5)) * pixelRatio;
      uniformsList.forEach((u) => {
        if (u.uProjScale) u.uProjScale.value = projScale;
      });
    };
    window.addEventListener('resize', handleResize);

    return () => {
      isDisposed = true;
      clearTimeout(safetyTimer);
      observer.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      if (animFrameId) cancelAnimationFrame(animFrameId);
      disposeCurrentCloud();
      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // Initial mount builds the cloud; subsequent theme updates go through the second effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stateRef.current.activeTheme !== theme && stateRef.current.buildCloud) {
      stateRef.current.buildCloud(theme);
    }
  }, [theme]);

  return (
    <div
      ref={containerRef}
      className="photogrammetry-hero-canvas"
      aria-hidden="true"
    />
  );
}

function targetThemeSign(theme) {
  return theme === 'dark' ? -1 : 1;
}
