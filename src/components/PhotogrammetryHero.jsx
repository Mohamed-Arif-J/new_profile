import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const MAX_STAMPS = 6;

/**
 * Shared GLSL helpers: easing, scan wave, irregular fBM/voxel-torn patch SDF,
 * and off-screen ballistic particle ejection & return.
 */
const COMMON_GLSL = /* glsl */ `
  const int MAX_STAMPS = 6;

  float easeOutQuint(float t) {
    return 1.0 - pow(1.0 - t, 5.0);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * valueNoise(p);
      p = p * 2.07 + vec2(7.3, 13.1);
      a *= 0.5;
    }
    return v;
  }

  // Diagonal volumetric scan plane sweeping from bottom-left-near to top-right-far
  float scanWaveIntensity(vec3 pos, float scanPos, vec2 viewSize) {
    float nx = pos.x / max(1.0, viewSize.x);
    float ny = pos.y / max(1.0, viewSize.y);
    float nz = pos.z / 380.0;
    float diag = nx * 0.72 + ny * 0.58 + nz * 0.16;
    float center = mix(-1.15, 1.15, scanPos);
    float dist = abs(diag - center);
    float core = exp(-dist * dist * 24.0);
    float halo = exp(-dist * dist * 5.2) * 0.38;
    float envelope = smoothstep(0.0, 0.14, scanPos) * (1.0 - smoothstep(0.84, 1.0, scanPos));
    return (core + halo) * envelope;
  }

  // Broad seamless face ellipse for subtle resting clarity
  float faceEllipseDist(vec2 targetXY, vec2 viewSize, vec2 focusUV, vec2 faceRadiusUV) {
    vec2 focusWorld = vec2(focusUV.x - 0.5, 0.5 - focusUV.y) * viewSize;
    vec2 radWorld = max(vec2(60.0), faceRadiusUV * viewSize);
    return length((targetXY - focusWorld) / radWorld);
  }

  // Irregular organic + voxel-stepped torn patch signed distance (<= 0 inside patch, > 0 outside)
  // Generates genuinely varied random silhouettes per seed: rotated, asymmetrically stretched,
  // multi-lobed, with subtle eroded edges.
  float irregularPatchSD(vec2 posUV, vec2 centerUV, vec2 viewSize, float time, float seedBias, float outAmt) {
    float minDim = max(1.0, min(viewSize.x, viewSize.y));
    vec2 deltaPx = (posUV - centerUV) * viewSize;

    // Derive deterministic random shape parameters from seedBias
    float rRot   = hash21(vec2(seedBias * 17.3, 3.7)) * 6.283185;
    float rAspX  = mix(0.68, 1.48, hash21(vec2(seedBias * 29.1, 7.3)));
    float rAspY  = mix(0.64, 1.38, hash21(vec2(seedBias * 41.7, 11.9)));
    float rLobe1 = floor(mix(2.0, 5.0, hash21(vec2(seedBias * 13.9, 19.4))));
    float rLobe2 = floor(mix(4.0, 8.0, hash21(vec2(seedBias * 53.3, 23.1))));
    float rPh1   = hash21(vec2(seedBias * 67.7, 5.1)) * 6.283185;
    float rPh2   = hash21(vec2(seedBias * 79.3, 13.7)) * 6.283185;
    float rSize  = mix(0.80, 1.18, hash21(vec2(seedBias * 23.7, 31.3)));

    // Rotate & anisotropically scale so each hole has a distinct shape (slivers, blots, tears)
    float cs = cos(rRot);
    float sn = sin(rRot);
    vec2 rotPx = vec2(deltaPx.x * cs - deltaPx.y * sn, deltaPx.x * sn + deltaPx.y * cs);
    vec2 warpedPx = vec2(rotPx.x / rAspX, rotPx.y / rAspY);

    // Subtle quantized voxel stepping along outer boundary
    vec2 stepPx = floor(warpedPx / 6.0 + 0.5) * 6.0;
    vec2 pPx = mix(warpedPx, stepPx, 0.32);

    float distPx = length(pPx);
    float ang = distPx > 0.001 ? atan(pPx.y, pPx.x) : 0.0;

    // Static-biased organic irregularity with very gentle breathing drift
    float baseR = minDim * 0.048 * rSize * (0.35 + 0.65 * clamp(outAmt, 0.0, 1.0));
    float wobble =
      sin(ang * rLobe1 + rPh1 + time * 0.16) * 0.28 +
      cos(ang * rLobe2 - rPh2 - time * 0.12) * 0.18 +
      sin(ang * 3.0 + rPh1 * 1.7 + seedBias * 6.2831) * 0.15;
    float noiseWarp = (fbm2(pPx * 0.048 + vec2(seedBias * 19.0 + time * 0.04, seedBias * 11.0 - time * 0.03)) - 0.5) * 0.72;
    float localR = baseR * clamp(0.88 + wobble + noiseWarp, 0.40, 1.42);

    return (distPx - localR) / max(1.0, baseR);
  }

  // Evaluates gentle, sparse pixel lift-away & smooth return reading trail/ripple uniforms directly.
  // Only a small fraction of pixels actually fly away slightly so the screen never fills up.
  // Returns vec4(offsetX, offsetY, offsetZ, rimBoost)
  vec4 computeEjectionField(vec2 targetXY, float seed, float selectivity) {
    vec3 totalOffset = vec3(0.0);
    float maxRim = 0.0;

    // Deterministic per-particle selector: only a curated subset flies away slightly
    float pick = hash21(vec2(seed * 37.13 + 1.7, seed * 91.71 + 4.3));
    float flyMask = smoothstep(selectivity, min(0.99, selectivity + 0.14), pick);

    if (uAnyActive > 0.004) {
      vec2 posUV = vec2(targetXY.x / max(1.0, uViewSize.x) + 0.5, 0.5 - targetXY.y / max(1.0, uViewSize.y));

      for (int i = 0; i < MAX_STAMPS; i++) {
        float outAmt = uTrailOut[i];
        if (outAmt <= 0.004) continue;

        float sd = irregularPatchSD(posUV, uTrailUV[i], uViewSize, uTime, uTrailSeed[i], outAmt);

        // Smooth organic falloff inside the random-shaped hole + soft rim around the tear edge
        float insideMask = 1.0 - smoothstep(-0.22, 0.30, sd);
        float rimBand = exp(-pow((sd - 0.08) / 0.26, 2.0)) * outAmt;

        if (insideMask > 0.002 || rimBand > 0.004) {
          vec2 centerWorld = vec2(uTrailUV[i].x - 0.5, 0.5 - uTrailUV[i].y) * uViewSize;
          vec2 delta = targetXY - centerWorld;
          float dLen = length(delta);
          vec2 radialDir = dLen > 0.001
            ? delta / dLen
            : vec2(cos(seed * 6.2831), sin(seed * 6.2831));
          vec2 tangent = vec2(-radialDir.y, radialDir.x);

          // Gentle swirling scatter angle so selected pixels float outward gracefully
          float scatterAngle = (seed - 0.5) * 1.45;
          vec2 launchDir = normalize(radialDir + tangent * scatterAngle);

          // Smooth cubic-like ramp for silky departure and return
          float smoothOut = outAmt * outAmt * (3.0 - 2.0 * outAmt);

          // Only selected particles fly slightly away; non-selected stay gently parted near the hole
          float selectedTravel = (38.0 + seed * 76.0) * flyMask;
          float baseNudge = (6.0 + seed * 10.0) * (1.0 - flyMask);
          float travel = (selectedTravel + baseNudge) * insideMask * smoothOut;

          // Subtle 3D z-lift (never rockets into the camera or blows up over the screen)
          float zBoost = ((16.0 + seed * 32.0) * flyMask + 4.0 * (1.0 - flyMask)) * insideMask * smoothOut;
          float rimLift = rimBand * (8.0 + seed * 14.0) * mix(0.28, 1.0, flyMask);

          totalOffset.xy += launchDir * (travel + rimLift * 0.45);
          totalOffset.z += zBoost + rimLift * 0.65;
          maxRim = max(maxRim, rimBand * mix(0.32, 1.0, flyMask));
        }
      }
    }

    if (uRippleActive > 0.001) {
      vec2 ripWorld = vec2(uRippleUV.x - 0.5, 0.5 - uRippleUV.y) * uViewSize;
      vec2 rDelta = targetXY - ripWorld;
      float rDist = length(rDelta);
      float maxR = length(uViewSize) * 0.90;
      float waveFront = uRippleT * maxR;
      float band = abs(rDist - waveFront);
      float bandWidth = min(uViewSize.x, uViewSize.y) * 0.12;
      float ripEnv = exp(-pow(band / max(1.0, bandWidth), 2.0)) * (1.0 - uRippleT) * uRippleActive;
      vec2 rDir = rDist > 0.001 ? rDelta / rDist : vec2(1.0, 0.0);
      totalOffset.xy += rDir * ripEnv * 26.0 * mix(0.45, 1.0, flyMask);
      totalOffset.z += ripEnv * 24.0 * mix(0.45, 1.0, flyMask);
      maxRim = max(maxRim, ripEnv * 0.55);
    }

    return vec4(totalOffset, clamp(maxRim, 0.0, 1.0));
  }
`;

/**
 * Fullscreen irregular torn-patch layer (rendered strictly behind flying voxels via renderOrder = 0).
 * Subtle recessed void matching the exact random-shaped hole from COMMON_GLSL.
 */
const PATCH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const PATCH_FRAGMENT_SHADER = /* glsl */ `
  const int MAX_STAMPS = 6;

  uniform vec2 uViewSize;
  uniform float uTime;
  uniform float uIsDark;
  uniform float uAnyActive;
  uniform vec2 uTrailUV[MAX_STAMPS];
  uniform float uTrailOut[MAX_STAMPS];
  uniform float uTrailSeed[MAX_STAMPS];

  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * valueNoise(p);
      p = p * 2.07 + vec2(7.3, 13.1);
      a *= 0.5;
    }
    return v;
  }

  float irregularPatchSD(vec2 posUV, vec2 centerUV, vec2 viewSize, float time, float seedBias, float outAmt) {
    float minDim = max(1.0, min(viewSize.x, viewSize.y));
    vec2 deltaPx = (posUV - centerUV) * viewSize;

    float rRot   = hash21(vec2(seedBias * 17.3, 3.7)) * 6.283185;
    float rAspX  = mix(0.68, 1.48, hash21(vec2(seedBias * 29.1, 7.3)));
    float rAspY  = mix(0.64, 1.38, hash21(vec2(seedBias * 41.7, 11.9)));
    float rLobe1 = floor(mix(2.0, 5.0, hash21(vec2(seedBias * 13.9, 19.4))));
    float rLobe2 = floor(mix(4.0, 8.0, hash21(vec2(seedBias * 53.3, 23.1))));
    float rPh1   = hash21(vec2(seedBias * 67.7, 5.1)) * 6.283185;
    float rPh2   = hash21(vec2(seedBias * 79.3, 13.7)) * 6.283185;
    float rSize  = mix(0.80, 1.18, hash21(vec2(seedBias * 23.7, 31.3)));

    float cs = cos(rRot);
    float sn = sin(rRot);
    vec2 rotPx = vec2(deltaPx.x * cs - deltaPx.y * sn, deltaPx.x * sn + deltaPx.y * cs);
    vec2 warpedPx = vec2(rotPx.x / rAspX, rotPx.y / rAspY);

    vec2 stepPx = floor(warpedPx / 6.0 + 0.5) * 6.0;
    vec2 pPx = mix(warpedPx, stepPx, 0.32);

    float distPx = length(pPx);
    float ang = distPx > 0.001 ? atan(pPx.y, pPx.x) : 0.0;

    float baseR = minDim * 0.048 * rSize * (0.35 + 0.65 * clamp(outAmt, 0.0, 1.0));
    float wobble =
      sin(ang * rLobe1 + rPh1 + time * 0.16) * 0.28 +
      cos(ang * rLobe2 - rPh2 - time * 0.12) * 0.18 +
      sin(ang * 3.0 + rPh1 * 1.7 + seedBias * 6.2831) * 0.15;
    float noiseWarp = (fbm2(pPx * 0.048 + vec2(seedBias * 19.0 + time * 0.04, seedBias * 11.0 - time * 0.03)) - 0.5) * 0.72;
    float localR = baseR * clamp(0.88 + wobble + noiseWarp, 0.40, 1.42);

    return (distPx - localR) / max(1.0, baseR);
  }

  void main() {
    if (uAnyActive <= 0.004) discard;

    // Convert GL bottom-left vUv to top-left screen UV matching mouseUV
    vec2 screenUV = vec2(vUv.x, 1.0 - vUv.y);
    vec2 px = screenUV * uViewSize;

    float minSD = 10.0;
    float strength = 0.0;
    for (int i = 0; i < MAX_STAMPS; i++) {
      float outAmt = uTrailOut[i];
      if (outAmt <= 0.008) continue;
      float sd = irregularPatchSD(screenUV, uTrailUV[i], uViewSize, uTime, uTrailSeed[i], outAmt);
      if (sd < minSD) {
        minSD = sd;
        strength = outAmt;
      }
    }

    if (minSD > 0.34 || strength <= 0.008) discard;

    // Smoothly feathered digital-tear contour so the hole never pops abruptly
    vec2 chipCell = floor(px / 5.0);
    float chipRand = hash21(chipCell + floor(uTime * 3.0) * 0.09);
    float interiorMask = 1.0 - smoothstep(-0.18, 0.08, minSD + (chipRand - 0.5) * 0.08);

    // Subtle interior architectural micro-grid + delicate scanline
    vec2 dotGrid = fract(px / 9.0) - 0.5;
    float dotMark = 1.0 - smoothstep(0.11, 0.21, length(dotGrid));
    float scanLine = 0.5 + 0.5 * sin(px.y * 0.9 - uTime * 2.2);
    float microNoise = hash21(floor(px / 3.0)) * 0.05;

    // Light theme: soft frosted light recess with slate micro-grid
    vec3 lightFill = vec3(0.985, 0.99, 0.988);
    float lightShade = clamp(smoothstep(-0.95, 0.0, minSD), 0.0, 1.0);
    lightFill -= vec3(0.05, 0.055, 0.07) * lightShade * 0.6;
    lightFill -= vec3(0.10, 0.12, 0.16) * dotMark * 0.28;
    lightFill -= vec3(0.025) * scanLine * 0.4 + microNoise * 0.3;

    // Dark theme: soft deep recess with faint #E2F163 micro-grid
    vec3 darkFill = vec3(0.015, 0.018, 0.024);
    float darkEdgeGlow = smoothstep(-0.55, 0.0, minSD);
    darkFill += vec3(0.886, 0.945, 0.388) * dotMark * (0.07 + 0.10 * darkEdgeGlow);
    darkFill += vec3(0.03, 0.04, 0.045) * scanLine * 0.35 + vec3(0.02) * microNoise;

    vec3 baseCol = mix(lightFill, darkFill, uIsDark);

    // Delicate irregular fracture contour rim (#E2F163 accent)
    float edgeLine = exp(-pow((minSD + 0.02) / 0.10, 2.0));
    float outerPixelFlakes = step(0.72, chipRand) * (1.0 - smoothstep(0.02, 0.28, minSD)) * smoothstep(-0.04, 0.06, minSD);

    vec3 rimCol = mix(vec3(0.55, 0.65, 0.12), vec3(0.886, 0.945, 0.388), uIsDark);
    vec3 finalCol = mix(baseCol, rimCol, clamp(edgeLine * mix(0.38, 0.62, uIsDark), 0.0, 0.72));

    float smoothStrength = strength * strength * (3.0 - 2.0 * strength);
    float interiorAlpha = interiorMask * smoothStrength * 0.76;
    float edgeAlpha = max(edgeLine * 0.48, outerPixelFlakes * 0.55) * smoothStrength;
    float alpha = max(interiorAlpha, edgeAlpha);

    finalCol = mix(finalCol, mix(vec3(0.10, 0.12, 0.14), vec3(0.92, 0.96, 0.72), uIsDark), outerPixelFlakes * 0.45);

    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.78));
  }
`;

/**
 * Layer 1: Unified high-density true-color photogrammetry voxel cloud.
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
  uniform vec2 uFocusUV;
  uniform vec2 uFaceRadiusUV;
  uniform float uAnyActive;
  uniform vec2 uTrailUV[6];
  uniform float uTrailOut[6];
  uniform float uTrailSeed[6];
  uniform vec2 uRippleUV;
  uniform float uRippleT;
  uniform float uRippleActive;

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
  varying float vRim;
  varying float vSoftness;
  varying float vEdge;

  ${COMMON_GLSL}

  void main() {
    float span = 0.66;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);

    vec3 pos = mix(aStartPos, aTargetPos, ease);

    if (uScatter > 0.001) {
      float sWave = sin(uScatter * 3.14159265);
      pos.x += sin(aSeed * 19.3 + pos.y * 0.01) * sWave * 64.0;
      pos.y += cos(aSeed * 15.7 + pos.x * 0.01) * sWave * 42.0;
      pos.z += sin(aSeed * 31.1) * sWave * 140.0;
    }

    float fDist = faceEllipseDist(aTargetPos.xy, uViewSize, uFocusUV, uFaceRadiusUV);
    float outsideFace = smoothstep(0.35, 1.55, fDist);
    float driftScale = mix(1.0, 0.34, uSettled) * mix(0.28, 1.0, outsideFace);
    float amp = mix(1.8, 4.8, 1.0 - aLum * 0.3) * driftScale;
    float t = uTime;
    pos.x += sin(t * (0.34 + aSeed * 0.38) + aSeed * 6.2831) * amp * 0.45;
    pos.y += cos(t * (0.30 + aSeed * 0.34) + aSeed * 4.7123) * amp * 0.45;
    pos.z += sin(t * (0.26 + aSeed * 0.32) + aSeed * 9.4247) * (amp * 1.2 + aEdge * 1.4);

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    pos.z += wave * (12.0 + aEdge * 10.0) * mix(0.35, 1.0, outsideFace);

    // Gentle, sparse pixel lift-away & smooth return when hovered (~26% of base pixels fly slightly)
    vec4 eject = computeEjectionField(aTargetPos.xy, aSeed, 0.70);
    pos += eject.xyz;
    float ejectMag = length(eject.xyz);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(35.0, -mvPosition.z);

    float basePx = uCellWorld * (uProjScale / dist) * aSizeFactor;
    float arrivalScale = mix(1.14, 1.0, ease);
    float settledScale = mix(1.0, mix(0.64, 0.96, aEdge), uSettled);
    float rimScale = 1.0 + wave * 0.22 + eject.w * 0.22 + clamp(ejectMag / 160.0, 0.0, 0.28);

    gl_PointSize = clamp(
      basePx * arrivalScale * settledScale * rimScale,
      1.15 * uPixelRatio,
      11.5 * uPixelRatio
    );
    gl_Position = projectionMatrix * mvPosition;

    vec3 waveHighlight = mix(aColor * 1.24 + vec3(0.08, 0.10, 0.12), vec3(0.86, 0.95, 1.0), 0.22);
    vec3 rimCol = mix(aColor * 1.22, vec3(0.886, 0.945, 0.388), 0.34);
    vec3 c = mix(aColor, waveHighlight, clamp(wave * 0.55 * mix(0.42, 1.0, outsideFace), 0.0, 0.68));
    c = mix(c, rimCol, clamp(eject.w * 0.36 + clamp(ejectMag / 140.0, 0.0, 0.26), 0.0, 0.55));

    float focalDist = 540.0;
    float dof = clamp(abs(dist - focalDist) / 390.0, 0.0, 1.0);
    float nearFade = smoothstep(28.0, 110.0, -mvPosition.z);

    float settledFaceMask = smoothstep(0.58, 1.65, fDist);
    float revealAlpha = mix(0.95, 0.99, 1.0 - aMargin * 0.35);
    float settledInterior = mix(0.06, 0.40, pow(aEdge, 1.25)) * settledFaceMask;
    float marginFade = mix(1.0, 1.0 - aMargin * 0.95, uSettled);

    // Gently lift flying pixel visibility without abrupt popping or harsh flashing
    float ejectWake = smoothstep(6.0, 48.0, ejectMag) * 0.78;
    float baseAlpha = mix(revealAlpha, settledInterior, uSettled) + wave * 0.18 * mix(0.45, 1.0, outsideFace);
    float finalAlpha = max(baseAlpha * marginFade, ejectWake + eject.w * 0.38) * nearFade;

    vColor = c;
    vAlpha = clamp(finalAlpha, 0.0, 1.0);
    vWave = wave;
    vRim = eject.w;
    vSoftness = mix(0.12, 0.42, dof);
    vEdge = aEdge;
  }
`;

const BASE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWave;
  varying float vRim;
  varying float vSoftness;
  varying float vEdge;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    vec2 q = abs(p) - vec2(0.29);
    float boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);

    float upper = 0.12 + vSoftness * 0.16;
    float mask = 1.0 - smoothstep(-0.04 - vSoftness * 0.06, upper, boxDist);
    if (mask <= 0.01) discard;

    float coreBoost = 1.0 + smoothstep(0.38, 0.0, length(p)) * (0.06 + vWave * 0.30 + vRim * 0.5 + vEdge * 0.08);
    gl_FragColor = vec4(vColor * coreBoost, mask * vAlpha);
  }
`;

/**
 * Layer 2: Floating color-matched volumetric voxel bokeh blocks.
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
  uniform vec2 uFaceRadiusUV;
  uniform float uAnyActive;
  uniform vec2 uTrailUV[6];
  uniform float uTrailOut[6];
  uniform float uTrailSeed[6];
  uniform vec2 uRippleUV;
  uniform float uRippleT;
  uniform float uRippleActive;

  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aDelay;
  attribute float aSeed;
  attribute float aDepthLayer;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWave;
  varying float vRim;

  ${COMMON_GLSL}

  void main() {
    float span = 0.78;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);

    vec3 pos = mix(aStartPos, aTargetPos, ease);

    if (uScatter > 0.001) {
      float sWave = sin(uScatter * 3.14159265);
      pos.x += cos(aSeed * 21.3) * sWave * 85.0;
      pos.y += sin(aSeed * 17.9) * sWave * 56.0;
      pos.z += cos(aSeed * 37.1) * sWave * 165.0;
    }

    float t = uTime;
    float driftAmt = mix(10.0, 22.0, aDepthLayer);
    pos.x += sin(t * (0.28 + aSeed * 0.35) + aSeed * 6.2831) * driftAmt;
    pos.y += cos(t * (0.24 + aSeed * 0.3) + aSeed * 4.7123) * (driftAmt * 0.78);
    pos.z += sin(t * (0.20 + aSeed * 0.25) + aSeed * 9.4247) * (driftAmt * 1.15);

    vec4 eject = computeEjectionField(aTargetPos.xy, aSeed, 0.62);
    pos += eject.xyz * 0.78;
    float ejectMag = length(eject.xyz);

    float fDist = faceEllipseDist(aTargetPos.xy, uViewSize, uFocusUV, uFaceRadiusUV);
    float faceClearSettled = smoothstep(0.85, 1.75, fDist);
    float faceClear = mix(smoothstep(0.55, 1.35, fDist), faceClearSettled, uSettled);

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(38.0, -mvPosition.z);

    float focalDist = 540.0;
    float dof = clamp(abs(dist - focalDist) / 260.0, 0.0, 1.0);
    float pointSize = aSize * (uProjScale / dist) * (1.0 + dof * 0.62 + wave * 0.20 + eject.w * 0.18);

    gl_PointSize = clamp(pointSize, 2.0 * uPixelRatio, 28.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;

    vec3 waveHighlight = mix(aColor * 1.28 + vec3(0.14, 0.17, 0.20), vec3(0.90, 0.96, 1.0), 0.30);
    vec3 rimCol = mix(aColor * 1.2, vec3(0.886, 0.945, 0.388), 0.30);
    vec3 c = mix(aColor, waveHighlight, clamp(wave * 0.58, 0.0, 0.72));
    c = mix(c, rimCol, clamp(eject.w * 0.38, 0.0, 0.55));

    float nearFade = smoothstep(32.0, 125.0, -mvPosition.z);
    float baseAlpha = mix(0.54, 0.34, dof) * mix(0.78, 1.0, aDepthLayer);
    float settledAlpha = mix(baseAlpha, baseAlpha * mix(0.45, 0.62, aDepthLayer), uSettled);
    float ejectWake = smoothstep(8.0, 56.0, ejectMag) * 0.58;

    vColor = c;
    vAlpha = clamp(max((settledAlpha + wave * 0.20) * faceClear, ejectWake + eject.w * 0.22) * nearFade, 0.0, 0.84);
    vSoftness = mix(0.10, 0.52, dof);
    vWave = wave;
    vRim = eject.w;
  }
`;

const VOXEL_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWave;
  varying float vRim;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    vec2 q = abs(p) - vec2(0.28);
    float boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);

    float edge = 0.22 * (0.45 + vSoftness * 1.25);
    float mask = 1.0 - smoothstep(-edge * 0.25, edge, boxDist);
    if (mask <= 0.01) discard;

    gl_FragColor = vec4(vColor * (1.0 + vWave * 0.28 + vRim * 0.35), mask * vAlpha);
  }
`;

/**
 * Layer 3: Subtle additive crystalline highlight sparks launching with ejected voxels.
 */
const GLINT_VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uProjScale;
  uniform float uSettled;
  uniform float uScanPos;
  uniform vec2 uViewSize;
  uniform vec2 uFocusUV;
  uniform vec2 uFaceRadiusUV;
  uniform float uAnyActive;
  uniform vec2 uTrailUV[6];
  uniform float uTrailOut[6];
  uniform float uTrailSeed[6];
  uniform vec2 uRippleUV;
  uniform float uRippleT;
  uniform float uRippleActive;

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

    vec4 eject = computeEjectionField(aTargetPos.xy, aSeed, 0.58);
    pos += eject.xyz * 0.82;

    float wave = scanWaveIntensity(pos, uScanPos, uViewSize);
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(40.0, -mvPosition.z);

    float twinkle = 0.72 + 0.28 * sin(t * (1.4 + aSeed * 1.8) + aSeed * 18.0);
    float pointSize = aSize * (uProjScale / dist) * (0.9 + wave * 1.2 + eject.w * 0.55);
    gl_PointSize = clamp(pointSize, 1.5 * uPixelRatio, 12.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;

    float fDist = faceEllipseDist(aTargetPos.xy, uViewSize, uFocusUV, uFaceRadiusUV);
    float faceClear = smoothstep(0.75, 1.55, fDist);

    vec3 c = mix(aColor * 1.12 + vec3(0.06), vec3(0.90, 0.96, 1.0), 0.32 + wave * 0.36);
    c = mix(c, vec3(0.886, 0.945, 0.388), clamp(eject.w * 0.40, 0.0, 0.60));
    float nearFade = smoothstep(35.0, 120.0, -mvPosition.z);
    float alpha = (mix(0.30, 0.20, uSettled) * twinkle + wave * 0.55) * nearFade * faceClear + eject.w * 0.42 * nearFade;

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

/**
 * Exact measured portrait face boxes verified directly against profile.jpg (3059x1721)
 * and profile-light.jpg (1024x576).
 */
function getPortraitConfig(theme) {
  const isMobile = window.innerWidth <= 860;
  if (theme === 'dark') {
    return {
      src: '/assets/profile.jpg',
      posX: isMobile ? 0.5 : 0.68,
      posY: isMobile ? 0.14 : 0.18,
      face: { cx: 0.515, cy: 0.335, rx: 0.105, ry: 0.195 },
      startCamX: isMobile ? -195 : -320,
      startCamY: isMobile ? 62 : 100,
      startCamZ: isMobile ? 430 : 405,
      startRoll: isMobile ? -0.055 : -0.072,
      startLookX: isMobile ? 22 : 46,
      startLookY: -8,
    };
  }
  return {
    src: '/assets/profile-light.jpg',
    posX: isMobile ? 0.5 : 0.54,
    posY: isMobile ? 0.14 : 0.18,
    face: { cx: 0.505, cy: 0.480, rx: 0.125, ry: 0.235 },
    startCamX: isMobile ? -185 : -295,
    startCamY: isMobile ? 58 : 92,
    startCamZ: isMobile ? 435 : 412,
    startRoll: isMobile ? -0.05 : -0.065,
    startLookX: isMobile ? 16 : 28,
    startLookY: -6,
  };
}

function deterministicRand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function mixJs(a, b, t) {
  return a + (b - a) * t;
}

function samplePhotogrammetryLayers({
  img,
  width,
  height,
  config,
  cameraFov,
  cameraZ,
  prevCompleted,
}) {
  const { posX, posY, face } = config;
  const isMobile = width <= 640;
  const isTablet = width > 640 && width <= 860;
  const viewAspect = width / Math.max(1, height);

  const targetBasePoints = isMobile ? 28000 : isTablet ? 48000 : 88000;
  const sampleW = Math.max(96, Math.round(Math.sqrt(targetBasePoints * viewAspect)));
  const sampleH = Math.max(84, Math.round(targetBasePoints / sampleW));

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

  const focusUV = [
    (face.cx * img.width - coverSx) / coverSw,
    (face.cy * img.height - coverSy) / coverSh,
  ];
  const faceRadiusUV = [
    (face.rx * img.width) / coverSw,
    (face.ry * img.height) / coverSh,
  ];

  const texCanvas = document.createElement('canvas');
  const texW = Math.min(1280, img.width);
  const texH = Math.max(1, Math.round((texW / img.width) * img.height));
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

  const marginX = isMobile ? 0.14 : 0.2;
  const marginY = isMobile ? 0.1 : 0.14;
  const totalSpanU = 1 + marginX * 2;
  const totalSpanV = 1 + marginY * 2;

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

  const vFov = (cameraFov * Math.PI) / 180;
  const visibleHeight = 2 * Math.tan(vFov / 2) * cameraZ;
  const visibleWidth = visibleHeight * viewAspect;
  const cellWorldW = (visibleWidth * totalSpanU) / sampleW;
  const cellWorldH = (visibleHeight * totalSpanV) / sampleH;
  const cellWorld = Math.max(cellWorldW, cellWorldH);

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

  const glintCandidates = [];

  for (let y = 0; y < sampleH; y++) {
    const vExt = -marginY + (y / (sampleH - 1)) * totalSpanV;
    const outV = Math.max(0, -vExt, vExt - 1);

    for (let x = 0; x < sampleW; x++) {
      const uExt = -marginX + (x / (sampleW - 1)) * totalSpanU;
      const outU = Math.max(0, -uExt, uExt - 1);
      const isMargin =
        outU > 0 || outV > 0 ? Math.min(1, Math.hypot(outU / marginX, outV / marginY)) : 0;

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

      const du = (uExt - focusUV[0]) / Math.max(0.28, faceRadiusUV[0] * 3.1);
      const dv = (vExt - focusUV[1]) / Math.max(0.35, faceRadiusUV[1] * 2.6);
      const broadDist = Math.min(2.0, Math.hypot(du, dv));
      const subjectPresence = Math.max(0, 1 - broadDist * 0.65);

      const jitterScale = mixJs(0.95, 0.52, subjectPresence);
      const jitterX = (n1 - 0.5) * cellWorldW * jitterScale;
      const jitterY = (n2 - 0.5) * cellWorldH * jitterScale;

      const macroRelief =
        Math.sin(uExt * 6.4 + vExt * 2.1) * 26.0 +
        Math.cos(vExt * 5.8 - uExt * 2.9) * 20.0;

      const tz =
        subjectPresence * 62.0 +
        (lum - 0.36) * mixJs(88.0, 26.0, subjectPresence) +
        edgeMag * mixJs(44.0, 14.0, subjectPresence) +
        macroRelief * (1.0 - subjectPresence * 0.78) -
        52.0 +
        (n3 - 0.5) * mixJs(18.0, 4.0, subjectPresence);

      const perspScale = (cameraZ - tz) / cameraZ;
      const tx = ((uExt - 0.5) * visibleWidth + jitterX) * perspScale;
      const ty = ((0.5 - vExt) * visibleHeight + jitterY) * perspScale;

      baseTarget[i3] = tx;
      baseTarget[i3 + 1] = ty;
      baseTarget[i3 + 2] = tz;

      const depthScatter = (n4 - 0.48) * mixJs(215.0, 46.0, subjectPresence);
      const driftX = (n1 - 0.5) * mixJs(48.0, 10.0, subjectPresence);
      const driftY = (n2 - 0.5) * mixJs(40.0, 8.0, subjectPresence);

      baseStart[i3] = tx + driftX;
      baseStart[i3 + 1] = ty + driftY;
      baseStart[i3 + 2] = tz + depthScatter;

      basePos[i3] = prevCompleted ? tx : baseStart[i3];
      basePos[i3 + 1] = prevCompleted ? ty : baseStart[i3 + 1];
      basePos[i3 + 2] = prevCompleted ? tz : baseStart[i3 + 2];

      const toneJitter = (n4 - 0.5) * mixJs(0.042, 0.015, subjectPresence);
      baseColor[i3] = Math.max(0, Math.min(1, r * 1.04 + 0.01 + toneJitter));
      baseColor[i3 + 1] = Math.max(0, Math.min(1, g * 1.04 + 0.01 + toneJitter));
      baseColor[i3 + 2] = Math.max(0, Math.min(1, b * 1.03 + 0.01 + toneJitter));

      baseSizeFactor[i] =
        mixJs(2.05, 1.72, subjectPresence) +
        edgeMag * mixJs(0.62, 0.28, subjectPresence) +
        n3 * mixJs(0.55, 0.22, subjectPresence) +
        isMargin * 0.4;
      baseDelay[i] = Math.min(1, broadDist * 0.34 + n3 * 0.38 + isMargin * 0.14);
      baseSeed[i] = n4;
      baseEdge[i] = edgeMag;
      baseLum[i] = lum;
      baseMargin[i] = isMargin;

      const fDistUV = Math.hypot(
        (uExt - focusUV[0]) / Math.max(0.08, faceRadiusUV[0]),
        (vExt - focusUV[1]) / Math.max(0.1, faceRadiusUV[1])
      );
      if (isMargin === 0 && fDistUV > 0.95 && (edgeMag > 0.34 || lum > 0.52) && n1 > 0.72) {
        glintCandidates.push({
          tx,
          ty,
          tz,
          sx: baseStart[i3],
          sy: baseStart[i3 + 1],
          sz: baseStart[i3 + 2],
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

    const isForeground = n4 > 0.55;
    let u = n1 * (1 + marginX * 1.6) - marginX * 0.8;
    let v = n2 * (1 + marginY * 1.4) - marginY * 0.7;

    if (isForeground) {
      const fdu = (u - focusUV[0]) / Math.max(0.08, faceRadiusUV[0] * 1.25);
      const fdv = (v - focusUV[1]) / Math.max(0.1, faceRadiusUV[1] * 1.25);
      const fd = Math.hypot(fdu, fdv);
      if (fd < 1.0) {
        const pushAngle = Math.atan2(fdv, fdu || 0.001);
        u = focusUV[0] + Math.cos(pushAngle) * faceRadiusUV[0] * (1.3 + n3 * 0.9);
        v = focusUV[1] + Math.sin(pushAngle) * faceRadiusUV[1] * (1.3 + n3 * 0.9);
      }
    }

    const [r, g, b] = sampleRGB(u, v);

    const tz = isForeground ? 110 + n3 * 255 : -260 + n3 * 185;
    const perspScale = (cameraZ - tz) / cameraZ;
    const tx = (u - 0.5) * visibleWidth * (isForeground ? 1.08 : 1.0) * perspScale;
    const ty = (0.5 - v) * visibleHeight * (isForeground ? 1.08 : 1.0) * perspScale;

    voxelTarget[j3] = tx;
    voxelTarget[j3 + 1] = ty;
    voxelTarget[j3 + 2] = tz;

    voxelStart[j3] = tx + (n1 - 0.5) * 160;
    voxelStart[j3 + 1] = ty + (n2 - 0.5) * 120;
    voxelStart[j3 + 2] = tz + (isForeground ? 90 + n3 * 140 : -90 - n3 * 130);

    voxelPos[j3] = prevCompleted ? tx : voxelStart[j3];
    voxelPos[j3 + 1] = prevCompleted ? ty : voxelStart[j3 + 1];
    voxelPos[j3 + 2] = prevCompleted ? tz : voxelStart[j3 + 2];

    const lift = isForeground ? 1.12 : 1.08;
    voxelColor[j3] = Math.min(1, r * lift + 0.025);
    voxelColor[j3 + 1] = Math.min(1, g * lift + 0.025);
    voxelColor[j3 + 2] = Math.min(1, b * lift + 0.03);

    const bigCubeChance = n1 > 0.88 && isForeground ? 1.0 : 0.0;
    voxelSize[j] = isMobile
      ? 2.8 + n3 * 4.2 + bigCubeChance * 6.5
      : 3.4 + n3 * 5.2 + bigCubeChance * 9.5;
    voxelDelay[j] = 0.08 + n2 * 0.72;
    voxelSeed[j] = n4;
    voxelDepthLayer[j] = isForeground ? 1.0 : 0.0;
  }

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
    focusUV,
    faceRadiusUV,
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
 * Unified true-color rounded-square voxel photogrammetry hero with:
 *  - Oblique 3/4 starting camera arrival & diagonal crystalline scan sweep
 *  - Post-transition irregular eroded torn-patch hover effect (detailed white void in Light,
 *    black void in Dark, with micro-grid, scanlines, and voxel-stepped #E2F163 rim)
 *  - Real 3D ballistic ejection: hovering launches particles straight off-screen and moving away
 *    pulls every particle smoothly back to its exact original place!
 */
export default function PhotogrammetryHero({ theme = 'light', onTransitionComplete }) {
  const containerRef = useRef(null);
  const completedRef = useRef(false);
  const transitionDoneRef = useRef(false);
  const isDarkRef = useRef(theme === 'dark' ? 1.0 : 0.0);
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
    isDarkRef.current = theme === 'dark' ? 1.0 : 0.0;
  }, [theme]);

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
    let patchMat = null;
    let disposables = [];
    let uniformsList = [];
    let animFrameId = null;
    let isDisposed = false;
    let isInView = true;
    let startTime = performance.now();
    let imgVersion = 0;
    let activeCfg = getPortraitConfig(theme);

    const transitionDuration = prefersReduced ? 10 : 3200;
    const hoverGateDelay = prefersReduced ? 10 : transitionDuration + 350;
    const revealThreshold = 0.64;

    camera.position.set(
      prefersReduced ? 0 : activeCfg.startCamX,
      prefersReduced ? 0 : activeCfg.startCamY,
      prefersReduced ? baseCameraZ : activeCfg.startCamZ
    );

    const mouse = {
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
      uvX: 0.5,
      uvY: 0.5,
      inside: false,
      lastStampX: -999,
      lastStampY: -999,
      lastStampTime: 0,
    };

    // Trail buffer: slot 0 tracks active pointer when inside hero; slots 1..5 hold trailing stamps relaxing back!
    const trail = Array.from({ length: MAX_STAMPS }, (_, i) => ({
      uv: new THREE.Vector2(0.5, 0.5),
      out: 0.0,
      targetOut: 0.0,
      seed: ((i * 0.6180339 + Math.random() * 0.35) % 1.0 + 1.0) % 1.0,
      holding: false,
    }));
    let writeSlot = 1;
    let lastFrameTime = performance.now();
    let lastRandomSeed = Math.random();
    const nextDistinctSeed = () => {
      // Golden-ratio + jitter guarantees every new hole shape looks genuinely different
      lastRandomSeed = (lastRandomSeed + 0.6180339887 + Math.random() * 0.23) % 1.0;
      return lastRandomSeed;
    };

    const trailUVUniform = trail.map((t) => t.uv);
    const trailOutUniform = new Float32Array(MAX_STAMPS);
    const trailSeedUniform = new Float32Array(trail.map((t) => t.seed));

    const ripple = {
      uvX: 0.5,
      uvY: 0.5,
      startTime: null,
    };

    const handlePointerMove = (e) => {
      const rect = container.getBoundingClientRect();
      const insideHero =
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right;

      const wasInside = mouse.inside;
      mouse.inside = insideHero;
      if (!insideHero) {
        trail[0].holding = false;
        trail[0].targetOut = 0.0;
        return;
      }

      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      mouse.uvX = u;
      mouse.uvY = v;
      mouse.targetX = (u * 2 - 1) * 20;
      mouse.targetY = -(v * 2 - 1) * 12;

      if (!transitionDoneRef.current || prefersReduced) return;

      // Fresh random hole shape each time pointer enters the hero
      if (!wasInside) {
        const fresh = nextDistinctSeed();
        trail[0].seed = fresh;
        trailSeedUniform[0] = fresh;
        trail[0].out = Math.min(trail[0].out, 0.12);
      }

      // Save previous slot 0 coordinates so trailing stamp stays planted without shifting
      const prevSlotU = trail[0].uv.x;
      const prevSlotV = trail[0].uv.y;

      // Active patch slot smoothly follows cursor
      trail[0].uv.set(u, v);
      trail[0].holding = true;
      trail[0].targetOut = 1.0;

      // As cursor moves across portrait, preserve current shape in a trailing slot (zero flicker!)
      // and bloom a fresh random shape smoothly at the new pointer spot.
      const now = performance.now();
      const movedPx = Math.hypot(e.clientX - mouse.lastStampX, e.clientY - mouse.lastStampY);
      if (movedPx > 38 && now - mouse.lastStampTime > 95) {
        const s = trail[writeSlot];
        s.uv.set(prevSlotU, prevSlotV);
        s.out = Math.max(trail[0].out, 0.55);
        s.targetOut = 0.0;
        const carrySeed = movedPx > 82 ? trail[0].seed : nextDistinctSeed();
        s.seed = carrySeed;
        trailSeedUniform[writeSlot] = carrySeed;
        s.holding = false;
        writeSlot = 1 + (writeSlot % (MAX_STAMPS - 1));

        // On larger sweeps, let slot 0 smoothly bloom a brand-new random silhouette
        if (movedPx > 82) {
          const freshActiveSeed = nextDistinctSeed();
          trail[0].seed = freshActiveSeed;
          trailSeedUniform[0] = freshActiveSeed;
          trail[0].out = 0.0;
        }

        mouse.lastStampX = e.clientX;
        mouse.lastStampY = e.clientY;
        mouse.lastStampTime = now;
      }
    };

    const handlePointerLeaveWindow = () => {
      mouse.inside = false;
      trail[0].holding = false;
      trail[0].targetOut = 0.0;
    };

    const handlePointerDown = (e) => {
      if (prefersReduced || !transitionDoneRef.current) return;
      const target = e.target;
      if (target && typeof target.closest === 'function' && target.closest('a, button, input, textarea')) {
        return;
      }
      const rect = container.getBoundingClientRect();
      if (
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right
      ) {
        ripple.uvX = (e.clientX - rect.left) / Math.max(1, rect.width);
        ripple.uvY = (e.clientY - rect.top) / Math.max(1, rect.height);
        ripple.startTime = performance.now();
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeaveWindow);
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    const fireComplete = () => {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.();
      }
    };

    const safetyTimer = setTimeout(fireComplete, prefersReduced ? 50 : 3900);

    const disposeCurrentCloud = () => {
      if (cloudGroup) {
        scene.remove(cloudGroup);
        cloudGroup = null;
      }
      patchMat = null;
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
          config,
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
        const focusVec = new THREE.Vector2(data.focusUV[0], data.focusUV[1]);
        const radiusVec = new THREE.Vector2(data.faceRadiusUV[0], data.faceRadiusUV[1]);

        const sharedEjectUniforms = () => ({
          uAnyActive: { value: 0.0 },
          uTrailUV: { value: trailUVUniform },
          uTrailOut: { value: trailOutUniform },
          uTrailSeed: { value: trailSeedUniform },
          uRippleUV: { value: new THREE.Vector2(0.5, 0.5) },
          uRippleT: { value: 0.0 },
          uRippleActive: { value: 0.0 },
        });

        // Layer 0: Detailed irregular torn hover patch (white in Light, black in Dark)
        const patchGeo = new THREE.PlaneGeometry(2, 2);
        patchMat = new THREE.ShaderMaterial({
          vertexShader: PATCH_VERTEX_SHADER,
          fragmentShader: PATCH_FRAGMENT_SHADER,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            uViewSize: { value: new THREE.Vector2(w, h) },
            uTime: { value: 0 },
            uIsDark: { value: isDarkRef.current },
            uAnyActive: { value: 0.0 },
            uTrailUV: { value: trailUVUniform },
            uTrailOut: { value: trailOutUniform },
            uTrailSeed: { value: trailSeedUniform },
          },
        });
        const patchMesh = new THREE.Mesh(patchGeo, patchMat);
        patchMesh.frustumCulled = false;
        patchMesh.renderOrder = 0;
        cloudGroup.add(patchMesh);
        disposables.push(patchGeo, patchMat);

        // Layer 1: Unified high-density true-color square voxel cloud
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
            uFocusUV: { value: focusVec },
            uFaceRadiusUV: { value: radiusVec },
            ...sharedEjectUniforms(),
          },
        });
        const basePoints = new THREE.Points(baseGeo, baseMat);
        basePoints.renderOrder = 1;
        cloudGroup.add(basePoints);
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
            uFocusUV: { value: focusVec },
            uFaceRadiusUV: { value: radiusVec },
            ...sharedEjectUniforms(),
          },
        });
        const voxelPoints = new THREE.Points(voxelGeo, voxelMat);
        voxelPoints.renderOrder = 2;
        cloudGroup.add(voxelPoints);
        disposables.push(voxelGeo, voxelMat);
        uniformsList.push(voxelMat.uniforms);

        // Layer 3: Subtle additive crystalline highlight sparks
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
              uFocusUV: { value: focusVec },
              uFaceRadiusUV: { value: radiusVec },
              ...sharedEjectUniforms(),
            },
          });
          const glintPoints = new THREE.Points(glintGeo, glintMat);
          glintPoints.renderOrder = 3;
          cloudGroup.add(glintPoints);
          disposables.push(glintGeo, glintMat);
          uniformsList.push(glintMat.uniforms);
        }

        scene.add(cloudGroup);

        if (isThemeSwap && completedRef.current) {
          stateRef.current.scatterStart = performance.now();
          stateRef.current.scanStart = performance.now();
          stateRef.current.camOrbitBurstStart = performance.now();
          trail.forEach((s) => {
            s.out = 0;
            s.targetOut = 0;
            s.holding = false;
          });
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
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
      lastFrameTime = now;
      if (!isInView) return;

      const isTransitionSettled =
        completedRef.current &&
        now - startTime >= hoverGateDelay &&
        stateRef.current.scatterStart === null &&
        stateRef.current.camOrbitBurstStart === null;
      transitionDoneRef.current = isTransitionSettled;

      // Frame-rate–independent exponential smoothing for silky opening & return
      const openAlpha = 1 - Math.exp(-5.4 * dt);
      const closeAlpha = 1 - Math.exp(-2.8 * dt);
      let anyActive = 0;
      if (!isTransitionSettled || prefersReduced) {
        for (let i = 0; i < MAX_STAMPS; i++) {
          trail[i].out = 0;
          trail[i].targetOut = 0;
          trailOutUniform[i] = 0;
        }
        ripple.startTime = null;
      } else {
        for (let i = 0; i < MAX_STAMPS; i++) {
          const s = trail[i];
          if (i === 0 && s.holding) {
            s.out += (1.0 - s.out) * openAlpha;
          } else {
            s.out += (0.0 - s.out) * closeAlpha;
            if (s.out < 0.003) s.out = 0;
          }
          trailOutUniform[i] = s.out;
          if (s.out > anyActive) anyActive = s.out;
        }
      }

      let rippleT = 0;
      let rippleActive = 0;
      if (ripple.startTime !== null) {
        const rt = (now - ripple.startTime) / 1450;
        if (rt >= 1) {
          ripple.startTime = null;
        } else {
          rippleT = easeOutCubic(rt);
          rippleActive = 1.0;
        }
      }

      if (patchMat) {
        patchMat.uniforms.uTime.value = now * 0.001;
        patchMat.uniforms.uIsDark.value = isDarkRef.current;
        patchMat.uniforms.uAnyActive.value = anyActive;
      }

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
        const swapPulse =
          !prefersReduced && scatterVal > 0 ? Math.sin(scatterVal * Math.PI) * 0.5 : 0;
        const settledVal = prefersReduced
          ? 1.0
          : scatterVal > 0
          ? Math.max(0.32, easeOutCubic(settledT) - swapPulse)
          : easeOutCubic(settledT);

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
          u.uAnyActive.value = anyActive;
          u.uRippleUV.value.set(ripple.uvX, ripple.uvY);
          u.uRippleT.value = rippleT;
          u.uRippleActive.value = rippleActive;
          if (u.uScatter) u.uScatter.value = scatterVal;
        }

        const camEase = prefersReduced ? 1 : easeInOutCubic(rawProgress);
        const rem = 1 - camEase;

        let swapArcX = 0;
        let swapArcY = 0;
        if (!prefersReduced && stateRef.current.camOrbitBurstStart !== null) {
          const ot = (now - stateRef.current.camOrbitBurstStart) / 1200;
          if (ot >= 1) {
            stateRef.current.camOrbitBurstStart = null;
          } else {
            const bell = Math.sin(ot * Math.PI);
            swapArcX = bell * (targetThemeSign(stateRef.current.activeTheme) * 105);
            swapArcY = bell * 26;
          }
        }

        const mouseLerp = 1 - Math.exp(-3.4 * dt);
        mouse.x += (mouse.targetX - mouse.x) * mouseLerp;
        mouse.y += (mouse.targetY - mouse.y) * mouseLerp;

        const targetCamX = activeCfg.startCamX * rem + swapArcX + mouse.x * (0.35 + 0.65 * camEase);
        const targetCamY = activeCfg.startCamY * rem + swapArcY + mouse.y * (0.35 + 0.65 * camEase);
        const targetCamZ = baseCameraZ + (activeCfg.startCamZ - baseCameraZ) * rem;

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
      if (patchMat) {
        patchMat.uniforms.uViewSize.value.set(w, h);
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      isDisposed = true;
      clearTimeout(safetyTimer);
      observer.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeaveWindow);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
      if (animFrameId) cancelAnimationFrame(animFrameId);
      disposeCurrentCloud();
      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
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
