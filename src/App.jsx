import { useState, useEffect, useRef } from "react";

const INHALE = 5500;
const EXHALE = 5500;
const CYCLE = INHALE + EXHALE;
const R = 140;
const CX = 160;
const CY = 160;

function arcPath(startFrac, endFrac) {
  if (endFrac <= startFrac + 0.0001) return "";
  const a1 = startFrac * 2 * Math.PI - Math.PI / 2;
  const a2 = endFrac * 2 * Math.PI - Math.PI / 2;
  const x1 = CX + R * Math.cos(a1);
  const y1 = CY + R * Math.sin(a1);
  const x2 = CX + R * Math.cos(a2);
  const y2 = CY + R * Math.sin(a2);
  const large = endFrac - startFrac > 0.5 ? 1 : 0;
  return `M ${x1.toFixed(3)} ${y1.toFixed(3)} A ${R} ${R} 0 ${large} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`;
}

export default function App() {
  const [isRunning, setIsRunning] = useState(false);
  const [phase, setPhase] = useState("inhale");
  const [progress, setProgress] = useState(0);
  const [cycles, setCycles] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);

  const startTimeRef = useRef(null);
  const rafRef = useRef(null);
  const isRunningRef = useRef(false);
  const mutedRef = useRef(false);
  const prevPhaseRef = useRef(null);

  const ctxRef = useRef(null);
  const masterGainRef = useRef(null);
  const forestGainRef = useRef(null);
  const birdTimerRef = useRef(null);
  const lastGongRef = useRef(0);

  useEffect(() => { isRunningRef.current = isRunning; }, [isRunning]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);

  // ── AUDIO INIT ────────────────────────────────────────────────
  const initAudio = () => {
    if (ctxRef.current) return ctxRef.current;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctxRef.current = ctx;

    const master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);
    masterGainRef.current = master;

    // ── Pink noise forest wind ──
    const sr = ctx.sampleRate;
    const buf = ctx.createBuffer(2, sr * 8, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886*b0 + w*0.0555179;
        b1 = 0.99332*b1 + w*0.0750759;
        b2 = 0.96900*b2 + w*0.1538520;
        b3 = 0.86650*b3 + w*0.3104856;
        b4 = 0.55000*b4 + w*0.5329522;
        b5 =-0.76160*b5 + w*0.0168980;
        d[i] = (b0+b1+b2+b3+b4+b5+w*0.5362)*0.11;
      }
    }
    const noiseNode = ctx.createBufferSource();
    noiseNode.buffer = buf;
    noiseNode.loop = true;

    const wf1 = ctx.createBiquadFilter();
    wf1.type = "bandpass"; wf1.frequency.value = 380; wf1.Q.value = 0.35;
    const wf2 = ctx.createBiquadFilter();
    wf2.type = "lowpass"; wf2.frequency.value = 800;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.065;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.035;
    lfo.connect(lfoG);

    const forestGain = ctx.createGain();
    forestGain.gain.value = 0;
    lfoG.connect(forestGain.gain);
    noiseNode.connect(wf1); wf1.connect(wf2); wf2.connect(forestGain);
    forestGain.connect(master);
    noiseNode.start(); lfo.start();
    forestGainRef.current = forestGain;

    return ctx;
  };

  // ── BREATH SOUNDS ─────────────────────────────────────────────
  // Creates a realistic breath whoosh using filtered noise + formant shaping
  const playBreath = (type) => {
    const ctx = ctxRef.current;
    if (!ctx || mutedRef.current) return;
    const master = masterGainRef.current;
    const now = ctx.currentTime;
    const dur = 4.8; // slightly shorter than phase so it doesn't overlap

    // White noise source for breath texture
    const sr = ctx.sampleRate;
    const bufLen = Math.ceil(sr * (dur + 0.2));
    const breathBuf = ctx.createBuffer(1, bufLen, sr);
    const bd = breathBuf.getChannelData(0);
    for (let i = 0; i < bd.length; i++) bd[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = breathBuf;

    // Bandpass shaped to mimic nasal/throat airflow
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.Q.value = 1.2;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = "bandpass";
    bp2.Q.value = 2.5;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;

    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0, now);

    if (type === "inhale") {
      // Inhale: frequency rises slightly (nose pulling air in), soft attack
      bp1.frequency.setValueAtTime(900, now);
      bp1.frequency.linearRampToValueAtTime(1400, now + dur);
      bp2.frequency.setValueAtTime(2200, now);
      bp2.frequency.linearRampToValueAtTime(2800, now + dur);
      // Amplitude envelope: slow rise, hold, fade
      breathGain.gain.linearRampToValueAtTime(0.0, now + 0.05);
      breathGain.gain.linearRampToValueAtTime(0.11, now + 0.7);
      breathGain.gain.linearRampToValueAtTime(0.14, now + dur * 0.6);
      breathGain.gain.linearRampToValueAtTime(0.06, now + dur - 0.4);
      breathGain.gain.linearRampToValueAtTime(0.0, now + dur);
    } else {
      // Exhale: frequency drops (air releasing through mouth), slightly fuller
      bp1.frequency.setValueAtTime(1300, now);
      bp1.frequency.linearRampToValueAtTime(700, now + dur);
      bp2.frequency.setValueAtTime(2600, now);
      bp2.frequency.linearRampToValueAtTime(1800, now + dur);
      // Amplitude: quicker attack, longer tail (natural sigh shape)
      breathGain.gain.linearRampToValueAtTime(0.0, now + 0.03);
      breathGain.gain.linearRampToValueAtTime(0.15, now + 0.4);
      breathGain.gain.linearRampToValueAtTime(0.12, now + dur * 0.5);
      breathGain.gain.linearRampToValueAtTime(0.04, now + dur - 0.3);
      breathGain.gain.linearRampToValueAtTime(0.0, now + dur);
    }

    // Soft reverb via feedback delay
    const delay = ctx.createDelay(0.25);
    delay.delayTime.value = 0.14;
    const fbGain = ctx.createGain();
    fbGain.gain.value = 0.18;

    src.connect(bp1); bp1.connect(bp2); bp2.connect(lp); lp.connect(breathGain);
    breathGain.connect(master);
    breathGain.connect(delay);
    delay.connect(fbGain); fbGain.connect(delay); fbGain.connect(master);

    src.start(now);
    src.stop(now + dur + 0.1);
  };

  // ── BIRDS ─────────────────────────────────────────────────────
  const scheduleBird = (ctx, master) => {
    // Fully random delay between appearances: 2–7 seconds
    const delay = 5000 + Math.random() * 10000;
    birdTimerRef.current = setTimeout(() => {
      if (!isRunningRef.current) { scheduleBird(ctx, master); return; }
      const now = ctx.currentTime;
      const vol = mutedRef.current ? 0 : 1;

      // ── 6 distinct bird species, each with own voice profile ──
      const species = [
        {
          // Robin: bright rapid trill, high freq
          name: "robin",
          baseF: () => 3200 + Math.random() * 800,
          numChirps: () => 4 + Math.floor(Math.random() * 9),
          gap: () => 0.06 + Math.random() * 0.08,
          chirpDur: () => 0.07 + Math.random() * 0.06,
          freqShape: (f, dur) => [f, f * (1.08 + Math.random()*0.14), f * (0.94 + Math.random()*0.08)],
          gain: () => 0.055 + Math.random() * 0.025,
          oscType: "sine",
        },
        {
          // Blackbird: slow melodic phrases, medium freq
          name: "blackbird",
          baseF: () => 1800 + Math.random() * 700,
          numChirps: () => 2 + Math.floor(Math.random() * 5),
          gap: () => 0.18 + Math.random() * 0.22,
          chirpDur: () => 0.18 + Math.random() * 0.14,
          freqShape: (f, dur) => [f * (0.92+Math.random()*0.1), f * (1.15+Math.random()*0.15), f * (1.0+Math.random()*0.05)],
          gain: () => 0.07 + Math.random() * 0.03,
          oscType: "sine",
        },
        {
          // Wren: loud machine-gun trill, very fast
          name: "wren",
          baseF: () => 3800 + Math.random() * 1200,
          numChirps: () => 8 + Math.floor(Math.random() * 8),
          gap: () => 0.04 + Math.random() * 0.04,
          chirpDur: () => 0.04 + Math.random() * 0.03,
          freqShape: (f, dur) => [f, f * (1.12+Math.random()*0.10), f * (0.96+Math.random()*0.06)],
          gain: () => 0.06 + Math.random() * 0.02,
          oscType: "triangle",
        },
        {
          // Wood pigeon: low coo, slow, few notes
          name: "pigeon",
          baseF: () => 380 + Math.random() * 120,
          numChirps: () => 2 + Math.floor(Math.random() * 3),
          gap: () => 0.35 + Math.random() * 0.4,
          chirpDur: () => 0.28 + Math.random() * 0.20,
          freqShape: (f, dur) => [f, f * (1.04+Math.random()*0.04), f * (0.97+Math.random()*0.04)],
          gain: () => 0.09 + Math.random() * 0.04,
          oscType: "sine",
        },
        {
          // Chiffchaff: two-note repeating call
          name: "chiffchaff",
          baseF: () => 2600 + Math.random() * 400,
          numChirps: () => 4 + Math.floor(Math.random() * 8),
          gap: () => 0.22 + Math.random() * 0.12,
          chirpDur: () => 0.09 + Math.random() * 0.05,
          freqShape: (f, dur) => [f, f * (i => i%2===0 ? 1.0 : 0.88)(Math.random()), f],
          gain: () => 0.055 + Math.random() * 0.02,
          oscType: "sine",
        },
        {
          // Great tit: two-tone see-saw call
          name: "greattit",
          baseF: () => 2000 + Math.random() * 500,
          numChirps: () => 3 + Math.floor(Math.random() * 6),
          gap: () => 0.28 + Math.random() * 0.18,
          chirpDur: () => 0.12 + Math.random() * 0.08,
          freqShape: (f, dur) => [f * (1.15+Math.random()*0.08), f * (0.86+Math.random()*0.06), f],
          gain: () => 0.065 + Math.random() * 0.025,
          oscType: "sine",
        },
      ];

      // Pick 1–3 birds to call simultaneously (often just 1)
      const numBirds = Math.random() < 0.55 ? 1 : Math.random() < 0.7 ? 2 : 3;
      const chosen = [...species].sort(() => Math.random()-0.5).slice(0, numBirds);

      chosen.forEach((sp, birdIdx) => {
        const startOffset = birdIdx * (0.2 + Math.random() * 1.0);
        const numChirps = sp.numChirps();
        const baseF = sp.baseF();
        const gain = sp.gain();
        let cursor = now + startOffset;

        for (let i = 0; i < numChirps; i++) {
          const chirpDur = sp.chirpDur();
          const gap = sp.gap();
          const f0 = baseF * (0.93 + Math.random() * 0.14);
          const [fa, fb, fc] = sp.freqShape(f0, chirpDur);

          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = sp.oscType;
          osc.frequency.setValueAtTime(fa, cursor);
          osc.frequency.linearRampToValueAtTime(fb, cursor + chirpDur * 0.45);
          osc.frequency.linearRampToValueAtTime(fc, cursor + chirpDur);
          g.gain.setValueAtTime(0, cursor);
          g.gain.linearRampToValueAtTime(vol * gain, cursor + Math.min(0.018, chirpDur * 0.2));
          g.gain.setValueAtTime(vol * gain, cursor + chirpDur * 0.65);
          g.gain.linearRampToValueAtTime(0, cursor + chirpDur + 0.03);
          osc.connect(g); g.connect(master);
          osc.start(cursor); osc.stop(cursor + chirpDur + 0.06);

          // Random micro-variation between chirps
          cursor += chirpDur + gap + (Math.random() * gap * 0.4);
        }
      });

      scheduleBird(ctx, master);
    }, delay);
  };

  // ── GONG ─────────────────────────────────────────────────────
  const playGong = () => {
    const ctx = ctxRef.current;
    if (!ctx || mutedRef.current) return;
    const master = masterGainRef.current;
    const now = ctx.currentTime;

    // Layered partials for a realistic bowl/gong tone
    const partials = [
      { freq: 110,  gain: 0.38, decay: 8.0 },
      { freq: 220,  gain: 0.22, decay: 5.5 },
      { freq: 293,  gain: 0.14, decay: 4.0 },
      { freq: 440,  gain: 0.09, decay: 2.8 },
      { freq: 550,  gain: 0.05, decay: 1.8 },
    ];

    partials.forEach(({ freq, gain, decay }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      // Slight pitch droop for authenticity
      osc.frequency.setValueAtTime(freq * 1.012, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.3);
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g); g.connect(master);
      osc.start(now); osc.stop(now + decay + 0.1);
    });
  };

  // ── PHASE CHANGE → BREATH SOUND ──────────────────────────────
  useEffect(() => {
    if (!isRunning) return;
    if (phase === prevPhaseRef.current) return;
    prevPhaseRef.current = phase;
    playBreath(phase);
  }, [phase, isRunning]);

  // ── START / STOP ──────────────────────────────────────────────
  useEffect(() => {
    if (isRunning) {
      const ctx = initAudio();
      if (ctx.state === "suspended") ctx.resume();
      // Play breath immediately on start so sound begins at second 0
      setTimeout(() => playBreath(phase), 80);
      prevPhaseRef.current = phase;
      const fg = forestGainRef.current;
      if (fg) {
        fg.gain.cancelScheduledValues(ctx.currentTime);
        fg.gain.setValueAtTime(fg.gain.value, ctx.currentTime);
        fg.gain.linearRampToValueAtTime(muted ? 0 : 0.20, ctx.currentTime + 2.5);
      }
      clearTimeout(birdTimerRef.current);
      scheduleBird(ctx, masterGainRef.current);
    } else {
      if (ctxRef.current && forestGainRef.current) {
        const ctx = ctxRef.current;
        const fg = forestGainRef.current;
        fg.gain.cancelScheduledValues(ctx.currentTime);
        fg.gain.setValueAtTime(fg.gain.value, ctx.currentTime);
        fg.gain.linearRampToValueAtTime(0, ctx.currentTime + 2);
      }
      clearTimeout(birdTimerRef.current);
    }
  }, [isRunning]);

  // ── MUTE ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!masterGainRef.current || !ctxRef.current) return;
    const ctx = ctxRef.current;
    const now = ctx.currentTime;
    masterGainRef.current.gain.cancelScheduledValues(now);
    masterGainRef.current.gain.setValueAtTime(masterGainRef.current.gain.value, now);
    masterGainRef.current.gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.4);
  }, [muted]);

  // ── ANIMATION LOOP ────────────────────────────────────────────
  useEffect(() => {
    if (!isRunning) { cancelAnimationFrame(rafRef.current); return; }
    startTimeRef.current = performance.now() - elapsed;
    const tick = (now) => {
      const total = now - startTimeRef.current;
      const t = total % CYCLE;
      setElapsed(total);
      setPhase(t < INHALE ? "inhale" : "exhale");
      setProgress(t < INHALE ? t / INHALE : (t - INHALE) / EXHALE);
      setCycles(Math.floor(total / CYCLE));
      // Gong every 5 minutes
      const fiveMin = 5 * 60 * 1000;
      const gongCount = Math.floor(total / fiveMin);
      if (gongCount > lastGongRef.current) {
        lastGongRef.current = gongCount;
        playGong();
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isRunning]);

  const handleToggle = () => setIsRunning(v => !v);
  const handleReset = () => {
    setIsRunning(false);
    setPhase("inhale"); setProgress(0); setCycles(0); setElapsed(0);
    prevPhaseRef.current = null;
    lastGongRef.current = 0;
  };

  const scale = phase === "inhale" ? 0.52 + progress * 0.48 : 1 - progress * 0.48;
  const remaining = ((1 - progress) * 5.5).toFixed(1);
  const phaseLabel = phase === "inhale" ? "Einatmen" : "Ausatmen";
  const INHALE_COLOR = "#5cd17a";
  const EXHALE_COLOR = "#d4a84a";
  const phaseColor = phase === "inhale" ? INHALE_COLOR : EXHALE_COLOR;
  const phaseGlow = phase === "inhale" ? "rgba(92,209,122,0.45)" : "rgba(212,168,74,0.45)";

  const totalSeconds = Math.floor(elapsed / 1000);
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");

  const N = 20;
  const segments = [];
  if (progress > 0.002) {
    for (let i = 0; i < N; i++) {
      segments.push({
        segStart: (i / N) * progress,
        segEnd: ((i + 1) / N) * progress,
        opacity: 0.07 + (i / (N - 1)) * 0.93,
      });
    }
  }
  const tipAngle = progress * 2 * Math.PI - Math.PI / 2;
  const tipX = CX + R * Math.cos(tipAngle);
  const tipY = CY + R * Math.sin(tipAngle);

  const fireflies = [...Array(22)].map((_, i) => ({
    left: `${(i * 43 + 17) % 100}%`,
    top: `${(i * 61 + 11) % 100}%`,
    size: i % 4 === 0 ? 2.5 : 1.5,
    opacity: 0.12 + (i % 6) * 0.06,
    color: i % 3 === 0 ? "#a8e8b0" : i % 3 === 1 ? "#c8d890" : "#90d8b0",
  }));

  return (
    <div style={{
      minHeight: "100vh",
      background: "radial-gradient(ellipse at 40% 60%, #0c2415 0%, #06140a 55%, #030808 100%)",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      fontFamily: "'Georgia', 'Times New Roman', serif",
      overflow: "hidden", position: "relative", userSelect: "none",
    }}>
      <div style={{
        position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none",
        background: "radial-gradient(ellipse at 20% 80%, rgba(30,80,30,0.18) 0%, transparent 60%), radial-gradient(ellipse at 80% 20%, rgba(20,60,30,0.14) 0%, transparent 50%)",
      }} />

      {fireflies.map((f, i) => (
        <div key={i} style={{
          position: "absolute", width: f.size, height: f.size,
          borderRadius: "50%", background: f.color,
          boxShadow: `0 0 ${f.size * 3}px ${f.color}`,
          left: f.left, top: f.top, opacity: f.opacity,
        }} />
      ))}

      <button onClick={() => setMuted(v => !v)} style={{
        position: "absolute", top: 20, right: 20,
        background: "rgba(255,255,255,0.05)",
        border: "1px solid rgba(150,220,150,0.2)",
        borderRadius: 50, width: 38, height: 38,
        color: muted ? "rgba(180,220,180,0.3)" : "rgba(180,220,180,0.7)",
        fontSize: 16, cursor: "pointer",
        display: "flex", alignItems: "center", justifyContent: "center",
        transition: "all 0.2s", zIndex: 10,
      }}>
        {muted ? "🔇" : "🔊"}
      </button>

      <div style={{ textAlign: "center", marginBottom: 32, zIndex: 1 }}>
        <h1 style={{
          fontSize: 26, fontWeight: 400, color: "#c8e8d0",
          margin: 0, letterSpacing: "0.06em",
        }}>Resonantes Atmen</h1>
      </div>

      <div style={{ position: "relative", width: 320, height: 320, zIndex: 1 }}>
        <svg style={{ position: "absolute", inset: 0 }} width="320" height="320" viewBox="0 0 320 320">
          <defs>
            <filter id="glow" x="-200%" y="-200%" width="500%" height="500%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <circle cx={CX} cy={CY} r={R} fill="none" stroke="rgba(150,210,150,0.07)" strokeWidth="7" />
          {segments.map(({ segStart, segEnd, opacity }, i) => (
            <path key={i} d={arcPath(segStart, segEnd)} fill="none"
              stroke={phaseColor} strokeWidth="7" strokeLinecap="butt" opacity={opacity} />
          ))}
          {isRunning && progress > 0.01 && (
            <circle cx={tipX} cy={tipY} r="6" fill={phaseColor} filter="url(#glow)" />
          )}
        </svg>

        <div style={{
          position: "absolute", inset: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <div style={{
            width: 218, height: 218, borderRadius: "50%",
            background: phase === "inhale"
              ? "radial-gradient(circle at 38% 33%, #7ae8a0 0%, #1d7040 42%, #082a14 100%)"
              : "radial-gradient(circle at 38% 33%, #f0cc80 0%, #a07020 42%, #3d2808 100%)",
            boxShadow: `0 0 ${28 + scale * 65}px ${phaseGlow}, inset 0 0 40px rgba(0,0,0,0.55)`,
            transform: `scale(${scale})`,
            transition: "transform 0.04s linear, background 0.7s ease",
            display: "flex", alignItems: "center",
            justifyContent: "center", flexDirection: "column", gap: 4,
          }}>
            {isRunning && (
              <div style={{
                color: "white", fontSize: 52, fontWeight: 300,
                fontVariantNumeric: "tabular-nums", lineHeight: 1,
                letterSpacing: "-0.02em",
              }}>
                {remaining}
                <span style={{ fontSize: 20, opacity: 0.6, marginLeft: 2 }}>s</span>
              </div>
            )}
            {!isRunning && (
              <div style={{
                color: "rgba(255,255,255,0.3)", fontSize: 13,
                letterSpacing: "0.12em", marginTop: 4,
              }}>
                {elapsed === 0 ? "Bereit" : "Pause"}
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, marginTop: 18, zIndex: 1, alignItems: "center" }}>
        {[
          { label: "EINATMEN", color: INHALE_COLOR, active: phase === "inhale" },
          { label: "AUSATMEN", color: EXHALE_COLOR, active: phase === "exhale" },
        ].map(({ label, color, active }) => (
          <div key={label} style={{
            display: "flex", alignItems: "center", gap: 6,
            opacity: isRunning ? (active ? 1 : 0.28) : 0.38,
            transition: "opacity 0.5s",
          }}>
            <div style={{ width: 7, height: 7, borderRadius: "50%", background: color, boxShadow: `0 0 6px ${color}` }} />
            <span style={{ fontSize: 10, color, letterSpacing: "0.12em" }}>{label}</span>
          </div>
        ))}
      </div>

      <div style={{
        display: "flex", gap: 44, marginTop: 24, zIndex: 1,
        color: "rgba(170,215,175,0.5)", fontSize: 12, letterSpacing: "0.06em",
      }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 24, color: "#90d8a0", fontWeight: 300 }}>{cycles}</div>
          <div>Zyklen</div>
        </div>
        <div style={{ width: 1, background: "rgba(120,200,120,0.18)" }} />
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 24, color: "#90d8a0", fontWeight: 300, fontVariantNumeric: "tabular-nums" }}>
            {mins}:{secs}
          </div>
          <div>Dauer</div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, marginTop: 32, zIndex: 1 }}>
        <button onClick={handleToggle} style={{
          padding: "13px 38px", borderRadius: 50,
          border: `1px solid ${isRunning ? "rgba(100,190,100,0.25)" : "rgba(100,190,100,0.5)"}`,
          background: isRunning
            ? "rgba(60,140,70,0.12)"
            : "linear-gradient(135deg, rgba(70,160,80,0.2) 0%, rgba(60,130,65,0.08) 100%)",
          color: "#a0dca8", fontSize: 13, letterSpacing: "0.14em",
          cursor: "pointer", backdropFilter: "blur(8px)",
          transition: "all 0.2s ease", fontFamily: "inherit",
        }}>
          {isRunning ? "⏸  PAUSE" : elapsed === 0 ? "▶  STARTEN" : "▶  WEITER"}
        </button>
        {elapsed > 0 && (
          <button onClick={handleReset} style={{
            padding: "13px 22px", borderRadius: 50,
            border: "1px solid rgba(255,255,255,0.08)",
            background: "transparent", color: "rgba(160,215,160,0.32)",
            fontSize: 17, cursor: "pointer",
            transition: "all 0.2s ease", fontFamily: "inherit",
          }}>↺</button>
        )}
      </div>


    </div>
  );
}


