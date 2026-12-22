import { Briefcase, CheckCircle2, Clock, Layers, MapPin } from 'lucide-react';
import { portfolio } from '../data/portfolio.js';

export default function Experience() {
  return (
    <section className="section experience" id="experience">
      <div className="section-intro">
        <p className="eyebrow reveal-line">Internship & Training</p>
        <h2 className="section-title reveal-title">Applied engineering in production.</h2>
      </div>

      <div className="timeline-container experience-timeline">
        <div className="timeline-line" />

        {portfolio.experience.map((item) => (
          <article className="timeline-card reveal-card" key={`${item.role}-${item.organization}`}>
            <div className="timeline-node">
              <Briefcase size={20} />
            </div>

            <div className="timeline-content experience-card">
              <div className="timeline-meta experience-meta">
                <span className="experience-org-badge">{item.organization}</span>
                <div className="experience-meta-right">
                  {item.duration && (
                    <span className="experience-duration-pill">
                      <Clock size={12} />
                      <span>{item.duration}</span>
                    </span>
                  )}
                  {item.location && (
                    <span className="experience-location">
                      <MapPin size={14} />
                      <span>{item.location}</span>
                    </span>
                  )}
                </div>
              </div>

              <h3>{item.role}</h3>

              {item.project && (
                <div className="experience-project-row">
                  <Layers size={14} />
                  <span>{item.project}</span>
                </div>
              )}

              <p className="experience-summary">{item.description}</p>

              {item.highlights?.length > 0 && (
                <div className="experience-modules-wrap">
                  <span className="experience-sublabel">
                    {item.project ? 'Key Platform Modules' : 'Key Responsibilities'}
                  </span>
                  <ul className="experience-modules-grid">
                    {item.highlights.map((highlight) => (
                      <li key={highlight} className="experience-module-item">
                        <CheckCircle2 size={14} className="module-check-icon" />
                        <span>{highlight}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {item.tech?.length > 0 && (
                <div className="experience-tech-row">
                  {item.tech.map((techName) => (
                    <span key={techName} className="experience-tech-pill">
                      {techName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
