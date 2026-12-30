import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { portfolio } from '../data/portfolio.js';
import CaseStudyView from './CaseStudyView.jsx';

const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%*+';

/**
 * Character-by-character scramble/decode text reveal inspired by the reference slider.
 * Cross-dissolves smoothly into uppercase editorial monospace copy.
 */
function ScrambleText({ text, triggerKey, duration = 480, className = '' }) {
  const shouldReduceMotion = useReducedMotion();
  const [display, setDisplay] = useState(text);
  const rafRef = useRef(null);

  useEffect(() => {
    const upper = String(text || '').toUpperCase();
    if (shouldReduceMotion || triggerKey === 0) {
      setDisplay(upper);
      return undefined;
    }

    const len = upper.length;
    const start = performance.now();

    const tick = (now) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / duration);
      const revealedCount = Math.floor(progress * len * 1.18);

      let out = '';
      for (let i = 0; i < len; i += 1) {
        const ch = upper[i];
        if (ch === ' ' || ch === '\n' || ch === '\u2014' || ch === '-' || ch === '/' || ch === '.' || ch === ',') {
          out += ch;
        } else if (i < revealedCount) {
          out += ch;
        } else if (i < revealedCount + 8) {
          const randIdx = Math.floor(Math.random() * SCRAMBLE_CHARS.length);
          out += SCRAMBLE_CHARS[randIdx];
        } else {
          const randIdx = Math.floor((Math.sin(i * 12.9898 + elapsed * 0.05) * 0.5 + 0.5) * SCRAMBLE_CHARS.length);
          out += SCRAMBLE_CHARS[randIdx % SCRAMBLE_CHARS.length];
        }
      }

      setDisplay(out);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setDisplay(upper);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [text, triggerKey, duration, shouldReduceMotion]);

  return <span className={className}>{display}</span>;
}

/**
 * Formats a concise, punchy uppercase editorial description for the bottom-left block.
 */
function getProjectDescription(project) {
  const lead = project.features?.[0] || project.tagline || '';
  const clean = lead.replace(/\s+/g, ' ').trim();
  if (clean.length <= 128) return clean;
  return `${clean.slice(0, 125).replace(/\s+\S*$/, '')}.`;
}

/**
 * Full-bleed Editorial Featured Projects Slider
 * - Full-viewport vibrant artwork with crisp subtle vignette scrims
 * - Top hairline bar, stacked condensed "FEATURED / PROJECTS" title & action cue
 * - Bottom-left monospace project title + description with scramble decode transition
 * - Bottom-right circular prev/next arrows + razor-thin progress rail
 * - Click stage/CTA to open full CaseStudyView; supports swipe, drag, and arrow keys
 */
export default function Projects({ lenis }) {
  const projectsList = portfolio.projects;
  const total = projectsList.length;
  const shouldReduceMotion = useReducedMotion();

  const [activeIdx, setActiveIdx] = useState(0);
  const [prevIdx, setPrevIdx] = useState(null);
  const [transitionKey, setTransitionKey] = useState(0);
  const [caseStudyId, setCaseStudyId] = useState(null);

  const sectionRef = useRef(null);
  const pointerStartRef = useRef(null);
  const didSwipeRef = useRef(false);
  const pushedHistoryRef = useRef(false);
  const prevFadeTimerRef = useRef(null);

  const activeProject = projectsList[activeIdx] || projectsList[0];
  const prevProject = prevIdx != null ? projectsList[prevIdx] : null;
  const activeDesc = useMemo(() => getProjectDescription(activeProject), [activeProject]);
  const prevDesc = useMemo(() => (prevProject ? getProjectDescription(prevProject) : ''), [prevProject]);

  // Preload adjacent images for instant, silky transitions
  useEffect(() => {
    const next = projectsList[(activeIdx + 1) % total];
    const prev = projectsList[(activeIdx - 1 + total) % total];
    [next, prev].forEach((proj) => {
      if (!proj?.image) return;
      const img = new Image();
      img.src = proj.image;
    });
  }, [activeIdx, projectsList, total]);

  const goToIndex = useCallback(
    (nextRaw) => {
      const normalized = ((nextRaw % total) + total) % total;
      if (normalized === activeIdx) return;
      setPrevIdx(activeIdx);
      setActiveIdx(normalized);
      setTransitionKey((k) => k + 1);

      if (prevFadeTimerRef.current) clearTimeout(prevFadeTimerRef.current);
      prevFadeTimerRef.current = setTimeout(() => {
        setPrevIdx(null);
      }, 620);
    },
    [activeIdx, total]
  );

  const handleNext = useCallback(() => {
    goToIndex(activeIdx + 1);
  }, [activeIdx, goToIndex]);

  const handlePrev = useCallback(() => {
    goToIndex(activeIdx - 1);
  }, [activeIdx, goToIndex]);

  useEffect(() => {
    return () => {
      if (prevFadeTimerRef.current) clearTimeout(prevFadeTimerRef.current);
    };
  }, []);

  // Keyboard navigation when the projects section is visible and case study is closed
  useEffect(() => {
    const onKeyDown = (e) => {
      if (caseStudyId) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.65 && rect.bottom > window.innerHeight * 0.35;
      if (!inView) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

      e.preventDefault();
      if (e.key === 'ArrowRight') handleNext();
      else handlePrev();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [caseStudyId, handleNext, handlePrev]);

  // History / back-button support for case study modal
  const openCaseStudy = useCallback((projectId) => {
    setCaseStudyId(projectId);
    if (!pushedHistoryRef.current) {
      window.history.pushState({ caseStudy: projectId }, '', `#project-${projectId}`);
      pushedHistoryRef.current = true;
    }
  }, []);

  const closeCaseStudy = useCallback(() => {
    setCaseStudyId(null);
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      if (window.location.hash.startsWith('#project-')) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#projects`);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (caseStudyId) {
        pushedHistoryRef.current = false;
        setCaseStudyId(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [caseStudyId]);

  const caseStudyIndex = useMemo(() => {
    if (!caseStudyId) return -1;
    return projectsList.findIndex((p) => p.id === caseStudyId);
  }, [caseStudyId, projectsList]);

  const caseStudyProject = caseStudyIndex >= 0 ? projectsList[caseStudyIndex] : null;
  const prevCaseStudyProject =
    caseStudyIndex >= 0 && total > 1 ? projectsList[(caseStudyIndex - 1 + total) % total] : null;
  const nextCaseStudyProject =
    caseStudyIndex >= 0 && total > 1 ? projectsList[(caseStudyIndex + 1) % total] : null;

  const handleStepCaseStudy = useCallback(
    (delta) => {
      if (caseStudyIndex < 0) return;
      const nextIdx = (caseStudyIndex + delta + total) % total;
      const target = projectsList[nextIdx];
      setActiveIdx(nextIdx);
      setCaseStudyId(target.id);
      if (pushedHistoryRef.current) {
        window.history.replaceState({ caseStudy: target.id }, '', `#project-${target.id}`);
      }
    },
    [caseStudyIndex, projectsList, total]
  );

  // Touch & pointer swipe support (preserves vertical page scroll via touch-action: pan-y)
  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;
    didSwipeRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e) => {
    if (!pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    pointerStartRef.current = null;

    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      didSwipeRef.current = true;
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  const onStageClick = (e) => {
    if (e.target.closest('button')) return;
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }
    openCaseStudy(activeProject.id);
  };

  const progressFraction = total > 1 ? (activeIdx + 1) / total : 1;

  return (
    <section
      id="projects"
      ref={sectionRef}
      className="fp-section"
      aria-label="Featured Projects"
    >
      <div
        className="fp-stage"
        role="region"
        aria-roledescription="carousel"
        aria-label="Featured projects showcase"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onClick={onStageClick}
      >
        {/* Full-bleed vibrant artwork background with silky crossfade + subtle scale settle */}
        <div className="fp-media-layer" aria-hidden="true">
          <AnimatePresence mode="sync" initial={false}>
            <motion.div
              key={`${activeProject.id}-${transitionKey}`}
              className="fp-slide-bg"
              initial={
                shouldReduceMotion
                  ? { opacity: 1 }
                  : { opacity: 0, scale: 1.05 }
              }
              animate={{ opacity: 1, scale: 1 }}
              exit={
                shouldReduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 1.02 }
              }
              transition={{
                duration: shouldReduceMotion ? 0.01 : 0.62,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <img
                src={activeProject.image}
                alt={activeProject.title}
                className="fp-slide-img"
                draggable={false}
              />
            </motion.div>
          </AnimatePresence>

          {/* Tasteful editorial scrims: keeps images vibrant while making white copy razor crisp */}
          <div className="fp-scrim-top" />
          <div className="fp-scrim-bottom" />
          <div className="fp-scrim-vignette" />
        </div>

        {/* Hairline divider + Header */}
        <div className="fp-ui-layer">
          <div className="fp-hairline" aria-hidden="true" />

          <div className="fp-top-row">
            <h2 className="fp-heading">
              <span>FEATURED</span>
              <span>PROJECTS</span>
            </h2>

            <button
              type="button"
              className="fp-open-cta"
              onClick={(e) => {
                e.stopPropagation();
                openCaseStudy(activeProject.id);
              }}
              aria-label={`Open case study for ${activeProject.title}`}
            >
              <span className="fp-open-cta-desktop">CLICK TO SEE THE PROJECT</span>
              <span className="fp-open-cta-mobile">TAP TO VIEW PROJECT</span>
            </button>
          </div>

          {/* Bottom Metadata + Controls */}
          <div className="fp-bottom-row">
            <div className="fp-meta-block">
              <div className="fp-meta-title-col">
                <div className="fp-meta-stack">
                  {prevProject && !shouldReduceMotion && (
                    <span
                      key={`prev-title-${transitionKey}`}
                      className="fp-meta-ghost fp-project-title"
                      aria-hidden="true"
                    >
                      {prevProject.title.toUpperCase()}
                    </span>
                  )}
                  <h3 className="fp-project-title fp-meta-active">
                    <ScrambleText
                      text={activeProject.title}
                      triggerKey={transitionKey}
                      duration={440}
                    />
                  </h3>
                </div>
                <span className="fp-project-index" aria-hidden="true">
                  {String(activeIdx + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
                </span>
              </div>

              <div className="fp-meta-desc-col">
                <div className="fp-meta-stack">
                  {prevProject && !shouldReduceMotion && (
                    <p
                      key={`prev-desc-${transitionKey}`}
                      className="fp-meta-ghost fp-project-desc"
                      aria-hidden="true"
                    >
                      {prevDesc.toUpperCase()}
                    </p>
                  )}
                  <p className="fp-project-desc fp-meta-active">
                    <ScrambleText
                      text={activeDesc}
                      triggerKey={transitionKey}
                      duration={520}
                    />
                  </p>
                </div>
              </div>
            </div>

            <div className="fp-controls" role="group" aria-label="Project navigation controls">
              <div className="fp-arrow-group">
                <button
                  type="button"
                  className="fp-arrow-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrev();
                  }}
                  aria-label="Previous project"
                >
                  <ChevronLeft size={16} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  className="fp-arrow-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNext();
                  }}
                  aria-label="Next project"
                >
                  <ChevronRight size={16} strokeWidth={1.75} />
                </button>
              </div>

              <div className="fp-progress-rail" aria-hidden="true">
                <motion.div
                  className="fp-progress-fill"
                  animate={{ scaleX: progressFraction }}
                  transition={{
                    duration: shouldReduceMotion ? 0.01 : 0.48,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                />
              </div>
            </div>
          </div>

          {/* Screen-reader announcement for slide changes */}
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {`Project ${activeIdx + 1} of ${total}: ${activeProject.title}. ${activeProject.tagline}`}
          </span>
        </div>
      </div>

      {/* Full-screen Case Study View on Click */}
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
            onStep={handleStepCaseStudy}
            lenis={lenis}
            fromPortalExpand={false}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
