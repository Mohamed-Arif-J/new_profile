import { useRef } from 'react';
import { Award, Calendar, GraduationCap, MapPin, Trophy, Users } from 'lucide-react';
import { portfolio } from '../data/portfolio.js';
import StickerCursorTrail from './StickerCursorTrail.jsx';

const honorIconMap = {
  Honor: <Trophy size={18} />,
  Leadership: <Users size={18} />,
  Recognition: <Award size={18} />,
};

export default function Education() {
  const sectionRef = useRef(null);

  return (
    <section className="section education" id="education" ref={sectionRef}>
      <div className="section-intro align-center">
        <p className="eyebrow reveal-line">Academic Journey</p>
        <h2 className="section-title reveal-title">Education, honors & leadership.</h2>
      </div>

      <div className="timeline-container">
        <div className="timeline-line" />

        {portfolio.education.map((item) => (
          <article className="timeline-card reveal-card" key={item.title}>
            <div className="timeline-node">
              <GraduationCap size={20} />
            </div>

            <div className="timeline-content">
              <div className="timeline-meta">
                <div className="timeline-period-group">
                  <span className="timeline-period">{item.period}</span>
                  {item.scheme && <span className="timeline-scheme-pill">{item.scheme}</span>}
                </div>
                <span className="timeline-score">
                  <Award size={14} />
                  <span>
                    {item.scoreLabel}: <strong>{item.score}</strong>
                  </span>
                </span>
              </div>

              <h3>{item.title}</h3>

              <div className="institution-row">
                <MapPin size={14} />
                <span>{item.institution}</span>
              </div>

              <p>{item.description}</p>

              {item.highlights?.length > 0 && (
                <div className="education-highlights-row">
                  {item.highlights.map((hl) => (
                    <span key={hl} className="education-highlight-chip">
                      {hl}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      {/* Honors & Leadership Sub-section */}
      {portfolio.honorsLeadership?.length > 0 && (
        <div className="honors-block">
          <div className="honors-header reveal-fade">
            <p className="eyebrow">Honors & Leadership</p>
            <h3 className="honors-subheading">Research recognition, student leadership & academic honors.</h3>
          </div>

          <div className="honors-grid">
            {portfolio.honorsLeadership.map((honor) => (
              <article className="honor-card reveal-card" key={honor.id}>
                <div className="honor-card-top">
                  <span className="honor-type-badge">
                    <span className="honor-icon">
                      {honorIconMap[honor.type] || <Award size={18} />}
                    </span>
                    <span>{honor.type}</span>
                  </span>

                  {honor.date && (
                    <span className="honor-date">
                      <Calendar size={12} />
                      <span>{honor.date}</span>
                    </span>
                  )}
                </div>

                <h4>{honor.title}</h4>

                {honor.event && <p className="honor-event">{honor.event}</p>}

                {honor.organization && (
                  <div className="honor-org-row">
                    <MapPin size={13} />
                    <span>{honor.organization}</span>
                  </div>
                )}

                {honor.details?.length > 0 && (
                  <ul className="honor-details-list">
                    {honor.details.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Retro sticker cursor trail active strictly inside Education section */}
      <StickerCursorTrail containerRef={sectionRef} />
    </section>
  );
}
