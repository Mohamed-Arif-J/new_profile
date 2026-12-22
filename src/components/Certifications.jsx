import { useMemo, useState } from 'react';
import { ArrowUpRight, BadgeCheck, Calendar, Clock, ShieldCheck } from 'lucide-react';
import { portfolio } from '../data/portfolio.js';

export default function Certifications() {
  const [activeFilter, setActiveFilter] = useState('All');
  const filterTabs = [
    'All',
    'Completed',
    'Verified Badges',
    'NPTEL & Courses',
    'Hackathons & Events',
    'In Progress',
  ];

  const counts = useMemo(() => {
    const map = {
      All: portfolio.certifications.length,
      Completed: 0,
      'Verified Badges': 0,
      'NPTEL & Courses': 0,
      'Hackathons & Events': 0,
      'In Progress': 0,
    };
    portfolio.certifications.forEach((cert) => {
      if (cert.status === 'Completed') map.Completed += 1;
      if (cert.status === 'In Progress') map['In Progress'] += 1;
      if (cert.category && cert.category !== 'In Progress' && map[cert.category] !== undefined) {
        map[cert.category] += 1;
      }
    });
    return map;
  }, []);

  const visibleCertifications = useMemo(() => {
    if (activeFilter === 'All') return portfolio.certifications;
    if (activeFilter === 'Completed' || activeFilter === 'In Progress') {
      return portfolio.certifications.filter((cert) => cert.status === activeFilter);
    }
    return portfolio.certifications.filter((cert) => cert.category === activeFilter);
  }, [activeFilter]);

  return (
    <section className="section certifications" id="certifications">
      <div className="section-intro">
        <p className="eyebrow reveal-line">Credentials</p>
        <h2 className="section-title reveal-title">Certifications & verified coursework.</h2>
      </div>

      <div className="category-filter-bar reveal-fade" data-lenis-prevent="true">
        {filterTabs.map((tab) => (
          <button
            type="button"
            key={tab}
            className={`filter-tab ${activeFilter === tab ? 'is-active' : ''}`}
            onClick={() => setActiveFilter(tab)}
          >
            <span>{tab}</span>
            <span className="filter-tab-count">{counts[tab]}</span>
          </button>
        ))}
      </div>

      <div className="certifications-grid reveal-fade">
        {visibleCertifications.map((cert) => {
          const isOngoing = cert.status === 'In Progress';
          return (
            <article
              key={cert.id}
              className={`credential-card ${isOngoing ? 'is-ongoing' : 'is-completed'}`}
            >
              <div className="credential-card-top">
                <span className="credential-issuer-wrap">
                  {isOngoing ? (
                    <Clock size={16} className="credential-icon ongoing" />
                  ) : (
                    <BadgeCheck size={16} className="credential-icon completed" />
                  )}
                  <span className="credential-issuer">{cert.issuer}</span>
                </span>

                <span className={`credential-status-pill ${isOngoing ? 'is-progress' : 'is-done'}`}>
                  {isOngoing ? 'In Progress' : 'Completed'}
                </span>
              </div>

              <h3 className="credential-title">{cert.title}</h3>

              <div className="credential-meta-row">
                {cert.credentialType && (
                  <span className="credential-type-tag">
                    <ShieldCheck size={13} />
                    <span>{cert.credentialType}</span>
                  </span>
                )}
                {cert.date && (
                  <span className="credential-date-tag">
                    <Calendar size={13} />
                    <span>{cert.date}</span>
                  </span>
                )}
              </div>

              {cert.details && <p className="credential-details">{cert.details}</p>}

              {cert.credentialUrl && (
                <a
                  href={cert.credentialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="credential-verify-link"
                >
                  <span>Verify Credential</span>
                  <ArrowUpRight size={14} />
                </a>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
