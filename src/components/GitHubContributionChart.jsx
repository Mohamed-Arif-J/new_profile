import { useState, useEffect, useMemo, useRef } from 'react';
import { GitCommit, Flame, Calendar, Sparkles, CheckCircle2 } from 'lucide-react';
import bundledContributions from '../data/github-contributions.json';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_LABELS = [
  { label: '', row: 0 },
  { label: 'Mon', row: 1 },
  { label: '', row: 2 },
  { label: 'Wed', row: 3 },
  { label: '', row: 4 },
  { label: 'Fri', row: 5 },
  { label: '', row: 6 },
];

/** Deterministic pseudo-random helper so particles scatter consistently from both sides */
function seededRand(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function computeYearData(year, rawData) {
  const allDays = (rawData?.contributions || []).filter((c) =>
    c.date.startsWith(String(year)),
  );

  if (!allDays.length) {
    return {
      year,
      weeks: [],
      months: [],
      totalCount: 0,
      activeDays: 0,
      maxStreak: 0,
    };
  }

  let totalCount = 0;
  let activeDays = 0;
  let maxStreak = 0;
  let currentStreak = 0;

  for (const day of allDays) {
    totalCount += day.count || 0;
    if ((day.count || 0) > 0) {
      activeDays++;
      currentStreak++;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }

  // Standard 7-row Sunday-Saturday calendar alignment
  const [firstY, firstM, firstD] = allDays[0].date.split('-').map(Number);
  const firstDate = new Date(Date.UTC(firstY, firstM - 1, firstD));
  const startDay = firstDate.getUTCDay();

  const weeks = [];
  let currentWeek = [];

  for (let i = 0; i < startDay; i++) {
    currentWeek.push(null);
  }

  for (const day of allDays) {
    currentWeek.push({
      date: day.date,
      count: day.count || 0,
      level: day.level ?? (day.count > 0 ? 1 : 0),
    });

    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  }

  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push(null);
    }
    weeks.push(currentWeek);
  }

  const months = [];
  let lastMonth = -1;

  weeks.forEach((week, wIdx) => {
    const firstValidDay = week.find((d) => d !== null);
    if (firstValidDay) {
      const [, mStr] = firstValidDay.date.split('-');
      const mIdx = Number(mStr) - 1;
      if (mIdx !== lastMonth) {
        months.push({
          month: MONTH_NAMES[mIdx],
          col: wIdx,
        });
        lastMonth = mIdx;
      }
    }
  });

  return {
    year,
    weeks,
    months,
    totalCount: rawData?.total?.[year] ?? totalCount,
    activeDays,
    maxStreak,
  };
}

export default function GitHubContributionChart() {
  const [contributionData, setContributionData] = useState(bundledContributions);
  const [selectedYear, setSelectedYear] = useState(2026);
  const [isAssembled, setIsAssembled] = useState(false);
  const [animCycle, setAnimCycle] = useState(0);
  const containerRef = useRef(null);

  // Background fetch live data from public GitHub contributions API
  useEffect(() => {
    let isMounted = true;
    fetch(`https://github-contributions-api.jogruber.de/v4/Mohamed-Arif-J?y=all&t=${Date.now()}`, {
      cache: 'no-store',
    })
      .then((res) => {
        if (!res.ok) throw new Error('API fetch failed');
        return res.json();
      })
      .then((data) => {
        if (isMounted && data?.contributions?.length) {
          setContributionData(data);
        }
      })
      .catch(() => {
        // Silently keep using bundled data
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Trigger hero-like particle fly-in when scrolled into view
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      setIsAssembled(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsAssembled(true);
          }
        });
      },
      { threshold: 0.16 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Replay smooth side-flying particle assembly when switching year
  const handleYearChange = (yr) => {
    if (yr === selectedYear) return;
    setIsAssembled(false);
    setSelectedYear(yr);
    setAnimCycle((c) => c + 1);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsAssembled(true);
      });
    });
  };

  const years = useMemo(() => {
    const rawYears = Object.keys(contributionData?.total || {}).map(Number);
    return rawYears.length ? rawYears.sort((a, b) => b - a) : [2026, 2025, 2024];
  }, [contributionData]);

  const currentData = useMemo(() => {
    return computeYearData(selectedYear, contributionData);
  }, [selectedYear, contributionData]);

  const weekCount = Math.max(1, currentData.weeks.length);

  return (
    <div
      ref={containerRef}
      className={`gh-chart-container ${isAssembled ? 'is-assembled' : ''}`}
    >
      {/* Chart Header */}
      <div className="gh-chart-header">
        <div className="gh-chart-title-wrap">
          <GitCommit size={18} className="gh-chart-icon" />
          <h4>GitHub Contributions</h4>
          <span className="gh-verified-tag">
            <CheckCircle2 size={13} />
            Verified @Mohamed-Arif-J
          </span>
        </div>
        <span className="gh-chart-total-pill">
          <Sparkles size={13} />
          <strong>{currentData.totalCount}</strong> contributions in {selectedYear}
        </span>
      </div>

      {/* Real Metrics Banner */}
      <div className="gh-chart-metrics">
        <div className="gh-metric-item">
          <span className="gh-metric-label">Year Total</span>
          <span className="gh-metric-value">{currentData.totalCount} contributions</span>
        </div>
        <div className="gh-metric-item">
          <span className="gh-metric-label">Active Days</span>
          <span className="gh-metric-value">
            <Calendar size={13} /> {currentData.activeDays} days
          </span>
        </div>
        <div className="gh-metric-item">
          <span className="gh-metric-label">Max Streak</span>
          <span className="gh-metric-value">
            <Flame size={13} className="streak-flame" /> {currentData.maxStreak} days
          </span>
        </div>
      </div>

      {/* Responsive Heatmap Wrapper */}
      <div className="gh-heatmap-scroll" data-lenis-prevent="true">
        <div className="gh-heatmap-inner">
          {/* Months header proportionally aligned across columns */}
          <div className="gh-months-row-rel">
            {currentData.months.map(({ month, col }) => (
              <span
                key={`${month}-${col}`}
                className="gh-month-label"
                style={{ left: `calc(28px + (100% - 28px) * ${(col / weekCount).toFixed(4)})` }}
              >
                {month}
              </span>
            ))}
          </div>

          <div className="gh-grid-body">
            {/* Day of week labels */}
            <div className="gh-days-col" aria-hidden="true">
              {DAY_LABELS.map((d, idx) => (
                <span key={idx} className="gh-day-label">
                  {d.label}
                </span>
              ))}
            </div>

            {/* Commit Particle Matrix (no click/hover popup) */}
            <div
              key={`${selectedYear}-${animCycle}`}
              className="gh-matrix"
              style={{ '--gh-weeks': weekCount }}
              aria-label={`GitHub contributions chart for ${selectedYear}`}
            >
              {currentData.weeks.map((week, wIdx) => (
                <div key={wIdx} className="gh-matrix-col">
                  {week.map((day, dIdx) => {
                    if (!day) {
                      return <div key={dIdx} className="gh-cell gh-cell-empty" aria-hidden="true" />;
                    }

                    // Hero-style side-flying trajectory: cells fly in from left/right sides & arrange
                    const seed = wIdx * 7 + dIdx + 1 + selectedYear;
                    const r1 = seededRand(seed);
                    const r2 = seededRand(seed + 137.5);
                    const r3 = seededRand(seed + 291.7);
                    const isRightSide = wIdx >= weekCount / 2;
                    const sideSign = isRightSide ? 1 : -1;
                    const distX = 90 + r1 * 190;
                    const driftY = (r2 - 0.5) * 90;
                    const rot = (r3 - 0.5) * 65;
                    // Stagger from center edges smoothly outward
                    const distFromEdge = isRightSide ? weekCount - wIdx : wIdx;
                    const delayMs = Math.round(distFromEdge * 14 + r2 * 220);

                    return (
                      <div
                        key={dIdx}
                        className={`gh-cell gh-particle-cell gh-level-${day.level}`}
                        style={{
                          '--fly-x': `${(sideSign * distX).toFixed(0)}px`,
                          '--fly-y': `${driftY.toFixed(0)}px`,
                          '--fly-rot': `${rot.toFixed(1)}deg`,
                          '--fly-delay': `${delayMs}ms`,
                        }}
                        aria-hidden="true"
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Legend */}
          <div className="gh-legend-row" aria-hidden="true">
            <span className="gh-legend-text">Less</span>
            <div className="gh-cell gh-level-0" />
            <div className="gh-cell gh-level-1" />
            <div className="gh-cell gh-level-2" />
            <div className="gh-cell gh-level-3" />
            <div className="gh-cell gh-level-4" />
            <span className="gh-legend-text">More</span>
          </div>
        </div>
      </div>

      {/* Year Switcher Buttons */}
      <div className="gh-year-buttons">
        <span className="gh-year-prompt">Select Year:</span>
        <div className="gh-year-tabs">
          {years.map((yr) => (
            <button
              type="button"
              key={yr}
              className={`gh-year-btn ${selectedYear === yr ? 'is-active' : ''}`}
              onClick={() => handleYearChange(yr)}
            >
              {yr}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
