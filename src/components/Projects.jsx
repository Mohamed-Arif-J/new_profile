import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { portfolio } from '../data/portfolio.js';
import CaseStudyView from './CaseStudyView.jsx';

/**
 * Stepped ascending staircase layout (inspired by Video 1):
 * Modular relative slot index `rel` drives both horizontal position and clipped height.
 * Card `-5` is tiny on the far left; card `0` is the tallest hero on the right;
 * card `+1` peeks smoothly in from the right edge.
 */
const DESKTOP_STOPS = [
  { rel: -6, xVw: -9,  wVw: 4,  hFrac: 0.09, op: 0.0 },
  { rel: -5, xVw: 0,   wVw: 5,  hFrac: 0.16, op: 0.85 },
  { rel: -4, xVw: 5,   wVw: 7,  hFrac: 0.25, op: 0.94 },
  { rel: -3, xVw: 12,  wVw: 10, hFrac: 0.36, op: 1.0 },
  { rel: -2, xVw: 22,  wVw: 13, hFrac: 0.49, op: 1.0 },
  { rel: -1, xVw: 35,  wVw: 18, hFrac: 0.65, op: 1.0 },
  { rel: 0,  xVw: 53,  wVw: 32, hFrac: 0.98, op: 1.0 },
  { rel: 1,  xVw: 85,  wVw: 24, hFrac: 0.86, op: 0.92 },
  { rel: 2,  xVw: 109, wVw: 18, hFrac: 0.72, op: 0.0 },
];

const MOBILE_STOPS = [
  { rel: -3, xVw: -22, wVw: 12, hFrac: 0.18, op: 0.0 },
  { rel: -2, xVw: 0,   wVw: 10, hFrac: 0.26, op: 0.92 },
  { rel: -1, xVw: 10,  wVw: 20, hFrac: 0.48, op: 1.0 },
  { rel: 0,  xVw: 30,  wVw: 56, hFrac: 0.98, op: 1.0 },
  { rel: 1,  xVw: 86,  wVw: 28, hFrac: 0.78, op: 0.9 },
  { rel: 2,  xVw: 114, wVw: 22, hFrac: 0.62, op: 0.0 },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sampleStops(rel, stops) {
  if (rel <= stops[0].rel) return stops[0];
  const last = stops[stops.length - 1];
  if (rel >= last.rel) return last;

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (rel >= a.rel && rel <= b.rel) {
      const t = (rel - a.rel) / (b.rel - a.rel);
      return {
        xVw: lerp(a.xVw, b.xVw, t),
        wVw: lerp(a.wVw, b.wVw, t),
        hFrac: lerp(a.hFrac, b.hFrac, t),
        op: lerp(a.op, b.op, t),
      };
    }
  }
  return last;
}

/**
 * Generates the elastic pincushion/curved SVG clip path used when expanding/collapsing
 * a clicked CD-cover project card (inspired by Video 2).
 */
function buildBowClipPath(bow) {
  const b = clamp(bow, 0, 0.14);
  const s = b * 0.22; // subtle left/right inward pinch
  const t = b * 0.96; // pronounced top/bottom curved bow
  return `M ${s.toFixed(4)} ${(s * 0.35).toFixed(4)} Q 0.5 ${t.toFixed(4)} ${(1 - s).toFixed(4)} ${(s * 0.35).toFixed(4)} Q ${(1 - s * 0.22).toFixed(4)} 0.5 ${(1 - s).toFixed(4)} ${(1 - s * 0.35).toFixed(4)} Q 0.5 ${(1 - t).toFixed(4)} ${s.toFixed(4)} ${(1 - s * 0.35).toFixed(4)} Q ${(s * 0.22).toFixed(4)} 0.5 ${s.toFixed(4)} ${(s * 0.35).toFixed(4)} Z`;
}

/**
 * Split text component for Video 3's staggered wave-masked title reveal.
 */
function MaskedTitle({ text }) {
  const chars = useMemo(() => text.split(''), [text]);
  return (
    <span className="cd-wipe-title-row" aria-label={text}>
      {chars.map((ch, idx) => (
        <span key={`${idx}-${ch}`} className="cd-wipe-char-mask" aria-hidden="true">
          <motion.span
            className={`cd-wipe-char${ch === ' ' ? ' is-space' : ''}`}
            initial={{ y: '115%', opacity: 0 }}
            animate={{ y: '0%', opacity: 1 }}
            exit={{ y: '-115%', opacity: 0 }}
            transition={{
              duration: 0.48,
              delay: idx * 0.018 + Math.sin(idx * 0.9) * 0.02 + 0.02,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            {ch === ' ' ? '\u00A0' : ch}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

/**
 * CD-Cover Stepped Projects Showcase
 * - Video 1: Bottom-aligned ascending staircase of picture-only cards with sideways
 *            bottom-to-top titles inside the left edge (like a CD cover spine).
 * - Video 2: Clicking any card parts neighboring cards apart and expands the card
 *            to fullscreen with an elastic curved-edge bow warp (and reverses on close).
 * - Video 3: Vertical scroll drives a silky 60fps horizontal curtain-wipe transition
 *            between projects + staggered masked title reveal (no laggy horizontal
 *            scroll track, no arrows).
 */
export default function Projects({ lenis }) {
  const projectsList = portfolio.projects;
  const total = projectsList.length;
  const shouldReduceMotion = useReducedMotion();

  const sectionRef = useRef(null);
  const stageRef = useRef(null);
  const cardRefs = useRef([]);
  const titleRefs = useRef([]);
  const wipeImgRefs = useRef([]);
  const wipeInnerRefs = useRef([]);
  const portalBoxRef = useRef(null);
  const portalImgRef = useRef(null);
  const bowPathRef = useRef(null);
  const progressBarRef = useRef(null);
  const indexNumRef = useRef(null);

  // Smooth scroll animation refs (zero React re-renders per scroll frame!)
  const smoothPosRef = useRef(0);
  const targetPosRef = useRef(0);
  const activeIdxRef = useRef(0);
  const isExpandingRef = useRef(false);
  const spreadRef = useRef({ active: false, clickedIdx: -1, amount: 0 });
  const portalAnimRef = useRef(null);
  const lastRectRef = useRef(null);
  const pushedHistoryRef = useRef(false);
  const savedScrollYRef = useRef(null);

  const [activeIdx, setActiveIdx] = useState(0);
  const [caseStudyId, setCaseStudyId] = useState(null);
  const [portalProject, setPortalProject] = useState(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  // Responsive breakpoint tracking
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const caseStudyIndex = useMemo(() => {
    if (!caseStudyId) return -1;
    return projectsList.findIndex((p) => p.id === caseStudyId);
  }, [caseStudyId, projectsList]);

  const caseStudyProject = caseStudyIndex >= 0 ? projectsList[caseStudyIndex] : null;
  const prevCaseStudyProject =
    caseStudyIndex >= 0 && total > 1
      ? projectsList[(caseStudyIndex - 1 + total) % total]
      : null;
  const nextCaseStudyProject =
    caseStudyIndex >= 0 && total > 1 ? projectsList[(caseStudyIndex + 1) % total] : null;

  /**
   * Computes the exact visible bounding rectangle of a card (respecting its top clip).
   */
  const getVisibleCardRect = useCallback(
    (idx) => {
      const el = cardRefs.current[idx];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const stage = stageRef.current;
      const stageH = stage ? stage.clientHeight : window.innerHeight;
      const maxH = isMobile ? Math.min(stageH * 0.56, 400) : Math.min(stageH * 0.68, 560);

      // Compute current clipped height directly from staircase formula
      let rel = idx - smoothPosRef.current;
      while (rel > total / 2) rel -= total;
      while (rel < -total / 2) rel += total;
      const stops = isMobile ? MOBILE_STOPS : DESKTOP_STOPS;
      const sample = sampleStops(rel, stops);
      const visH = maxH * sample.hFrac;
      const top = r.bottom - visH;
      return {
        left: r.left,
        top: Math.max(0, top),
        width: r.width,
        height: Math.max(40, visH),
      };
    },
    [isMobile, total]
  );

  // Unified 60fps rAF loop driving BOTH the stepped CD-cover staircase AND Video 3 curtain wipe
  useEffect(() => {
    let rafId = null;
    let lastTime = performance.now();
    const stops = isMobile ? MOBILE_STOPS : DESKTOP_STOPS;

    const updateFrame = (now) => {
      rafId = requestAnimationFrame(updateFrame);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      const section = sectionRef.current;
      const stage = stageRef.current;
      if (!section || !stage) return;

      const sRect = section.getBoundingClientRect();
      const scrollable = Math.max(1, section.offsetHeight - stage.offsetHeight);
      const rawScroll = clamp(-sRect.top / scrollable, 0, 1);
      targetPosRef.current = rawScroll * Math.max(0, total - 1);

      // Silky frame-rate–independent smoothing (no jerking on wheel/Lenis ticks!)
      if (shouldReduceMotion) {
        smoothPosRef.current = targetPosRef.current;
      } else {
        const k = 1 - Math.exp(-8.8 * dt);
        smoothPosRef.current += (targetPosRef.current - smoothPosRef.current) * k;
      }

      const pos = smoothPosRef.current;
      const rounded = clamp(Math.round(pos), 0, total - 1);
      if (rounded !== activeIdxRef.current) {
        activeIdxRef.current = rounded;
        setActiveIdx(rounded);
      }

      // Live index readout & subtle progress hairline (zero re-render)
      if (indexNumRef.current) {
        indexNumRef.current.textContent = String(rounded + 1).padStart(2, '0');
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${clamp(pos / Math.max(1, total - 1), 0, 1)})`;
      }

      const vw = stage.clientWidth || window.innerWidth;
      const vh = stage.clientHeight || window.innerHeight;
      const maxH = isMobile ? Math.min(vh * 0.56, 400) : Math.min(vh * 0.68, 560);

      // Parting spread state when a card is clicked (Video 2!)
      const sp = spreadRef.current;
      const spreadPx = sp.amount * (isMobile ? vw * 0.34 : vw * 0.30);

      // 1. Update every CD-cover staircase card (GPU transform + clip-path only!)
      for (let i = 0; i < total; i++) {
        const card = cardRefs.current[i];
        if (!card) continue;

        let rel = i - pos;
        while (rel > total / 2) rel -= total;
        while (rel < -total / 2) rel += total;

        const visible = rel > (isMobile ? -2.8 : -5.8) && rel < 1.95;
        if (!visible) {
          card.style.visibility = 'hidden';
          card.style.pointerEvents = 'none';
          continue;
        }

        const sample = sampleStops(rel, stops);
        const xPx = (sample.xVw / 100) * vw;
        const wPx = (sample.wVw / 100) * vw;
        const visH = maxH * sample.hFrac;
        const topClip = Math.max(0, maxH - visH);

        // Neighbor parting offset during Video 2 expand/collapse
        let partX = 0;
        let partOp = sample.op;
        if (sp.amount > 0.001 && sp.clickedIdx >= 0) {
          if (i === sp.clickedIdx) {
            partOp = sp.amount > 0.06 ? 0 : sample.op;
          } else {
            let clickRel = i - sp.clickedIdx;
            while (clickRel > total / 2) clickRel -= total;
            while (clickRel < -total / 2) clickRel += total;
            const dir = clickRel < 0 ? -1 : 1;
            partX = dir * spreadPx * (0.85 + Math.min(0.45, Math.abs(clickRel) * 0.14));
            partOp *= 1 - sp.amount * 0.45;
          }
        }

        card.style.visibility = 'visible';
        card.style.pointerEvents = sp.amount > 0.05 ? 'none' : 'auto';
        card.style.width = `${wPx.toFixed(2)}px`;
        card.style.height = `${maxH.toFixed(2)}px`;
        card.style.transform = `translate3d(${(xPx + partX).toFixed(2)}px, 0, 0)`;
        card.style.clipPath = `inset(${topClip.toFixed(2)}px 0px 0px 0px)`;
        card.style.opacity = `${clamp(partOp, 0, 1).toFixed(3)}`;
        card.style.zIndex = `${Math.round(10 + sample.hFrac * 40)}`;

        // Keep vertical CD-cover spine title legible only when card is tall enough
        const titleEl = titleRefs.current[i];
        if (titleEl) {
          const titleAlpha = smoothstep(0.32, 0.54, sample.hFrac);
          titleEl.style.opacity = titleAlpha.toFixed(3);
          titleEl.style.maxHeight = `${Math.max(40, visH - 36).toFixed(1)}px`;
        }
      }

      // 2. Update Video 3 full-bleed horizontal curtain-wipe background layers
      const baseIdx = clamp(Math.floor(pos), 0, total - 1);
      const nextIdx = Math.min(total - 1, baseIdx + 1);
      const frac = pos - baseIdx;
      // Crisp lingering hold before silky horizontal split-curtain wipe
      const wipe = smoothstep(0.08, 0.92, frac);

      for (let i = 0; i < total; i++) {
        const layer = wipeImgRefs.current[i];
        const inner = wipeInnerRefs.current[i];
        if (!layer) continue;

        if (i === baseIdx && baseIdx !== nextIdx) {
          layer.style.visibility = 'visible';
          layer.style.zIndex = '1';
          layer.style.clipPath = `inset(0% ${(wipe * 100).toFixed(2)}% 0% 0%)`;
          if (inner) {
            inner.style.transform = `translate3d(${(-wipe * 6).toFixed(2)}%, 0, 0) scale(${(1.03 + wipe * 0.03).toFixed(4)})`;
          }
        } else if (i === nextIdx && baseIdx !== nextIdx) {
          layer.style.visibility = 'visible';
          layer.style.zIndex = '2';
          layer.style.clipPath = `inset(0% 0% 0% ${((1 - wipe) * 100).toFixed(2)}%)`;
          if (inner) {
            inner.style.transform = `translate3d(${((1 - wipe) * 6).toFixed(2)}%, 0, 0) scale(${(1.06 - wipe * 0.03).toFixed(4)})`;
          }
        } else if (i === baseIdx) {
          layer.style.visibility = 'visible';
          layer.style.zIndex = '1';
          layer.style.clipPath = 'inset(0% 0% 0% 0%)';
          if (inner) {
            inner.style.transform = 'translate3d(0%, 0, 0) scale(1.03)';
          }
        } else {
          layer.style.visibility = 'hidden';
        }
      }
    };

    rafId = requestAnimationFrame(updateFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isMobile, shouldReduceMotion, total]);

  /**
   * Opens a clicked project with Video 2's curved-edge elastic expansion transition.
   */
  const openProjectWithBow = useCallback(
    (idx) => {
      const project = projectsList[idx];
      if (!project || isExpandingRef.current) return;
      isExpandingRef.current = true;

      if (typeof window !== 'undefined' && savedScrollYRef.current == null) {
        savedScrollYRef.current = window.scrollY;
      }

      const startRect = getVisibleCardRect(idx) || {
        left: window.innerWidth * 0.4,
        top: window.innerHeight * 0.35,
        width: window.innerWidth * 0.25,
        height: window.innerHeight * 0.55,
      };
      lastRectRef.current = startRect;
      spreadRef.current.clickedIdx = idx;

      if (typeof window !== 'undefined' && window.history?.pushState) {
        try {
          if (!pushedHistoryRef.current) {
            window.history.pushState({ caseStudyId: project.id }, '', `#case-study-${project.id}`);
            pushedHistoryRef.current = true;
          } else {
            window.history.replaceState({ caseStudyId: project.id }, '', `#case-study-${project.id}`);
          }
        } catch {
          // Ignore sandboxed history errors
        }
      }

      if (shouldReduceMotion) {
        setCaseStudyId(project.id);
        isExpandingRef.current = false;
        return;
      }

      lenis?.stop?.();
      setPortalProject(project);

      requestAnimationFrame(() => {
        const box = portalBoxRef.current;
        const img = portalImgRef.current;
        const pathEl = bowPathRef.current;
        if (!box || !pathEl) {
          setCaseStudyId(project.id);
          setPortalProject(null);
          isExpandingRef.current = false;
          return;
        }

        const endW = window.innerWidth;
        const endH = window.innerHeight;
        const anim = { p: 0 };

        portalAnimRef.current?.kill?.();
        portalAnimRef.current = gsap.to(anim, {
          p: 1,
          duration: 0.78,
          ease: 'power4.inOut',
          onUpdate: () => {
            const p = anim.p;
            const bow = Math.sin(p * Math.PI) * 0.095;
            spreadRef.current.amount = clamp(p * 1.15, 0, 1);

            const l = lerp(startRect.left, 0, p);
            const t = lerp(startRect.top, 0, p);
            const w = lerp(startRect.width, endW, p);
            const h = lerp(startRect.height, endH, p);

            box.style.left = `${l.toFixed(2)}px`;
            box.style.top = `${t.toFixed(2)}px`;
            box.style.width = `${w.toFixed(2)}px`;
            box.style.height = `${h.toFixed(2)}px`;
            box.style.opacity = '1';
            pathEl.setAttribute('d', buildBowClipPath(bow));

            // Subtle elastic chromatic aura echoing Video 2 mid-transition
            const blurGlow = Math.sin(p * Math.PI);
            box.style.filter =
              blurGlow > 0.08
                ? `drop-shadow(${(-blurGlow * 4).toFixed(1)}px 0 0 rgba(255,60,90,${(blurGlow * 0.35).toFixed(2)})) drop-shadow(${(blurGlow * 4).toFixed(1)}px 0 0 rgba(0,220,255,${(blurGlow * 0.35).toFixed(2)}))`
                : 'none';

            if (img) {
              img.style.transform = `scale(${lerp(1.14, 1.0, p).toFixed(4)})`;
            }
          },
          onComplete: () => {
            if (box) box.style.filter = 'none';
            if (pathEl) pathEl.setAttribute('d', buildBowClipPath(0));
            setCaseStudyId(project.id);
            isExpandingRef.current = false;
          },
        });
      });
    },
    [getVisibleCardRect, lenis, projectsList, shouldReduceMotion]
  );

  /**
   * Closes the active Case Study by reversing the Video 2 curved-edge collapse back into the card.
   */
  const closeCaseStudy = useCallback(() => {
    const closingIdx = caseStudyIndex >= 0 ? caseStudyIndex : spreadRef.current.clickedIdx;
    const project = closingIdx >= 0 ? projectsList[closingIdx] : portalProject;
    setCaseStudyId(null);

    if (typeof window !== 'undefined' && pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      try {
        window.history.back();
      } catch {
        // Ignore
      }
    }

    if (shouldReduceMotion || !project) {
      spreadRef.current.amount = 0;
      spreadRef.current.clickedIdx = -1;
      setPortalProject(null);
      lenis?.start?.();
      return;
    }

    isExpandingRef.current = true;
    setPortalProject(project);
    spreadRef.current.clickedIdx = closingIdx;
    const targetRect =
      (closingIdx >= 0 ? getVisibleCardRect(closingIdx) : null) ||
      lastRectRef.current || {
        left: window.innerWidth * 0.4,
        top: window.innerHeight * 0.35,
        width: window.innerWidth * 0.25,
        height: window.innerHeight * 0.55,
      };

    requestAnimationFrame(() => {
      const box = portalBoxRef.current;
      const img = portalImgRef.current;
      const pathEl = bowPathRef.current;
      if (!box || !pathEl) {
        spreadRef.current.amount = 0;
        spreadRef.current.clickedIdx = -1;
        setPortalProject(null);
        isExpandingRef.current = false;
        lenis?.start?.();
        return;
      }

      const startW = window.innerWidth;
      const startH = window.innerHeight;
      const anim = { p: 1 };

      portalAnimRef.current?.kill?.();
      portalAnimRef.current = gsap.to(anim, {
        p: 0,
        duration: 0.68,
        ease: 'power4.inOut',
        onUpdate: () => {
          const p = anim.p;
          const bow = Math.sin(p * Math.PI) * 0.095;
          spreadRef.current.amount = clamp(p * 1.15, 0, 1);

          const l = lerp(targetRect.left, 0, p);
          const t = lerp(targetRect.top, 0, p);
          const w = lerp(targetRect.width, startW, p);
          const h = lerp(targetRect.height, startH, p);

          box.style.left = `${l.toFixed(2)}px`;
          box.style.top = `${t.toFixed(2)}px`;
          box.style.width = `${w.toFixed(2)}px`;
          box.style.height = `${h.toFixed(2)}px`;
          box.style.opacity = `${clamp(p * 4.5, 0, 1).toFixed(3)}`;
          pathEl.setAttribute('d', buildBowClipPath(bow));

          const blurGlow = Math.sin(p * Math.PI);
          box.style.filter =
            blurGlow > 0.08
              ? `drop-shadow(${(-blurGlow * 4).toFixed(1)}px 0 0 rgba(255,60,90,${(blurGlow * 0.35).toFixed(2)})) drop-shadow(${(blurGlow * 4).toFixed(1)}px 0 0 rgba(0,220,255,${(blurGlow * 0.35).toFixed(2)}))`
              : 'none';

          if (img) {
            img.style.transform = `scale(${lerp(1.14, 1.0, p).toFixed(4)})`;
          }
        },
        onComplete: () => {
          spreadRef.current.amount = 0;
          spreadRef.current.clickedIdx = -1;
          setPortalProject(null);
          isExpandingRef.current = false;
          lenis?.start?.();
        },
      });
    });
  }, [caseStudyIndex, getVisibleCardRect, lenis, portalProject, projectsList, shouldReduceMotion]);

  const handleStepProject = useCallback(
    (direction) => {
      if (!total || !caseStudyId) return;
      const baseIndex = caseStudyIndex >= 0 ? caseStudyIndex : activeIdx;
      const nextIndex = (baseIndex + direction + total) % total;
      const nextProject = projectsList[nextIndex];
      setCaseStudyId(nextProject.id);
      setPortalProject(nextProject);
      if (typeof window !== 'undefined' && pushedHistoryRef.current) {
        try {
          window.history.replaceState(
            { caseStudyId: nextProject.id },
            '',
            `#case-study-${nextProject.id}`
          );
        } catch {
          // Ignore
        }
      }
    },
    [activeIdx, caseStudyId, caseStudyIndex, projectsList, total]
  );

  // Sync browser Back / Forward with case study modal
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = (e) => {
      const stateId = e.state?.caseStudyId;
      if (stateId && projectsList.some((p) => p.id === stateId)) {
        pushedHistoryRef.current = true;
        setCaseStudyId(stateId);
      } else {
        pushedHistoryRef.current = false;
        setCaseStudyId(null);
        spreadRef.current.amount = 0;
        spreadRef.current.clickedIdx = -1;
        setPortalProject(null);
        lenis?.start?.();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [lenis, projectsList]);

  // Cleanup any running GSAP portal animation on unmount
  useEffect(() => {
    return () => {
      portalAnimRef.current?.kill?.();
    };
  }, []);

  const currentProject = projectsList[activeIdx] || projectsList[0];
  const scrollHeightVh = isMobile ? 100 + (total - 1) * 32 : 100 + (total - 1) * 40;

  return (
    <section
      ref={sectionRef}
      id="projects"
      className="cd-projects-section"
      style={{ height: `${scrollHeightVh}vh` }}
      aria-label="Selected Works"
    >
      <div ref={stageRef} className="cd-projects-sticky">
        {/* Video 3 Scroll-Driven Horizontal Curtain-Wipe Backdrop (no arrows!) */}
        <div className="cd-wipe-backdrop" aria-hidden="true">
          {projectsList.map((project, idx) => (
            <div
              key={project.id}
              ref={(el) => {
                wipeImgRefs.current[idx] = el;
              }}
              className="cd-wipe-layer"
            >
              <img
                ref={(el) => {
                  wipeInnerRefs.current[idx] = el;
                }}
                src={project.image}
                alt=""
                className="cd-wipe-img"
                loading={idx < 3 ? 'eager' : 'lazy'}
                decoding="async"
              />
            </div>
          ))}
          <div className="cd-wipe-scrim" />
        </div>

        {/* Minimal Editorial Top Header (Video 1 clean whitespace + Video 3 masked active title) */}
        <div className="cd-stage-header">
          <div className="cd-stage-meta-left">
            <p className="eyebrow cd-eyebrow">Selected Works</p>
            <div className="cd-wipe-title-viewport">
              <AnimatePresence mode="wait" initial={false}>
                {currentProject && (
                  <MaskedTitle key={currentProject.id} text={currentProject.title} />
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="cd-stage-meta-right">
            <span className="cd-counter">
              <span ref={indexNumRef} className="cd-counter-current">
                01
              </span>
              <span className="cd-counter-sep">/</span>
              <span className="cd-counter-total">{String(total).padStart(2, '0')}</span>
            </span>
            <span className="cd-scroll-hint">Scroll to explore · Click to open</span>
          </div>
        </div>

        {/* Video 1 Bottom-Aligned Ascending Staircase of Picture-Only CD-Cover Cards */}
        <div className="cd-staircase-track" role="list" aria-label="Projects showcase">
          {projectsList.map((project, idx) => (
            <button
              key={project.id}
              type="button"
              role="listitem"
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className="cd-card"
              onClick={() => openProjectWithBow(idx)}
              aria-label={`Open ${project.title}`}
            >
              <img
                src={project.image}
                alt={project.title}
                className="cd-card-img"
                loading={idx < 5 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
              />

              {/* Subtle narrow left-edge spine gradient for crisp CD-cover title contrast */}
              <span className="cd-card-spine-scrim" aria-hidden="true" />

              {/* Sideways bottom-to-top CD-cover title placed inside left edge */}
              <span
                ref={(el) => {
                  titleRefs.current[idx] = el;
                }}
                className="cd-card-spine-title"
              >
                {project.title}
              </span>
            </button>
          ))}
        </div>

        {/* Razor-thin bottom scroll progress hairline */}
        <div className="cd-progress-rail" aria-hidden="true">
          <div ref={progressBarRef} className="cd-progress-fill" />
        </div>
      </div>

      {/* Video 2 Curved-Edge Elastic Expanding / Collapsing Portal Overlay */}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <svg width="0" height="0" className="cd-bow-svg-defs" aria-hidden="true">
              <defs>
                <clipPath id="cd-bow-clip" clipPathUnits="objectBoundingBox">
                  <path ref={bowPathRef} d={buildBowClipPath(0)} />
                </clipPath>
              </defs>
            </svg>

            {portalProject && (
              <div
                ref={portalBoxRef}
                className="cd-portal-expander"
                aria-hidden="true"
                style={{
                  clipPath: 'url(#cd-bow-clip)',
                  WebkitClipPath: 'url(#cd-bow-clip)',
                }}
              >
                <img
                  ref={portalImgRef}
                  src={portalProject.image}
                  alt=""
                  className="cd-portal-img"
                />
              </div>
            )}
          </>,
          document.body
        )}

      {/* Full-Screen Editorial Case Study Portal */}
      <AnimatePresence>
        {caseStudyProject && (
          <CaseStudyView
            key="case-study-modal"
            project={caseStudyProject}
            index={caseStudyIndex}
            total={total}
            prevProject={prevCaseStudyProject}
            nextProject={nextCaseStudyProject}
            onClose={closeCaseStudy}
            onStep={handleStepProject}
            lenis={lenis}
            fromPortalExpand
          />
        )}
      </AnimatePresence>
    </section>
  );
}
