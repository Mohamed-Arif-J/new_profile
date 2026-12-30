import { useEffect, useState, useRef } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

import GradientMeshBg from './components/GradientMeshBg.jsx';
import ScrollStroke from './components/ScrollStroke.jsx';
import ScrollControls from './components/ScrollControls.jsx';
import Navbar from './components/Navbar.jsx';
import HeroSection from './components/HeroSection.jsx';
import About from './components/About.jsx';
import Experience from './components/Experience.jsx';
import Projects from './components/Projects.jsx';
import Skills from './components/Skills.jsx';
import Certifications from './components/Certifications.jsx';
import Education from './components/Education.jsx';
import Contact from './components/Contact.jsx';
import Footer from './components/Footer.jsx';
import StaircaseThemeTransition from './components/StaircaseThemeTransition.jsx';

gsap.registerPlugin(ScrollTrigger);

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [lenisInstance, setLenisInstance] = useState(null);
  const [theme, setTheme] = useState(getSystemTheme);
  const userOverrodeThemeRef = useRef(false);
  const transitionRef = useRef(null);

  const handleThemeSwitch = (nextTheme) => {
    setTheme(nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  const toggleTheme = () => {
    userOverrodeThemeRef.current = true;
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    if (transitionRef.current) {
      transitionRef.current.startTransition(theme, nextTheme);
    } else {
      handleThemeSwitch(nextTheme);
    }
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Follow live OS/system theme changes unless the user manually toggled during this visit
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => {
      if (!userOverrodeThemeRef.current) {
        handleThemeSwitch(e.matches ? 'dark' : 'light');
      }
    };
    if (media.addEventListener) {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);

  // Client-side UI protection: disable context menu, common DevTools shortcuts, selection & dragging
  useEffect(() => {
    const isEditable = (target) => {
      if (!target || typeof target.closest !== 'function') return false;
      return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
    };

    const onContextMenu = (e) => {
      e.preventDefault();
    };

    const onSelectStart = (e) => {
      if (!isEditable(e.target)) {
        e.preventDefault();
      }
    };

    const onDragStart = (e) => {
      if (!isEditable(e.target)) {
        e.preventDefault();
      }
    };

    const onKeyDown = (e) => {
      const key = (e.key || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const isF12 = e.key === 'F12' || e.keyCode === 123;
      const isWinDevTools = e.ctrlKey && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k');
      const isMacDevTools = e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'u');
      const isViewSource = ctrlOrMeta && key === 'u';

      if (isF12 || isWinDevTools || isMacDevTools || isViewSource) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('selectstart', onSelectStart);
    document.addEventListener('dragstart', onDragStart);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('selectstart', onSelectStart);
      document.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  // Lenis Smooth Scroll
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.35,
      easing: (t) => Math.min(1, 1.001 - 2 ** (-10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.85,
      touchMultiplier: 1.35,
    });

    setLenisInstance(lenis);

    const raf = (time) => {
      lenis.raf(time * 1000);
    };

    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
    };
  }, []);

  // GSAP Animations
  useEffect(() => {
    const timer = setTimeout(() => {
      const ctx = gsap.context(() => {
        // Section Titles Reveal
        gsap.utils.toArray('.reveal-title').forEach((title) => {
          gsap.fromTo(
            title,
            { y: 26, opacity: 0 },
            {
              y: 0, opacity: 1, duration: 0.95, ease: 'power3.out',
              scrollTrigger: { trigger: title, start: 'top 90%' },
            }
          );
        });

        // Eyebrow Lines Reveal
        gsap.utils.toArray('.reveal-line').forEach((line) => {
          gsap.fromTo(
            line,
            { x: -16, opacity: 0 },
            {
              x: 0, opacity: 1, duration: 0.85, ease: 'power3.out',
              scrollTrigger: { trigger: line, start: 'top 92%' },
            }
          );
        });

        // Fade Reveals
        gsap.utils.toArray('.reveal-fade').forEach((el) => {
          gsap.fromTo(
            el,
            { y: 22, opacity: 0 },
            {
              y: 0, opacity: 1, duration: 0.9, ease: 'power3.out',
              scrollTrigger: { trigger: el, start: 'top 92%' },
            }
          );
        });

        // Card Reveals
        gsap.utils.toArray('.reveal-card').forEach((card) => {
          gsap.fromTo(
            card,
            { y: 24, opacity: 0 },
            {
              y: 0, opacity: 1, duration: 0.9, ease: 'power3.out',
              scrollTrigger: { trigger: card, start: 'top 92%' },
            }
          );
        });

        // Timeline lines (supports multiple independent timelines across sections)
        gsap.utils.toArray('.timeline-line').forEach((timelineLine) => {
          const container = timelineLine.closest('.timeline-container') || timelineLine;
          gsap.fromTo(
            timelineLine,
            { scaleY: 0, transformOrigin: 'top center' },
            {
              scaleY: 1,
              ease: 'none',
              scrollTrigger: {
                trigger: container,
                start: 'top 80%',
                end: 'bottom 80%',
                scrub: 0.9,
              },
            }
          );
        });

        gsap.utils.toArray('.timeline-node').forEach((node) => {
          gsap.fromTo(
            node,
            { scale: 0, opacity: 0 },
            {
              scale: 1, opacity: 1, duration: 0.65, ease: 'back.out(1.5)',
              scrollTrigger: { trigger: node, start: 'top 88%' },
            }
          );
        });

        // Skill Bars
        gsap.utils.toArray('.skill-level-fill').forEach((fill) => {
          const targetWidth = fill.style.width;
          gsap.fromTo(
            fill,
            { width: '0%' },
            {
              width: targetWidth, duration: 1.2, ease: 'power2.out',
              scrollTrigger: { trigger: fill, start: 'top 92%' },
            }
          );
        });

        // Metric Counters
        document.querySelectorAll('.metric-number').forEach((el) => {
          const valSpan = el.querySelector('.metric-val');
          const targetVal = parseFloat(el.getAttribute('data-target'));
          const isFloat = el.getAttribute('data-float') === 'true';
          if (valSpan && !Number.isNaN(targetVal)) {
            const counter = { val: 0 };
            gsap.to(counter, {
              val: targetVal, duration: 2, ease: 'power2.out',
              scrollTrigger: { trigger: el, start: 'top 92%', once: true },
              onUpdate: () => {
                valSpan.innerText = isFloat ? counter.val.toFixed(2) : Math.round(counter.val);
              },
            });
          }
        });

        ScrollTrigger.refresh();
      });

      return () => ctx.revert();
    }, 100);

    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <GradientMeshBg />
      <StaircaseThemeTransition ref={transitionRef} onThemeSwitch={handleThemeSwitch} />
      <ScrollControls lenis={lenisInstance} />

      <div className="app" style={{ opacity: 1 }}>
        <Navbar
          lenis={lenisInstance}
          theme={theme}
          toggleTheme={toggleTheme}
        />

        <ScrollStroke lenis={lenisInstance} />

        <main>
          <HeroSection
            lenis={lenisInstance}
            theme={theme}
          />
          <About />
          <Experience />
          <Projects lenis={lenisInstance} theme={theme} />
          <Skills />
          <Certifications />
          <Education />
          <Contact />
        </main>

        <Footer />
      </div>
    </>
  );
}
