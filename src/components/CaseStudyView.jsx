import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  GitBranch,
  Github,
  Layers,
  ShieldAlert,
  X,
} from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

/**
 * Reusable Full-Screen Editorial Case Study Presentation
 * Renders structured technical documentation blocks conditionally from portfolio.js
 * without inventing unavailable metrics, diagrams, or screenshots.
 */
export default function CaseStudyView({
  project,
  index,
  total,
  prevProject,
  nextProject,
  onClose,
  onStep,
  lenis,
  fromPortalExpand = false,
}) {
  const shouldReduceMotion = useReducedMotion();
  const overlayRef = useRef(null);
  const backBtnRef = useRef(null);

  const liveLink = project.links?.find((l) => l.type === 'external');
  const sourceLink = project.links?.find((l) => l.type === 'github');
  const downloadLink = project.links?.find((l) => l.type === 'download');

  // Optional rich documentation fields (rendered strictly if present in portfolio.js)
  const overviewText = project.overview || project.features?.[0] || project.tagline;
  const problemStatement = project.problemStatement || null;
  const approachItems =
    project.approach?.length > 0
      ? project.approach
      : project.features?.length > 1
      ? project.features.slice(1)
      : project.features || [];
  const architectureSteps = project.architecture || null;
  const challengesList = project.challenges || null;
  const galleryItems = project.gallery || null;

  // Lock background scroll (Lenis + document body) and manage focus
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const triggerEl = document.activeElement;

    lenis?.stop?.();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const focusTimer = setTimeout(() => {
      backBtnRef.current?.focus({ preventScroll: true });
    }, 60);

    return () => {
      clearTimeout(focusTimer);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      lenis?.start?.();
      if (triggerEl && typeof triggerEl.focus === 'function') {
        try {
          triggerEl.focus({ preventScroll: true });
        } catch {
          // Ignore focus restore if element was unmounted
        }
      }
    };
  }, [lenis]);

  // Reset scroll position and animate reveals + hero parallax when project changes
  useEffect(() => {
    const scroller = overlayRef.current;
    if (!scroller) return undefined;

    scroller.scrollTop = 0;

    const prefersReduced =
      shouldReduceMotion ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (prefersReduced) return undefined;

    let rafId = null;
    const isDesktop = window.innerWidth > 768;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.cs-hero-title-inner',
        { yPercent: 105, opacity: 0 },
        {
          yPercent: 0,
          opacity: 1,
          duration: 0.78,
          ease: 'power4.out',
          clearProps: 'transform,opacity',
        }
      );

      if (isDesktop) {
        const heroMedia = scroller.querySelector('.cs-hero-media-img');
        const heroSection = scroller.querySelector('.cs-hero-media-section');
        if (heroMedia && heroSection) {
          gsap.fromTo(
            heroMedia,
            { yPercent: -4, scale: 1.08 },
            {
              yPercent: 4,
              scale: 1.08,
              ease: 'none',
              scrollTrigger: {
                trigger: heroSection,
                scroller,
                start: 'top bottom',
                end: 'bottom top',
                scrub: true,
              },
            }
          );
        }
      }

      gsap.utils.toArray('.cs-reveal-media').forEach((mediaEl) => {
        gsap.fromTo(
          mediaEl,
          { clipPath: 'inset(8% 0% 0% 0% round 16px)', opacity: 0.5 },
          {
            clipPath: 'inset(0% 0% 0% 0% round 16px)',
            opacity: 1,
            duration: 0.8,
            ease: 'power3.out',
            clearProps: 'clipPath,opacity',
            scrollTrigger: {
              trigger: mediaEl,
              scroller,
              start: 'top 90%',
              once: true,
            },
          }
        );
      });

      gsap.utils.toArray('.cs-reveal-block').forEach((blockEl) => {
        gsap.fromTo(
          blockEl,
          { y: 22, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.65,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: blockEl,
              scroller,
              start: 'top 90%',
              once: true,
            },
          }
        );
      });
    }, overlayRef);

    rafId = requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });

    return () => {
      if (rafId != null) cancelAnimationFrame(rafId);
      ctx.revert();
    };
  }, [project.id, shouldReduceMotion]);

  // Keyboard support (Escape to close, Left/Right arrows to step)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && prevProject) {
        onStep(-1);
      } else if (e.key === 'ArrowRight' && nextProject) {
        onStep(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onStep, prevProject, nextProject]);

  if (typeof document === 'undefined') return null;

  const numStr = String(index + 1).padStart(2, '0');
  const totalStr = String(total).padStart(2, '0');

  return createPortal(
    <motion.div
      ref={overlayRef}
      className="case-study-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-study-title"
      data-lenis-prevent="true"
      initial={
        shouldReduceMotion
          ? { opacity: 1 }
          : fromPortalExpand
          ? { opacity: 0 }
          : { opacity: 0, clipPath: 'inset(3% 0% 0% 0%)' }
      }
      animate={
        fromPortalExpand
          ? { opacity: 1 }
          : { opacity: 1, clipPath: 'inset(0% 0% 0% 0%)' }
      }
      exit={
        shouldReduceMotion
          ? { opacity: 0 }
          : fromPortalExpand
          ? { opacity: 0 }
          : { opacity: 0, clipPath: 'inset(2% 0% 0% 0%)' }
      }
      transition={{
        duration: shouldReduceMotion ? 0.01 : fromPortalExpand ? 0.24 : 0.38,
        ease: [0.22, 1, 0.36, 1],
      }}
      onAnimationComplete={() => {
        ScrollTrigger.refresh();
      }}
    >
      {/* Sticky Editorial Top Bar */}
      <header className="cs-topbar">
        <div className="cs-topbar-inner">
          <button
            ref={backBtnRef}
            type="button"
            className="cs-back-btn"
            onClick={onClose}
          >
            <ArrowLeft size={15} />
            <span>Back to Projects</span>
          </button>

          <div className="cs-topbar-center">
            <span className="cs-topbar-index">
              {numStr} / {totalStr}
            </span>
            <span className="cs-topbar-divider" aria-hidden="true" />
            <span className="cs-topbar-name">{project.title}</span>
          </div>

          <div className="cs-topbar-actions">
            <button
              type="button"
              className="cs-step-btn"
              onClick={() => onStep(-1)}
              aria-label="Previous project case study"
            >
              <ArrowLeft size={14} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              className="cs-step-btn"
              onClick={() => onStep(1)}
              aria-label="Next project case study"
            >
              <span>Next</span>
              <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="cs-close-btn"
              onClick={onClose}
              aria-label="Close case study"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Editorial Article */}
      <article className="cs-document">
        {/* 1 & 2. Project Number, Category & Large Editorial Title */}
        <section className="cs-hero-header">
          <div className="cs-meta-strip">
            <span className="cs-num-badge">{numStr}</span>
            <span className="cs-category-pill">
              <span className="explorer-lime-dot" />
              <span>{project.category}</span>
            </span>
            <span className="cs-tagline-meta">{project.tagline}</span>
          </div>

          <div className="cs-title-mask">
            <h1 id="case-study-title" className="cs-hero-title cs-hero-title-inner">
              {project.title}
            </h1>
          </div>

          {/* 11 (Header Quick Links if available) */}
          {(liveLink || sourceLink || downloadLink) && (
            <div className="cs-hero-links">
              {liveLink && (
                <a
                  href={liveLink.href}
                  target="_blank"
                  rel="noreferrer"
                  className="explorer-lime-cta"
                >
                  <span>{liveLink.label || 'Live Demo'}</span>
                  <ArrowUpRight size={15} />
                </a>
              )}
              {sourceLink && (
                <a
                  href={sourceLink.href}
                  target="_blank"
                  rel="noreferrer"
                  className="explorer-secondary-link"
                >
                  <Github size={15} />
                  <span>{sourceLink.label || 'GitHub Repository'}</span>
                </a>
              )}
              {downloadLink && (
                <a
                  href={downloadLink.href}
                  target="_blank"
                  rel="noreferrer"
                  className="explorer-secondary-link"
                >
                  <Download size={15} />
                  <span>{downloadLink.label || 'Download'}</span>
                </a>
              )}
            </div>
          )}
        </section>

        {/* 3. Hero Screenshot / Project Preview */}
        {project.image && (
          <section className="cs-hero-media-section" aria-label="Hero project preview">
            <div className="cs-hero-media-frame cs-reveal-media">
              <img
                src={project.image}
                alt={`${project.title} full preview`}
                className="cs-hero-media-img"
                loading="eager"
              />
            </div>
          </section>
        )}

        {/* 4 & 5. Alternating Editorial Layout: Overview (+ Problem Statement if present) */}
        <section className="cs-section cs-two-col cs-reveal-block">
          <div className="cs-doc-label">
            <span className="cs-doc-index">01</span>
            <span>Overview</span>
          </div>

          <div className="cs-doc-content">
            <p className="cs-lead-paragraph">{overviewText}</p>

            {problemStatement && (
              <div className="cs-callout-box">
                <h2 className="cs-subhead">
                  <ShieldAlert size={14} />
                  <span>Problem Statement</span>
                </h2>
                <p className="cs-body-copy">{problemStatement}</p>
              </div>
            )}
          </div>
        </section>

        {/* 6. Alternating Text & Visual: Approach & Implementation */}
        {approachItems.length > 0 && (
          <section className="cs-section cs-alternating-row cs-reveal-block">
            <div className="cs-alt-text">
              <div className="cs-doc-label inline">
                <span className="cs-doc-index">02</span>
                <span>Approach & Implementation</span>
              </div>
              <h2 className="cs-section-heading">Engineering Execution</h2>

              <ul className="cs-implementation-list">
                {approachItems.map((item, idx) => (
                  <li key={idx} className="cs-implementation-item">
                    <CheckCircle2 size={16} className="cs-check-icon" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {project.image && (
              <div className="cs-alt-media">
                <div className="cs-secondary-frame cs-reveal-media">
                  <img
                    src={project.image}
                    alt={`${project.title} interface snapshot`}
                    className="cs-secondary-img"
                    loading="lazy"
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* 7. Technology Stack */}
        {project.tech?.length > 0 && (
          <section className="cs-section cs-two-col cs-reveal-block">
            <div className="cs-doc-label">
              <span className="cs-doc-index">03</span>
              <span>Technology Stack</span>
            </div>

            <div className="cs-doc-content">
              <div className="cs-stack-grid">
                {project.tech.map((techName) => (
                  <div key={techName} className="cs-stack-item">
                    <Cpu size={14} className="cs-stack-icon" />
                    <span>{techName}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 8. Architecture / Workflow Diagram (rendered only if actual data exists) */}
        {architectureSteps && (
          <section className="cs-section cs-two-col cs-reveal-block">
            <div className="cs-doc-label">
              <span className="cs-doc-index">04</span>
              <span>Architecture & Workflow</span>
            </div>

            <div className="cs-doc-content">
              {typeof architectureSteps === 'string' ? (
                <div className="cs-hero-media-frame cs-reveal-media">
                  <img
                    src={architectureSteps}
                    alt={`${project.title} architecture diagram`}
                    className="cs-hero-media-img"
                    loading="lazy"
                  />
                </div>
              ) : (
                <div className="cs-workflow-grid">
                  {architectureSteps.map((step, sIdx) => (
                    <div key={sIdx} className="cs-workflow-node">
                      <span className="cs-workflow-step">
                        <GitBranch size={13} />
                        <span>Stage {String(sIdx + 1).padStart(2, '0')}</span>
                      </span>
                      <h3>{step.title}</h3>
                      {step.description && <p>{step.description}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 9. Technical Challenges & Solutions (rendered only if actual data exists) */}
        {challengesList?.length > 0 && (
          <section className="cs-section cs-two-col cs-reveal-block">
            <div className="cs-doc-label">
              <span className="cs-doc-index">05</span>
              <span>Challenges & Solutions</span>
            </div>

            <div className="cs-doc-content">
              <div className="cs-challenges-grid">
                {challengesList.map((entry, cIdx) => (
                  <div key={cIdx} className="cs-challenge-card">
                    <h3>{entry.challenge}</h3>
                    <p>{entry.solution}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 10. Project Screenshot Gallery (rendered only if actual data exists) */}
        {galleryItems?.length > 0 && (
          <section className="cs-section cs-reveal-block">
            <div className="cs-doc-label inline">
              <Layers size={14} />
              <span>Project Gallery</span>
            </div>
            <div className="cs-gallery-grid">
              {galleryItems.map((shot, gIdx) => (
                <figure key={gIdx} className="cs-gallery-item cs-reveal-media">
                  <img
                    src={shot.src || shot}
                    alt={shot.caption || `${project.title} screenshot ${gIdx + 1}`}
                    loading="lazy"
                  />
                  {shot.caption && <figcaption>{shot.caption}</figcaption>}
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* 11. Bottom Case Study Navigation & External Links */}
        <footer className="cs-footer cs-reveal-block">
          <div className="cs-footer-links">
            {liveLink && (
              <a
                href={liveLink.href}
                target="_blank"
                rel="noreferrer"
                className="explorer-lime-cta"
              >
                <ExternalLink size={15} />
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
                <Github size={15} />
                <span>View on GitHub</span>
              </a>
            )}
            {downloadLink && (
              <a
                href={downloadLink.href}
                target="_blank"
                rel="noreferrer"
                className="explorer-secondary-link"
              >
                <Download size={15} />
                <span>{downloadLink.label || 'Download'}</span>
              </a>
            )}
          </div>

          <div className="cs-footer-pagination">
            {prevProject && (
              <button
                type="button"
                className="cs-pager-card"
                onClick={() => onStep(-1)}
              >
                <span className="cs-pager-dir">
                  <ArrowLeft size={14} />
                  <span>Previous Case Study</span>
                </span>
                <strong>{prevProject.title}</strong>
              </button>
            )}

            {nextProject && (
              <button
                type="button"
                className="cs-pager-card align-right"
                onClick={() => onStep(1)}
              >
                <span className="cs-pager-dir">
                  <span>Next Case Study</span>
                  <ArrowRight size={14} />
                </span>
                <strong>{nextProject.title}</strong>
              </button>
            )}
          </div>
        </footer>
      </article>
    </motion.div>,
    document.body
  );
}
