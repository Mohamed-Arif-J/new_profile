import { useEffect, useRef, useState, useCallback } from 'react';
import { ArrowRight, Download } from 'lucide-react';
import gsap from 'gsap';
import { portfolio } from '../data/portfolio.js';
import PhotogrammetryHero from './PhotogrammetryHero.jsx';

export default function HeroSection({ lenis, theme = 'light' }) {
  const heroSectionRef = useRef(null);
  const parallaxMediaRef = useRef(null);
  const parallaxCloudRef = useRef(null);
  const parallaxNameRef = useRef(null);
  const parallaxBottomRef = useRef(null);

  const [photogrammetryReady, setPhotogrammetryReady] = useState(false);

  const handleTransitionComplete = useCallback(() => {
    setPhotogrammetryReady(true);
  }, []);

  // GSAP Scroll Parallax moving portrait, photogrammetry cloud, and typography into About Me
  useEffect(() => {
    const container = heroSectionRef.current;
    if (!container) return undefined;

    const ctx = gsap.context(() => {
      const isMobile = window.innerWidth <= 860;

      const heroScrollTl = gsap.timeline({
        scrollTrigger: {
          trigger: container,
          start: 'top top',
          end: 'bottom top',
          scrub: 1.15,
        },
      });

      heroScrollTl
        .to(
          parallaxMediaRef.current,
          {
            scale: isMobile ? 1.1 : 1.18,
            yPercent: isMobile ? 8 : 16,
            ease: 'none',
          },
          0
        )
        .to(
          parallaxCloudRef.current,
          {
            scale: isMobile ? 1.14 : 1.24,
            yPercent: isMobile ? 10 : 20,
            opacity: 0.25,
            ease: 'none',
          },
          0
        )
        .to(
          '.siena-hero-overlay',
          {
            opacity: 0.96,
            ease: 'none',
          },
          0
        )
        .to(
          parallaxNameRef.current,
          {
            yPercent: isMobile ? -25 : -52,
            xPercent: isMobile ? 0 : -10,
            opacity: 0,
            ease: 'power1.in',
          },
          0
        )
        .to(
          parallaxBottomRef.current,
          {
            yPercent: isMobile ? 18 : 42,
            xPercent: isMobile ? 0 : -8,
            opacity: 0,
            ease: 'power1.in',
          },
          0
        );
    }, heroSectionRef);

    return () => ctx.revert();
  }, []);

  const navigateToProjects = useCallback(
    (e) => {
      e.preventDefault();
      const el = document.querySelector('#projects');
      if (!el) return;
      if (lenis) lenis.scrollTo(el, { duration: 1.2 });
      else el.scrollIntoView({ behavior: 'smooth' });
    },
    [lenis]
  );

  return (
    <section className="siena-hero-section" id="home" ref={heroSectionRef}>
      {/* ==============================================================
          UNIFIED HERO STAGE + 3D PHOTOGRAMMETRY PARTICLE CLOUD
          ============================================================== */}
      <div className="siena-hero-stage">
        <div
          className="siena-hero-parallax-wrap"
          ref={parallaxMediaRef}
          style={{
            opacity: photogrammetryReady ? 1 : 0,
            transition: 'opacity 1.1s cubic-bezier(0.22, 1, 0.36, 1)',
            zIndex: 1,
          }}
        >
          <div
            className="siena-hero-media"
            role="img"
            aria-label={portfolio.identity.name}
          />
        </div>

        {/* Theme-driven directional scrim (fades in smoothly as portrait locks in) */}
        <div
          className="siena-hero-overlay"
          style={{
            opacity: photogrammetryReady ? 1 : 0,
            transition: 'opacity 1.0s cubic-bezier(0.22, 1, 0.36, 1)',
            zIndex: 2,
          }}
        />

        {/* Three.js Photogrammetry Point-Cloud sits above scrim so persistent cloud particles stay clearly visible */}
        <div
          className="photogrammetry-parallax-wrap"
          ref={parallaxCloudRef}
        >
          <PhotogrammetryHero
            theme={theme}
            onTransitionComplete={handleTransitionComplete}
          />
        </div>
      </div>

      {/* Hero Foreground UI Layer */}
      <div
        className={`siena-hero-ui ${photogrammetryReady ? 'is-revealed' : ''}`}
      >
        <div className="siena-hero-name-block" ref={parallaxNameRef}>
          <h1 className="siena-hero-name">
            <span className="siena-name-mask">
              <span className="siena-name-line">Mohamed</span>
            </span>

            <span className="siena-name-mask">
              <span className="siena-name-line siena-name-accent">Arif J</span>
            </span>
          </h1>
        </div>

        <div className="siena-hero-bottom-left" ref={parallaxBottomRef}>
          <p className="siena-hero-tagline">{portfolio.identity.tagline}</p>

          <div className="siena-hero-actions">
            <a
              className="siena-btn-primary magnetic-btn"
              href="#projects"
              onClick={navigateToProjects}
              data-magnetic
              data-cursor="WORK"
            >
              <span>Explore Works</span>
              <ArrowRight size={17} />
            </a>

            <a
              className="siena-btn-secondary magnetic-btn"
              href={portfolio.identity.resume}
              target="_blank"
              rel="noreferrer"
              data-magnetic
              data-cursor="PDF"
            >
              <Download size={17} />
              <span>Resume</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
