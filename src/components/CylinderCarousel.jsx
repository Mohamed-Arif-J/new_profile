import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';

/**
 * Wraps an angle in radians to [-PI, PI].
 */
function normalizeAngle(rad) {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Draws a rounded rectangle path on a 2D canvas context.
 */
function traceRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws an image with CSS `object-fit: cover` behavior inside target bounds.
 */
function drawImageCover(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width || w;
  const ih = img.naturalHeight || img.height || h;
  if (!iw || !ih) return;

  const targetRatio = w / h;
  const imgRatio = iw / ih;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;

  if (imgRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/**
 * Truncates text with ellipsis to fit within maxWidth on a 2D canvas.
 */
function fitTextWithEllipsis(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 0 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

/**
 * Builds a curved cylindrical patch BufferGeometry centered at theta = 0 along -Z.
 * Left edge (-halfArc) maps to u = 0, right edge (+halfArc) maps to u = 1 so
 * textures read left-to-right cleanly on the concave inner cylinder wall.
 */
function createCurvedCardGeometry(radius, height, arcAngle, widthSegments = 36) {
  const geometry = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];

  const halfHeight = height / 2;
  const halfArc = arcAngle / 2;

  for (let i = 0; i <= widthSegments; i++) {
    const u = i / widthSegments;
    const theta = -halfArc + u * arcAngle;
    const x = radius * Math.sin(theta);
    const z = -radius * Math.cos(theta);

    // Bottom vertex (v = 0)
    positions.push(x, -halfHeight, z);
    uvs.push(u, 0);

    // Top vertex (v = 1)
    positions.push(x, halfHeight, z);
    uvs.push(u, 1);
  }

  for (let i = 0; i < widthSegments; i++) {
    const bl = i * 2;
    const tl = i * 2 + 1;
    const br = (i + 1) * 2;
    const tr = (i + 1) * 2 + 1;

    // Front face oriented inward (+Z toward camera inside cylinder)
    indices.push(bl, br, tl);
    indices.push(tl, br, tr);
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Paints a high-DPI project card onto its offscreen canvas.
 */
function paintCardCanvas(canvas, project, index, img, isDark, isHovered) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const cardX = 14;
  const cardY = 14;
  const cardW = W - 28;
  const cardH = 588;
  const cornerRadius = 26;

  // Theme colors
  const surfaceBg = isDark ? '#0f1623' : '#f8fafc';
  const borderCol = isHovered
    ? (isDark ? 'rgba(255, 255, 255, 0.55)' : 'rgba(15, 23, 42, 0.45)')
    : (isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)');
  const titleCol = isDark ? '#f8fafc' : '#0f172a';
  const subCol = isDark ? '#94a3b8' : '#475569';
  const metaCol = isDark ? '#cbd5e1' : '#334155';

  // Soft elevation shadow beneath thumbnail box
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.12)';
  ctx.shadowBlur = isHovered ? 24 : 14;
  ctx.shadowOffsetY = isHovered ? 10 : 6;
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cornerRadius);
  ctx.fillStyle = surfaceBg;
  ctx.fill();
  ctx.restore();

  // Clipped artwork inside rounded rectangle
  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cornerRadius);
  ctx.clip();

  ctx.fillStyle = surfaceBg;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  if (img && img.complete && (img.naturalWidth > 0 || img.width > 0)) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawImageCover(ctx, img, cardX, cardY, cardW, cardH);
  } else {
    // Clean minimal placeholder before image finishes rasterizing
    ctx.fillStyle = isDark ? '#162032' : '#e2e8f0';
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.fillStyle = subCol;
    ctx.font = '600 26px Outfit, Plus Jakarta Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(project.title, cardX + cardW / 2, cardY + cardH / 2);
  }
  ctx.restore();

  // Crisp hairline frame around thumbnail
  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, cornerRadius);
  ctx.lineWidth = isHovered ? 3 : 2;
  ctx.strokeStyle = borderCol;
  ctx.stroke();
  ctx.restore();

  // Clean editorial metadata below card (transparent background)
  const textTopY = cardY + cardH + 26;
  const numStr = String(index + 1).padStart(2, '0');
  const rightLabel = `${numStr} / ${project.category}`;

  ctx.textBaseline = 'top';

  // Right-aligned index & category label
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.fillStyle = metaCol;
  ctx.textAlign = 'right';
  const maxRightW = 300;
  const fittedRight = fitTextWithEllipsis(ctx, rightLabel, maxRightW);
  const rightActualW = ctx.measureText(fittedRight).width;
  ctx.fillText(fittedRight, cardX + cardW - 4, textTopY + 5);

  // Left-aligned title
  const maxLeftW = cardW - rightActualW - 28;
  ctx.textAlign = 'left';
  ctx.font = '700 30px Outfit, "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = titleCol;
  ctx.fillText(fitTextWithEllipsis(ctx, project.title, maxLeftW), cardX + 4, textTopY);

  // Left-aligned concise tagline
  ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = subCol;
  ctx.fillText(
    fitTextWithEllipsis(ctx, project.tagline, cardW - 12),
    cardX + 4,
    textTopY + 42
  );
}

export default function CylinderCarousel({
  projects = [],
  onSelectProject,
  theme = 'light',
  paused = false,
}) {
  const mountRef = useRef(null);
  const [activeFrontIndex, setActiveFrontIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState(-1);
  const [isDraggingUI, setIsDraggingUI] = useState(false);

  const stateRef = useRef({
    rotationY: 0,
    targetRotationY: null,
    velocity: 0,
    isDragging: false,
    isHoveringStage: false,
    hoveredIdx: -1,
    pointerDownX: 0,
    pointerDownY: 0,
    lastPointerX: 0,
    dragDistance: 0,
    lastFrontIdx: 0,
  });

  const themeRef = useRef(theme);
  const pausedRef = useRef(paused);
  const cardsRef = useRef([]);
  const rendererRef = useRef(null);
  const cameraRef = useRef(null);
  const sceneRef = useRef(null);
  const groupRef = useRef(null);
  const onSelectRef = useRef(onSelectProject);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onSelectRef.current = onSelectProject;
  }, [onSelectProject]);

  // Repaint card canvases cleanly when theme changes without remounting WebGL
  useEffect(() => {
    const isDark = theme === 'dark';
    cardsRef.current.forEach((entry, idx) => {
      paintCardCanvas(
        entry.canvas,
        entry.project,
        idx,
        entry.img,
        isDark,
        stateRef.current.hoveredIdx === idx
      );
      entry.texture.needsUpdate = true;
    });
  }, [theme]);

  // Programmatic rotate to a specific project slot via shortest angular path
  const rotateToIndex = useCallback(
    (targetIdx) => {
      const count = projects.length;
      if (!count) return;
      const slotAngle = (targetIdx / count) * Math.PI * 2;
      const desiredRot = slotAngle;
      const current = stateRef.current.rotationY;
      const diff = normalizeAngle(desiredRot - current);
      stateRef.current.targetRotationY = current + diff;
      stateRef.current.velocity = 0;
    },
    [projects.length]
  );

  const handleStepPrev = useCallback(() => {
    const count = projects.length;
    if (!count) return;
    const prev = (stateRef.current.lastFrontIdx - 1 + count) % count;
    rotateToIndex(prev);
  }, [projects.length, rotateToIndex]);

  const handleStepNext = useCallback(() => {
    const count = projects.length;
    if (!count) return;
    const next = (stateRef.current.lastFrontIdx + 1) % count;
    rotateToIndex(next);
  }, [projects.length, rotateToIndex]);

  // Build WebGL Concave Cylinder Scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !projects.length) return undefined;

    const width = container.clientWidth || 1200;
    const height = container.clientHeight || 540;
    const isDark = themeRef.current === 'dark';

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Camera positioned inside cylinder slightly below centerline looking subtly up
    // so top & bottom edges arc cleanly upward along the flanks (matching reference cylinder)
    const camera = new THREE.PerspectiveCamera(31, width / height, 0.1, 100);
    const updateCamera = (w, h) => {
      const aspect = Math.max(1.15, w / Math.max(1, h));
      camera.aspect = aspect;
      // Adapt FOV smoothly for narrower tablet/laptop viewports
      camera.fov = w < 1050 ? 35 : 31;
      camera.position.set(0, -1.65, -1.35);
      camera.lookAt(0, -0.22, -10.8);
      camera.updateProjectionMatrix();
    };
    updateCamera(width, height);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);

    // Cylinder geometry configuration
    const count = projects.length;
    const radius = 10.8;
    const slotAngle = (Math.PI * 2) / count;
    const cardArc = slotAngle * 0.87;
    const cardHeight = 3.12;

    const cylinderGroup = new THREE.Group();
    cylinderGroup.position.set(0, 0.08, 0);
    scene.add(cylinderGroup);
    groupRef.current = cylinderGroup;

    const sharedGeometry = createCurvedCardGeometry(radius, cardHeight, cardArc, 36);

    const cardEntries = projects.map((project, idx) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 740;

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAnisotropy;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;

      const img = new Image();
      img.crossOrigin = 'anonymous';

      const paintCurrent = () => {
        paintCardCanvas(
          canvas,
          project,
          idx,
          img,
          themeRef.current === 'dark',
          stateRef.current.hoveredIdx === idx
        );
        texture.needsUpdate = true;
      };

      // Paint immediate initial frame, then update upon image load
      paintCurrent();
      img.onload = paintCurrent;
      img.onerror = paintCurrent;
      img.src = project.image;

      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: true,
      });

      const mesh = new THREE.Mesh(sharedGeometry, material);
      const baseTheta = idx * slotAngle;

      // Rotate each curved mesh around Y to its radial slot
      // Note: mesh geometry spans around -Z, so rotating by -baseTheta places slot 1 to the right (+X)
      mesh.rotation.y = -baseTheta;
      mesh.userData = {
        index: idx,
        projectId: project.id,
        baseTheta,
        currentScale: 1,
        currentLift: 0,
      };

      cylinderGroup.add(mesh);

      return {
        project,
        index: idx,
        canvas,
        texture,
        material,
        mesh,
        img,
      };
    });

    cardsRef.current = cardEntries;

    // Raycaster & pointer interaction handlers
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    const domEl = renderer.domElement;

    const updatePointerNDC = (clientX, clientY) => {
      const rect = domEl.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const getHitCardIndex = (clientX, clientY) => {
      updatePointerNDC(clientX, clientY);
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(
        cardEntries.map((c) => c.mesh),
        false
      );
      if (!hits.length) return -1;
      // Prefer the closest hit that is actually facing the camera (front hemisphere)
      for (const hit of hits) {
        const idx = hit.object.userData.index;
        const relAngle = normalizeAngle(stateRef.current.rotationY - idx * slotAngle);
        if (Math.abs(relAngle) < Math.PI * 0.58) {
          return idx;
        }
      }
      return -1;
    };

    const handlePointerDown = (e) => {
      if (e.button !== 0) return;
      stateRef.current.isDragging = true;
      stateRef.current.targetRotationY = null;
      stateRef.current.pointerDownX = e.clientX;
      stateRef.current.pointerDownY = e.clientY;
      stateRef.current.lastPointerX = e.clientX;
      stateRef.current.dragDistance = 0;
      stateRef.current.velocity = 0;
      setIsDraggingUI(true);
      domEl.setPointerCapture?.(e.pointerId);
    };

    const handlePointerMove = (e) => {
      if (stateRef.current.isDragging) {
        const dx = e.clientX - stateRef.current.lastPointerX;
        const dy = e.clientY - stateRef.current.pointerDownY;
        stateRef.current.dragDistance = Math.max(
          stateRef.current.dragDistance,
          Math.hypot(e.clientX - stateRef.current.pointerDownX, dy)
        );
        stateRef.current.lastPointerX = e.clientX;

        const radDelta = -dx * 0.0036;
        stateRef.current.rotationY += radDelta;
        stateRef.current.velocity = radDelta;
        return;
      }

      // Hover hit-test
      const hitIdx = getHitCardIndex(e.clientX, e.clientY);
      if (hitIdx !== stateRef.current.hoveredIdx) {
        const prevIdx = stateRef.current.hoveredIdx;
        stateRef.current.hoveredIdx = hitIdx;
        setHoveredIndex(hitIdx);

        if (prevIdx >= 0 && cardEntries[prevIdx]) {
          const prev = cardEntries[prevIdx];
          paintCardCanvas(
            prev.canvas,
            prev.project,
            prevIdx,
            prev.img,
            themeRef.current === 'dark',
            false
          );
          prev.texture.needsUpdate = true;
        }
        if (hitIdx >= 0 && cardEntries[hitIdx]) {
          const cur = cardEntries[hitIdx];
          paintCardCanvas(
            cur.canvas,
            cur.project,
            hitIdx,
            cur.img,
            themeRef.current === 'dark',
            true
          );
          cur.texture.needsUpdate = true;
        }
      }
    };

    const handlePointerUp = (e) => {
      if (!stateRef.current.isDragging) return;
      stateRef.current.isDragging = false;
      setIsDraggingUI(false);
      domEl.releasePointerCapture?.(e.pointerId);

      // Click without drag selects the clicked project card
      if (stateRef.current.dragDistance < 7) {
        const hitIdx = getHitCardIndex(e.clientX, e.clientY);
        if (hitIdx >= 0 && cardEntries[hitIdx]) {
          onSelectRef.current?.(cardEntries[hitIdx].project.id);
        }
      }
    };

    const handlePointerEnter = () => {
      stateRef.current.isHoveringStage = true;
    };

    const handlePointerLeave = () => {
      stateRef.current.isHoveringStage = false;
      if (stateRef.current.isDragging) {
        stateRef.current.isDragging = false;
        setIsDraggingUI(false);
      }
      const prevIdx = stateRef.current.hoveredIdx;
      if (prevIdx >= 0 && cardEntries[prevIdx]) {
        stateRef.current.hoveredIdx = -1;
        setHoveredIndex(-1);
        const prev = cardEntries[prevIdx];
        paintCardCanvas(
          prev.canvas,
          prev.project,
          prevIdx,
          prev.img,
          themeRef.current === 'dark',
          false
        );
        prev.texture.needsUpdate = true;
      }
    };

    // Allow horizontal trackpad swipe / Shift+wheel to spin carousel without blocking normal vertical scroll
    const handleWheel = (e) => {
      const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
      if (!horiz) return;
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      stateRef.current.targetRotationY = null;
      stateRef.current.velocity = delta * 0.00055;
      stateRef.current.rotationY += delta * 0.0014;
    };

    domEl.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    domEl.addEventListener('pointerenter', handlePointerEnter);
    domEl.addEventListener('pointerleave', handlePointerLeave);
    domEl.addEventListener('wheel', handleWheel, { passive: false });

    // Responsive ResizeObserver
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = entry.contentRect.width;
        const ch = entry.contentRect.height;
        if (cw > 0 && ch > 0) {
          updateCamera(cw, ch);
          renderer.setSize(cw, ch);
        }
      }
    });
    ro.observe(container);

    // Animation loop
    let animId = null;
    let lastTime = performance.now();
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const animate = (now) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const st = stateRef.current;

      if (!st.isDragging) {
        if (st.targetRotationY !== null) {
          const diff = st.targetRotationY - st.rotationY;
          st.rotationY += diff * Math.min(1, dt * 8.5);
          if (Math.abs(diff) < 0.0015) {
            st.rotationY = st.targetRotationY;
            st.targetRotationY = null;
          }
        } else {
          // Apply drag inertia
          if (Math.abs(st.velocity) > 0.0001) {
            st.rotationY += st.velocity;
            st.velocity *= Math.pow(0.04, dt);
          } else {
            st.velocity = 0;
            // Subtle continuous cylinder drift when idle
            if (!st.isHoveringStage && !pausedRef.current && !prefersReduced) {
              st.rotationY += dt * 0.055;
            }
          }
        }
      }

      // Update cylinder rotation (negative sign maps positive delta smoothly left-to-right)
      cylinderGroup.rotation.y = st.rotationY;

      // Determine which card is closest to front center
      let closestIdx = 0;
      let minAbsAngle = Infinity;

      cardEntries.forEach((entry, idx) => {
        // Group rotates by st.rotationY; slot mesh is rotated by -baseTheta -> net angle is st.rotationY - baseTheta
        const worldAngle = normalizeAngle(st.rotationY - entry.mesh.userData.baseTheta);
        const absAngle = Math.abs(worldAngle);
        if (absAngle < minAbsAngle) {
          minAbsAngle = absAngle;
          closestIdx = idx;
        }

        // Smooth hover lift & visibility depth fade on the far back side of the cylinder
        const isHov = st.hoveredIdx === idx;
        const targetLift = isHov ? 0.07 : 0;
        const targetScale = isHov ? 1.025 : 1.0;

        entry.mesh.userData.currentLift +=
          (targetLift - entry.mesh.userData.currentLift) * Math.min(1, dt * 12);
        entry.mesh.userData.currentScale +=
          (targetScale - entry.mesh.userData.currentScale) * Math.min(1, dt * 12);

        entry.mesh.position.y = entry.mesh.userData.currentLift;
        entry.mesh.scale.setScalar(entry.mesh.userData.currentScale);

        // Hide back-facing panels cleanly so they never overlap behind front cards
        const frontVisibility = absAngle < Math.PI * 0.56;
        entry.mesh.visible = frontVisibility;
        if (frontVisibility) {
          // Smooth edge fade near ±90 degrees
          const edgeFade = absAngle > 1.25 ? Math.max(0, 1 - (absAngle - 1.25) / 0.5) : 1;
          entry.material.opacity = edgeFade;
        }
      });

      if (closestIdx !== st.lastFrontIdx) {
        st.lastFrontIdx = closestIdx;
        setActiveFrontIndex(closestIdx);
      }

      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      if (animId) cancelAnimationFrame(animId);
      ro.disconnect();
      domEl.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      domEl.removeEventListener('pointerenter', handlePointerEnter);
      domEl.removeEventListener('pointerleave', handlePointerLeave);
      domEl.removeEventListener('wheel', handleWheel);

      sharedGeometry.dispose();
      cardEntries.forEach((entry) => {
        entry.texture.dispose();
        entry.material.dispose();
      });
      renderer.dispose();
      if (container.contains(domEl)) {
        container.removeChild(domEl);
      }
      cardsRef.current = [];
    };
  }, [projects]);

  const frontProject = projects[activeFrontIndex] || projects[0];

  return (
    <div className="cylinder-carousel-root">
      {/* 3D WebGL Concave Cylinder Stage */}
      <div
        ref={mountRef}
        className={`cylinder-canvas-stage ${isDraggingUI ? 'is-grabbing' : ''} ${
          hoveredIndex >= 0 ? 'is-hovering-card' : ''
        }`}
        role="region"
        aria-label="3D Cylinder Project Carousel"
      />

      {/* Clean Minimal Footer Controls (mirrors studio brand bar under cylinder) */}
      <div className="cylinder-controls-bar">
        <div className="cylinder-nav-cluster">
          <button
            type="button"
            className="cylinder-arrow-btn"
            onClick={handleStepPrev}
            aria-label="Previous project"
          >
            <ChevronLeft size={16} />
          </button>

          <div className="cylinder-active-readout">
            <span className="cylinder-counter">
              {String(activeFrontIndex + 1).padStart(2, '0')} /{' '}
              {String(projects.length).padStart(2, '0')}
            </span>
            <span className="cylinder-divider" aria-hidden="true">/</span>
            <span className="cylinder-current-title">{frontProject?.title}</span>
          </div>

          <button
            type="button"
            className="cylinder-arrow-btn"
            onClick={handleStepNext}
            aria-label="Next project"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Minimal Slot Progress Dots */}
        <div className="cylinder-dots-rail" aria-label="Project slot selector">
          {projects.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className={`cylinder-dot-btn ${idx === activeFrontIndex ? 'is-active' : ''}`}
              onClick={() => rotateToIndex(idx)}
              aria-label={`Jump to ${p.title}`}
              title={p.title}
            />
          ))}
        </div>

        {/* Clean Action Trigger for Front Project */}
        {frontProject && (
          <button
            type="button"
            className="cylinder-inspect-btn"
            onClick={() => onSelectProject?.(frontProject.id)}
          >
            <span>Open Details</span>
            <ArrowUpRight size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
