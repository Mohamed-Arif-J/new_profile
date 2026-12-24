import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSettled;
  uniform float uScatter;

  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aDelay;
  attribute float aSeed;
  attribute float aAmbient;
  attribute float aEdge;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vEdge;
  varying float vAmbient;

  float easeOutQuint(float t) {
    return 1.0 - pow(1.0 - t, 5.0);
  }

  float easeInOutCubic(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
  }

  void main() {
    // Per-particle staggered progress so the portrait reconstructs organically from the center outward
    float span = 0.62;
    float localT = clamp((uProgress - aDelay * (1.0 - span)) / span, 0.0, 1.0);
    float ease = easeOutQuint(localT);

    // Curved swirl path while flying through the screen toward the hero plane
    float swirlAmt = (1.0 - ease) * (1.0 - ease);
    float angle = swirlAmt * (1.6 + aSeed * 1.4);
    float cs = cos(angle);
    float sn = sin(angle);

    vec3 startP = aStartPos;
    // Gentle orbital curve on XY as particles rush past camera
    vec2 rotatedXY = vec2(
      startP.x * cs - startP.y * sn * 0.25,
      startP.y * cs + startP.x * sn * 0.25
    );
    vec3 flyingPos = vec3(rotatedXY, startP.z);

    vec3 pos = mix(flyingPos, aTargetPos, ease);

    // Add subtle theme-morph scatter if theme changes after initial entry
    if (uScatter > 0.001) {
      float sWave = sin(uScatter * 3.14159265);
      pos.x += sin(aSeed * 17.3) * sWave * 55.0;
      pos.y += cos(aSeed * 13.7) * sWave * 38.0;
      pos.z += sin(aSeed * 29.1) * sWave * 120.0;
    }

    // Persistent living cloud drift (stronger on ambient particles & edge keypoints)
    float driftScale = mix(1.0, 0.42, ease);
    float baseAmp = mix(1.3, 14.0, aAmbient);
    float edgeLift = aEdge * 1.8;
    float t = uTime;

    pos.x += sin(t * (0.45 + aSeed * 0.55) + aSeed * 6.2831) * (baseAmp + edgeLift) * driftScale;
    pos.y += cos(t * (0.38 + aSeed * 0.5) + aSeed * 4.7123) * (baseAmp * 0.85 + edgeLift) * driftScale;
    pos.z += sin(t * (0.32 + aSeed * 0.42) + aSeed * 9.4247) * (baseAmp * 2.1 + 3.0) * driftScale;

    // Slight forward pop for ambient cloud so particles stay visibly layered over the hero photo
    pos.z += aAmbient * 42.0 * ease;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(60.0, -mvPosition.z);

    // Scale particles crisply with perspective; keep points larger mid-flight for rush energy
    float flightBoost = 1.0 + swirlAmt * 1.15;
    float settledScale = mix(1.0, mix(0.68, 1.05, max(aEdge, aAmbient)), uSettled);
    float pointSize = aSize * flightBoost * settledScale * (520.0 / dist) * uPixelRatio;

    gl_PointSize = clamp(pointSize, 1.0 * uPixelRatio, 14.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPosition;

    // Color & brightness dynamics: lime photogrammetry glint during lock-in, natural portrait colors + subtle glow after
    vec3 limeTint = vec3(0.886, 0.945, 0.388);
    float lockGlint = smoothstep(0.55, 0.85, localT) * (1.0 - smoothstep(0.85, 1.0, localT));
    vec3 c = mix(aColor, limeTint, aEdge * 0.25 + lockGlint * 0.45);
    c = mix(c, mix(c, limeTint, 0.45), aAmbient * 0.4);

    // Fade out particles that are right behind the camera lens so they don't clip harshly
    float nearFade = smoothstep(24.0, 125.0, -mvPosition.z);

    // Alpha stays vivid during reconstruction; after settling, pull back interior dots so the portrait stays crisp while keeping keypoints and floating cloud particles clearly visible
    float entryAlpha = smoothstep(0.0, 0.14, localT + 0.04) * mix(0.88, 0.92, aAmbient);
    float portraitSettledAlpha = mix(0.09, 0.44, pow(aEdge, 1.35));
    float settledAlpha = mix(portraitSettledAlpha, 0.84, aAmbient);
    float finalAlpha = mix(entryAlpha, settledAlpha, uSettled) * nearFade;

    vColor = c;
    vAlpha = finalAlpha;
    vEdge = aEdge;
    vAmbient = aAmbient;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vEdge;
  varying float vAmbient;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Soft glowing photogrammetry point with a crisp inner core
    float core = smoothstep(0.5, 0.08, d);
    float spark = smoothstep(0.24, 0.0, d) * (0.28 + vEdge * 0.35 + vAmbient * 0.25);
    float alpha = (core * 0.78 + spark * 0.45) * vAlpha;

    vec3 outColor = vColor * (0.95 + spark * 0.55);
    gl_FragColor = vec4(outColor, alpha);
  }
`;

function getPortraitConfig(theme) {
  const isMobile = window.innerWidth <= 860;
  if (theme === 'dark') {
    return {
      src: '/assets/profile.jpg',
      posX: isMobile ? 0.5 : 0.68,
      posY: isMobile ? 0.14 : 0.18,
    };
  }
  return {
    src: '/assets/profile-light.jpg',
    posX: isMobile ? 0.5 : 0.54,
    posY: isMobile ? 0.14 : 0.18,
  };
}

function deterministicRand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function samplePortraitCloud({ img, width, height, posX, posY, cameraFov, cameraZ, prevCompleted }) {
  const isMobile = width <= 860;
  const sampleW = isMobile ? 128 : 204;
  const sampleH = Math.max(72, Math.round(sampleW * (height / Math.max(1, width))));

  const offscreen = document.createElement('canvas');
  offscreen.width = sampleW;
  offscreen.height = sampleH;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // Match CSS background-size: cover and background-position accurately
  const imgAspect = img.width / img.height;
  const viewAspect = width / height;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgAspect > viewAspect) {
    sw = img.height * viewAspect;
    sx = (img.width - sw) * posX;
  } else {
    sh = img.width / viewAspect;
    sy = (img.height - sh) * posY;
  }

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sampleW, sampleH);
  const rgba = ctx.getImageData(0, 0, sampleW, sampleH).data;

  // Precompute luminance buffer for Sobel edge detection (photogrammetry keypoints!)
  const lumBuf = new Float32Array(sampleW * sampleH);
  for (let i = 0; i < sampleW * sampleH; i++) {
    const idx4 = i * 4;
    lumBuf[i] = (0.299 * rgba[idx4] + 0.587 * rgba[idx4 + 1] + 0.114 * rgba[idx4 + 2]) / 255;
  }

  const baseCount = sampleW * sampleH;
  const ambientCount = isMobile ? 950 : 2100;
  const totalCount = baseCount + ambientCount;

  const positions = new Float32Array(totalCount * 3);
  const startPositions = new Float32Array(totalCount * 3);
  const targetPositions = new Float32Array(totalCount * 3);
  const colors = new Float32Array(totalCount * 3);
  const sizes = new Float32Array(totalCount);
  const delays = new Float32Array(totalCount);
  const seeds = new Float32Array(totalCount);
  const ambients = new Float32Array(totalCount);
  const edges = new Float32Array(totalCount);

  const vFov = (cameraFov * Math.PI) / 180;
  const visibleHeight = 2 * Math.tan(vFov / 2) * cameraZ;
  const visibleWidth = visibleHeight * (width / height);

  // Portrait focal point in normalized UV space for 3D relief projection
  const focusU = posX;
  const focusV = 0.34;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const i = y * sampleW + x;
      const i3 = i * 3;
      const idx4 = i * 4;

      const u = x / (sampleW - 1);
      const v = y / (sampleH - 1);

      const r = rgba[idx4] / 255;
      const g = rgba[idx4 + 1] / 255;
      const b = rgba[idx4 + 2] / 255;
      const lum = lumBuf[i];

      // Compute Sobel gradient magnitude for edge/keypoint extraction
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

      // Jitter (u, v) slightly so points read like organic LiDAR/photogrammetry scatter, not a rigid grid
      const jitterX = (n1 - 0.5) * (visibleWidth / sampleW) * 0.9;
      const jitterY = (n2 - 0.5) * (visibleHeight / sampleH) * 0.9;

      // Pseudo-depth map combining portrait radial proximity + luminance + Sobel edge relief
      const du = (u - focusU) * 1.65;
      const dv = (v - focusV) * 1.25;
      const radialDist = Math.min(1.4, Math.hypot(du, dv));
      const subjectMask = Math.max(0, 1 - radialDist * 0.95);
      const tz =
        subjectMask * 115.0 +
        (lum - 0.35) * 72.0 +
        edgeMag * 46.0 -
        42.0 +
        (n3 - 0.5) * 10.0;

      const perspScale = (cameraZ - tz) / cameraZ;
      const tx = ((u - 0.5) * visibleWidth + jitterX) * perspScale;
      const ty = ((0.5 - v) * visibleHeight + jitterY) * perspScale;

      targetPositions[i3] = tx;
      targetPositions[i3 + 1] = ty;
      targetPositions[i3 + 2] = tz;

      // Start positions: some deep behind camera (z > cameraZ, fly through screen!), some wide in deep space
      const flyThroughCamera = n4 > 0.32;
      const angle = n1 * Math.PI * 2;
      const radialSpread = 120 + n2 * 640;

      const startX = tx * (flyThroughCamera ? 2.1 : 1.45) + Math.cos(angle) * radialSpread;
      const startY = ty * (flyThroughCamera ? 2.0 : 1.4) + Math.sin(angle) * radialSpread;
      const startZ = flyThroughCamera
        ? cameraZ + 80 + n3 * 620 // Starts in front of/behind viewer -> shoots straight through the screen
        : -420 - n3 * 520; // Starts deep in space -> rushes forward to lock on

      startPositions[i3] = startX;
      startPositions[i3 + 1] = startY;
      startPositions[i3 + 2] = startZ;

      positions[i3] = prevCompleted ? tx : startX;
      positions[i3 + 1] = prevCompleted ? ty : startY;
      positions[i3 + 2] = prevCompleted ? tz : startZ;

      // Slightly brighten midtones & lime edge highlights for crisp photogrammetry clarity
      colors[i3] = Math.min(1, r * 1.06 + 0.04 + edgeMag * 0.14);
      colors[i3 + 1] = Math.min(1, g * 1.08 + 0.05 + edgeMag * 0.16);
      colors[i3 + 2] = Math.min(1, b * 1.04 + 0.03 + edgeMag * 0.06);

      // Larger points on detected edges / high-contrast subject keypoints
      sizes[i] = isMobile
        ? 2.1 + edgeMag * 2.2 + subjectMask * 0.8
        : 2.35 + edgeMag * 2.8 + subjectMask * 0.9;

      // Subject/center builds slightly earlier; background cascades smoothly behind
      delays[i] = Math.min(1, radialDist * 0.58 + n3 * 0.42);
      seeds[i] = n4;
      ambients[i] = 0.0;
      edges[i] = edgeMag;
    }
  }

  // Layer 2: Persistent floating 3D photogrammetry cloud particles
  for (let j = 0; j < ambientCount; j++) {
    const i = baseCount + j;
    const i3 = i * 3;
    const n1 = deterministicRand(i * 1.71 + 2.3);
    const n2 = deterministicRand(i * 2.89 + 5.7);
    const n3 = deterministicRand(i * 4.19 + 8.1);
    const n4 = deterministicRand(i * 6.07 + 13.4);

    const tx = (n1 - 0.5) * visibleWidth * 1.18;
    const ty = (n2 - 0.5) * visibleHeight * 1.18;
    const tz = (n3 - 0.35) * 260;

    targetPositions[i3] = tx;
    targetPositions[i3 + 1] = ty;
    targetPositions[i3 + 2] = tz;

    const angle = n4 * Math.PI * 2;
    const radius = 260 + n1 * 720;
    const startX = tx * 2.2 + Math.cos(angle) * radius;
    const startY = ty * 2.2 + Math.sin(angle) * radius;
    const startZ = cameraZ + 120 + n2 * 700;

    startPositions[i3] = startX;
    startPositions[i3 + 1] = startY;
    startPositions[i3 + 2] = startZ;

    positions[i3] = prevCompleted ? tx : startX;
    positions[i3 + 1] = prevCompleted ? ty : startY;
    positions[i3 + 2] = prevCompleted ? tz : startZ;

    // Mix of signature #E2F163 lime sparkles and crisp icy white cloud dust
    const isLime = n4 > 0.42;
    colors[i3] = isLime ? 0.886 : 0.92;
    colors[i3 + 1] = isLime ? 0.945 : 0.97;
    colors[i3 + 2] = isLime ? 0.388 : 0.94;

    sizes[i] = (isMobile ? 2.6 : 3.2) + n3 * 3.4;
    delays[i] = 0.25 + n2 * 0.75;
    seeds[i] = n1;
    ambients[i] = 1.0;
    edges[i] = 0.6 + n3 * 0.4;
  }

  return {
    positions,
    startPositions,
    targetPositions,
    colors,
    sizes,
    delays,
    seeds,
    ambients,
    edges,
  };
}

/**
 * PhotogrammetryHero
 *
 * Reconstructs the hero portrait as a genuine 3D WebGL point cloud (with Sobel
 * keypoint/edge extraction and radial + luminance depth relief). On load, particles
 * fly through the camera plane and assemble into the hero section, then persist
 * visibly as a living photogrammetry cloud with subtle pointer parallax.
 */
export default function PhotogrammetryHero({ theme = 'light', onTransitionComplete }) {
  const containerRef = useRef(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onTransitionComplete);
  const stateRef = useRef({
    buildCloud: null,
    activeTheme: theme,
    scatterStart: null,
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

    const cameraFov = 48;
    const baseCameraZ = 520;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(cameraFov, width / height, 1, 2600);
    camera.position.set(0, 0, baseCameraZ);

    let points = null;
    let geometry = null;
    let material = null;
    let animFrameId = null;
    let isDisposed = false;
    let isInView = true;
    let startTime = performance.now();
    let imgVersion = 0;

    const transitionDuration = prefersReduced ? 10 : 2550; // 2.55s cinematic assembly
    const revealThreshold = 0.72; // Start fading in photo & hero UI right as particles lock in

    const mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };

    const handlePointerMove = (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      mouse.targetX = nx * 24;
      mouse.targetY = ny * 15;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const fireComplete = () => {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current?.();
      }
    };

    // Safety fallback so hero content is never stuck hidden if the image fails/stalls
    const safetyTimer = setTimeout(fireComplete, prefersReduced ? 50 : 3200);

    const createOrUpdateCloud = (targetTheme, isThemeSwap = false) => {
      const myVersion = ++imgVersion;
      const config = getPortraitConfig(targetTheme);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = config.src;

      img.onload = () => {
        if (isDisposed || myVersion !== imgVersion) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;

        const data = samplePortraitCloud({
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

        if (geometry) geometry.dispose();
        if (material) material.dispose();
        if (points) scene.remove(points);

        geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
        geometry.setAttribute('aStartPos', new THREE.BufferAttribute(data.startPositions, 3));
        geometry.setAttribute('aTargetPos', new THREE.BufferAttribute(data.targetPositions, 3));
        geometry.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3));
        geometry.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
        geometry.setAttribute('aDelay', new THREE.BufferAttribute(data.delays, 1));
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(data.seeds, 1));
        geometry.setAttribute('aAmbient', new THREE.BufferAttribute(data.ambients, 1));
        geometry.setAttribute('aEdge', new THREE.BufferAttribute(data.edges, 1));

        material = new THREE.ShaderMaterial({
          vertexShader: VERTEX_SHADER,
          fragmentShader: FRAGMENT_SHADER,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uProgress: { value: isThemeSwap && completedRef.current ? 1.0 : 0.0 },
            uTime: { value: 0 },
            uPixelRatio: { value: pixelRatio },
            uSettled: { value: isThemeSwap && completedRef.current ? 1.0 : 0.0 },
            uScatter: { value: 0.0 },
          },
        });

        points = new THREE.Points(geometry, material);
        scene.add(points);

        if (isThemeSwap && completedRef.current) {
          stateRef.current.scatterStart = performance.now();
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

    // Pause WebGL render loop when hero scrolls out of view for silky scrolling into About & below
    const observer = new IntersectionObserver(
      (entries) => {
        isInView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.01 }
    );
    observer.observe(container);

    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

    const animate = (now) => {
      if (isDisposed) return;
      animFrameId = requestAnimationFrame(animate);
      if (!isInView) return;

      if (material) {
        const elapsed = now - startTime;
        const rawProgress = Math.min(1, elapsed / transitionDuration);
        material.uniforms.uProgress.value = completedRef.current && rawProgress >= 1 ? 1.0 : rawProgress;
        material.uniforms.uTime.value = now * 0.001;

        if (rawProgress >= revealThreshold && !completedRef.current) {
          fireComplete();
        }

        // Smoothly crossfade particle alpha into persistent living cloud once reveal begins
        const settledT =
          rawProgress <= revealThreshold
            ? 0
            : Math.min(1, (rawProgress - revealThreshold) / (1 - revealThreshold));
        material.uniforms.uSettled.value = prefersReduced ? 1.0 : easeOutCubic(settledT);

        // Theme-swap morph burst
        if (stateRef.current.scatterStart !== null) {
          const scatterProgress = (now - stateRef.current.scatterStart) / 850;
          if (scatterProgress >= 1) {
            material.uniforms.uScatter.value = 0;
            stateRef.current.scatterStart = null;
          } else {
            material.uniforms.uScatter.value = scatterProgress;
          }
        }

        // Cinematic 3D camera arrival angle -> aligns dead-on with the hero portrait
        const camEase = prefersReduced ? 1 : easeOutCubic(rawProgress);
        const introOffsetX = (1 - camEase) * -86;
        const introOffsetY = (1 - camEase) * 28;
        const introOffsetZ = (1 - camEase) * -85;

        mouse.x += (mouse.targetX - mouse.x) * 0.05;
        mouse.y += (mouse.targetY - mouse.y) * 0.05;

        camera.position.x = introOffsetX + mouse.x * (0.45 + 0.55 * camEase);
        camera.position.y = introOffsetY + mouse.y * (0.45 + 0.55 * camEase);
        camera.position.z = baseCameraZ + introOffsetZ;
        camera.lookAt(0, 0, 0);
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
    };
    window.addEventListener('resize', handleResize);

    return () => {
      isDisposed = true;
      clearTimeout(safetyTimer);
      observer.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      if (animFrameId) cancelAnimationFrame(animFrameId);
      if (geometry) geometry.dispose();
      if (material) material.dispose();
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
