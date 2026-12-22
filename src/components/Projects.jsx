import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Github,
  Download,
  Code2,
  CheckCircle2,
  Cpu,
  X,
} from 'lucide-react';
import { portfolio } from '../data/portfolio.js';
import CylinderCarousel from './CylinderCarousel.jsx';

/**
 * ProjectDetailPanel
 * Clean, structured architectural overview displayed when a project is selected
 * from the desktop cylinder carousel. Zero visual clutter.
 */
function ProjectDetailPanel({ project, index, total, onClose, onPrev, onNext }) {
  const liveLink = project.links?.find((l) => l.type === 'external');
  const sourceLink = project.links?.find((l) => l.type === 'github');
  const downloadLink = project.links?.find((l) => l.type === 'download');

  return (
    <motion.article
      key={project.id}
      className="cylinder-detail-panel"
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -14, scale: 0.985 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`Project details for ${project.title}`}
    >
      {/* Top Bar */}
      <div className="detail-panel-topbar">
        <button
          type="button"
          className="detail-back-btn"
          onClick={onClose}
        >
          <ArrowLeft size={15} />
          <span>Back to Cylinder Carousel</span>
        </button>

        <div className="detail-topbar-right">
          <span className="detail-index-label">
            {String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
          <div className="detail-step-group">
            <button
              type="button"
              className="detail-step-btn"
              onClick={onPrev}
              aria-label="Previous project"
            >
              Prev
            </button>
            <button
              type="button"
              className="detail-step-btn"
              onClick={onNext}
              aria-label="Next project"
            >
              Next
            </button>
          </div>
          <button
            type="button"
            className="detail-close-icon-btn"
            onClick={onClose}
            aria-label="Close project details"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="detail-panel-grid">
        {/* Left: Visual Preview Frame */}
        <div className="detail-media-column">
          <div className="detail-media-frame">
            <img
              src={project.image}
              alt={project.title}
              className="detail-media-img"
              loading="eager"
            />
          </div>
        </div>

        {/* Right: Narrative, Capabilities, Stack, Links */}
        <div className="detail-info-column">
          <div className="detail-header-block">
            <span className="detail-category-label">{project.category}</span>
            <h3 className="detail-project-title">{project.title}</h3>
            <p className="detail-project-tagline">{project.tagline}</p>
          </div>

          <div className="detail-capabilities-block">
            <h4 className="detail-subhead">Architecture Highlights</h4>
            <ul className="detail-feature-list">
              {project.features?.map((feat, fIdx) => (
                <li key={fIdx} className="detail-feature-item">
                  <CheckCircle2 size={15} className="detail-check-icon" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="detail-tech-block">
            <h4 className="detail-subhead">Technology Stack</h4>
            <div className="detail-tech-chips">
              {project.tech?.map((t) => (
                <span key={t} className="detail-tech-chip">
                  {t}
                </span>
              ))}
            </div>
          </div>

          <div className="detail-actions-row">
            {liveLink && (
              <a
                href={liveLink.href}
                target="_blank"
                rel="noreferrer"
                className="detail-action-btn primary"
              >
                <span>Live Project</span>
                <ArrowUpRight size={15} />
              </a>
            )}
            {sourceLink && (
              <a
                href={sourceLink.href}
                target="_blank"
                rel="noreferrer"
                className="detail-action-btn secondary"
              >
                <Github size={15} />
                <span>Source Code</span>
              </a>
            )}
            {downloadLink && (
              <a
                href={downloadLink.href}
                target="_blank"
                rel="noreferrer"
                className="detail-action-btn secondary"
              >
                <Download size={15} />
                <span>{downloadLink.label || 'Download'}</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </motion.article>
  );
}

/**
 * Projects Section
 * Desktop (> 860px): Clean full-width 3D Cylinder Carousel + structured Project Detail View
 * Mobile (<= 860px): Category-filtered basic cards with expandable "Explore" specifications
 */
export default function Projects({ theme: propsTheme }) {
  const projectsList = portfolio.projects;

  const [currentTheme, setCurrentTheme] = useState(() => {
    if (propsTheme) return propsTheme;
    if (typeof document !== 'undefined') {
      return document.documentElement.getAttribute('data-theme') || 'light';
    }
    return 'light';
  });

  useEffect(() => {
    if (propsTheme) {
      setCurrentTheme(propsTheme);
      return undefined;
    }
    const observer = new MutationObserver(() => {
      const t = document.documentElement.getAttribute('data-theme') || 'light';
      setCurrentTheme(t);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, [propsTheme]);

  const [selectedId, setSelectedId] = useState(null);
  const [mobileFilter, setMobileFilter] = useState('All');
  const [expandedCardId, setExpandedCardId] = useState(null);

  const mobileCategories = useMemo(
    () => ['All', 'AI & ML', 'Web & UI', 'Systems & Mobile'],
    []
  );

  const filteredMobileProjects = useMemo(() => {
    if (mobileFilter === 'All') return projectsList;
    if (mobileFilter === 'AI & ML') {
      return projectsList.filter((p) =>
        /AI|ML|Vision|Neural|Deep Learning|LLM/i.test(p.category)
      );
    }
    if (mobileFilter === 'Web & UI') {
      return projectsList.filter((p) =>
        /Web|Full Stack|UI|Interface|Psychology/i.test(p.category)
      );
    }
    if (mobileFilter === 'Systems & Mobile') {
      return projectsList.filter((p) =>
        /System|Database|Enterprise|Mobile/i.test(p.category)
      );
    }
    return projectsList;
  }, [projectsList, mobileFilter]);

  const selectedIndex = useMemo(() => {
    if (!selectedId) return -1;
    return projectsList.findIndex((p) => p.id === selectedId);
  }, [selectedId, projectsList]);

  const selectedProject = selectedIndex >= 0 ? projectsList[selectedIndex] : null;

  const handleSelectProject = useCallback((id) => {
    setSelectedId((prev) => (prev === id ? null : id));
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
  }, []);

  const handlePrevDetail = useCallback(() => {
    if (selectedIndex < 0) return;
    const prevIdx = (selectedIndex - 1 + projectsList.length) % projectsList.length;
    setSelectedId(projectsList[prevIdx].id);
  }, [selectedIndex, projectsList]);

  const handleNextDetail = useCallback(() => {
    if (selectedIndex < 0) return;
    const nextIdx = (selectedIndex + 1) % projectsList.length;
    setSelectedId(projectsList[nextIdx].id);
  }, [selectedIndex, projectsList]);

  // Close selected project panel cleanly with Escape key
  useEffect(() => {
    if (!selectedId) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);

  return (
    <section
      id="projects"
      className="section projects clean-projects-section"
      aria-label="Selected Works and Systems"
    >
      {/* Clean Editorial Header */}
      <div className="section-intro projects-intro clean-projects-intro">
        <p className="eyebrow reveal-line">Selected Works</p>
        <h2 className="section-title reveal-title">
          Selected Works & Systems.
        </h2>
        <p className="projects-lead-copy reveal-fade">
          Drag horizontally along the cylinder or select any project card to inspect the full system architecture.
        </p>
      </div>

      {/* ==============================================================
          DESKTOP (> 860px): 3D Cylinder Carousel / Detail Panel
          ============================================================== */}
      <div className="desktop-cylinder-stage">
        <AnimatePresence mode="wait">
          {!selectedProject ? (
            <motion.div
              key="cylinder-view"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="cylinder-view-shell"
            >
              <CylinderCarousel
                projects={projectsList}
                onSelectProject={handleSelectProject}
                theme={currentTheme}
                paused={Boolean(selectedId)}
              />
            </motion.div>
          ) : (
            <ProjectDetailPanel
              key={selectedProject.id}
              project={selectedProject}
              index={selectedIndex}
              total={projectsList.length}
              onClose={handleCloseDetail}
              onPrev={handlePrevDetail}
              onNext={handleNextDetail}
            />
          )}
        </AnimatePresence>
      </div>

      {/* ==============================================================
          MOBILE TOUCH-OPTIMIZED VIEW (<= 860px)
          Streamlined Basic Cards with Expandable "Explore" Specs
          ============================================================== */}
      <div className="editorial-mobile-showcase" aria-label="Mobile Project Showcase">
        <div className="mobile-filter-bar" data-lenis-prevent="true">
          {mobileCategories.map((cat) => {
            const count =
              cat === 'All'
                ? projectsList.length
                : cat === 'AI & ML'
                ? projectsList.filter((p) =>
                    /AI|ML|Vision|Neural|Deep Learning|LLM/i.test(p.category)
                  ).length
                : cat === 'Web & UI'
                ? projectsList.filter((p) =>
                    /Web|Full Stack|UI|Interface|Psychology/i.test(p.category)
                  ).length
                : projectsList.filter((p) =>
                    /System|Database|Enterprise|Mobile/i.test(p.category)
                  ).length;

            return (
              <button
                key={cat}
                type="button"
                className={`mobile-filter-pill ${mobileFilter === cat ? 'is-active' : ''}`}
                onClick={() => setMobileFilter(cat)}
              >
                <span>{cat}</span>
                <span className="mobile-filter-badge">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="mobile-cards-feed">
          {filteredMobileProjects.map((p) => {
            const isExpanded = expandedCardId === p.id;
            const liveLink = p.links?.find((l) => l.type === 'external');
            const sourceLink = p.links?.find((l) => l.type === 'github');
            const downloadLink = p.links?.find((l) => l.type === 'download');
            const originalIndex = projectsList.findIndex((item) => item.id === p.id);

            return (
              <article
                key={p.id}
                className={`mobile-basic-card ${isExpanded ? 'is-expanded' : ''}`}
                style={{ '--card-accent': p.accent }}
              >
                <div className="mobile-basic-media">
                  <img
                    src={p.image}
                    alt={p.title}
                    className="mobile-basic-img"
                    loading="lazy"
                  />
                  <div
                    className="mobile-basic-badge"
                    style={{
                      backgroundColor: `${p.accent}22`,
                      borderColor: `${p.accent}55`,
                      color: p.accent,
                    }}
                  >
                    <span
                      className="mobile-badge-dot"
                      style={{ backgroundColor: p.accent }}
                    />
                    <span>{p.category}</span>
                  </div>
                  <span className="mobile-index-tag">
                    {String(originalIndex + 1).padStart(2, '0')} /{' '}
                    {String(projectsList.length).padStart(2, '0')}
                  </span>
                </div>

                <div className="mobile-basic-body">
                  <div className="mobile-basic-header">
                    <h3 className="mobile-basic-title">{p.title}</h3>
                    <p className="mobile-basic-tagline" style={{ color: p.accent }}>
                      {p.tagline}
                    </p>
                  </div>

                  <div className="mobile-basic-tags">
                    {p.tech?.slice(0, 4).map((techName) => (
                      <span key={techName} className="mobile-basic-tag">
                        {techName}
                      </span>
                    ))}
                    {p.tech?.length > 4 && (
                      <span className="mobile-basic-tag more">
                        +{p.tech.length - 4}
                      </span>
                    )}
                  </div>

                  <p className="mobile-basic-summary">
                    {p.features?.[0] ||
                      'High-performance architecture engineered with modern standards.'}
                  </p>

                  <div className="mobile-basic-action-bar">
                    <button
                      type="button"
                      className={`mobile-explore-toggle-btn ${isExpanded ? 'is-open' : ''}`}
                      onClick={() => setExpandedCardId(isExpanded ? null : p.id)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Close' : 'Explore'} details for ${p.title}`}
                    >
                      <span>{isExpanded ? 'Close Details' : 'Explore'}</span>
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    <div className="mobile-quick-links">
                      {liveLink && (
                        <a
                          href={liveLink.href}
                          target="_blank"
                          rel="noreferrer"
                          className="mobile-quick-btn live"
                          title="View Live Application"
                        >
                          <ExternalLink size={13} />
                          <span>Demo</span>
                        </a>
                      )}
                      {sourceLink && (
                        <a
                          href={sourceLink.href}
                          target="_blank"
                          rel="noreferrer"
                          className="mobile-quick-btn code"
                          title="View Source Code on GitHub"
                        >
                          <Github size={13} />
                          <span>Code</span>
                        </a>
                      )}
                      {downloadLink && (
                        <a
                          href={downloadLink.href}
                          target="_blank"
                          rel="noreferrer"
                          className="mobile-quick-btn download"
                          title="Download Application"
                        >
                          <Download size={13} />
                          <span>App</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        className="mobile-explore-drawer"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                      >
                        <div className="drawer-inner-content">
                          <div className="drawer-section">
                            <span className="drawer-section-title">
                              <Cpu size={13} />
                              <span>Key Architecture Highlights</span>
                            </span>
                            <ul className="drawer-feature-list">
                              {p.features?.map((feat, fIdx) => (
                                <li key={fIdx} className="drawer-feature-item">
                                  <CheckCircle2
                                    size={13}
                                    className="drawer-check-icon"
                                    style={{ color: p.accent }}
                                  />
                                  <span>{feat}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="drawer-section">
                            <span className="drawer-section-title">
                              <Code2 size={13} />
                              <span>Full Technology Stack</span>
                            </span>
                            <div className="drawer-full-tech">
                              {p.tech?.map((techName) => (
                                <span
                                  key={techName}
                                  className="drawer-tech-pill"
                                  style={{ borderColor: `${p.accent}50` }}
                                >
                                  {techName}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="drawer-actions-row">
                            {liveLink && (
                              <a
                                href={liveLink.href}
                                target="_blank"
                                rel="noreferrer"
                                className="drawer-full-cta primary"
                                style={{
                                  backgroundColor: p.accent,
                                  color: '#06080c',
                                }}
                              >
                                <span>Launch {p.title}</span>
                                <ExternalLink size={14} />
                              </a>
                            )}
                            {sourceLink && (
                              <a
                                href={sourceLink.href}
                                target="_blank"
                                rel="noreferrer"
                                className="drawer-full-cta secondary"
                              >
                                <Github size={14} />
                                <span>GitHub Repository</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
