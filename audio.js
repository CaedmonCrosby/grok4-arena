/* Grok 4 Arena audio engine. Everything is synthesized: layered weapons, positional enemies,
   a convolution coliseum, a mastering chain, and an adaptive score that builds with the fight.
   create(ctx) works with a live AudioContext or an OfflineAudioContext (used by ?audiotest). */
(function () {
  const MIDI = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };
  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  const rr = function (a, b) { return a + Math.random() * (b - a); };

  function create(ctx, opts) {
    opts = opts || {};
    const E = {};
    const SR = ctx.sampleRate;
    const live = !opts.offline;

    // ---- helpers -----------------------------------------------------------------
    const gain = function (v) { const n = ctx.createGain(); n.gain.value = v; return n; };
    const bq = function (type, f, q) { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q !== undefined) n.Q.value = q; return n; };
    const stereo = function (p) { if (!ctx.createStereoPanner) return gain(1); const n = ctx.createStereoPanner(); n.pan.value = p; return n; };
    function osc(type, f, t0, t1) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t0);
      o.start(t0);
      o.stop(t1);
      return o;
    }
    function dist(k) {
      const s = ctx.createWaveShaper();
      const c = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
      s.curve = c;
      s.oversample = "2x";
      return s;
    }
    function pluck(g, t, peak, dur) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    function swell(g, t, peak, up, hold, down) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + up);
      g.gain.setValueAtTime(Math.max(0.0002, peak), t + up + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + up + hold + down);
    }

    // ---- buffers ------------------------------------------------------------------
    const noiseBuf = ctx.createBuffer(1, SR * 2, SR);
    (function () {
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    })();
    const pinkBuf = ctx.createBuffer(1, SR * 4, SR);
    (function () {
      const d = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    })();
    function noise(t0, dur, buf) {
      const s = ctx.createBufferSource();
      s.buffer = buf || noiseBuf;
      s.loop = true;
      s.start(t0, Math.random() * 1.2);
      s.stop(t0 + dur);
      return s;
    }
    // Coliseum impulse: early slap-backs off the stands, then a dense, darkening tail.
    function impulse(sec) {
      const n = Math.floor(SR * sec);
      const b = ctx.createBuffer(2, n, SR);
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < n; i++) {
          const t = i / SR;
          const k = 0.12 + 0.8 * Math.min(1, t / (sec * 0.7));
          lp += ((Math.random() * 2 - 1) - lp) * (1 - k);
          d[i] = lp * Math.pow(1 - i / n, 2.4) * (0.55 + 0.45 * Math.exp(-t * 3));
        }
        [0.021, 0.047, 0.083, 0.131, 0.19].forEach(function (tap, j) {
          const idx = Math.floor((tap + ch * 0.007 * (j + 1)) * SR);
          if (idx < n) d[idx] += (ch ? -1 : 1) * 0.5 / (j + 1);
        });
      }
      return b;
    }

    // ---- graph ----------------------------------------------------------------------
    const master = gain(0.7);
    const muffle = bq("lowpass", 20000, 0.5);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -11; comp.knee.value = 12; comp.ratio.value = 3.2; comp.attack.value = 0.004; comp.release.value = 0.16;
    const clip = dist(1.25);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.09;
    const outGain = gain(0.9);
    master.connect(muffle); muffle.connect(comp); comp.connect(clip); clip.connect(limiter); limiter.connect(outGain); outGain.connect(ctx.destination);

    const sfxBus = gain(1), musicDuck = gain(1), musicBus = gain(0.82), padBus = gain(1), ambBus = gain(0.9);
    sfxBus.connect(master);
    padBus.connect(musicBus); musicBus.connect(musicDuck); musicDuck.connect(master);
    ambBus.connect(master);
    const verb = ctx.createConvolver();
    verb.buffer = impulse(live ? 3.4 : 2.6);
    const verbIn = gain(1), verbOut = gain(0.5);
    const verbHp = bq("highpass", 180, 0.7);
    verbIn.connect(verbHp); verbHp.connect(verb); verb.connect(verbOut); verbOut.connect(master);
    function send(node, amt) { const s = gain(amt); node.connect(s); s.connect(verbIn); return s; }
    E.master = master; E.muffle = muffle;

    // 3D placement
    const L = ctx.listener;
    function setPos(p, x, y, z) {
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    }
    function spatial(x, y, z, ref, hrtf) {
      if (x === undefined || x === null) return sfxBus;
      const p = ctx.createPanner();
      p.panningModel = hrtf ? "HRTF" : "equalpower";
      p.distanceModel = "inverse";
      p.refDistance = ref || 4;
      p.rolloffFactor = 1.05;
      p.maxDistance = 120;
      setPos(p, x, y, z);
      p.connect(sfxBus);
      return p;
    }
    E.listen = function (px, py, pz, fx, fy, fz) {
      if (L.positionX) {
        L.positionX.value = px; L.positionY.value = py; L.positionZ.value = pz;
        L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz;
        L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
      } else { L.setPosition(px, py, pz); L.setOrientation(fx, fy, fz, 0, 1, 0); }
    };

    // ---- sidechain pump (the pad and bass duck on every kick) ----------------------------
    function pump(t, depth, rel) {
      padBus.gain.cancelScheduledValues(t);
      padBus.gain.setTargetAtTime(depth, t, 0.004);
      padBus.gain.setTargetAtTime(1, t + 0.035, rel / 3);
    }
    function duckMusic(t, depth, hold, rel) {
      musicDuck.gain.cancelScheduledValues(t);
      musicDuck.gain.setTargetAtTime(depth, t, 0.006);
      musicDuck.gain.setTargetAtTime(1, t + hold, rel / 3);
    }
    function dip(t, f, hold, rel) {
      muffle.frequency.cancelScheduledValues(t);
      muffle.frequency.setTargetAtTime(f, t, 0.01);
      muffle.frequency.setTargetAtTime(20000, t + hold, rel / 3);
    }

    // ================================ SFX =====================================================
    function shoot(t, dest, big) {
      const pj = rr(0.94, 1.07);
      const mix = gain(1);
      mix.connect(dest);
      let g = gain(1);
      const crack = noise(t, 0.08); const hp = bq("highpass", 2600, 0.7);
      crack.connect(hp); hp.connect(g); g.connect(mix); pluck(g, t, 0.5, 0.035);
      const b = osc("sawtooth", 920 * pj, t, t + 0.16); b.frequency.exponentialRampToValueAtTime(150 * pj, t + 0.11);
      const bp = bq("bandpass", 650, 1.1), d = dist(5); g = gain(1);
      b.connect(d); d.connect(bp); bp.connect(g); g.connect(mix); pluck(g, t, 0.3, 0.13);
      const th = osc("sine", 150 * pj, t, t + 0.25); th.frequency.exponentialRampToValueAtTime(46, t + 0.17);
      g = gain(1); th.connect(g); g.connect(mix); pluck(g, t, big ? 1 : 0.78, 0.2);
      const z = osc("square", 3100 * pj, t, t + 0.07); z.frequency.exponentialRampToValueAtTime(1100, t + 0.05);
      g = gain(1); z.connect(g); g.connect(mix); pluck(g, t, 0.06, 0.05);
      const tail = noise(t, 0.6); const lp = bq("lowpass", 1500, 0.6); g = gain(1);
      tail.connect(lp); lp.connect(g); pluck(g, t + 0.01, 0.35, 0.5); send(g, 1);
      g.connect(mix);
      mix.gain.value = 0.72;
    }
    function hit(t) {
      const pj = rr(0.96, 1.08);
      const o = osc("triangle", 1900 * pj, t, t + 0.12); o.frequency.exponentialRampToValueAtTime(2700 * pj, t + 0.03);
      const g = gain(1); o.connect(g); g.connect(sfxBus); pluck(g, t, 0.07, 0.08);
      const n = noise(t, 0.04), hp = bq("highpass", 4200), g2 = gain(1);
      n.connect(hp); hp.connect(g2); g2.connect(sfxBus); pluck(g2, t, 0.1, 0.025);
    }
    const SCALE = [0, 2, 4, 7, 9];
    function kill(t, dest, combo, big) {
      const step = Math.max(0, (combo || 1) - 1);
      const f = MIDI(72 + SCALE[step % 5] + 12 * Math.min(2, Math.floor(step / 5)));
      const mix = gain(big ? 1.3 : 0.85); mix.connect(dest);
      let g = gain(1);
      const n = noise(t, 0.2), bp = bq("bandpass", 1700, 0.9);
      n.connect(bp); bp.connect(g); g.connect(mix); pluck(g, t, 0.4, 0.11); send(g, 0.4);
      [1, 2.76, 5.4, 8.93].forEach(function (r, i) {
        const o = osc("sine", 420 * r * rr(0.98, 1.02), t, t + 0.4), gg = gain(1);
        o.connect(gg); gg.connect(mix); pluck(gg, t, 0.12 / (i + 1), 0.28 - i * 0.04);
      });
      const th = osc("sine", 160, t, t + 0.3); th.frequency.exponentialRampToValueAtTime(48, t + 0.2);
      g = gain(1); th.connect(g); g.connect(mix); pluck(g, t, big ? 0.9 : 0.5, 0.25);
      const d = osc("triangle", f, t + 0.03, t + 0.5); g = gain(1);
      d.connect(g); g.connect(mix); pluck(g, t + 0.03, 0.11, 0.4); send(g, 0.9);
      if (big) boomLayer(t, mix, 0.7);
    }
    function boomLayer(t, dest, amt) {
      const sub = osc("sine", 96, t, t + 1.6); sub.frequency.exponentialRampToValueAtTime(27, t + 1.2);
      let g = gain(1); sub.connect(g); g.connect(dest); pluck(g, t, 1.05 * amt, 1.5);
      const rum = noise(t, 1.5), lp = bq("lowpass", 2400, 0.8);
      lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(90, t + 1.1);
      g = gain(1); rum.connect(lp); lp.connect(g); g.connect(dest); pluck(g, t, 0.85 * amt, 1.3); send(g, 0.9);
      const sn = noise(t, 0.12), hp = bq("highpass", 1800); g = gain(1);
      sn.connect(hp); hp.connect(g); g.connect(dest); pluck(g, t, 0.9 * amt, 0.06);
      for (let i = 0; i < 12; i++) {
        const dt = 0.08 + Math.random() * 0.9, c = noise(t + dt, 0.05), cb = bq("bandpass", rr(900, 5200), 3); g = gain(1);
        c.connect(cb); cb.connect(g); g.connect(dest); pluck(g, t + dt, rr(0.05, 0.16) * amt, 0.04); send(g, 0.5);
      }
    }
    function boom(t, x, y, z, near) {
      const d = spatial(x, y, z, 7, true);
      const mix = gain(1); mix.connect(d);
      boomLayer(t, mix, 1);
      duckMusic(t, 0.35, 0.28, 0.9);
      if (near > 0.45) { dip(t, 900, 0.5, 1.6); tinnitus(t, 1.8 * near); }
    }
    function tinnitus(t, dur) {
      const o = osc("sine", 6900, t, t + dur), g = gain(1);
      o.connect(g); g.connect(sfxBus);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.018, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    function hurt(t, amt) {
      const th = osc("sine", 100, t, t + 0.4); th.frequency.exponentialRampToValueAtTime(36, t + 0.3);
      let g = gain(1); th.connect(g); g.connect(sfxBus); pluck(g, t, 0.9, 0.34);
      const n = noise(t, 0.3), lp = bq("lowpass", 700, 0.7); g = gain(1);
      n.connect(lp); lp.connect(g); g.connect(sfxBus); pluck(g, t, 0.5, 0.25);
      const s = osc("sawtooth", 118, t, t + 0.3), d = dist(8); g = gain(1);
      s.connect(d); d.connect(g); g.connect(sfxBus); pluck(g, t, 0.22, 0.22);
      dip(t, 1400, 0.16 + amt * 0.2, 0.7);
      duckMusic(t, 0.55, 0.12, 0.5);
    }
    function dash(t) {
      const n = noise(t, 0.4), bp = bq("bandpass", 260, 1.4), p = stereo(0), g = gain(1);
      bp.frequency.setValueAtTime(260, t); bp.frequency.exponentialRampToValueAtTime(4200, t + 0.12); bp.frequency.exponentialRampToValueAtTime(500, t + 0.3);
      if (p.pan) { p.pan.setValueAtTime(-0.7, t); p.pan.linearRampToValueAtTime(0.7, t + 0.28); }
      n.connect(bp); bp.connect(p); p.connect(g); g.connect(sfxBus); swell(g, t, 0.55, 0.08, 0.04, 0.2); send(g, 0.5);
      const o = osc("sine", 90, t, t + 0.3); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
      const g2 = gain(1); o.connect(g2); g2.connect(sfxBus); pluck(g2, t, 0.5, 0.25);
    }
    function cut(t) {
      const n = noise(t, 0.2), hp = bq("highpass", 3200), g = gain(1);
      n.connect(hp); hp.connect(g); g.connect(sfxBus); pluck(g, t, 0.28, 0.12);
      const o = osc("sawtooth", 900, t, t + 0.15); o.frequency.exponentialRampToValueAtTime(240, t + 0.1);
      const g2 = gain(1), bp = bq("bandpass", 1500, 2); o.connect(bp); bp.connect(g2); g2.connect(sfxBus); pluck(g2, t, 0.2, 0.1);
    }
    function zap(t, dest, kind) {
      const f0 = kind === "splitter" ? 2600 : 1900;
      const o = osc("sawtooth", f0, t, t + 0.25); o.frequency.exponentialRampToValueAtTime(220, t + 0.16);
      const bp = bq("bandpass", 1300, 1.5), g = gain(1), d = dist(3);
      o.connect(d); d.connect(bp); bp.connect(g); g.connect(dest); pluck(g, t, 0.34, 0.17); send(g, 0.55);
      if (kind === "splitter") {
        const c = osc("sine", 1568, t, t + 0.35), g2 = gain(1);
        c.connect(g2); g2.connect(dest); pluck(g2, t, 0.1, 0.3); send(g2, 0.8);
      }
    }
    function toss(t) {
      const o = osc("sine", 420, t, t + 0.4); o.frequency.exponentialRampToValueAtTime(980, t + 0.3);
      const g = gain(1); o.connect(g); g.connect(sfxBus); pluck(g, t, 0.14, 0.3);
      const c = noise(t, 0.05), hp = bq("highpass", 2500), g2 = gain(1);
      c.connect(hp); hp.connect(g2); g2.connect(sfxBus); pluck(g2, t, 0.2, 0.03);
    }
    function pick(t, type) {
      const base = type === "heal" ? 64 : type === "rapid" ? 72 : 69;
      [0, 4, 7, 12].forEach(function (s, i) {
        const tt = t + i * 0.055, o = osc(i % 2 ? "triangle" : "sine", MIDI(base + s), tt, tt + 0.6), g = gain(1);
        o.connect(g); g.connect(sfxBus); pluck(g, tt, 0.16, 0.45); send(g, 1);
      });
    }
    function brassStab(t, dest, root, len, amt) {
      [0, 7, 12, 16].forEach(function (s, i) {
        [-9, 0, 9].forEach(function (c) {
          const o = osc("sawtooth", MIDI(root + s), t, t + len + 0.4); o.detune.value = c;
          const lp = bq("lowpass", 300, 0.8), g = gain(1);
          lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(2600, t + len * 0.45);
          lp.frequency.exponentialRampToValueAtTime(500, t + len);
          o.connect(lp); lp.connect(g); g.connect(dest); swell(g, t, 0.06 * amt, len * 0.35, len * 0.2, len * 0.5); send(g, 0.5);
        });
      });
    }
    function taiko(t, dest, v) {
      const o = osc("sine", 128, t, t + 0.5); o.frequency.exponentialRampToValueAtTime(48, t + 0.28);
      let g = gain(1); o.connect(g); g.connect(dest); pluck(g, t, 0.95 * v, 0.42); send(g, 0.6);
      const n = noise(t, 0.1), bp = bq("bandpass", 700, 1.2); g = gain(1);
      n.connect(bp); bp.connect(g); g.connect(dest); pluck(g, t, 0.35 * v, 0.07);
      const sk = osc("triangle", 210, t, t + 0.2); sk.frequency.exponentialRampToValueAtTime(95, t + 0.14);
      g = gain(1); sk.connect(g); g.connect(dest); pluck(g, t, 0.4 * v, 0.14);
    }
    function wave(t) {
      brassStab(t, sfxBus, 50, 1.5, 1);
      taiko(t, sfxBus, 1); taiko(t + 0.42, sfxBus, 0.8); taiko(t + 0.84, sfxBus, 1.0);
      crowd(0.55, 2.4, t);
      duckMusic(t, 0.5, 0.6, 1.2);
    }
    function announce(t, big) {
      const sub = osc("sine", 62, t, t + 1.2); sub.frequency.exponentialRampToValueAtTime(38, t + 0.9);
      let g = gain(1); sub.connect(g); g.connect(sfxBus); pluck(g, t, big ? 0.95 : 0.7, 1.0);
      const n = noise(t - 0.0, 0.9), bp = bq("bandpass", 900, 0.7); g = gain(1);
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(6000, t + 0.5);
      n.connect(bp); bp.connect(g); g.connect(sfxBus); swell(g, t, 0.18, 0.5, 0.0, 0.4); send(g, 0.8);
      taiko(t + 0.5, sfxBus, 0.9);
      crowd(big ? 0.75 : 0.5, 2.8, t + 0.3);
      duckMusic(t, 0.55, 0.4, 0.9);
    }
    function growl(t, dest, f, len, amt) {
      const o = osc("sawtooth", f, t, t + len + 0.2), o2 = osc("square", f * 1.5, t, t + len + 0.2);
      const lfo = osc("sine", 13, t, t + len + 0.2), lg = gain(f * 0.08);
      lfo.connect(lg); lg.connect(o.frequency);
      const lp = bq("lowpass", 520, 2), g = gain(1), d = dist(6);
      o.connect(d); o2.connect(d); d.connect(lp); lp.connect(g); g.connect(dest);
      swell(g, t, 0.4 * amt, len * 0.4, len * 0.2, len * 0.4); send(g, 0.4);
      const n = noise(t, len), nb = bq("bandpass", 380, 1.5), ng = gain(1);
      n.connect(nb); nb.connect(ng); ng.connect(dest); swell(ng, t, 0.25 * amt, len * 0.4, len * 0.2, len * 0.4);
    }
    function screech(t, dest, f) {
      const o = osc("sawtooth", f, t, t + 0.3); o.frequency.exponentialRampToValueAtTime(f * 0.4, t + 0.22);
      const m = osc("square", 38, t, t + 0.3), mg = gain(f * 0.35); m.connect(mg); mg.connect(o.frequency);
      const bp = bq("bandpass", 1900, 2.2), g = gain(1);
      o.connect(bp); bp.connect(g); g.connect(dest); pluck(g, t, 0.32, 0.22); send(g, 0.4);
    }
    function horn(t, dest) {
      [-7, 0, 7].forEach(function (c, i) {
        const o = osc("sawtooth", 55 * (i === 2 ? 1.5 : 1), t, t + 2.4); o.detune.value = c * 3;
        const lp = bq("lowpass", 420, 1.2), g = gain(1);
        o.connect(lp); lp.connect(g); g.connect(dest); swell(g, t, 0.3, 0.45, 0.8, 1.0); send(g, 0.7);
      });
      boomLayer(t + 0.2, dest, 0.6);
    }
    function chitter(t, dest) {
      const n = 4 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n; i++) {
        const tt = t + i * rr(0.035, 0.06), ns = noise(tt, 0.03), bp = bq("bandpass", rr(2200, 5200), 6), g = gain(1);
        ns.connect(bp); bp.connect(g); g.connect(dest); pluck(g, tt, 0.18, 0.018);
      }
    }
    function step(t) {
      const n = noise(t, 0.2), lp = bq("lowpass", rr(600, 1000), 0.8), g = gain(1);
      n.connect(lp); lp.connect(g); g.connect(sfxBus); pluck(g, t, 0.14, 0.11);
      const o = osc("sine", 78, t, t + 0.15); o.frequency.exponentialRampToValueAtTime(44, t + 0.1);
      const g2 = gain(1); o.connect(g2); g2.connect(sfxBus); pluck(g2, t, 0.14, 0.1);
    }
    function heartbeat(t, amt) {
      [0, 0.17].forEach(function (d, i) {
        const o = osc("sine", 58, t + d, t + d + 0.25); o.frequency.exponentialRampToValueAtTime(34, t + d + 0.16);
        const g = gain(1); o.connect(g); g.connect(sfxBus); pluck(g, t + d, (i ? 0.45 : 0.7) * amt, 0.18);
      });
    }

    // ---- crowd and wind -----------------------------------------------------------------------
    let crowdGain = null, windGain = null;
    function ambience() {
      const w = ctx.createBufferSource(); w.buffer = pinkBuf; w.loop = true;
      const wl = bq("lowpass", 520, 0.5), lfo = ctx.createOscillator(), lg = gain(160);
      lfo.frequency.value = 0.11; lfo.connect(lg); lg.connect(wl.frequency); lfo.start();
      windGain = gain(0.2); w.connect(wl); wl.connect(windGain); windGain.connect(ambBus); w.start();
      const c = ctx.createBufferSource(); c.buffer = pinkBuf; c.loop = true;
      const f1 = bq("bandpass", 620, 1.6), f2 = bq("bandpass", 1500, 2.2), sum = gain(1);
      crowdGain = gain(0.05);
      c.connect(f1); c.connect(f2); f1.connect(sum); f2.connect(sum); sum.connect(crowdGain); crowdGain.connect(ambBus); send(crowdGain, 0.5); c.start(0, 1.1);
      const lfo2 = ctx.createOscillator(), l2 = gain(0.02);
      lfo2.frequency.value = 0.17; lfo2.connect(l2); l2.connect(crowdGain.gain); lfo2.start();
    }
    function crowd(level, dur, t) {
      if (!crowdGain) return;
      const g = crowdGain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0.05 + level * 0.32, t, 0.25);
      g.setTargetAtTime(0.05, t + dur, 0.9);
    }

    // ================================ MUSIC =======================================================
    // D minor combat score: Dm | Bb | Gm | A.  Layers fade in with intensity.
    const CHORDS = [
      { root: 38, notes: [50, 53, 57] },
      { root: 34, notes: [46, 50, 53] },
      { root: 31, notes: [43, 46, 50] },
      { root: 33, notes: [45, 49, 52] }
    ];
    const BASS_PAT = [0, 0, 12, 0, 0, 7, 0, 12];
    const M = { step: 0, next: 0, bpm: 104, run: false, level: 0.15, target: 0.15, tempo: 1, boss: false, timer: null };
    function lg(a) { return clamp((M.level - a) / 0.12, 0, 1); }
    function padChord(t, ch, len) {
      ch.notes.forEach(function (n, i) {
        [-11, 0, 12].forEach(function (c) {
          const o = osc("sawtooth", MIDI(n + 12), t, t + len + 0.8); o.detune.value = c;
          const lp = bq("lowpass", 500, 0.6), g = gain(1);
          lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(900 + M.level * 1500, t + len * 0.6);
          o.connect(lp); lp.connect(g); g.connect(padBus); swell(g, t, 0.05, 0.6, len - 0.6, 0.8);
        });
      });
      const sub = osc("sine", MIDI(ch.root), t, t + len + 0.6), sg = gain(1);
      sub.connect(sg); sg.connect(padBus); swell(sg, t, 0.2, 0.05, len - 0.1, 0.5);
      if (lg(0.28) > 0) {
        [0, 1, 2].forEach(function (i) {
          const o = osc("sawtooth", MIDI(ch.notes[i] + 24), t, t + len + 1), o2 = osc("sawtooth", MIDI(ch.notes[i] + 24) * 1.006, t, t + len + 1);
          const f1 = bq("bandpass", 700, 4), f2 = bq("bandpass", 1150, 5), g = gain(1), s = gain(1);
          o.connect(s); o2.connect(s); s.connect(f1); s.connect(f2); f1.connect(g); f2.connect(g); g.connect(padBus);
          swell(g, t, 0.07 * lg(0.28), 1.0, len - 1.2, 1.0); send(g, 0.9);
        });
      }
    }
    function kickAt(t, v) {
      const o = osc("sine", 158, t, t + 0.35); o.frequency.exponentialRampToValueAtTime(41, t + 0.14);
      let g = gain(1); o.connect(g); g.connect(musicBus); pluck(g, t, 0.95 * v, 0.28);
      const c = noise(t, 0.02), hp = bq("highpass", 2400); g = gain(1);
      c.connect(hp); hp.connect(g); g.connect(musicBus); pluck(g, t, 0.28 * v, 0.012);
      pump(t, 0.28, 0.2);
    }
    function schedule(until) {
      while (M.next < until) {
        const t = M.next, s = M.step % 16, bar = Math.floor(M.step / 16), ch = CHORDS[bar % 4];
        const sd = 60 / M.bpm / 4 / M.tempo;
        if (s === 0) padChord(t, ch, sd * 16);
        const accentBar = bar % 4 === 0;
        // war drums
        if (lg(0.1) > 0) {
          const P = { 0: 1, 3: 0.4, 6: 0.65, 8: 0.85, 10: 0.5, 11: 0.35, 14: 0.6 };
          if (P[s]) taiko(t, musicBus, P[s] * (s === 0 && accentBar ? 1.15 : 1) * lg(0.1) * 0.85);
        }
        // bass
        if (lg(0.32) > 0 && s % 2 === 0) {
          const semi = BASS_PAT[(s / 2) % 8], f = MIDI(ch.root + 12 + semi);
          const o = osc("sawtooth", f, t, t + sd * 2), lp = bq("lowpass", 240, 3.5), g = gain(1), d = dist(2.2);
          lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(2300, t + 0.012); lp.frequency.exponentialRampToValueAtTime(240, t + sd * 1.6);
          o.connect(d); d.connect(lp); lp.connect(g); g.connect(padBus); pluck(g, t, 0.26 * lg(0.32), sd * 1.9);
          const so = osc("sine", f / 2, t, t + sd * 2), sg = gain(1);
          so.connect(sg); sg.connect(padBus); pluck(sg, t, 0.36 * lg(0.32), sd * 1.9);
        }
        // kick, hats, clap
        if (lg(0.5) > 0) {
          if (s % 4 === 0 || (s === 14 && M.level > 0.8)) kickAt(t, lg(0.5));
          const hv = (s % 2 ? 0.05 : 0.03) * lg(0.5);
          const hn = noise(t, 0.05), hh = bq("highpass", 7800), hg = gain(1);
          hn.connect(hh); hh.connect(hg); hg.connect(musicBus); pluck(hg, t, hv + (s % 4 === 2 ? 0.035 : 0), s % 8 === 6 ? 0.12 : 0.03);
          if (s === 4 || s === 12) {
            const cn = noise(t, 0.3), cb = bq("bandpass", 1900, 0.8), cg = gain(1);
            cn.connect(cb); cb.connect(cg); cg.connect(musicBus); pluck(cg, t, 0.42 * lg(0.5), 0.2); send(cg, 0.8);
            const bo = osc("triangle", 205, t, t + 0.12); const bg = gain(1);
            bo.connect(bg); bg.connect(musicBus); pluck(bg, t, 0.3 * lg(0.5), 0.09);
          }
        }
        // string / synth stabs
        if (lg(0.72) > 0 && (s === 0 || s === 3 || s === 6 || s === 10 || s === 12)) {
          ch.notes.forEach(function (n, i) {
            const o = osc("sawtooth", MIDI(n + 24), t, t + sd * 2), o2 = osc("sawtooth", MIDI(n + 24) * 1.008, t, t + sd * 2);
            const lp = bq("lowpass", 3400, 0.9), g = gain(1), p = stereo(-0.6 + i * 0.6);
            o.connect(lp); o2.connect(lp); lp.connect(p); p.connect(g); g.connect(padBus);
            pluck(g, t, 0.07 * lg(0.72), sd * 1.5); send(g, 0.5);
          });
        }
        // arp lead when it is truly desperate, or on a boss
        if ((lg(0.88) > 0 || (M.boss && M.level > 0.5)) && s % 2 === 1) {
          const arp = [0, 7, 12, 15, 12, 7, 3, 7], n = ch.notes[0] + 24 + arp[(s >> 1) % 8];
          const o = osc("square", MIDI(n), t, t + sd * 1.4), lp = bq("lowpass", 2600, 3), g = gain(1), p = stereo(Math.sin(M.step) * 0.5);
          o.connect(lp); lp.connect(p); p.connect(g); g.connect(musicBus); pluck(g, t, 0.07 * Math.max(lg(0.88), M.boss ? 0.8 : 0), sd * 1.2); send(g, 0.6);
        }
        // boss low brass hits and risers
        if (M.boss && (s === 0 || s === 8)) brassStab(t, musicBus, ch.root + 12, sd * 4, 0.9);
        if (lg(0.5) > 0 && bar % 4 === 3 && s === 0) {
          const n = noise(t, sd * 16), bp = bq("bandpass", 500, 0.8), g = gain(1);
          bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(7000, t + sd * 16);
          n.connect(bp); bp.connect(g); g.connect(musicBus); swell(g, t, 0.14, sd * 15, 0, sd * 1); send(g, 0.4);
        }
        M.next += sd;
        M.step++;
      }
    }
    E.pump = function (until) { schedule(until); };

    // ================================= public ======================================================
    let muted = false, paused = false, dead = false, started = false, hbT = 0, lastStep = 0;
    E.start = function () {
      if (started) return;
      started = true;
      ambience();
      M.step = 0; M.run = true;
      M.next = ctx.currentTime + 0.1;
      if (live) M.timer = setInterval(function () { if (M.run && ctx.state === "running") schedule(ctx.currentTime + 0.3); }, 30);
    };
    E.stop = function () { M.run = false; clearInterval(M.timer); };
    E.setMuted = function (m) {
      muted = m;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(m ? 0.0001 : 0.7, ctx.currentTime, 0.04);
    };
    E.setPaused = function (p) {
      paused = p;
      const t = ctx.currentTime;
      muffle.frequency.cancelScheduledValues(t);
      muffle.frequency.setTargetAtTime(p ? 500 : 20000, t, 0.05);
      musicBus.gain.setTargetAtTime(p ? 0.3 : 0.82, t, 0.08);
    };
    E.setDead = function (d) {
      dead = d;
      const t = ctx.currentTime;
      if (d) { M.target = 0.02; dip(t, 380, 3.2, 2.5); musicDuck.gain.setTargetAtTime(0.4, t, 0.3); }
      else { M.target = 0.15; musicDuck.gain.setTargetAtTime(1, t, 0.3); }
    };
    E.setBoss = function (b) { M.boss = b; M.bpm = b ? 118 : 104; };
    E.sfx = function (name, x, y, z, a, b) {
      if (muted || ctx.state !== "running" && live) return;
      try {
        const t = ctx.currentTime + 0.005;
        const pos = x !== undefined && x !== null;
        switch (name) {
          case "shoot": shoot(t, sfxBus, a); break;
          case "hit": hit(t); break;
          case "kill": kill(t, spatial(x, y, z, 5), a || 1, b); break;
          case "hurt": hurt(t, a || 0.5); break;
          case "dash": dash(t); break;
          case "cut": cut(t); break;
          case "enemy": zap(t, spatial(x, y, z, 5), a); break;
          case "toss": toss(t); break;
          case "boom": {
            const dd = pos ? Math.hypot(x - E.px, z - E.pz) : 0;
            boom(t, x, y, z, 1 / (1 + dd / 5));
            break;
          }
          case "pick": pick(t, a); break;
          case "wave": wave(t); break;
          case "announce": announce(t, a); break;
          case "spawn": {
            const d = spatial(x, y, z, 6);
            if (a === "skitter") chitter(t, d);
            else if (a === "drone") screech(t, d, 2400);
            else if (a === "brute") growl(t, d, 62, 0.9, 1);
            else if (a === "splitter") screech(t, d, 3200);
            else if (a === "warden") { horn(t, spatial(x, y, z, 12, true)); crowd(0.6, 3, t); }
            break;
          }
          case "charge": growl(t, spatial(x, y, z, 6), 54, 0.7, 1.1); break;
          case "slam": { const d = spatial(x, y, z, 8, true); const m = gain(1); m.connect(d); boomLayer(t, m, 0.85); duckMusic(t, 0.5, 0.2, 0.7); break; }
          case "step": step(t); break;
        }
      } catch (e) { /* never let audio break the game */ }
    };
    E.px = 0; E.pz = 0;
    // st: { px,py,pz, fx,fy,fz, intensity, health, slow, boss }
    E.update = function (dt, st) {
      if (!started) return;
      E.px = st.px; E.pz = st.pz;
      E.listen(st.px, st.py, st.pz, st.fx, st.fy, st.fz);
      if (!dead) M.target = clamp(st.intensity, 0.05, 1);
      M.level += (M.target - M.level) * Math.min(1, dt * 0.7);
      const slow = st.slow ? 0.6 : 1;
      M.tempo += (slow - M.tempo) * Math.min(1, dt * 5);
      const t = ctx.currentTime;
      if (windGain) windGain.gain.setTargetAtTime(0.16 + (1 - M.level) * 0.2, t, 0.5);
      if (st.slow && !E._slow) { E._slow = true; dip(t, 1200, 0.9, 0.8); }
      if (!st.slow) E._slow = false;
      if (st.health < 38 && !dead && !paused) {
        hbT -= dt;
        if (hbT <= 0) { hbT = 0.5 + st.health / 38 * 0.55; if (!muted) heartbeat(t + 0.01, 0.5 + (38 - st.health) / 38 * 0.6); }
      }
    };
    E.ctx = ctx;
    E._M = M;
    return E;
  }

  // ---- offline mix test used by index.html?audiotest ------------------------------------------
  // Renders `sec` seconds: music intensity ramps through every layer while the whole SFX set fires.
  // Resolves with {peak, rms, nan, seconds}.
  function offlineTest(sec) {
    const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const rate = 32000;
    const ctx = new OC(2, rate * sec, rate);
    const E = create(ctx, { offline: true });
    E.start();
    E.listen(0, 1.6, 0, 0, 0, -1);
    const names = ["shoot", "hit", "kill", "hurt", "dash", "cut", "enemy", "toss", "boom", "pick", "wave", "announce", "spawn", "charge", "slam", "step"];
    const stops = [];
    for (let t = 1; t < sec; t += 1) stops.push(t);
    E._M.boss = false;
    E._M.level = 0.1;
    E.pump(1);
    stops.forEach(function (t, i) {
      ctx.suspend(t).then(function () {
        E._M.level = Math.min(1, t / (sec - 2));
        E.pump(t + 1);
        if (t > sec * 0.7) E.setBoss(true);
        const n = names[i % names.length];
        E.sfx(n, Math.sin(i) * 8, 1.2, -6 - (i % 3), n === "spawn" ? "brute" : 1, 1);
        E.sfx("shoot", undefined, undefined, undefined, i % 2);
        ctx.resume();
      });
    });
    return ctx.startRendering().then(function (buf) {
      let peak = 0, sum = 0, n = 0, nan = 0;
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) {
          const v = d[i];
          if (v !== v) { nan++; continue; }
          const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; n++;
        }
      }
      const per = [], d0 = buf.getChannelData(0), sr = buf.sampleRate;
      for (let s = 0; s < Math.floor(buf.duration); s++) {
        let e = 0, pk = 0;
        for (let i = s * sr; i < (s + 1) * sr; i++) { e += d0[i] * d0[i]; const q = Math.abs(d0[i]); if (q > pk) pk = q; }
        per.push([+Math.sqrt(e / sr).toFixed(3), +pk.toFixed(2)]);
      }
      return { peak: peak, rms: Math.sqrt(sum / Math.max(1, n)), nan: nan, seconds: buf.duration, perSecond: per };
    });
  }

  window.GrokAudio = { create: create, offlineTest: offlineTest };
})();

