/* The coliseum: real-photo PBR stone and sand, an HDR golden-hour sky that also lights the scene,
   stepped stands, an arcaded upper gallery, gates, torches, fluted pillars, and drifting dust.
   Everything here is scenery. Collision and gameplay stay in arena.js. */
(function () {
  const ASSETS = window.ARENA_ASSETS;
  const sky = { tex: null, ready: false, waiting: [] };
  const texCache = {};

  function glowTexture(size, inner) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const r = size / 2;
    const grd = g.createRadialGradient(r, r, 0, r, r, r);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(inner || 0.18, "rgba(255,255,255,0.55)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.12)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  function loadTex(src, srgb, ar, rx, ry) {
    const key = src.length + ":" + src.slice(-40) + ":" + rx + "x" + ry;
    if (texCache[key]) return texCache[key];
    const t = new THREE.TextureLoader().load(src);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx || 1, ry || 1);
    t.anisotropy = ar || 4;
    if (srgb) t.encoding = THREE.sRGBEncoding;
    texCache[key] = t;
    return t;
  }

  // r134 does not colour-manage hex values: treat every authored colour as sRGB and convert once.
  function lin(m) {
    if (!m || !m.isMeshStandardMaterial || m.userData.lin) return m;
    m.userData.lin = true;
    m.color.convertSRGBToLinear();
    if (m.emissive) m.emissive.convertSRGBToLinear();
    return m;
  }

  function pbr(name, ar, rx, ry, extra) {
    const s = ASSETS.tex[name];
    const m = new THREE.MeshStandardMaterial(Object.assign({
      map: loadTex(s.d, true, ar, rx, ry),
      normalMap: loadTex(s.n, false, ar, rx, ry),
      roughnessMap: loadTex(s.r, false, ar, rx, ry),
      roughness: 1,
      metalness: 0
    }, extra || {}));
    return m;
  }

  function scaleUV(geo, su, sv) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    uv.needsUpdate = true;
    return geo;
  }

  // Half-float RGBE sky, with the sun disc clamped so the directional light owns the sun.
  function preload() {
    if (sky.started || !ASSETS || !THREE.RGBELoader) return;
    sky.started = true;
    new THREE.RGBELoader().setDataType(THREE.HalfFloatType).load(ASSETS.hdr, function (tex) {
      const d = tex.image.data;
      const CLAMP = 0x4a00; // 12.0 as a half float; positive halves sort like integers
      for (let i = 0; i < d.length; i++) if (d[i] > CLAMP) d[i] = CLAMP;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      sky.tex = tex;
      sky.ready = true;
      const w = sky.waiting.splice(0);
      for (let i = 0; i < w.length; i++) w[i]();
    }, undefined, function () { sky.failed = true; });
  }

  function skyMaterial(tex, delta) {
    return new THREE.ShaderMaterial({
      uniforms: { tEq: { value: tex }, uDelta: { value: delta }, uExp: { value: 1 } },
      vertexShader: "varying vec3 vDir;void main(){vDir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position.z=gl_Position.w;}",
      fragmentShader: [
        "uniform sampler2D tEq;uniform float uDelta,uExp;varying vec3 vDir;",
        "void main(){",
        "  vec3 d=normalize(vDir);float c=cos(uDelta),s=sin(uDelta);",
        "  d=vec3(c*d.x-s*d.z,d.y,s*d.x+c*d.z);",
        "  vec2 uv=vec2(atan(d.z,d.x)*0.15915494+0.5,asin(clamp(d.y,-1.0,1.0))*0.31830989+0.5);",
        "  gl_FragColor=vec4(texture2D(tEq,uv).rgb*uExp,1.0);",
        "  #include <tonemapping_fragment>",
        "  #include <encodings_fragment>",
        "}"
      ].join("\n"),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
  }

  function archBay(w, h, hw, hh) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h);
    s.lineTo(-w / 2, h);
    s.lineTo(-w / 2, 0);
    const hole = new THREE.Path();
    const r = hw / 2;
    hole.moveTo(-r, 0);
    hole.lineTo(r, 0);
    hole.lineTo(r, hh - r);
    hole.absarc(0, hh - r, r, 0, Math.PI, false);
    hole.lineTo(-r, 0);
    s.holes.push(hole);
    return s;
  }

  function flutedShaft(r, h, flutes) {
    const g = new THREE.CylinderGeometry(r * 0.93, r, h, flutes * 4, 8, false);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const rad = Math.hypot(x, z);
      const f = 1 - 0.055 * Math.pow(Math.abs(Math.sin(a * flutes * 0.5)), 0.45);
      p.setX(i, x * f);
      p.setZ(i, z * f);
    }
    g.computeVertexNormals();
    return scaleUV(g, 3, 1);
  }

  function build(ctx) {
    const scene = ctx.scene, renderer = ctx.renderer, R = ctx.ARENA_R;
    const ar = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const low = !!ctx.low;
    const out = { update: function () {}, onSky: null };
    const rnd = (function () { let s = 7; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();

    // ---- Sun and sky -------------------------------------------------
    const SUN_AZ = -2.356; // key light azimuth (atan2(z, x)); front-left of the start
    const SUN_EL = 0.40;   // key light elevation in radians (~23 deg)
    const sunDir = new THREE.Vector3(Math.cos(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), Math.sin(SUN_AZ) * Math.cos(SUN_EL));
    const sun = new THREE.DirectionalLight(0xffc78a, 3.1);
    sun.position.copy(sunDir).multiplyScalar(70);
    sun.castShadow = true;
    const ss = low ? 1024 : 2048;
    sun.shadow.mapSize.set(ss, ss);
    const sc = sun.shadow.camera;
    sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 5; sc.far = 150;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 2.5;
    scene.add(sun);
    scene.add(sun.target);
    out.sun = sun;

    const fill = new THREE.HemisphereLight(0xffe9d0, 0x3a2a1c, 0.18);
    scene.add(fill);
    out.fill = fill;

    const domeGeo = new THREE.SphereGeometry(90, 48, 24);
    const dome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ color: 0x241a16, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.name = "sky";
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    scene.add(dome);
    out.dome = dome;

    function applySky() {
      const sphericalAz = Math.atan2(ASSETS.sunDir[2], ASSETS.sunDir[0]);
      const delta = sphericalAz - SUN_AZ;
      dome.material = skyMaterial(sky.tex, delta);
      dome.material.uniforms.uExp.value = 0.6;
      const skyScene = new THREE.Scene();
      const probe = new THREE.Mesh(domeGeo, skyMaterial(sky.tex, delta));
      probe.frustumCulled = false;
      skyScene.add(probe);
      const pm = new THREE.PMREMGenerator(renderer);
      const rt = pm.fromScene(skyScene, 0.02, 0.1, 100);
      scene.environment = rt.texture;
      pm.dispose();
      scene.traverse(function (o) { if (o.material && o.material.isMeshStandardMaterial) o.material.needsUpdate = true; });
      if (out.onSky) out.onSky();
    }
    if (sky.ready) applySky();
    else { preload(); sky.waiting.push(applySky); }

    scene.fog = new THREE.FogExp2(0x9a8670, 0.0052);

    // ---- Ground -------------------------------------------------------
    const floorMat = pbr("sand", ar, 20, 20, { color: 0xe8d2b0 });
    floorMat.normalScale.set(1.2, 1.2);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 1.2, 96), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.name = "floor";
    floor.receiveShadow = true;
    scene.add(floor);
    out.floor = floor;
    out.floorMat = floorMat;

    // Hand-laid detail over the photo sand: carved rings, wear, and soft stains.
    (function decals() {
      const S = 2048;
      const c = document.createElement("canvas");
      c.width = c.height = S;
      const g = c.getContext("2d");
      const k = S / (R * 2);
      g.translate(S / 2, S / 2);
      for (let i = 0; i < 90; i++) {
        const a = rnd() * 6.283, d = Math.sqrt(rnd()) * R * 0.98;
        const x = Math.cos(a) * d * k, y = Math.sin(a) * d * k, rr = (1.5 + rnd() * 5) * k;
        const grd = g.createRadialGradient(x, y, 0, x, y, rr);
        const dark = rnd() < 0.62;
        grd.addColorStop(0, dark ? "rgba(40,24,12," + (0.1 + rnd() * 0.18) + ")" : "rgba(255,232,196," + (0.05 + rnd() * 0.08) + ")");
        grd.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, rr, 0, 6.283); g.fill();
      }
      const rings = [6.5, 11, 15.5, 20, 24.6];
      for (let i = 0; i < rings.length; i++) {
        const rr = rings[i] * k;
        for (let seg = 0; seg < 28; seg++) {
          if (rnd() < 0.12) continue;
          const a0 = seg / 28 * 6.283, a1 = (seg + 0.94) / 28 * 6.283;
          g.lineCap = "butt";
          g.strokeStyle = "rgba(34,20,10,0.55)"; g.lineWidth = 0.17 * k;
          g.beginPath(); g.arc(0, 0, rr, a0, a1); g.stroke();
          g.strokeStyle = "rgba(255,226,180,0.22)"; g.lineWidth = 0.07 * k;
          g.beginPath(); g.arc(0, 0, rr + 0.16 * k, a0, a1); g.stroke();
        }
      }
      g.strokeStyle = "rgba(34,20,10,0.34)"; g.lineWidth = 0.08 * k;
      for (let a = 0; a < 16; a++) {
        const t = a / 16 * 6.283;
        g.beginPath(); g.moveTo(Math.cos(t) * 5 * k, Math.sin(t) * 5 * k); g.lineTo(Math.cos(t) * (R - 1) * k, Math.sin(t) * (R - 1) * k); g.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = ar;
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(R, 96),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.004;
      m.receiveShadow = true;
      scene.add(m);
    })();

    // ---- Sunwell ----------------------------------------------------------
    (function sunwell() {
      const S = 1024, W = ctx.WELL_R;
      const a = document.createElement("canvas"), b = document.createElement("canvas");
      a.width = a.height = b.width = b.height = S;
      const ga = a.getContext("2d"), gb = b.getContext("2d");
      const grd = ga.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      grd.addColorStop(0, "#ffe3a0"); grd.addColorStop(0.7, "#d9a24a"); grd.addColorStop(1, "#8a5a1e");
      ga.fillStyle = grd; ga.fillRect(0, 0, S, S);
      gb.fillStyle = "#000"; gb.fillRect(0, 0, S, S);
      function ring(r, w, col, ecol) {
        ga.strokeStyle = col; ga.lineWidth = w; ga.beginPath(); ga.arc(S / 2, S / 2, r, 0, 6.283); ga.stroke();
        gb.strokeStyle = ecol; gb.lineWidth = w * 0.7; gb.beginPath(); gb.arc(S / 2, S / 2, r, 0, 6.283); gb.stroke();
      }
      ring(S * 0.46, 14, "#3a2208", "#ffb347");
      ring(S * 0.38, 5, "#3a2208", "#ff9a2e");
      ring(S * 0.24, 8, "#3a2208", "#ffc266");
      ring(S * 0.1, 4, "#3a2208", "#ffd999");
      for (let i = 0; i < 36; i++) {
        const t = i / 36 * 6.283, c = Math.cos(t), s = Math.sin(t);
        const r0 = S * (i % 3 === 0 ? 0.26 : 0.31), r1 = S * 0.36;
        ga.strokeStyle = "#3a2208"; ga.lineWidth = 6; ga.beginPath(); ga.moveTo(S / 2 + c * r0, S / 2 + s * r0); ga.lineTo(S / 2 + c * r1, S / 2 + s * r1); ga.stroke();
        gb.strokeStyle = "#ff9a2e"; gb.lineWidth = 4; gb.beginPath(); gb.moveTo(S / 2 + c * r0, S / 2 + s * r0); gb.lineTo(S / 2 + c * r1, S / 2 + s * r1); gb.stroke();
      }
      const map = new THREE.CanvasTexture(a); map.encoding = THREE.sRGBEncoding; map.anisotropy = ar;
      const em = new THREE.CanvasTexture(b); em.encoding = THREE.sRGBEncoding;
      const mat = new THREE.MeshStandardMaterial({
        map: map, emissiveMap: em, emissive: 0xffa640, emissiveIntensity: 0.4,
        color: 0x6a4a22, metalness: 0.8, roughness: 0.55, envMapIntensity: 0.3
      });
      const well = new THREE.Mesh(new THREE.CircleGeometry(W, 64), mat);
      well.rotation.x = -Math.PI / 2;
      well.position.y = 0.03;
      well.receiveShadow = true;
      scene.add(well);
      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(W + 0.05, 0.07, 8, 72),
        new THREE.MeshStandardMaterial({ color: 0xb98a3c, metalness: 1, roughness: 0.3 })
      );
      lip.rotation.x = Math.PI / 2;
      lip.position.y = 0.05;
      scene.add(lip);
      out.wellMat = mat;
      const glow = new THREE.PointLight(0xffa850, 1.1, 11, 2);
      glow.position.set(0, 0.7, 0);
      scene.add(glow);
      out.wellLight = glow;
    })();

    // ---- Podium wall, stands, gallery --------------------------------------
    const wallMat = pbr("wall", ar, 1, 1, { color: 0xd8c8b0 });
    wallMat.side = THREE.BackSide;
    const POD_R = R + 0.9, POD_H = 3.6;
    const pod = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(POD_R, POD_R, POD_H, 128, 1, true), (2 * Math.PI * POD_R) / 4.2, POD_H / 4.2), wallMat);
    pod.position.y = POD_H / 2;
    pod.receiveShadow = true;
    scene.add(pod);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(POD_R + 0.45, POD_R + 0.45, 0.35, 128, 1, true),
      pbr("marble", ar, 1, 1, { color: 0xdccdb4, side: THREE.BackSide })
    );
    scaleUV(cap.geometry, 90, 0.4);
    cap.position.y = POD_H + 0.1;
    scene.add(cap);

    const standMat = pbr("wall", ar, 1, 1, { color: 0xb9a68c });
    const treadMat = pbr("wall", ar, 1, 1, { color: 0xa8957c });
    const standSide = pbr("wall", ar, 1, 1, { color: 0xb9a68c, side: THREE.BackSide });
    let y = POD_H, rr = POD_R + 0.45;
    const TIERS = 9, DEPTH = 2.05, RISE = 0.9;
    for (let k = 0; k < TIERS; k++) {
      const tread = new THREE.Mesh(scaleUV(new THREE.RingGeometry(rr, rr + DEPTH, 96, 1), (rr + DEPTH) / 2.1, (rr + DEPTH) / 2.1), treadMat);
      tread.rotation.x = -Math.PI / 2;
      tread.position.y = y;
      tread.receiveShadow = k < 3;
      scene.add(tread);
      rr += DEPTH;
      const riser = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(rr, rr, RISE, 96, 1, true), (2 * Math.PI * rr) / 4.2, RISE / 4.2), standSide);
      riser.position.y = y + RISE / 2;
      riser.receiveShadow = k < 3;
      scene.add(riser);
      y += RISE;
    }
    const GAL_R = rr, GAL_Y = y;
    // back gallery floor and wall with arches
    const back = new THREE.Mesh(scaleUV(new THREE.RingGeometry(GAL_R, GAL_R + 4, 96, 1), 24, 24), treadMat);
    back.rotation.x = -Math.PI / 2;
    back.position.y = GAL_Y;
    scene.add(back);
    const bays = 24, bayW = 2 * (GAL_R + 0.1) * Math.tan(Math.PI / bays) + 0.06;
    const bayShape = archBay(bayW, 13, 6.6, 9.4);
    const bayGeo = new THREE.ExtrudeGeometry(bayShape, { depth: 2.4, bevelEnabled: false });
    const bayMat = pbr("wall", ar, 0.24, 0.24, { color: 0xc8b59a });
    const gateSkip = [0.5 / 18, 6.5 / 18, 12.5 / 18];
    for (let i = 0; i < bays; i++) {
      const a = (i + 0.5) / bays * Math.PI * 2;
      const bay = new THREE.Mesh(bayGeo, bayMat);
      bay.name = "buttress";
      const rad = GAL_R + 0.1;
      bay.position.set(Math.cos(a) * rad, GAL_Y, Math.sin(a) * rad);
      bay.rotation.y = Math.PI / 2 - a; // local +z points outward
      bay.castShadow = false;
      scene.add(bay);
    }
    const cornice = new THREE.Mesh(
      scaleUV(new THREE.CylinderGeometry(GAL_R + 2.5, GAL_R + 2.5, 1.4, 128, 1, true), 120, 0.4),
      pbr("marble", ar, 1, 1, { color: 0xd9c9ae, side: THREE.BackSide })
    );
    cornice.position.y = GAL_Y + 13.4;
    scene.add(cornice);
    // dark outer ring behind the arches so openings read as sky, not void
    out.galleryR = GAL_R;

    // ---- Gates --------------------------------------------------------------
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.9, metalness: 0.1 });
    const barMat = new THREE.MeshStandardMaterial({ color: 0x1b1713, roughness: 0.55, metalness: 0.85 });
    const frameMat = pbr("marble", ar, 1, 1, { color: 0xcdbca0 });
    for (let i = 0; i < 3; i++) {
      const a = (0.5 + 6 * i) / 18 * Math.PI * 2;
      const g = new THREE.Group();
      const arch = new THREE.Shape();
      arch.moveTo(-2.2, 0); arch.lineTo(2.2, 0); arch.lineTo(2.2, 2.0); arch.absarc(0, 2.0, 2.2, 0, Math.PI, false); arch.lineTo(-2.2, 0);
      const portal = new THREE.Mesh(new THREE.ShapeGeometry(arch), gateMat);
      portal.position.z = 0.04;
      g.add(portal);
      for (let b = -4; b <= 4; b++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.8, 0.07), barMat);
        bar.position.set(b * 0.5, 1.9, 0.12);
        g.add(bar);
      }
      for (let b = 0; b < 4; b++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.06, 0.07), barMat);
        bar.position.set(0, 0.6 + b * 0.9, 0.12);
        g.add(bar);
      }
      const post = function (x) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.5, 0.7), frameMat);
        m.position.set(x, 2.25, 0.25); g.add(m);
      };
      post(-2.45); post(2.45);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.55, 0.8), frameMat);
      lintel.position.set(0, 4.35, 0.25);
      g.add(lintel);
      const rad = POD_R - 0.02;
      g.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad);
      g.rotation.y = -Math.PI / 2 - a; // face the arena center
      scene.add(g);
    }

    // ---- Torches ------------------------------------------------------------
    const flameTex = glowTexture(128, 0.12);
    const torches = [];
    const TA = [40, 100, 160, 220, 280, 340];
    for (let i = 0; i < TA.length; i++) {
      const a = TA[i] * Math.PI / 180;
      const x = Math.cos(a) * (POD_R - 0.35), z = Math.sin(a) * (POD_R - 0.35);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.6, 8), barMat);
      stand.position.set(x, 3.6 + 0.8, z);
      scene.add(stand);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.16, 0.28, 12), barMat);
      bowl.position.set(x, 3.6 + 1.7, z);
      scene.add(bowl);
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: new THREE.Color(1.0, 0.5, 0.16).multiplyScalar(3.2), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      flame.scale.set(1.7, 2.3, 1);
      flame.position.set(x, 3.6 + 2.2, z);
      scene.add(flame);
      let light = null;
      if (i % 2 === 0) {
        light = new THREE.PointLight(0xff8a3a, 2.6, 22, 2);
        light.position.set(x * 0.96, 3.6 + 2.4, z * 0.96);
        scene.add(light);
      }
      torches.push({ flame: flame, light: light, ph: rnd() * 10 });
    }

    // ---- Dust in the light ------------------------------------------------------
    const DN = low ? 90 : 220;
    const dpos = new Float32Array(DN * 3), dvel = [];
    for (let i = 0; i < DN; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 26;
      dpos[i * 3] = Math.cos(a) * d; dpos[i * 3 + 1] = 0.3 + rnd() * 9; dpos[i * 3 + 2] = Math.sin(a) * d;
      dvel.push([(rnd() - 0.5) * 0.25, (rnd() - 0.3) * 0.1, (rnd() - 0.5) * 0.25, rnd() * 6]);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
    const dust = new THREE.Points(dg, new THREE.PointsMaterial({
      map: glowTexture(64, 0.3), size: 0.08, sizeAttenuation: true, transparent: true, opacity: 0.3,
      color: new THREE.Color(1.0, 0.82, 0.6).multiplyScalar(1.6), blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }));
    dust.frustumCulled = false;
    scene.add(dust);

    // ---- Energy ring (the playable boundary) ------------------------------------
    const cc = document.createElement("canvas");
    cc.width = 256; cc.height = 128;
    const cg = cc.getContext("2d");
    const gr = cg.createLinearGradient(0, 128, 0, 0);
    gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.15, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    cg.fillStyle = gr; cg.fillRect(0, 0, 256, 128);
    cg.strokeStyle = "rgba(255,255,255,0.5)"; cg.lineWidth = 2;
    for (let x = 0; x <= 256; x += 16) { cg.beginPath(); cg.moveTo(x, 128); cg.lineTo(x, 40 + ((x / 16) % 3) * 22); cg.stroke(); }
    const ctex = new THREE.CanvasTexture(cc);
    ctex.wrapS = THREE.RepeatWrapping;
    ctex.repeat.set(36, 1);
    const curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, 4.2, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: ctex, color: new THREE.Color(1, 0.55, 0.22).multiplyScalar(1.6), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })
    );
    curtain.position.y = 2.1;
    scene.add(curtain);
    out.curtain = curtain;

    // ---- Pillars -----------------------------------------------------------------
    const pMat = pbr("marble", ar, 1, 1, { color: 0xe6d8c2 });
    const pMatDark = pbr("wall", ar, 1, 1, { color: 0xb8a68c });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xc89438, metalness: 1, roughness: 0.28, emissive: 0xe6a040, emissiveIntensity: 0.55 });
    out.pillar = function (r) {
      const g = new THREE.Group();
      // round plinth: stays inside the player's collision circle so the camera never clips a corner
      const plinth = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(r * 1.26, r * 1.32, 0.38, 36), 4, 0.5), pMatDark);
      plinth.position.y = 0.19;
      const shaft = new THREE.Mesh(flutedShaft(r, 2.42, 12), pMat);
      shaft.position.y = 0.38 + 1.21;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.2, r * 0.93, 0.22, 28), pMat);
      neck.position.y = 0.38 + 2.42 + 0.11;
      const abacus = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(r * 2.6, 0.2, r * 2.6), 1.2, 0.3), pMatDark);
      abacus.position.y = 0.38 + 2.42 + 0.22 + 0.1;
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.985, 0.05, 10, 40), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.3;
      band.name = "band";
      g.add(plinth, shaft, neck, abacus, band);
      g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; lin(o.material); } });
      return g;
    };

    out.update = function (dt, t, info) {
      // torches
      for (let i = 0; i < torches.length; i++) {
        const q = torches[i];
        const f = 0.78 + 0.22 * Math.sin(t * 11 + q.ph) * Math.sin(t * 7.3 + q.ph * 1.7) + (Math.random() - 0.5) * 0.12;
        q.flame.scale.set(1.5 + f * 0.5, 2.0 + f * 0.8, 1);
        if (q.light) q.light.intensity = 2.0 + f * 1.4;
      }
      // dust
      const p = dg.attributes.position;
      for (let i = 0; i < DN; i++) {
        const v = dvel[i];
        let x = p.getX(i) + (v[0] + Math.sin(t * 0.3 + v[3]) * 0.12) * dt;
        let yy = p.getY(i) + (v[1] + Math.sin(t * 0.5 + v[3] * 2) * 0.04) * dt;
        let z = p.getZ(i) + (v[2] + Math.cos(t * 0.27 + v[3]) * 0.12) * dt;
        if (yy > 10 || yy < 0.2) yy = yy > 10 ? 0.3 : 9.5;
        if (x * x + z * z > 27 * 27) { x *= -0.96; z *= -0.96; }
        p.setXYZ(i, x, yy, z);
      }
      p.needsUpdate = true;
      ctex.offset.x = (t * 0.02) % 1;
      if (out.wellLight && info) out.wellLight.intensity = info.inWell ? 2.4 : 0.9 + Math.sin(t * 3) * 0.2;
    };

    scene.traverse(function (o) { if (o.material) lin(o.material); });
    scene.fog.color.convertSRGBToLinear();
    return out;
  }

  window.ArenaWorld = { lin: lin, build: build, preload: preload, glowTexture: glowTexture, sky: sky };
})();
