import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Github,
} from 'lucide-react';
import { portfolio } from '../data/portfolio.js';
import CaseStudyView from './CaseStudyView.jsx';

gsap.registerPlugin(ScrollTrigger);

const EXPLORER_FILTERS = ['All', 'AI/ML', 'Full Stack', 'Backend & Systems', 'Experimental'];
const EDITORIAL_EASE = [0.22, 1, 0.36, 1];

/**
 * Classifies each project into the editorial explorer categories without
 * altering existing project objects in portfolio.js.
 */
function matchesExplorerFilter(project, filter) {
  if (filter === 'All') return true;

  const haystack = `${project.id} ${project.category} ${project.tagline} ${(project.tech || []).join(' ')}`;

  if (filter === 'AI/ML') {
    return /shadow-db|ai-image|caught-in-4k|fake-review|screen-addiction|smart-attendance|rei-ai|AI|ML|Deep Learning|NLP|LLM|PyTorch|LightGBM|ML Kit/i.test(
      haystack
    );
  }

  if (filter === 'Full Stack') {
    return /shadow-db|counselling-app|rageware-os|savoria|smart-attendance|Full Stack|Web|HTML|React|Flutter|Psychology/i.test(
      haystack
    );
  }

  if (filter === 'Backend & Systems') {
    return /shadow-db|fake-review|smart-hostel|rei-ai|Database|System|Enterprise|FastAPI|Flask|Java|MySQL|JDBC|SQLite/i.test(
      haystack
    );
  }

  if (filter === 'Experimental') {
    return /caught-in-4k|rageware-os|nobrowse|naas|Experimental|Parody|Retro|Web OS|Satirical|Chaos/i.test(
      haystack
    );
  }

  return true;
}

/**
 * Editorial Interactive Project Explorer
 * Two-column desktop layout (numbered index left + live visual preview & specs right),
 * compact tablet layout, and stacked mobile list + preview layout.
 * Opens a full-screen editorial Case Study presentation on selection.
 */
export default function Projects({ lenis }) {
  const projectsList = portfolio.projects;
  const shouldReduceMotion = useReducedMotion();
  const sectionRef = useRef(null);
  const headingMaskRef = useRef(null);
  const subtitleRef = useRef(null);
  const explorerShellRef = useRef(null);
  const navListRef = useRef(null);
  const pushedHistoryRef = useRef(false);
  const savedScrollYRef = useRef(null);

  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedId, setSelectedId] = useState(() => projectsList[0]?.id || null);
  const [caseStudyId, setCaseStudyId] = useState(null);

  const filterCounts = useMemo(() => {
    const counts = {};
    EXPLORER_FILTERS.forEach((filter) => {
      counts[filter] = projectsList.filter((p) => matchesExplorerFilter(p, filter)).length;
    });
    return counts;
  }, [projectsList]);

  const filteredProjects = useMemo(
    () => projectsList.filter((p) => matchesExplorerFilter(p, activeFilter)),
    [projectsList, activeFilter]
  );

  // Keep an active project selected inside the current filter slice
  const activeIndex = useMemo(() => {
    if (!filteredProjects.length) return -1;
    const idx = filteredProjects.findIndex((p) => p.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [filteredProjects, selectedId]);

  const activeProject = activeIndex >= 0 ? filteredProjects[activeIndex] : null;

  const caseStudyIndex = useMemo(() => {
    if (!caseStudyId) return -1;
    return filteredProjects.findIndex((p) => p.id === caseStudyId);
  }, [caseStudyId, filteredProjects]);

  const caseStudyProject = caseStudyIndex >= 0 ? filteredProjects[caseStudyIndex] : null;
  const prevCaseStudyProject =
    caseStudyIndex >= 0 && filteredProjects.length > 1
      ? filteredProjects[(caseStudyIndex - 1 + filteredProjects.length) % filteredProjects.length]
      : null;
  const nextCaseStudyProject =
    caseStudyIndex >= 0 && filteredProjects.length > 1
      ? filteredProjects[(caseStudyIndex + 1) % filteredProjects.length]
      : null;

  const restoreScrollPosition = useCallback(() => {
    if (savedScrollYRef.current == null || typeof window === 'undefined') return;
    const targetY = savedScrollYRef.current;
    savedScrollYRef.current = null;
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - targetY) > 2) {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      }
    });
  }, []);

  const openCaseStudy = useCallback((id) => {
    if (!id) return;
    if (typeof window !== 'undefined' && savedScrollYRef.current == null) {
      savedScrollYRef.current = window.scrollY;
    }
    setSelectedId(id);
    setCaseStudyId(id);

    if (typeof window !== 'undefined' && window.history?.pushState) {
      try {
        if (!pushedHistoryRef.current) {
          window.history.pushState({ caseStudyId: id }, '', `#case-study-${id}`);
          pushedHistoryRef.current = true;
        } else {
          window.history.replaceState({ caseStudyId: id }, '', `#case-study-${id}`);
        }
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
  }, []);

  const closeCaseStudy = useCallback(() => {
    setCaseStudyId(null);

    if (typeof window !== 'undefined' && pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      try {
        window.history.back();
      } catch {
        // Ignore history restrictions
      }
    }
    restoreScrollPosition();
  }, [restoreScrollPosition]);

  const handleFilterChange = useCallback(
    (filter) => {
      setActiveFilter(filter);
      if (caseStudyId) {
        closeCaseStudy();
      }
      const nextSlice = projectsList.filter((p) => matchesExplorerFilter(p, filter));
      if (nextSlice.length > 0 && !nextSlice.some((p) => p.id === selectedId)) {
        setSelectedId(nextSlice[0].id);
      }
    },
    [projectsList, selectedId, caseStudyId, closeCaseStudy]
  );

  const handleSelectProject = useCallback((id) => {
    setSelectedId(id);
  }, []);

  const handleStepProject = useCallback(
    (direction) => {
      if (!filteredProjects.length) return;
      const baseIndex =
        caseStudyId && caseStudyIndex >= 0
          ? caseStudyIndex
          : activeIndex >= 0
          ? activeIndex
          : 0;
      const nextIndex =
        (baseIndex + direction + filteredProjects.length) % filteredProjects.length;
      const nextProject = filteredProjects[nextIndex];
      setSelectedId(nextProject.id);

      if (caseStudyId) {
        setCaseStudyId(nextProject.id);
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
      }
    },
    [filteredProjects, activeIndex, caseStudyId, caseStudyIndex]
  );

  // Sync browser Back / Forward buttons cleanly with Case Study open state
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const onPopState = (e) => {
      const stateId = e.state?.caseStudyId;
      if (stateId && projectsList.some((p) => p.id === stateId)) {
        if (savedScrollYRef.current == null) {
          savedScrollYRef.current = window.scrollY;
        }
        pushedHistoryRef.current = true;
        setSelectedId(stateId);
        setCaseStudyId(stateId);
      } else {
        pushedHistoryRef.current = false;
        setCaseStudyId(null);
        restoreScrollPosition();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [projectsList, restoreScrollPosition]);

  // GSAP masked heading reveal + staggered index items + explorer entrance (one-shot, no loops)
  useEffect(() => {
    const prefersReduced =
      shouldReduceMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (prefersReduced || !sectionRef.current) return undefined;

    const ctx = gsap.context(() => {
      const headingWords = sectionRef.current.querySelectorAll('.explorer-heading-word');
      if (headingWords.length > 0) {
        gsap.fromTo(
          headingWords,
          { yPercent: 112, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.85,
            stagger: 0.09,
            ease: 'power4.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: sectionRef.current,
              start: 'top 84%',
              once: true,
            },
          }
        );
      }

      if (subtitleRef.current) {
        gsap.fromTo(
          subtitleRef.current,
          { y: 16, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.7,
            delay: 0.14,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: sectionRef.current,
              start: 'top 84%',
              once: true,
            },
          }
        );
      }

      const filterBtns = sectionRef.current.querySelectorAll('.explorer-filter-btn');
      if (filterBtns.length > 0) {
        gsap.fromTo(
          filterBtns,
          { y: 12, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.5,
            stagger: 0.04,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: sectionRef.current,
              start: 'top 84%',
              once: true,
            },
          }
        );
      }

      if (navListRef.current) {
        const items = navListRef.current.querySelectorAll('.explorer-nav-item-wrap');
        if (items.length > 0) {
          gsap.fromTo(
            items,
            { y: 18, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.55,
              stagger: 0.045,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: navListRef.current,
                start: 'top 88%',
                once: true,
              },
            }
          );
        }
      }

      const previewCol = sectionRef.current.querySelector('.explorer-preview-column');
      if (previewCol) {
        gsap.fromTo(
          previewCol,
          { y: 20, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.7,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: previewCol,
              start: 'top 88%',
              once: true,
            },
          }
        );
      }
    }, sectionRef);

    return () => ctx.revert();
  }, [shouldReduceMotion]);

  const handleNavKeyDown = useCallback(
    (e, idx) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = (idx + 1) % filteredProjects.length;
        setSelectedId(filteredProjects[nextIdx].id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = (idx - 1 + filteredProjects.length) % filteredProjects.length;
        setSelectedId(filteredProjects[prevIdx].id);
      }
    },
    [filteredProjects]
  );

  const liveLink = activeProject?.links?.find((l) => l.type === 'external');
  const sourceLink = activeProject?.links?.find((l) => l.type === 'github');
  const downloadLink = activeProject?.links?.find((l) => l.type === 'download');

  return (
    <section
      ref={sectionRef}
      id="projects"
      className="section projects project-explorer-section"
      aria-label="Selected Works Project Explorer"
    >
      {/* Editorial Header */}
      <div className="explorer-header">
        <div className="explorer-header-copy">
          <p className="eyebrow reveal-line">Project Explorer</p>
          <div className="explorer-title-mask">
            <h2 ref={headingMaskRef} className="explorer-heading">
              <span className="explorer-heading-mask">
                <span className="explorer-heading-word">Selected</span>
              </span>{' '}
              <span className="explorer-heading-mask">
                <span className="explorer-heading-word">Works.</span>
              </span>
            </h2>
          </div>
          <p ref={subtitleRef} className="explorer-subtitle">
            A collection of experiments, engineering and ideas.
          </p>
        </div>

        {/* Category Filter Tabs */}
        <div
          className="explorer-filter-bar reveal-fade"
          role="tablist"
          aria-label="Filter projects by discipline"
          data-lenis-prevent="true"
        >
          {EXPLORER_FILTERS.map((filter) => {
            const isActive = activeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`explorer-filter-btn ${isActive ? 'is-active' : ''}`}
                onClick={() => handleFilterChange(filter)}
              >
                <span>{filter}</span>
                <span className="explorer-filter-count">{filterCounts[filter]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Explorer Grid (stays mounted in place to preserve selection and scroll) */}
      <div ref={explorerShellRef} className="explorer-shell">
        {activeProject && (
          <div className="explorer-grid">
            {/* Left Column: Vertical Numbered Project Navigation */}
            <aside className="explorer-nav-column" aria-label="Project list navigation">
              <div className="explorer-nav-header">
                <span className="explorer-nav-caption">
                  Index ({String(filteredProjects.length).padStart(2, '0')})
                </span>
                <div className="explorer-step-controls">
                  <button
                    type="button"
                    className="explorer-step-icon-btn"
                    onClick={() => handleStepProject(-1)}
                    aria-label="Select previous project"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    className="explorer-step-icon-btn"
                    onClick={() => handleStepProject(1)}
                    aria-label="Select next project"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>

              <LayoutGroup id="explorer-index-group">
                <motion.ul
                  layoutScroll
                  ref={navListRef}
                  className="explorer-nav-list"
                  role="listbox"
                  aria-label="Projects"
                  data-lenis-prevent="true"
                >
                  {filteredProjects.map((project, idx) => {
                    const isSelected = project.id === activeProject.id;
                    const numLabel = String(idx + 1).padStart(2, '0');
                    return (
                      <li key={project.id} className="explorer-nav-item-wrap">
                        <button
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`explorer-nav-item ${isSelected ? 'is-active' : ''}`}
                          onClick={() => handleSelectProject(project.id)}
                          onKeyDown={(e) => handleNavKeyDown(e, idx)}
                        >
                          {isSelected && (
                            <>
                              <motion.span
                                layoutId="explorer-active-bg"
                                className="explorer-active-bg"
                                aria-hidden="true"
                                transition={{
                                  duration: shouldReduceMotion ? 0.01 : 0.34,
                                  ease: EDITORIAL_EASE,
                                }}
                              />
                              <motion.span
                                layoutId="explorer-active-rail"
                                className="explorer-active-rail"
                                aria-hidden="true"
                                transition={{
                                  duration: shouldReduceMotion ? 0.01 : 0.34,
                                  ease: EDITORIAL_EASE,
                                }}
                              />
                            </>
                          )}

                          <span className="explorer-nav-num">{numLabel}</span>

                          <span className="explorer-nav-text">
                            <span className="explorer-nav-title">{project.title}</span>
                            <span className="explorer-nav-category">{project.category}</span>
                          </span>

                          <span className="explorer-nav-indicator" aria-hidden="true">
                            {isSelected ? (
                              <ArrowRight size={15} />
                            ) : (
                              <span className="explorer-nav-dot" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </motion.ul>
              </LayoutGroup>
            </aside>

            {/* Right Column: Large Visual Preview + Below-Preview Metadata */}
            <div className="explorer-preview-column">
              <AnimatePresence mode="wait" initial={false}>
                <motion.article
                  key={activeProject.id}
                  className="explorer-showcase-card"
                  initial={
                    shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 12 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
                  }
                  transition={{
                    duration: shouldReduceMotion ? 0.01 : 0.28,
                    ease: EDITORIAL_EASE,
                  }}
                >
                  {/* Large Visual Preview with Clipping-Mask Curtain Reveal */}
                  <div
                    className="explorer-visual-frame"
                    onClick={() => openCaseStudy(activeProject.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openCaseStudy(activeProject.id);
                      }
                    }}
                    aria-label={`Explore full case study for ${activeProject.title}`}
                  >
                    <motion.div
                      className="explorer-visual-clip"
                      initial={
                        shouldReduceMotion
                          ? { opacity: 1 }
                          : { clipPath: 'inset(12% 0% 0% 0% round 16px)', opacity: 0.75 }
                      }
                      animate={{
                        clipPath: 'inset(0% 0% 0% 0% round 16px)',
                        opacity: 1,
                      }}
                      transition={{
                        duration: shouldReduceMotion ? 0.01 : 0.5,
                        ease: EDITORIAL_EASE,
                      }}
                    >
                      <motion.img
                        src={activeProject.image}
                        alt={`${activeProject.title} preview`}
                        className="explorer-visual-img"
                        loading="eager"
                        initial={shouldReduceMotion ? { scale: 1 } : { scale: 1.05 }}
                        animate={{ scale: 1 }}
                        transition={{
                          duration: shouldReduceMotion ? 0.01 : 0.52,
                          ease: EDITORIAL_EASE,
                        }}
                      />
                    </motion.div>

                    <div className="explorer-visual-overlay">
                      <span className="explorer-visual-index">
                        {String(activeIndex + 1).padStart(2, '0')} /{' '}
                        {String(filteredProjects.length).padStart(2, '0')}
                      </span>
                      <span className="explorer-visual-hint">
                        <span>Explore Case Study</span>
                        <ArrowUpRight size={14} />
                      </span>
                    </div>
                  </div>

                  {/* Below Preview: Title, Category, Description, Stack & Explore Action */}
                  <div className="explorer-meta-body">
                    <div className="explorer-meta-top">
                      <span className="explorer-category-pill">
                        <span className="explorer-lime-dot" />
                        <span>{activeProject.category}</span>
                      </span>
                      <span className="explorer-tagline-text">{activeProject.tagline}</span>
                    </div>

                    <h3 className="explorer-selected-title">{activeProject.title}</h3>

                    <p className="explorer-selected-description">
                      {activeProject.features?.[0] || activeProject.tagline}
                    </p>

                    {activeProject.tech?.length > 0 && (
                      <div className="explorer-tech-stack" aria-label="Technology stack">
                        {activeProject.tech.map((techName) => (
                          <span key={techName} className="explorer-tech-tag">
                            {techName}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="explorer-actions-row">
                      <button
                        type="button"
                        className="explorer-case-study-btn"
                        onClick={() => openCaseStudy(activeProject.id)}
                      >
                        <span>Explore Case Study</span>
                        <ArrowUpRight size={16} />
                      </button>

                      <div className="explorer-external-links">
                        {liveLink && (
                          <a
                            href={liveLink.href}
                            target="_blank"
                            rel="noreferrer"
                            className="explorer-secondary-link"
                          >
                            <ExternalLink size={14} />
                            <span>{liveLink.label || 'Live Demo'}</span>
                          </a>
                        )}
                        {sourceLink && (
                          <a
                            href={sourceLink.href}
                            target="_blank"
                            rel="noreferrer"
                            className="explorer-secondary-link"
                          >
                            <Github size={14} />
                            <span>{sourceLink.label || 'Source'}</span>
                          </a>
                        )}
                        {downloadLink && (
                          <a
                            href={downloadLink.href}
                            target="_blank"
                            rel="noreferrer"
                            className="explorer-secondary-link"
                          >
                            <Download size={14} />
                            <span>{downloadLink.label || 'Download'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.article>
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>

      {/* Full-Screen Editorial Case Study Portal */}
      <AnimatePresence>
        {caseStudyProject && (
          <CaseStudyView
            key="case-study-modal"
            project={caseStudyProject}
            index={caseStudyIndex}
            total={filteredProjects.length}
            prevProject={prevCaseStudyProject}
            nextProject={nextCaseStudyProject}
            onClose={closeCaseStudy}
            onStep={handleStepProject}
            lenis={lenis}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
