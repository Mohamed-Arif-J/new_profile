import { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, AudioLines, Download } from 'lucide-react';
import gsap from 'gsap';
import { portfolio } from '../data/portfolio.js';

/**
 * Synthesizes a clean low-end whoosh and crystalline lock-in chime via Web Audio API
 * when no external `/sounds/hero-enter.mp3` file is available.
 */
function playSynthEnterAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.9, now);
    masterGain.connect(ctx.destination);

    // 1. Sub-bass & filtered air whoosh (0.0s -> 1.1s)
    const bufferSize = Math.floor(ctx.sampleRate * 1.15);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = output[i];
      output[i] *= 2.8;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(85, now);
    filter.frequency.exponentialRampToValueAtTime(760, now + 0.38);
    filter.frequency.exponentialRampToValueAtTime(130, now + 1.1);

    const whooshGain = ctx.createGain();
    whooshGain.gain.setValueAtTime(0.001, now);
    whooshGain.gain.linearRampToValueAtTime(0.24, now + 0.22);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 1.12);

    noiseSrc.connect(filter);
    filter.connect(whooshGain);
    whooshGain.connect(masterGain);
    noiseSrc.start(now);
    noiseSrc.stop(now + 1.15);

    // Warm sub sweep
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(118, now);
    subOsc.frequency.exponentialRampToValueAtTime(44, now + 0.85);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.2, now + 0.08);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    subOsc.connect(subGain);
    subGain.connect(masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.92);

    // 2. Crystalline lock-in chime timed with the light sweep & heading lock (0.38s -> 1.8s)
    const chimeNotes = [
      { freq: 587.33, delay: 0.38, amp: 0.07 },  // D5
      { freq: 880.0, delay: 0.44, amp: 0.075 },  // A5
      { freq: 1318.51, delay: 0.5, amp: 0.055 }, // E6
      { freq: 1760.0, delay: 0.56, amp: 0.04 },  // A6
    ];

    chimeNotes.forEach(({ freq, delay, amp }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);

      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(amp, now + delay + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 1.25);

      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now + delay);
      osc.stop(now + delay + 1.3);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2400);
  } catch {
    // Web Audio API blocked or unavailable; visual timeline proceeds cleanly
  }
}

export default function HeroSection({ lenis, phase = 'settled', onEnter }) {
  const heroSectionRef = useRef(null);
  const parallaxMediaRef = useRef(null);
  const parallaxNameRef = useRef(null);
  const parallaxBottomRef = useRef(null);
  const enterBtnRef = useRef(null);
  const hasAudioFileRef = useRef(false);

  const [isShutterPressed, setIsShutterPressed] = useState(false);
  const [isGateHover, setIsGateHover] = useState(false);
  const [magPull, setMagPull] = useState({ x: 0, y: 0 });

  // Probe whether an optional /sounds/hero-enter.mp3 asset exists (avoid SPA HTML fallback trap)
  useEffect(() => {
    if (phase !== 'gate') return undefined;
    let active = true;
    fetch('/sounds/hero-enter.mp3', { method: 'HEAD' })
      .then((res) => {
        if (!active) return;
        const ct = res.headers.get('content-type') || '';
        hasAudioFileRef.current = res.ok && ct.toLowerCase().includes('audio');
      })
      .catch(() => {
        if (active) hasAudioFileRef.current = false;
      });
    return () => {
      active = false;
    };
  }, [phase]);

  // Lock body scroll & Lenis cleanly while the Enter gate is active
  useEffect(() => {
    if (phase === 'gate') {
      document.body.style.overflow = 'hidden';
      if (lenis) lenis.stop();
    } else {
      document.body.style.overflow = '';
      if (lenis) lenis.start();
    }
  }, [phase, lenis]);

  // GSAP Scroll Parallax attached to outer wrappers so it never fights Framer Motion entrance transforms
  useEffect(() => {
    const container = heroSectionRef.current;
    if (!container) return undefined;

    const ctx = gsap.context(() => {
      const isMobile = window.innerWidth <= 860;

      const sienaScrollTl = gsap.timeline({
        scrollTrigger: {
          trigger: container,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.8,
        },
      });

      sienaScrollTl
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

  const handleGatePointerMove = useCallback((e) => {
    const btn = enterBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) * 0.16;
    const dy = (e.clientY - cy) * 0.22;
    setMagPull({
      x: Math.max(-10, Math.min(10, dx)),
      y: Math.max(-8, Math.min(8, dy)),
    });
  }, []);

  const handleGatePointerLeave = useCallback(() => {
    setIsGateHover(false);
    setMagPull({ x: 0, y: 0 });
  }, []);

  const triggerEnterSequence = useCallback(
    (muted = false) => {
      if (isShutterPressed || phase !== 'gate') return;
      setIsShutterPressed(true);

      // Fire audio immediately inside the user click handler for autoplay compliance
      if (!muted) {
        if (hasAudioFileRef.current) {
          try {
            const audio = new Audio('/sounds/hero-enter.mp3');
            audio.volume = 0.72;
            audio.play().catch(() => {
              playSynthEnterAudio();
            });
          } catch {
            playSynthEnterAudio();
          }
        } else {
          playSynthEnterAudio();
        }
      }

      // 150ms shutter click compress before revealing the hero build-up
      setTimeout(() => {
        onEnter?.();
      }, 150);
    },
    [isShutterPressed, phase, onEnter]
  );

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

  const isEntering = phase === 'entering';
  const isSettled = phase === 'settled';
  const isRevealed = isEntering || isSettled;

  return (
    <section className="siena-hero-section" id="home" ref={heroSectionRef}>
      {/* ==============================================================
          SPLASH SCREEN / ENTER GATE OVERLAY (First Visit)
          ============================================================== */}
      <AnimatePresence>
        {phase === 'gate' && (
          <motion.div
            key="hero-enter-gate"
            className="hero-enter-gate"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label="Enter portfolio experience"
          >
            {/* Subtle drifting dot/voxel grid */}
            <div className="hero-gate-grid" aria-hidden="true" />
            <div className="hero-gate-radial" aria-hidden="true" />

            <div className="hero-gate-center">
              <motion.button
                ref={enterBtnRef}
                type="button"
                className={`hero-enter-pill ${isGateHover ? 'is-hovered' : ''}`}
                onClick={() => triggerEnterSequence(false)}
                onPointerEnter={() => setIsGateHover(true)}
                onPointerMove={handleGatePointerMove}
                onPointerLeave={handleGatePointerLeave}
                animate={{
                  x: isShutterPressed ? 0 : magPull.x,
                  y: isShutterPressed ? 0 : magPull.y,
                  scale: isShutterPressed ? 0.93 : 1,
                }}
                transition={{
                  type: 'spring',
                  stiffness: isShutterPressed ? 520 : 280,
                  damping: isShutterPressed ? 28 : 22,
                  mass: 0.6,
                }}
                aria-label="Enter portfolio with sound"
              >
                {/* Orbiting #E2F163 lime-green border glow */}
                <span className="hero-enter-orbit" aria-hidden="true" />
                <span className="hero-enter-inner">
                  <AudioLines size={17} className="hero-enter-wave-icon" aria-hidden="true" />
                  <span className="hero-enter-label">ENTER</span>
                </span>
              </motion.button>

              <button
                type="button"
                className="hero-enter-silent"
                onClick={() => triggerEnterSequence(true)}
              >
                enter silently
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ==============================================================
          UNIFIED HERO STAGE (Single DOM for Light & Dark Themes)
          ============================================================== */}
      <div className="siena-hero-stage">
        <div className="siena-hero-parallax-wrap" ref={parallaxMediaRef}>
          {/* 0.0s - 0.6s: Camera focus lock (zoomed/blurred/dark -> crisp 1:1) */}
          <motion.div
            className="siena-hero-media"
            role="img"
            aria-label={portfolio.identity.name}
            initial={
              isSettled
                ? { scale: 1, filter: 'blur(0px) brightness(1)', opacity: 1 }
                : { scale: 1.12, filter: 'blur(18px) brightness(0.25)', opacity: 0.85 }
            }
            animate={
              isRevealed
                ? { scale: 1, filter: 'blur(0px) brightness(1)', opacity: 1 }
                : { scale: 1.12, filter: 'blur(18px) brightness(0.25)', opacity: 0.85 }
            }
            transition={{ duration: 0.6, delay: 0, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>

        {/* Theme-driven directional scrim */}
        <div className="siena-hero-overlay" />
      </div>

      {/* 0.4s - 0.9s: Glowing horizontal lime-white light-sweep beam */}
      {isEntering && (
        <motion.div
          className="hero-light-sweep"
          aria-hidden="true"
          initial={{ scaleX: 0.04, opacity: 0 }}
          animate={{ scaleX: [0.04, 1.05, 1.25], opacity: [0, 0.95, 0] }}
          transition={{
            duration: 0.5,
            delay: 0.4,
            times: [0, 0.35, 1],
            ease: [0.16, 1, 0.3, 1],
          }}
        />
      )}

      {/* Hero Foreground UI Layer */}
      <div className="siena-hero-ui">
        {/* 0.7s - 1.2s: Masked Heading Slide-Up + Arif J #E2F163 Pulse */}
        <div className="siena-hero-name-block" ref={parallaxNameRef}>
          <h1 className="siena-hero-name">
            <span className="siena-name-mask">
              <motion.span
                className="siena-name-line"
                initial={
                  isSettled
                    ? { y: 0, opacity: 1, filter: 'blur(0px)' }
                    : { y: 30, opacity: 0, filter: 'blur(8px)' }
                }
                animate={
                  isRevealed
                    ? { y: 0, opacity: 1, filter: 'blur(0px)' }
                    : { y: 30, opacity: 0, filter: 'blur(8px)' }
                }
                transition={{ duration: 0.42, delay: isEntering ? 0.7 : 0, ease: [0.16, 1, 0.3, 1] }}
              >
                Mohamed
              </motion.span>
            </span>

            <span className="siena-name-mask">
              <motion.span
                className={`siena-name-line siena-name-accent ${
                  isEntering ? 'is-glow-pulsing' : ''
                }`}
                initial={
                  isSettled
                    ? { y: 0, opacity: 1, filter: 'blur(0px)' }
                    : { y: 30, opacity: 0, filter: 'blur(8px)' }
                }
                animate={
                  isRevealed
                    ? { y: 0, opacity: 1, filter: 'blur(0px)' }
                    : { y: 30, opacity: 0, filter: 'blur(8px)' }
                }
                transition={{ duration: 0.42, delay: isEntering ? 0.78 : 0, ease: [0.16, 1, 0.3, 1] }}
              >
                Arif J
              </motion.span>
            </span>
          </h1>
        </div>

        {/* Bottom Left Corner: Tagline (1.1s - 1.5s) + CTAs (1.3s - 1.8s) */}
        <div className="siena-hero-bottom-left" ref={parallaxBottomRef}>
          <motion.p
            className="siena-hero-tagline"
            initial={isSettled ? { y: 0, opacity: 1 } : { y: 12, opacity: 0 }}
            animate={isRevealed ? { y: 0, opacity: 1 } : { y: 12, opacity: 0 }}
            transition={{ duration: 0.4, delay: isEntering ? 1.1 : 0, ease: [0.16, 1, 0.3, 1] }}
          >
            {portfolio.identity.tagline}
          </motion.p>

          <div className="siena-hero-actions">
            <motion.a
              className="siena-btn-primary magnetic-btn"
              href="#projects"
              onClick={navigateToProjects}
              data-magnetic
              data-cursor="WORK"
              initial={isSettled ? { scale: 1, opacity: 1 } : { scale: 0.92, opacity: 0 }}
              animate={isRevealed ? { scale: 1, opacity: 1 } : { scale: 0.92, opacity: 0 }}
              transition={{ duration: 0.4, delay: isEntering ? 1.3 : 0, ease: [0.16, 1, 0.3, 1] }}
            >
              <span>Explore Works</span>
              <ArrowRight size={17} />
            </motion.a>

            <motion.a
              className="siena-btn-secondary magnetic-btn"
              href={portfolio.identity.resume}
              target="_blank"
              rel="noreferrer"
              data-magnetic
              data-cursor="PDF"
              initial={isSettled ? { scale: 1, opacity: 1 } : { scale: 0.92, opacity: 0 }}
              animate={isRevealed ? { scale: 1, opacity: 1 } : { scale: 0.92, opacity: 0 }}
              transition={{ duration: 0.4, delay: isEntering ? 1.42 : 0, ease: [0.16, 1, 0.3, 1] }}
            >
              <Download size={17} />
              <span>Resume</span>
            </motion.a>
          </div>
        </div>
      </div>
    </section>
  );
}
