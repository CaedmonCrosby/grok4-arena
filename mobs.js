/* Enemy bodies: armored PBR constructs with glowing seams. The nose box is always on local -z.
   Each build returns { group, body, core, glow, nose, tick } for arena.js to drive. */
(function () {
  let plateN = null, plateR = null;

  function plate() {
    if (plateN) return;
    const t = window.ARENA_ASSETS.tex.metal;
    const L = new THREE.TextureLoader();
    plateN = L.load(t.n); plateR = L.load(t.r);
    plateN.wrapS = plateN.wrapT = plateR.wrapS = plateR.wrapT = THREE.RepeatWrapping;
    plateN.repeat.set(1.5, 1.5); plateR.repeat.set(1.5, 1.5);
    plateN.anisotropy = plateR.anisotropy = 4;
  }

  function build(kind, k) {
    plate();
    const tint = new THREE.Color(0x141518).lerp(new THREE.Color(k.color).multiplyScalar(0.9), 0.62);
    const body = new THREE.MeshStandardMaterial({ color: tint, metalness: 0.58, roughness: 1.0, roughnessMap: plateR, normalMap: plateN, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.7 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0d0e10, metalness: 0.85, roughness: 0.55, normalMap: plateN, envMapIntensity: 0.7 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x050403, emissive: new THREE.Color(k.color), emissiveIntensity: 2.4, roughness: 0.4 });
    const core = new THREE.MeshStandardMaterial({ color: 0x120e08, emissive: new THREE.Color(0xfff1d2), emissiveIntensity: 2.6, roughness: 0.3 });
    const g = new THREE.Group();
    const spin = [];

    function part(geo, mat, x, y, z, rx, ry, rz) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    }
    const box = function (w, h, d) { return new THREE.BoxGeometry(w, h, d); };
    const cyl = function (rt, rb, h, s) { return new THREE.CylinderGeometry(rt, rb, h, s || 10); };

    if (kind === "skitter") {
      part(box(0.8, 0.26, 0.62), body, 0, 0.4, -0.05);
      part(box(0.6, 0.2, 0.5), body, 0, 0.36, 0.42);
      part(box(0.5, 0.06, 0.12), glow, 0, 0.55, -0.02);
      part(box(0.1, 0.1, 0.1), glow, 0.18, 0.43, -0.42);
      part(box(0.1, 0.1, 0.1), glow, -0.18, 0.43, -0.42);
      part(box(0.05, 0.05, 0.34), trim, 0.12, 0.3, -0.5, 0.2, 0.25, 0);
      part(box(0.05, 0.05, 0.34), trim, -0.12, 0.3, -0.5, 0.2, -0.25, 0);
      for (let i = 0; i < 3; i++) {
        const z = -0.2 + i * 0.28;
        [-1, 1].forEach(function (s) {
          const up = part(cyl(0.035, 0.03, 0.46, 6), trim, s * 0.5, 0.42, z, 0, 0, s * 0.9);
          part(cyl(0.03, 0.02, 0.4, 6), trim, s * 0.76, 0.18, z, 0, 0, -s * 0.25);
          up.userData.leg = s * (i % 2 ? 1 : -1);
        });
      }
      part(new THREE.SphereGeometry(0.1, 8, 6), glow, 0, 0.38, 0.72);
    } else if (kind === "drone") {
      const s = part(new THREE.SphereGeometry(0.4, 24, 16), body, 0, 0, 0);
      s.scale.set(1, 0.78, 1.12);
      const ring = part(new THREE.TorusGeometry(0.62, 0.04, 8, 36), core, 0, 0, 0, Math.PI / 2, 0, 0);
      spin.push([ring, 0, 0, 1.6]);
      part(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 18), glow, 0, 0.02, -0.42, Math.PI / 2, 0, 0);
      part(new THREE.SphereGeometry(0.09, 12, 8), core, 0, 0.02, -0.46);
      for (let i = 0; i < 3; i++) {
        const a = i / 3 * Math.PI * 2 + 0.6;
        part(cyl(0.07, 0.11, 0.2, 10), trim, Math.cos(a) * 0.3, -0.2, Math.sin(a) * 0.3 + 0.1, 0.0, 0, 0);
        part(new THREE.SphereGeometry(0.05, 8, 6), glow, Math.cos(a) * 0.3, -0.33, Math.sin(a) * 0.3 + 0.1);
      }
      part(cyl(0.012, 0.012, 0.5, 5), trim, 0.15, 0.5, 0.2, 0.2, 0, 0.1);
      part(box(0.5, 0.05, 0.1), trim, 0, 0.14, 0.34);
    } else if (kind === "brute") {
      part(box(1.15, 1.3, 0.8), body, 0, 1.0, 0);
      part(box(0.9, 0.5, 0.6), trim, 0, 1.45, -0.28);
      part(box(0.55, 0.5, 0.2), glow, 0, 1.0, -0.42);
      part(box(0.28, 0.28, 0.28), core, 0, 1.0, -0.5);
      part(box(0.42, 0.38, 0.45), body, 0, 1.88, -0.05);
      part(box(0.34, 0.07, 0.06), glow, 0, 1.9, -0.3);
      part(box(0.5, 0.42, 0.55), body, 0.78, 1.45, 0);
      part(box(0.5, 0.42, 0.55), body, -0.78, 1.45, 0);
      part(box(0.3, 0.9, 0.3), trim, 0.82, 0.78, 0.05);
      part(box(0.3, 0.9, 0.3), trim, -0.82, 0.78, 0.05);
      part(box(0.42, 0.4, 0.42), body, 0.82, 0.28, -0.02);
      part(box(0.42, 0.4, 0.42), body, -0.82, 0.28, -0.02);
      part(box(0.38, 0.55, 0.4), trim, 0.28, 0.3, 0.05);
      part(box(0.38, 0.55, 0.4), trim, -0.28, 0.3, 0.05);
      part(box(0.7, 0.5, 0.3), trim, 0, 1.2, 0.5);
      part(box(0.12, 0.5, 0.12), glow, 0.45, 1.0, 0.42);
      part(box(0.12, 0.5, 0.12), glow, -0.45, 1.0, 0.42);
    } else if (kind === "splitter") {
      const o = part(new THREE.OctahedronGeometry(0.5, 0), body, 0, 0.64, 0);
      o.scale.set(1, 1.25, 1);
      const inner = part(new THREE.OctahedronGeometry(0.24, 0), core, 0, 0.64, 0);
      spin.push([inner, 0.0, 1.2, 0]);
      for (let i = 0; i < 3; i++) {
        const a = i / 3 * Math.PI * 2;
        const s = part(new THREE.OctahedronGeometry(0.14, 0), glow, Math.cos(a) * 0.72, 0.64 + Math.sin(a * 2) * 0.15, Math.sin(a) * 0.72);
        s.userData.orbit = a;
      }
      part(new THREE.TorusGeometry(0.62, 0.02, 6, 28), trim, 0, 0.64, 0, Math.PI / 2.4, 0, 0);
    } else {
      part(box(1.4, 1.9, 1.0), body, 0, 1.15, 0);
      part(box(1.0, 0.55, 0.7), trim, 0, 1.85, -0.3);
      part(box(0.7, 0.8, 0.22), glow, 0, 1.25, -0.52);
      part(box(0.32, 0.32, 0.32), core, 0, 1.25, -0.62);
      part(box(0.55, 0.5, 0.55), body, 0, 2.3, -0.05);
      part(box(0.42, 0.08, 0.07), glow, 0, 2.32, -0.34);
      [-1, 1].forEach(function (s) {
        part(box(0.7, 0.55, 0.8), body, s * 1.02, 1.95, 0);
        part(cyl(0.0, 0.2, 0.7, 5), trim, s * 1.15, 2.5, 0, 0, 0, -s * 0.3);
        part(box(0.36, 1.2, 0.4), trim, s * 1.0, 1.1, 0.06);
        part(box(0.6, 0.6, 0.6), body, s * 1.0, 0.38, 0.04);
        part(box(0.5, 0.7, 0.5), trim, s * 0.38, 0.35, 0.05);
      });
      part(box(1.1, 1.0, 0.45), trim, 0, 1.35, 0.72);
      part(box(0.16, 0.9, 0.16), glow, 0.4, 1.35, 0.98);
      part(box(0.16, 0.9, 0.16), glow, -0.4, 1.35, 0.98);
      const crown = part(new THREE.TorusGeometry(0.58, 0.05, 8, 32), core, 0, 2.75, 0, Math.PI / 2, 0, 0);
      spin.push([crown, 0, 0, 0.9]);
      const halo = part(new THREE.TorusGeometry(1.5, 0.025, 6, 48), glow, 0, 1.2, 0, Math.PI / 2, 0, 0);
      spin.push([halo, 0, 0, -0.5]);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.28), core);
    nose.position.set(0, k.hitY, -0.55);
    nose.name = "nose";
    g.add(nose);

    function tick(t) {
      for (let i = 0; i < spin.length; i++) {
        const s = spin[i];
        s[0].rotation.x += s[1] * 0.016;
        s[0].rotation.y += s[2] * 0.016;
        s[0].rotation.z += s[3] * 0.016;
      }
      if (kind === "splitter") {
        g.children.forEach(function (c) {
          if (c.userData.orbit !== undefined) {
            const a = c.userData.orbit + t * 1.8;
            c.position.set(Math.cos(a) * 0.72, 0.64 + Math.sin(a * 2 + t) * 0.18, Math.sin(a) * 0.72);
            c.rotation.y = t * 3;
          }
        });
      } else if (kind === "skitter") {
        g.children.forEach(function (c) {
          if (c.userData.leg !== undefined) c.rotation.z = 0.9 * Math.sign(c.userData.leg || 1) * 1 + Math.sin(t * 22 + c.position.z * 9) * 0.12 * (c.userData.leg > 0 ? 1 : -1);
        });
      }
    }
    [body, trim, glow, core].forEach(ArenaWorld.lin);
    return { group: g, body: body, core: core, glow: glow, nose: nose, tick: tick };
  }

  window.ArenaMobs = { build: build };
})();
