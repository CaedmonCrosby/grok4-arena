/* Particle effects: HDR sparks, fire, smoke and dust sprites, glowing tracers, muzzle flash, shockwaves. */
(function () {
  function smokeTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    for (let i = 0; i < 14; i++) {
      const x = 64 + (Math.random() - 0.5) * 50, y = 64 + (Math.random() - 0.5) * 50, r = 20 + Math.random() * 26;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, "rgba(255,255,255,0.22)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  function create(scene, camera) {
    const glowTex = ArenaWorld.glowTexture(128, 0.1);
    const smokeTex = smokeTexture();
    const fx = {};
    const add = [], smoke = [];

    function mk(pool, n, additive) {
      for (let i = 0; i < n; i++) {
        const m = new THREE.SpriteMaterial({
          map: additive ? glowTex : smokeTex, transparent: true, depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true
        });
        const s = new THREE.Sprite(m);
        s.visible = false;
        scene.add(s);
        pool.push({ s: s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a0: 1, g: 0, drag: 0, spin: 0, base: new THREE.Color(1, 1, 1) });
      }
    }
    mk(add, 150, true);
    mk(smoke, 48, false);

    function take(pool) {
      for (let i = 0; i < pool.length; i++) if (pool[i].life <= 0) return pool[i];
      return null;
    }
    function spawn(pool, x, y, z, o) {
      const p = take(pool);
      if (!p) return null;
      p.life = p.max = o.life;
      p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
      p.s0 = o.s0; p.s1 = o.s1; p.a0 = o.a0 === undefined ? 1 : o.a0;
      p.g = o.g || 0; p.drag = o.drag || 0; p.spin = o.spin || 0;
      p.base.copy(o.color);
      p.s.position.set(x, y, z);
      p.s.material.color.copy(o.color);
      p.s.material.opacity = p.a0;
      p.s.material.rotation = Math.random() * 6.28;
      p.s.scale.set(p.s0, p.s0, 1);
      p.s.visible = true;
      return p;
    }
    const C = function (r, g, b, k) { return new THREE.Color(r, g, b).multiplyScalar(k || 1); };

    fx.spark = function (x, y, z, hex, n, speed) {
      const base = new THREE.Color(hex);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, b = Math.random() * Math.PI - 0.5;
        const v = speed * (0.35 + Math.random() * 0.9);
        spawn(add, x, y, z, {
          life: 0.25 + Math.random() * 0.45,
          vx: Math.cos(a) * Math.cos(b) * v, vy: Math.sin(b) * v + 1.2, vz: Math.sin(a) * Math.cos(b) * v,
          s0: 0.07 + Math.random() * 0.06, s1: 0.015, a0: 1, g: 11, drag: 0.6,
          color: base.clone().lerp(new THREE.Color(1, 0.9, 0.7), 0.55).multiplyScalar(5)
        });
      }
    };
    fx.puff = function (x, y, z, n, hex, up) {
      const base = new THREE.Color(hex || 0x9b8668);
      for (let i = 0; i < n; i++) {
        spawn(smoke, x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, {
          life: 0.7 + Math.random() * 0.7,
          vx: (Math.random() - 0.5) * 1.6, vy: (up || 0.8) * (0.5 + Math.random()), vz: (Math.random() - 0.5) * 1.6,
          s0: 0.35, s1: 1.5 + Math.random() * 1.3, a0: 0.55, drag: 1.6, spin: 0,
          color: base.clone()
        });
      }
    };
    fx.dust = function (x, z) { fx.puff(x, 0.15, z, 5, 0xa3865f, 0.5); };
    fx.fire = function (x, y, z, size, hot) {
      spawn(add, x, y, z, { life: 0.42, s0: size * 0.35, s1: size * 2.6, a0: 1, color: hot ? C(1, 0.62, 0.22, 2.6) : C(1, 0.55, 0.2, 1.9), drag: 4 });
      spawn(add, x, y, z, { life: 0.22, s0: size * 0.3, s1: size * 1.4, a0: 1, color: C(1, 0.95, 0.8, 4.5) });
      for (let i = 0; i < 6; i++) {
        spawn(add, x + (Math.random() - 0.5) * size * 0.8, y + Math.random() * size * 0.4, z + (Math.random() - 0.5) * size * 0.8, {
          life: 0.3 + Math.random() * 0.3, vy: 1 + Math.random() * 2, s0: size * 0.3, s1: size * 0.9, a0: 0.85, color: C(1, 0.4, 0.12, 1.8), drag: 2
        });
      }
    };
    fx.explosion = function (x, y, z) {
      fx.fire(x, y, z, 3.4, true);
      fx.puff(x, y, z, 9, 0x4a3d33, 2.4);
      fx.puff(x, 0.2, z, 6, 0x8c765a, 0.9);
      fx.spark(x, y, z, 0xffa040, 26, 11);
      ring(x, z, 6.5, 0.45);
    };

    // ground shockwave
    const rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 56),
        new THREE.MeshBasicMaterial({ color: C(1, 0.6, 0.25, 3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      scene.add(m);
      rings.push({ m: m, life: 0, max: 1, R: 1 });
    }
    function ring(x, z, R, life) {
      for (let i = 0; i < rings.length; i++) {
        if (rings[i].life > 0) continue;
        const r = rings[i];
        r.life = r.max = life; r.R = R;
        r.m.position.set(x, 0.06, z);
        r.m.visible = true;
        return;
      }
    }
    fx.ring = ring;

    // tracers
    const tr = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.018, 1),
        new THREE.MeshBasicMaterial({ color: C(1, 0.82, 0.5, 9), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
      );
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      tr.push({ m: m, life: 0 });
    }
    const _a = new THREE.Vector3(), _b = new THREE.Vector3();
    fx.tracer = function (x0, y0, z0, x1, y1, z1) {
      for (let i = 0; i < tr.length; i++) {
        const t = tr[i];
        if (t.life > 0) continue;
        _a.set(x0, y0, z0); _b.set(x1, y1, z1);
        const len = _a.distanceTo(_b);
        t.m.position.copy(_a).add(_b).multiplyScalar(0.5);
        t.m.lookAt(_b);
        t.m.scale.set(1, 1, Math.max(0.05, len));
        t.m.material.opacity = 1;
        t.m.visible = true;
        t.life = 0.07;
        return;
      }
    };

    // muzzle flash on the gun
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: C(1, 0.75, 0.4, 8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    flash.position.set(0.26, -0.25, -0.99);
    fx.flashSprite = flash;
    flash.visible = false;
    camera.add(flash);
    let flashLife = 0;
    fx.muzzle = function () {
      flash.visible = true;
      flashLife = 0.05;
      const s = 0.38 + Math.random() * 0.28;
      flash.scale.set(s, s, 1);
      flash.material.rotation = Math.random() * 6.28;
    };

    fx.update = function (dt) {
      for (let k = 0; k < 2; k++) {
        const pool = k ? smoke : add;
        for (let i = 0; i < pool.length; i++) {
          const p = pool[i];
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) { p.s.visible = false; continue; }
          const t = 1 - p.life / p.max;
          if (p.drag) { const f = Math.exp(-p.drag * dt); p.vx *= f; p.vy *= f; p.vz *= f; }
          p.vy -= p.g * dt;
          p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
          if (p.s.position.y < 0.03 && p.g > 0) { p.s.position.y = 0.03; p.vy = Math.abs(p.vy) * 0.3; p.vx *= 0.6; p.vz *= 0.6; }
          const sz = p.s0 + (p.s1 - p.s0) * t;
          p.s.scale.set(sz, sz, 1);
          p.s.material.opacity = p.a0 * (1 - t) * (1 - t * 0.4);
        }
      }
      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        if (r.life <= 0) continue;
        r.life -= dt;
        if (r.life <= 0) { r.m.visible = false; continue; }
        const t = 1 - r.life / r.max;
        const s = 0.3 + (r.R - 0.3) * (1 - (1 - t) * (1 - t));
        r.m.scale.set(s, s, 1);
        r.m.material.opacity = 0.45 * (1 - t) * (1 - t);
      }
      for (let i = 0; i < tr.length; i++) {
        const t = tr[i];
        if (t.life <= 0) continue;
        t.life -= dt;
        if (t.life <= 0) { t.m.visible = false; continue; }
        t.m.material.opacity = Math.min(1, t.life / 0.05);
      }
      if (flashLife > 0) {
        flashLife -= dt;
        if (flashLife <= 0) flash.visible = false;
      }
    };
    fx.clear = function () {
      [add, smoke].forEach(function (pool) { pool.forEach(function (p) { p.life = 0; p.s.visible = false; }); });
      rings.forEach(function (r) { r.life = 0; r.m.visible = false; });
    };
    return fx;
  }

  window.ArenaFX = { create: create };
})();
