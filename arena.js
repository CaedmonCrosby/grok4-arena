/* Grok 4 Arena — coliseum wave defense.
   The camera is the only movement frame: forward is its look, flattened;
   right is forward × up. Enemy noses sit on local −z and yaw with atan2(−dx, −dz). */
(function () {
  const ARENA_R = 27;
  const EYE = 1.62;
  const PLAYER_R = 0.42;
  const WELL_R = 4.3;
  const UP = new THREE.Vector3(0, 1, 0);
  const LAYOUT = [
    { x: 8, z: 6, r: 1.15 },
    { x: -8, z: 6, r: 1.15 },
    { x: 11, z: -6, r: 1.15 },
    { x: -11, z: -6, r: 1.15 },
    { x: 0, z: 14, r: 1.2 },
    { x: 16, z: 0, r: 1.05 },
    { x: -16, z: 0, r: 1.05 }
  ];
  const KIND = {
    skitter:  { hp: 30,  speed: 6.7, r: 0.52, touch: 10, y: 0,    hitY: 0.42, color: 0xd24a32 },
    drone:    { hp: 48,  speed: 4.4, r: 0.58, touch: 0,  y: 1.85, hitY: 1.85, color: 0x3ec8c4, shoot: 1.65, shot: 11, sdmg: 11 },
    brute:    { hp: 156, speed: 3.05, r: 0.95, touch: 18, y: 0,   hitY: 1.05, color: 0xe39a3a, charge: 3.3 },
    splitter: { hp: 44,  speed: 4.6, r: 0.6,  touch: 9,  y: 0.15, hitY: 0.7,  color: 0xd15cff, shoot: 2.2, shot: 9, sdmg: 10 },
    warden:   { hp: 480, speed: 2.5, r: 1.25, touch: 22, y: 0,    hitY: 1.35, color: 0xffd36a, shoot: 1.05, shot: 13, sdmg: 14, slam: 6.5 }
  };

  const canvas = document.getElementById("view");
  const hud = document.getElementById("hud");
  const title = document.getElementById("title");
  const pauseEl = document.getElementById("pause");
  const overEl = document.getElementById("over");
  const map = document.getElementById("map");
  const mapCtx = map.getContext("2d");
  const floatsEl = document.getElementById("floats");

  const keys = { w: false, a: false, s: false, d: false, fire: false, aim: false };
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const proj = new THREE.Vector3();

  let renderer, scene, camera, clock;
  let floorMat, wellMat, curtain;
  let flashLight, boomLight;
  let yaw = 0, pitch = 0, recoil = 0, bobT = 0, shakeAmp = 0;
  let player, pillars, enemies, shots, bombs, pickups, sparks, traces;
  let mode = "title";
  let wave = 1, queue = [], spawnIn = 0, rest = 0, waveLive = false;
  let health = 100, shield = 0, score = 0, best = 0, combo = 1, comboT = 0;
  let dashT = 0, dashCd = 0, dashDirX = 0, dashDirZ = -1, dashSerial = 0, closeCalled = false;
  let bombCd = 0, fireCd = 0, rapidT = 0, iframe = 0, hitStop = 0, slow = 0, hurtFlash = 0;
  let sens = 0.00215, muted = false, hintT = 7, built = false, looping = false, hitUntil = 0;
  let audio, noiseBuf, musicTimer, stepN = 0;

  function $(id) { return document.getElementById(id); }

  function loadBest() {
    try { best = +localStorage.getItem("grok4-arena-best") || 0; } catch (e) { best = 0; }
    try {
      const s = +localStorage.getItem("grok4-arena-sens");
      if (s > 0.0005 && s < 0.006) sens = s;
    } catch (e) {}
    $("sens").value = String(sens);
    $("best-line").textContent = best ? "BEST " + best : "";
  }

  function saveBest() {
    if (score <= best) return;
    best = score;
    try { localStorage.setItem("grok4-arena-best", String(best)); } catch (e) {}
  }

  function announce(text) {
    const el = $("announce");
    el.textContent = text;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
  }

  function floatText(x, y, z, text, color) {
    if (floatsEl.children.length > 24) floatsEl.removeChild(floatsEl.firstChild);
    const el = document.createElement("div");
    el.className = "float";
    el.textContent = text;
    el.style.color = color;
    floatsEl.appendChild(el);
    el._p = { x: x, y: y, z: z, born: performance.now(), el: el };
  }

  function paintFloor() {
    const c = document.createElement("canvas");
    c.width = c.height = 1024;
    const g = c.getContext("2d");
    g.fillStyle = "#14110e";
    g.fillRect(0, 0, 1024, 1024);
    const rad = g.createRadialGradient(512, 512, 40, 512, 512, 520);
    rad.addColorStop(0, "#2a2118");
    rad.addColorStop(0.45, "#18140f");
    rad.addColorStop(1, "#0c0b09");
    g.fillStyle = rad;
    g.fillRect(0, 0, 1024, 1024);
    g.strokeStyle = "rgba(230,177,92,0.28)";
    g.lineWidth = 2;
    for (let i = 1; i <= 7; i++) {
      g.beginPath();
      g.arc(512, 512, 70 * i, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = "rgba(244,236,223,0.05)";
    for (let a = 0; a < 24; a++) {
      const t = a / 24 * Math.PI * 2;
      g.beginPath();
      g.moveTo(512, 512);
      g.lineTo(512 + Math.cos(t) * 500, 512 + Math.sin(t) * 500);
      g.stroke();
    }
    g.strokeStyle = "rgba(230,177,92,0.85)";
    g.lineWidth = 8;
    g.beginPath();
    g.arc(512, 512, WELL_R / ARENA_R * 512, 0, Math.PI * 2);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function paintSky() {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#07060c";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 10; i++) {
      const x = Math.random() * 512, y = Math.random() * 512, r = 40 + Math.random() * 120;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, i % 2 ? "rgba(180,70,40,0.55)" : "rgba(90,60,140,0.45)");
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function buildWorld() {
    if (built) return;
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(0x07060a, 1);
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x100c09, 24, 62);
    camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 200);
    camera.rotation.order = "YXZ";
    scene.add(new THREE.HemisphereLight(0xffe2c0, 0x1a120c, 0.72));
    const sun = new THREE.DirectionalLight(0xfff0dd, 1.15);
    sun.position.set(18, 28, 10);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x6a78c8, 0.28);
    rim.position.set(-16, 10, -18);
    scene.add(rim);
    flashLight = new THREE.PointLight(0xffe2b0, 0, 9);
    boomLight = new THREE.PointLight(0xff6630, 0, 16);
    scene.add(flashLight, boomLight);

    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(90, 24, 16),
      new THREE.MeshBasicMaterial({ map: paintSky(), side: THREE.BackSide })
    );
    sky.name = "sky";
    scene.add(sky);

    const stars = new Float32Array(600);
    for (let i = 0; i < 200; i++) {
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const s = Math.sqrt(1 - u * u) * 70;
      stars[i * 3] = Math.cos(a) * s;
      stars[i * 3 + 1] = u * 40 + 8;
      stars[i * 3 + 2] = Math.sin(a) * s;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(stars, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xf4ecdf, size: 0.18 })));

    floorMat = new THREE.MeshStandardMaterial({ map: paintFloor(), roughness: 0.92, metalness: 0.08 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R, 64), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.name = "floor";
    scene.add(floor);

    wellMat = new THREE.MeshStandardMaterial({
      color: 0x3a2a14, emissive: 0xe6b15c, emissiveIntensity: 0.35, roughness: 0.45
    });
    const well = new THREE.Mesh(new THREE.CircleGeometry(WELL_R, 40), wellMat);
    well.rotation.x = -Math.PI / 2;
    well.position.y = 0.03;
    scene.add(well);

    curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_R, ARENA_R, 5.2, 48, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0xc4783a, emissive: 0x7a3418, emissiveIntensity: 0.55,
        transparent: true, opacity: 0.16, side: THREE.DoubleSide, roughness: 0.4
      })
    );
    curtain.position.y = 2.5;
    scene.add(curtain);

    const stone = new THREE.MeshStandardMaterial({ color: 0x2a241c, roughness: 0.86, metalness: 0.12 });
    for (let i = 0; i < 18; i++) {
      if (i % 6 === 0) continue;
      const a = (i + 0.5) / 18 * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(9.2, 6.4, 1.15), stone);
      const rad = ARENA_R + 0.85;
      b.position.set(Math.cos(a) * rad, 3.2, Math.sin(a) * rad);
      // local +z points outward: rotation.y = π/2 − a. Checked at a = 0 → outward +x.
      b.rotation.y = Math.PI / 2 - a;
      b.userData.out = a;
      b.name = "buttress";
      scene.add(b);
    }

    pillars = LAYOUT.map(function (p) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 0.62, metalness: 0.22 });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r * 1.05, 3.1, 12), mat);
      mesh.position.set(p.x, 1.55, p.z);
      scene.add(mesh);
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(p.r + 0.05, 0.045, 6, 18),
        new THREE.MeshStandardMaterial({ color: 0xe6b15c, emissive: 0xe6b15c, emissiveIntensity: 0.8 })
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.3;
      mesh.add(band);
      const wire = new THREE.Mesh(
        new THREE.RingGeometry(p.r - 0.04, p.r, 28),
        new THREE.MeshBasicMaterial({ color: 0xff3355, side: THREE.DoubleSide })
      );
      wire.rotation.x = -Math.PI / 2;
      wire.position.set(p.x, 0.05, p.z);
      wire.visible = false;
      wire.name = "collider-ring";
      scene.add(wire);
      return { x: p.x, z: p.z, r: p.r, mesh: mesh, wire: wire };
    });

    const gun = new THREE.Group();
    gun.name = "gun";
    const metal = new THREE.MeshStandardMaterial({ color: 0x2c2824, metalness: 0.72, roughness: 0.32 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xe6b15c, emissive: 0xe6b15c, emissiveIntensity: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.46), metal);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.28), metal);
    barrel.position.set(0, 0.03, -0.32);
    const cell = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.1), glow);
    cell.position.set(0, 0.06, -0.05);
    cell.name = "cell";
    gun.add(body, barrel, cell);
    gun.position.set(0.26, -0.28, -0.55);
    camera.add(gun);
    scene.add(camera);

    sparks = [];
    for (let i = 0; i < 80; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0xffe0b0 })
      );
      m.visible = false;
      scene.add(m);
      sparks.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0 });
    }
    traces = [];
    for (let i = 0; i < 12; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe6c2 }));
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      traces.push({ line: line, life: 0 });
    }

    enemies = [];
    shots = [];
    bombs = [];
    pickups = [];
    player = { x: 0, z: 11, vx: 0, vz: 0 };
    clock = new THREE.Clock();
    built = true;
    window.addEventListener("resize", onResize);
  }

  function onResize() {
    if (!renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function aimCamera() {
    camera.rotation.order = "YXZ";
    camera.rotation.set(Math.max(-1.2, Math.min(1.2, pitch + recoil)), yaw, 0);
    camera.updateMatrixWorld();
  }

  function cameraBasis() {
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, -1);
    else fwd.normalize();
    right.crossVectors(fwd, UP);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    else right.normalize();
  }

  function pushCircle(pos, radius, cx, cz, cr) {
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d = Math.hypot(dx, dz);
    const min = radius + cr;
    if (d >= min) return;
    if (d < 1e-6) { pos.x += min; return; }
    const s = min / d;
    pos.x = cx + dx * s;
    pos.z = cz + dz * s;
  }

  function clampArena(pos, radius) {
    const d = Math.hypot(pos.x, pos.z);
    const max = ARENA_R - radius - 0.15;
    if (d > max && d > 1e-6) {
      pos.x *= max / d;
      pos.z *= max / d;
    }
  }

  function applyPlayerMotion(dt) {
    aimCamera();
    cameraBasis();
    const wishF = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    const wishR = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    let wx = fwd.x * wishF + right.x * wishR;
    let wz = fwd.z * wishF + right.z * wishR;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-5) { wx /= wl; wz /= wl; }
    if (dashT > 0) {
      dashT -= dt;
      player.vx = dashDirX * 21;
      player.vz = dashDirZ * 21;
    } else {
      const accel = 68;
      player.vx += wx * accel * dt;
      player.vz += wz * accel * dt;
      const max = keys.aim ? 4.4 : 8.5;
      const sp = Math.hypot(player.vx, player.vz);
      if (sp > max) { player.vx = player.vx / sp * max; player.vz = player.vz / sp * max; }
      if (wl < 1e-5) {
        const f = Math.exp(-9 * dt);
        player.vx *= f;
        player.vz *= f;
      }
    }
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    for (let i = 0; i < pillars.length; i++) pushCircle(player, PLAYER_R, pillars[i].x, pillars[i].z, pillars[i].r);
    clampArena(player, PLAYER_R);
    recoil *= Math.exp(-11 * dt);
    const moving = Math.hypot(player.vx, player.vz) > 1.2 && dashT <= 0;
    if (moving) bobT += dt * Math.hypot(player.vx, player.vz);
    const bob = moving ? Math.sin(bobT * 1.35) * 0.04 : 0;
    let sx = 0, sy = 0;
    if (shakeAmp > 0) {
      sx = (Math.random() - 0.5) * shakeAmp;
      sy = (Math.random() - 0.5) * shakeAmp;
      shakeAmp = Math.max(0, shakeAmp - dt * 1.8);
    }
    camera.position.set(player.x + sx, EYE + bob + sy, player.z);
    camera.updateMatrixWorld();
  }

  function faceFlat(mesh, dx, dz) {
    if (dx * dx + dz * dz < 1e-8) return;
    mesh.rotation.y = Math.atan2(-dx, -dz);
  }

  function makeMat(color, em) {
    return new THREE.MeshStandardMaterial({
      color: color, roughness: 0.42, metalness: 0.18,
      emissive: color, emissiveIntensity: em
    });
  }

  function box(parent, w, h, d, x, y, z, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  function createEnemy(kind, x, z, opt) {
    opt = opt || {};
    const k = KIND[kind];
    const scale = opt.hpScale || (1 + (wave - 1) * 0.055);
    const g = new THREE.Group();
    const body = makeMat(k.color, 0.25);
    const core = makeMat(0xfff1d2, 0.9);
    if (kind === "skitter") {
      box(g, 0.95, 0.28, 0.7, 0, 0.36, 0, body);
      box(g, 0.12, 0.22, 0.12, 0.32, 0.18, 0.2, body);
      box(g, 0.12, 0.22, 0.12, -0.32, 0.18, 0.2, body);
      box(g, 0.12, 0.22, 0.12, 0.32, 0.18, -0.2, body);
      box(g, 0.12, 0.22, 0.12, -0.32, 0.18, -0.2, body);
    } else if (kind === "drone") {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), body));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 6, 18), core);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    } else if (kind === "brute") {
      box(g, 1.15, 1.35, 0.8, 0, 0.95, 0, body);
      box(g, 0.38, 0.38, 0.38, 0.7, 1.15, 0, body);
      box(g, 0.38, 0.38, 0.38, -0.7, 1.15, 0, body);
    } else if (kind === "splitter") {
      const oct = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), body);
      oct.position.y = 0.62;
      g.add(oct);
    } else {
      box(g, 1.4, 1.9, 1.0, 0, 1.15, 0, body);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 16), core);
      crown.position.y = 2.25;
      crown.rotation.x = Math.PI / 2;
      g.add(crown);
    }
    const nose = box(g, 0.14, 0.14, 0.28, 0, k.hitY, -0.55, core);
    nose.name = "nose";
    g.position.set(x, k.y, z);
    let ring = null;
    if (kind === "warden") {
      ring = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 6.4, 40),
        new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
    }
    const bar = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xff5a36 })
    );
    if (scene && !opt.noScene) {
      scene.add(g);
      scene.add(bar);
      if (ring) scene.add(ring);
    }
    return {
      kind: kind, x: x, z: z, y: k.y, hp: Math.round(k.hp * (opt.hpScale ? opt.hpScale : scale)),
      maxHp: Math.round(k.hp * (opt.hpScale ? opt.hpScale : scale)),
      r: k.r, hitY: k.hitY, mesh: g, bar: bar, nose: nose,
      flash: 0, touchCd: 0, shootCd: 0.6 + Math.random(), chargeCd: 1.2, wind: 0, charging: 0,
      slamCd: 2.5, slam: 0, phase: Math.random() * 6, noDrop: !!opt.noDrop,
      dashHit: 0, dead: false, removed: false, core: core, body: body, ring: ring
    };
  }

  function syncEnemy(e, dt) {
    const hop = e.kind === "skitter" ? Math.abs(Math.sin(bobT * 2 + e.phase)) * 0.1 : 0;
    e.mesh.position.set(e.x, e.y + hop, e.z);
    faceFlat(e.mesh, player.x - e.x, player.z - e.z);
    e.mesh.updateMatrixWorld();
    if (e.flash > 0) {
      e.flash -= dt;
      e.core.emissive.setHex(0xffffff);
      e.body.emissive.setHex(0xffffff);
    } else {
      e.core.emissive.setHex(0xfff1d2);
      e.body.emissive.setHex(e.kind === "warden" && e.hp < e.maxHp * 0.45 ? 0xff4422 : KIND[e.kind].color);
      const hot = e.wind > 0 || e.charging > 0 || e.slam > 0;
      e.core.emissiveIntensity = hot ? 1.8 : 0.9;
      e.body.emissiveIntensity = hot ? 0.85 : 0.25;
    }
    if (e.ring) {
      e.ring.visible = e.slam > 0;
      e.ring.position.set(e.x, 0.08, e.z);
      e.ring.scale.setScalar(Math.max(0.08, 1 - e.slam / 0.7));
    }
    const hp = Math.max(0.04, e.hp / e.maxHp);
    e.bar.scale.x = hp;
    e.bar.position.set(e.x, e.y + e.hitY + 0.85, e.z);
    e.bar.quaternion.copy(camera.quaternion);
    e.bar.visible = mode === "play";
  }

  function stepEnemy(e, dt) {
    if (e.dead) return;
    const dx = player.x - e.x;
    const dz = player.z - e.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;
    const k = KIND[e.kind];
    let mx = 0, mz = 0;
    if (e.kind === "drone") {
      const want = dist < 8 ? -1 : dist > 13 ? 1 : 0;
      const strafe = Math.sin(performance.now() * 0.001 + e.phase);
      mx = nx * want * k.speed + (-nz) * strafe * k.speed * 0.8;
      mz = nz * want * k.speed + nx * strafe * k.speed * 0.8;
      e.y = 1.85 + Math.sin(performance.now() * 0.002 + e.phase) * 0.12;
    } else if (e.charging > 0) {
      e.charging -= dt;
      mx = e.chargeX * 15;
      mz = e.chargeZ * 15;
    } else if (e.wind > 0) {
      e.wind -= dt;
      e.core.emissiveIntensity = 1.6;
      if (e.wind <= 0) {
        e.charging = 0.48;
        e.chargeX = nx;
        e.chargeZ = nz;
      }
    } else {
      const zig = e.kind === "skitter" ? Math.sin(performance.now() * 0.006 + e.phase) * 0.7 : 0;
      mx = (nx + (-nz) * zig) * k.speed;
      mz = (nz + nx * zig) * k.speed;
      if (e.kind === "brute") {
        e.chargeCd -= dt;
        if (e.chargeCd <= 0 && dist < 16) {
          e.chargeCd = k.charge;
          e.wind = 0.55;
        }
      }
    }
    if (e.kind === "warden") {
      e.slamCd -= dt;
      if (e.slamCd <= 0) { e.slamCd = k.slam; e.slam = 0.7; }
      if (e.slam > 0) {
        e.slam -= dt;
        if (e.slam <= 0) slam(e);
      }
    }
    e.x += mx * dt;
    e.z += mz * dt;
    const pos = { x: e.x, z: e.z };
    for (let i = 0; i < pillars.length; i++) pushCircle(pos, e.r, pillars[i].x, pillars[i].z, pillars[i].r);
    clampArena(pos, e.r);
    e.x = pos.x;
    e.z = pos.z;
    separate(e);
    pos.x = e.x;
    pos.z = e.z;
    clampArena(pos, e.r);
    e.x = pos.x;
    e.z = pos.z;
    if (k.shoot) {
      e.shootCd -= dt;
      const fan = e.kind === "warden" ? 5 : 1;
      if (e.shootCd <= 0 && dist < 22 && e.wind <= 0) {
        e.shootCd = k.shoot * (e.kind === "warden" && e.hp < e.maxHp * 0.45 ? 0.62 : 1);
        for (let i = 0; i < fan; i++) {
          const spread = fan === 1 ? (Math.random() - 0.5) * 0.08 : (i - 2) * 0.18;
          const dirx = nx * Math.cos(spread) - nz * Math.sin(spread);
          const dirz = nz * Math.cos(spread) + nx * Math.sin(spread);
          const rise = (EYE - e.hitY) / Math.max(4, dist);
          launchShot(e.x, e.hitY, e.z, dirx * k.shot, rise * k.shot, dirz * k.shot, k.sdmg, k.color);
        }
        sfx("enemy");
      }
    }
    if (k.touch && dist < e.r + PLAYER_R + 0.12) {
      e.touchCd -= dt;
      const dmg = e.charging > 0 ? 24 : k.touch;
      if (e.touchCd <= 0) {
        e.touchCd = 0.55;
        damagePlayer(dmg);
      }
    }
    if (dashT > 0 && dist < e.r + PLAYER_R + 0.2 && e.dashHit !== dashSerial) {
      e.dashHit = dashSerial;
      hurtEnemy(e, 14);
      e.x -= nx * 0.4;
      e.z -= nz * 0.4;
      sfx("cut");
    }
    syncEnemy(e, dt);
  }

  function separate(e) {
    for (let i = 0; i < enemies.length; i++) {
      const o = enemies[i];
      if (o === e) continue;
      const dx = e.x - o.x, dz = e.z - o.z;
      const d = Math.hypot(dx, dz);
      const min = e.r + o.r;
      if (d > 0 && d < min) {
        const s = (min - d) / d * 0.5;
        e.x += dx * s;
        e.z += dz * s;
      }
    }
  }

  function launchShot(x, y, z, vx, vy, vz, dmg, color) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 6),
      new THREE.MeshBasicMaterial({ color: color })
    );
    m.position.set(x, y, z);
    scene.add(m);
    shots.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, dmg: dmg, life: 3.2, mesh: m, closed: false });
  }

  function hurtEnemy(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 0.07;
    burst(e.x, e.hitY, e.z, KIND[e.kind].color, 4, 4);
    if (e.hp <= 0) e.dead = true;
  }

  function killEnemy(index) {
    const e = enemies[index];
    if (!e || e.removed) return;
    e.removed = true;
    const gained = addScore(e.kind === "warden" ? 1500 : e.kind === "brute" ? 220 : e.kind === "drone" ? 140 : e.kind === "splitter" ? 160 : 100);
    floatText(e.x, e.hitY + 0.4, e.z, "+" + gained, "#e6b15c");
    combo += 1;
    comboT = 2.4;
    if (combo === 5) announce("ON A TEAR");
    if (combo === 10) announce("RAMPAGE");
    if (combo === 20) announce("UNSTOPPABLE");
    burst(e.x, e.hitY, e.z, KIND[e.kind].color, e.kind === "warden" ? 28 : 12, 7);
    sfx(e.kind === "warden" ? "boom" : "kill");
    hitStop = 0.04;
    shakeAmp = Math.max(shakeAmp, e.kind === "warden" ? 0.4 : 0.08);
    if (e.kind === "warden") { slow = 0.55; announce("RING HELD"); }
    if (e.kind === "splitter") {
      enemies.push(createEnemy("skitter", e.x + 0.7, e.z, { hpScale: 0.55, noDrop: true }));
      enemies.push(createEnemy("skitter", e.x - 0.7, e.z, { hpScale: 0.55, noDrop: true }));
    }
    if (!e.noDrop && Math.random() < 0.24) dropPickup(e.x, e.z);
    scene.remove(e.mesh);
    scene.remove(e.bar);
    if (e.ring) scene.remove(e.ring);
    enemies.splice(index, 1);
  }

  function addScore(base) {
    const mult = Math.max(1, combo);
    const well = inWell() ? 2 : 1;
    const n = Math.round(base * mult * well);
    score += n;
    return n;
  }

  function inWell() {
    return Math.hypot(player.x, player.z) < WELL_R;
  }

  function dropPickup(x, z) {
    const roll = Math.random();
    const type = roll < 0.4 ? "heal" : roll < 0.7 ? "rapid" : "shield";
    const color = type === "heal" ? 0xff5a4a : type === "rapid" ? 0xffd36a : 0x8fd0ff;
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshStandardMaterial({
      color: color, emissive: color, emissiveIntensity: 0.8, roughness: 0.3
    }));
    m.position.set(x, 0.7, z);
    scene.add(m);
    pickups.push({ type: type, x: x, z: z, mesh: m, t: 0 });
  }

  function takePickup(p) {
    if (p.type === "heal") health = Math.min(100, health + 36);
    if (p.type === "rapid") { rapidT = 5.5; announce("OVERCHARGE"); }
    if (p.type === "shield") { shield = 48; announce("AEGIS"); }
    sfx("pick");
    scene.remove(p.mesh);
  }

  function damagePlayer(n) {
    if (iframe > 0 || rest > 0 || mode !== "play" || n <= 0) return;
    if (shield > 0) {
      const use = Math.min(shield, n);
      shield -= use;
      n -= use;
      if (shield <= 0) announce("SHIELD DOWN");
    }
    if (n <= 0) return;
    if (inWell()) n *= 1.28;
    health -= n;
    hurtFlash = 0.28;
    shakeAmp = Math.max(shakeAmp, 0.22);
    sfx("hurt");
    if (health <= 0) die();
  }

  function die() {
    if (mode === "dead") return;
    mode = "dead";
    health = 0;
    saveBest();
    document.exitPointerLock();
    $("over-line").textContent = "WAVE " + wave + "  ·  " + score + (score >= best ? "  ·  BEST" : "");
    overEl.classList.remove("hidden");
    sfx("boom");
  }

  function burst(x, y, z, color, n, speed) {
    let left = n;
    for (let i = 0; i < sparks.length && left > 0; i++) {
      const s = sparks[i];
      if (s.life > 0) continue;
      s.life = 0.28 + Math.random() * 0.22;
      s.mesh.visible = true;
      s.mesh.position.set(x, y, z);
      s.mesh.material.color.setHex(color);
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI - 0.4;
      s.vx = Math.cos(a) * Math.cos(b) * speed;
      s.vy = Math.sin(b) * speed + 1;
      s.vz = Math.sin(a) * Math.cos(b) * speed;
      left--;
    }
  }

  function tracer(x0, y0, z0, x1, y1, z1) {
    for (let i = 0; i < traces.length; i++) {
      const t = traces[i];
      if (t.life > 0) continue;
      const a = t.line.geometry.attributes.position;
      a.setXYZ(0, x0, y0, z0);
      a.setXYZ(1, x1, y1, z1);
      a.needsUpdate = true;
      t.line.visible = true;
      t.life = 0.045;
      return;
    }
  }

  function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, radius) {
    const lx = ox - cx, ly = oy - cy, lz = oz - cz;
    const b = lx * dx + ly * dy + lz * dz;
    const c = lx * lx + ly * ly + lz * lz - radius * radius;
    const h = b * b - c;
    if (h < 0) return null;
    const t = -b - Math.sqrt(h);
    if (t < 0.12) return null;
    return t;
  }

  function fire() {
    camera.getWorldDirection(aim);
    const spread = (keys.aim ? 0.002 : 0.007) + (Math.hypot(player.vx, player.vz) > 3 ? 0.01 : 0);
    aim.x += (Math.random() - 0.5) * spread;
    aim.y += (Math.random() - 0.5) * spread;
    aim.z += (Math.random() - 0.5) * spread;
    aim.normalize();
    const origin = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    const pierce = inWell() ? 2 : 1;
    let hits = 0;
    const seen = [];
    let guard = 0;
    while (hits < pierce && guard++ < 4) {
      let best = 48;
      let kind = "air";
      let enemy = null;
      let px = 0, py = 0, pz = 0;
      if (aim.y < -0.02) {
        const t = (0.02 - origin.y) / aim.y;
        if (t > 0.12 && t < best) {
          best = t; kind = "floor";
          px = origin.x + aim.x * t; py = 0.02; pz = origin.z + aim.z * t;
        }
      }
      for (let i = 0; i < pillars.length; i++) {
        const t = raySphere(origin.x, origin.y, origin.z, aim.x, aim.y, aim.z, pillars[i].x, 1.4, pillars[i].z, pillars[i].r);
        if (t && t < best) {
          best = t; kind = "pillar"; enemy = null;
          px = origin.x + aim.x * t; py = origin.y + aim.y * t; pz = origin.z + aim.z * t;
        }
      }
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (seen.indexOf(e) >= 0) continue;
        const t = raySphere(origin.x, origin.y, origin.z, aim.x, aim.y, aim.z, e.x, e.hitY, e.z, e.r);
        if (t && t < best) {
          best = t; kind = "enemy"; enemy = e;
          px = origin.x + aim.x * t; py = origin.y + aim.y * t; pz = origin.z + aim.z * t;
        }
      }
      const muzzle = camera.localToWorld(new THREE.Vector3(0.26, -0.24, -0.7));
      tracer(muzzle.x, muzzle.y, muzzle.z, px || origin.x + aim.x * best, py || origin.y + aim.y * best, pz || origin.z + aim.z * best);
      if (kind === "enemy") {
        hurtEnemy(enemy, 16);
        seen.push(enemy);
        hits++;
        sfx("hit");
        $("crosshair").classList.add("hit");
        hitUntil = performance.now() + 90;
        floatText(enemy.x, enemy.hitY, enemy.z, "16", "#f4ecdf");
        origin.x = px + aim.x * 0.3;
        origin.y = py + aim.y * 0.3;
        origin.z = pz + aim.z * 0.3;
        if (hits < pierce) continue;
      } else if (kind === "pillar" || kind === "floor") {
        burst(px, py, pz, 0xffe0b0, 3, 2.5);
      }
      break;
    }
    recoil = Math.min(0.11, recoil + (keys.aim ? 0.008 : 0.016));
    shakeAmp = Math.max(shakeAmp, 0.035);
    flashLight.intensity = 7;
    flashLight.position.copy(camera.position);
    const gun = camera.getObjectByName("gun");
    gun.position.z = -0.7;
    sfx("shoot");
  }

  function throwBomb() {
    cameraBasis();
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd36a })
    );
    const y = 1.4;
    m.position.set(player.x, y, player.z);
    scene.add(m);
    bombs.push({
      x: player.x, y: y, z: player.z,
      vx: fwd.x * 13, vy: 6.5, vz: fwd.z * 13,
      mesh: m, bounces: 0, life: 1.15
    });
    sfx("toss");
  }

  function explode(x, y, z) {
    burst(x, y, z, 0xff7a3a, 18, 8);
    boomLight.position.set(x, y + 0.5, z);
    boomLight.intensity = 10;
    shakeAmp = Math.max(shakeAmp, 0.28);
    sfx("boom");
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const d = Math.hypot(e.x - x, e.hitY - y, e.z - z);
      if (d < 5) {
        hurtEnemy(e, 78 * (1 - d / 5));
        const n = d || 1;
        e.x += (e.x - x) / n * 0.8;
        e.z += (e.z - z) / n * 0.8;
      }
    }
    const pd = Math.hypot(player.x - x, player.z - z);
    if (pd < 3.4) damagePlayer(16 * (1 - pd / 3.4));
  }

  function slam(e) {
    burst(e.x, 0.2, e.z, 0xffd36a, 10, 6);
    const d = Math.hypot(player.x - e.x, player.z - e.z);
    if (d < 6.4) damagePlayer(28 * (1 - d / 6.4));
    sfx("boom");
    shakeAmp = Math.max(shakeAmp, 0.3);
  }

  function startDash() {
    if (dashCd > 0 || dashT > 0 || mode !== "play") return;
    aimCamera();
    cameraBasis();
    const wishF = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    const wishR = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    let x = fwd.x * wishF + right.x * wishR;
    let z = fwd.z * wishF + right.z * wishR;
    const l = Math.hypot(x, z);
    if (l < 0.2) { x = fwd.x; z = fwd.z; }
    else { x /= l; z /= l; }
    dashDirX = x;
    dashDirZ = z;
    dashT = 0.16;
    dashCd = 0.88;
    iframe = 0.22;
    dashSerial++;
    closeCalled = false;
    sfx("dash");
  }

  function planWave(n) {
    const list = [];
    if (n % 5 === 0) {
      list.push("warden");
      for (let i = 0; i < 3 + Math.floor(n / 5); i++) list.push("skitter");
      return list;
    }
    const sk = 4 + n;
    const dr = Math.floor(n / 2);
    const br = n >= 3 ? 1 + Math.floor((n - 3) / 3) : 0;
    const sp = n >= 4 ? Math.floor(n / 4) : 0;
    for (let i = 0; i < sk; i++) list.push("skitter");
    for (let i = 0; i < dr; i++) list.push("drone");
    for (let i = 0; i < br; i++) list.push("brute");
    for (let i = 0; i < sp; i++) list.push("splitter");
    return list;
  }

  function spawnPoint() {
    for (let attempt = 0; attempt < 14; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const rad = ARENA_R - 2.4;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (Math.hypot(x - player.x, z - player.z) < 8) continue;
      let blocked = false;
      for (let i = 0; i < pillars.length; i++) {
        if (Math.hypot(x - pillars[i].x, z - pillars[i].z) < pillars[i].r + 1.6) blocked = true;
      }
      if (!blocked) return { x: x, z: z };
    }
    return { x: 0, z: -(ARENA_R - 3) };
  }

  function beginWave(n) {
    wave = n;
    queue = planWave(n);
    if (queue[0] === "warden") {
      const w = createEnemy("warden", 0, -12);
      enemies.push(w);
      queue.shift();
      announce("WARDEN");
    } else {
      announce("WAVE " + n);
    }
    spawnIn = 0.35;
    waveLive = true;
    rest = 0;
  }

  function sweepDead() {
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (enemies[i].dead) killEnemy(i);
    }
  }

  function update(dt) {
    if (mode !== "play") return;
    const real = dt;
    let scale = 1;
    if (hitStop > 0) { hitStop -= real; scale = 0.08; }
    else if (slow > 0) { slow -= real; scale = 0.32; }
    const step = real * scale;
    if (iframe > 0) iframe -= step;
    if (dashCd > 0) dashCd -= step;
    if (bombCd > 0) bombCd -= step;
    if (fireCd > 0) fireCd -= step;
    if (rapidT > 0) rapidT -= step;
    if (comboT > 0) {
      comboT -= step;
      if (comboT <= 0 && combo > 1) {
        if (combo >= 5) floatText(player.x, EYE, player.z, "STREAK LOST", "#a39888");
        combo = 1;
      }
    }
    applyPlayerMotion(step);
    const gun = camera.getObjectByName("gun");
    const ads = keys.aim;
    const gx = ads ? 0.02 : 0.26;
    const gy = ads ? -0.2 : -0.28;
    const gz = ads ? -0.42 : -0.55;
    gun.position.x += (gx - gun.position.x) * Math.min(1, step * 12);
    gun.position.y += (gy - gun.position.y) * Math.min(1, step * 12);
    gun.position.z += (gz - gun.position.z) * Math.min(1, step * 14);
    const fov = ads ? 56 : 74;
    camera.fov += (fov - camera.fov) * Math.min(1, real * 10);
    camera.updateProjectionMatrix();
    if (keys.fire && fireCd <= 0 && rest <= 0) {
      fire();
      fireCd = rapidT > 0 ? 0.07 : 0.15;
    }
    if (flashLight.intensity > 0) flashLight.intensity = Math.max(0, flashLight.intensity - real * 50);
    if (boomLight.intensity > 0) boomLight.intensity = Math.max(0, boomLight.intensity - real * 18);
    const cell = gun.getObjectByName("cell");
    cell.material.emissiveIntensity = rapidT > 0 ? 2.2 : 0.9;

    if (rest > 0) {
      rest -= step;
      if (rest <= 0) beginWave(wave + 1);
    } else if (waveLive && queue.length === 0 && enemies.length === 0) {
      waveLive = false;
      rest = 2.5;
      health = Math.min(100, health + 18);
      announce("RING HELD");
      sfx("wave");
    } else if (queue.length) {
      spawnIn -= step;
      if (spawnIn <= 0) {
        const kind = queue.shift();
        const p = kind === "warden" ? { x: 0, z: -12 } : spawnPoint();
        enemies.push(createEnemy(kind, p.x, p.z));
        spawnIn = 0.42;
      }
    }

    for (let i = 0; i < enemies.length; i++) stepEnemy(enemies[i], step);
    sweepDead();

    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.life -= step;
      s.x += s.vx * step;
      s.y += s.vy * step;
      s.z += s.vz * step;
      s.mesh.position.set(s.x, s.y, s.z);
      let dead = s.life <= 0 || s.y < 0.15;
      if (!dead) {
        for (let p = 0; p < pillars.length; p++) {
          if (Math.hypot(s.x - pillars[p].x, s.z - pillars[p].z) < pillars[p].r && s.y < 3) dead = true;
        }
      }
      const pd = Math.hypot(s.x - player.x, s.z - player.z, s.y - EYE);
      if (!dead && dashT > 0 && !s.closed && pd < 1.3 && pd > 0.35) {
        s.closed = true;
        addScore(40);
        floatText(player.x, EYE + 0.2, player.z, "CLOSE", "#f4ecdf");
        if (!closeCalled) { closeCalled = true; announce("CLOSE"); }
      }
      if (!dead && pd < 0.5) {
        damagePlayer(s.dmg);
        dead = true;
      }
      if (dead) {
        scene.remove(s.mesh);
        shots.splice(i, 1);
      }
    }

    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      b.life -= step;
      b.vy -= 18 * step;
      b.x += b.vx * step;
      b.y += b.vy * step;
      b.z += b.vz * step;
      if (b.y < 0.2) {
        b.y = 0.2;
        b.bounces++;
        b.vy = Math.abs(b.vy) * 0.42;
        b.vx *= 0.7;
        b.vz *= 0.7;
      }
      const pos = { x: b.x, z: b.z };
      clampArena(pos, 0.2);
      b.x = pos.x;
      b.z = pos.z;
      b.mesh.position.set(b.x, b.y, b.z);
      if (b.life <= 0 || b.bounces >= 2) {
        explode(b.x, b.y, b.z);
        scene.remove(b.mesh);
        bombs.splice(i, 1);
        sweepDead();
      }
    }

    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.t += step;
      p.mesh.position.y = 0.7 + Math.sin(p.t * 3) * 0.12;
      p.mesh.rotation.y += step * 2;
      if (Math.hypot(p.x - player.x, p.z - player.z) < 1.15) {
        takePickup(p);
        pickups.splice(i, 1);
      }
    }

    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      if (s.life <= 0) continue;
      s.life -= step;
      s.vy -= 12 * step;
      s.mesh.position.x += s.vx * step;
      s.mesh.position.y += s.vy * step;
      s.mesh.position.z += s.vz * step;
      if (s.life <= 0) s.mesh.visible = false;
    }
    for (let i = 0; i < traces.length; i++) {
      if (traces[i].life > 0) {
        traces[i].life -= real;
        if (traces[i].life <= 0) traces[i].line.visible = false;
      }
    }

    const sky = scene.getObjectByName("sky");
    if (sky) sky.rotation.y += real * 0.012;
    if (wellMat) wellMat.emissiveIntensity = inWell() ? 0.95 : 0.28 + Math.sin(performance.now() * 0.003) * 0.08;
    if (hintT > 0) hintT -= real;
    hurtFlash = Math.max(0, hurtFlash - real);
    drawHud();
    stepN++;
  }

  function drawHud() {
    $("score").textContent = String(score);
    $("wave").textContent = rest > 0 ? "HOLD THE RING" : "WAVE " + wave;
    $("combo").textContent = "×" + combo;
    $("combo-bar").style.width = (combo > 1 ? Math.max(0, comboT / 2.4) * 100 : 0) + "%";
    $("health").style.width = Math.max(0, health) + "%";
    $("health-n").textContent = String(Math.max(0, Math.ceil(health)));
    $("shield").style.width = Math.min(100, shield / 48 * 100) + "%";
    $("dash").style.width = (dashCd > 0 ? (1 - dashCd / 0.88) * 100 : 100) + "%";
    $("grenade").style.width = (bombCd > 0 ? (1 - bombCd / 5.4) * 100 : 100) + "%";
    $("well").style.opacity = inWell() ? "1" : "0";
    $("hint").style.opacity = hintT > 0 ? "1" : "0";
    $("hurt").style.opacity = String(Math.max(hurtFlash, health < 32 ? (0.28 + Math.sin(performance.now() * 0.01) * 0.08) : 0));
    const warden = enemies.filter(function (e) { return e.kind === "warden"; })[0];
    $("boss").classList.toggle("hidden", !warden);
    if (warden) $("boss-bar").style.width = Math.max(0, warden.hp / warden.maxHp * 100) + "%";
    if (performance.now() > hitUntil) $("crosshair").classList.remove("hit");
    drawMap();
    const nodes = floatsEl.children;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const el = nodes[i];
      const age = (performance.now() - el._p.born) / 700;
      if (age > 1) { floatsEl.removeChild(el); continue; }
      proj.set(el._p.x, el._p.y + age * 0.6, el._p.z).project(camera);
      if (proj.z > 1) { el.style.opacity = "0"; continue; }
      el.style.opacity = String(1 - age);
      el.style.left = (proj.x * 0.5 + 0.5) * window.innerWidth + "px";
      el.style.top = (-proj.y * 0.5 + 0.5) * window.innerHeight + "px";
    }
  }

  function drawMap() {
    const w = map.width, c = mapCtx;
    c.clearRect(0, 0, w, w);
    c.save();
    c.translate(w / 2, w / 2);
    c.rotate(yaw);
    const s = w / (ARENA_R * 2.15);
    c.strokeStyle = "rgba(230,177,92,0.7)";
    c.beginPath();
    c.arc(0, 0, ARENA_R * s, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "rgba(230,177,92,0.35)";
    c.beginPath();
    c.arc(0, 0, WELL_R * s, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#6e655b";
    for (let i = 0; i < pillars.length; i++) {
      c.beginPath();
      c.arc(pillars[i].x * s, pillars[i].z * s, pillars[i].r * s, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      c.fillStyle = "#" + KIND[e.kind].color.toString(16).padStart(6, "0");
      c.fillRect(e.x * s - 2, e.z * s - 2, e.kind === "warden" ? 6 : 3, e.kind === "warden" ? 6 : 3);
    }
    c.restore();
    c.fillStyle = "#f4ecdf";
    c.beginPath();
    c.moveTo(w / 2, w / 2 - 5);
    c.lineTo(w / 2 - 3, w / 2 + 4);
    c.lineTo(w / 2 + 3, w / 2 + 4);
    c.fill();
  }

  function resetMatch() {
    for (let i = enemies.length - 1; i >= 0; i--) {
      scene.remove(enemies[i].mesh);
      scene.remove(enemies[i].bar);
    }
    enemies.length = 0;
    for (let i = shots.length - 1; i >= 0; i--) scene.remove(shots[i].mesh);
    shots.length = 0;
    for (let i = bombs.length - 1; i >= 0; i--) scene.remove(bombs[i].mesh);
    bombs.length = 0;
    for (let i = pickups.length - 1; i >= 0; i--) scene.remove(pickups[i].mesh);
    pickups.length = 0;
    player.x = 0; player.z = 11; player.vx = 0; player.vz = 0;
    yaw = 0; pitch = -0.08; recoil = 0;
    health = 100; shield = 0; score = 0; combo = 1; comboT = 0;
    dashT = 0; dashCd = 0; bombCd = 0; fireCd = 0; rapidT = 0; iframe = 0;
    rest = 0; hintT = 7; hurtFlash = 0;
    floatsEl.innerHTML = "";
    beginWave(1);
  }

  function startMatch() {
    buildWorld();
    mode = "play";
    title.classList.add("hidden");
    overEl.classList.add("hidden");
    pauseEl.classList.add("hidden");
    hud.classList.remove("hidden");
    resetMatch();
    ensureAudio();
    startMusic();
    clock.getDelta();
    if (!looping) {
      looping = true;
      loop();
    }
    canvas.requestPointerLock();
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!built) return;
    const dt = Math.min(0.05, clock.getDelta());
    if (mode === "play") update(dt);
    if (mode !== "title") renderer.render(scene, camera);
  }

  function ensureAudio() {
    if (audio) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = new AC();
    const n = audio.sampleRate;
    noiseBuf = audio.createBuffer(1, n, n);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  function tone(freq, dur, type, gain, delay) {
    if (!audio || muted) return;
    const t = audio.currentTime + (delay || 0);
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(audio.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noiseHit(freq, q, dur, gain) {
    if (!audio || muted) return;
    const t = audio.currentTime;
    const src = audio.createBufferSource();
    src.buffer = noiseBuf;
    const f = audio.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = audio.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(audio.destination);
    src.start(t);
    src.stop(t + dur);
  }

  function sfx(name) {
    if (name === "shoot") { tone(640, 0.07, "square", 0.04); tone(140, 0.09, "sine", 0.05); }
    else if (name === "hit") tone(880, 0.05, "square", 0.03);
    else if (name === "kill") { tone(520, 0.08, "square", 0.04); tone(780, 0.1, "sine", 0.03); }
    else if (name === "hurt") { tone(110, 0.2, "sawtooth", 0.06); noiseHit(400, 0.7, 0.12, 0.05); }
    else if (name === "dash") noiseHit(500, 1.2, 0.16, 0.05);
    else if (name === "cut") tone(240, 0.06, "sawtooth", 0.04);
    else if (name === "enemy") tone(360, 0.07, "square", 0.025);
    else if (name === "toss") tone(300, 0.08, "sine", 0.04);
    else if (name === "boom") { tone(70, 0.35, "sine", 0.08); noiseHit(180, 0.6, 0.3, 0.08); }
    else if (name === "pick") { tone(660, 0.07, "sine", 0.04); tone(990, 0.1, "sine", 0.03, 0.06); }
    else if (name === "wave") { tone(392, 0.12, "sine", 0.04); tone(523, 0.16, "sine", 0.04, 0.1); tone(784, 0.22, "sine", 0.035, 0.18); }
  }

  function startMusic() {
    if (musicTimer || !audio) return;
    let step = 0;
    const notes = [55, 65.41, 73.42, 82.41, 98];
    const beat = function () {
      if (audio && !muted && mode === "play") {
        const fast = enemies.some(function (e) { return e.kind === "warden"; });
        tone(notes[step % notes.length] / 2, 0.12, "sine", fast ? 0.05 : 0.028);
        if (step % 2 === 0) tone(180, 0.04, "square", 0.012);
      }
      step++;
      const wait = enemies && enemies.some(function (e) { return e.kind === "warden"; }) ? 280 : 420;
      musicTimer = setTimeout(beat, wait);
    };
    beat();
  }

  function setMuted(v) {
    muted = v;
    $("mute").textContent = muted ? "SOUND" : "MUTE";
  }

  function preview() {
    buildWorld();
    mode = "shot";
    title.classList.add("hidden");
    hud.classList.remove("hidden");
    player.x = 5.2;
    player.z = 9.4;
    yaw = 0.48;
    pitch = -0.2;
    enemies.push(createEnemy("skitter", -1.4, 5.2));
    enemies.push(createEnemy("drone", 1.6, 2.4));
    enemies.push(createEnemy("brute", -3.6, 1.4));
    enemies.push(createEnemy("splitter", 2.8, -0.6));
    enemies.push(createEnemy("warden", -0.4, -7.5));
    for (let i = 0; i < enemies.length; i++) syncEnemy(enemies[i], 0);
    aimCamera();
    camera.position.set(player.x, EYE, player.z);
    camera.updateMatrixWorld();
    drawHud();
    renderer.render(scene, camera);
    clock.getDelta();
    const spin = function () {
      if (mode !== "shot") return;
      requestAnimationFrame(spin);
      const dt = Math.min(0.05, clock.getDelta());
      for (let i = 0; i < enemies.length; i++) {
        enemies[i].mesh.rotation.y += dt * 0.15;
        enemies[i].bar.quaternion.copy(camera.quaternion);
      }
      scene.getObjectByName("sky").rotation.y += dt * 0.02;
      renderer.render(scene, camera);
    };
    spin();
  }

  function runTests() {
    const fails = [];
    function check(name, cond) {
      if (!cond) fails.push(name);
    }
    buildWorld();
    camera.rotation.order = "YXZ";
    yaw = 0; pitch = 0; recoil = 0;
    aimCamera();
    cameraBasis();
    check("fwd yaw0 x", Math.abs(fwd.x) < 1e-3);
    check("fwd yaw0 z", Math.abs(fwd.z + 1) < 1e-3);
    check("right yaw0 x", Math.abs(right.x - 1) < 1e-3);
    check("right yaw0 z", Math.abs(right.z) < 1e-3);
    yaw = Math.PI / 2;
    aimCamera();
    cameraBasis();
    check("fwd yaw90 x " + fwd.x.toFixed(3), Math.abs(fwd.x + 1) < 1e-3);
    check("fwd yaw90 z " + fwd.z.toFixed(3), Math.abs(fwd.z) < 1e-3);
    check("right yaw90 z " + right.z.toFixed(3), Math.abs(right.z + 1) < 1e-3);

    const floor = scene.getObjectByName("floor");
    const nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(floor.quaternion);
    check("floor normal y " + nrm.y.toFixed(3), nrm.y > 0.9);

    let buttressOk = false;
    scene.traverse(function (o) {
      if (o.name !== "buttress" || buttressOk) return;
      const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
      const radial = o.position.clone().setY(0).normalize();
      buttressOk = outward.dot(radial) > 0.9;
    });
    check("buttress faces out", buttressOk);

    const dummy = createEnemy("skitter", 0, 0, { noScene: true });
    faceFlat(dummy.mesh, 0, -1);
    dummy.mesh.updateMatrixWorld(true);
    const nose = new THREE.Vector3();
    dummy.nose.getWorldPosition(nose);
    check("nose toward -z " + nose.z.toFixed(3), nose.z < -0.3);
    faceFlat(dummy.mesh, 1, 0);
    dummy.mesh.updateMatrixWorld(true);
    dummy.nose.getWorldPosition(nose);
    check("nose toward +x " + nose.x.toFixed(3), nose.x > 0.3);

    player.x = 0; player.z = 10; player.vx = 0; player.vz = 0;
    yaw = 0; pitch = 0;
    keys.w = true; keys.a = keys.s = keys.d = false;
    for (let i = 0; i < 40; i++) applyPlayerMotion(1 / 60);
    check("W moves -z " + player.z.toFixed(2), player.z < 8.2);
    check("W holds x " + player.x.toFixed(2), Math.abs(player.x) < 0.25);
    player.x = 0; player.z = 0; player.vx = 0; player.vz = 0;
    keys.w = false; keys.d = true;
    for (let i = 0; i < 40; i++) applyPlayerMotion(1 / 60);
    check("D moves +x " + player.x.toFixed(2), player.x > 1);
    player.x = 0; player.z = 0; player.vx = 0; player.vz = 0;
    yaw = Math.PI / 2; keys.d = false; keys.w = true;
    for (let i = 0; i < 40; i++) applyPlayerMotion(1 / 60);
    check("yaw90 W moves -x " + player.x.toFixed(2), player.x < -1);
    player.x = 0; player.z = 5; player.vx = 0; player.vz = 0;
    yaw = 0; pitch = -0.85; keys.w = true;
    const z0 = player.z;
    for (let i = 0; i < 20; i++) applyPlayerMotion(1 / 60);
    check("pitch still advances -z", player.z < z0 - 0.4);
    keys.w = false; pitch = 0;

    player.x = 8; player.z = 6; player.vx = 0; player.vz = 0;
    applyPlayerMotion(1 / 60);
    const gap = Math.hypot(player.x - 8, player.z - 6);
    check("pillar push " + gap.toFixed(3), gap >= 1.15 + PLAYER_R - 0.02);

    player.x = 80; player.z = 0;
    applyPlayerMotion(1 / 60);
    check("arena clamp", Math.hypot(player.x, player.z) <= ARENA_R - PLAYER_R);

    for (let i = 0; i < pillars.length; i++) {
      check("pillar mesh " + i, Math.abs(pillars[i].mesh.position.x - pillars[i].x) < 1e-6 && Math.abs(pillars[i].mesh.position.z - pillars[i].z) < 1e-6);
      check("pillar ring " + i, Math.abs(pillars[i].wire.position.x - pillars[i].x) < 1e-6);
    }
    let pair = 99;
    for (let i = 0; i < pillars.length; i++) {
      for (let j = i + 1; j < pillars.length; j++) {
        const d = Math.hypot(pillars[i].x - pillars[j].x, pillars[i].z - pillars[j].z) - pillars[i].r - pillars[j].r;
        if (d < pair) pair = d;
      }
    }
    check("pillar gap " + pair.toFixed(2), pair > 2);

    const hit = raySphere(0, 1, 5, 0, 0, -1, 0, 1, 0, 0.5);
    check("ray hits sphere", hit && Math.abs(hit - 4.5) < 1e-3);
    check("ray misses", raySphere(0, 1, 5, 1, 0, 0, 0, 1, 0, 0.5) === null);

    const w1 = planWave(1);
    check("wave1 only skitters", w1.length === 5 && w1.every(function (k) { return k === "skitter"; }));
    check("wave5 warden", planWave(5)[0] === "warden");
    check("wave3 brute", planWave(3).indexOf("brute") >= 0);

    const sk = createEnemy("skitter", 0, 8, { hpScale: 1 });
    enemies.push(sk);
    player.x = 0; player.z = 0; player.vx = 0; player.vz = 0;
    const before = sk.z;
    for (let i = 0; i < 50; i++) stepEnemy(sk, 1 / 60);
    check("skitter closed in " + sk.z.toFixed(2), sk.z < before - 1);
    sk.mesh.updateMatrixWorld(true);
    const noseW = new THREE.Vector3();
    const origin = new THREE.Vector3();
    sk.nose.getWorldPosition(noseW);
    sk.mesh.getWorldPosition(origin);
    const toPlayer = new THREE.Vector3(player.x - sk.x, 0, player.z - sk.z).normalize();
    const noseDir = noseW.sub(origin);
    noseDir.y = 0;
    noseDir.normalize();
    check("skitter nose faces travel " + noseDir.dot(toPlayer).toFixed(2), noseDir.dot(toPlayer) > 0.85);
    check("mesh matches body", Math.abs(sk.mesh.position.x - sk.x) < 1e-6 && Math.abs(sk.mesh.position.z - sk.z) < 1e-6);

    aimCamera();
    camera.position.set(0, EYE, 16);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    const log = fails.length ? "FAIL\n" + fails.join("\n") : "PASS " + fails.length;
    return { ok: fails.length === 0, log: fails.length ? "FAIL\n" + fails.join("\n") : "PASS" };
  }

  document.addEventListener("keydown", function (e) {
    if (e.repeat) return;
    const k = e.code;
    if (k === "KeyW") keys.w = true;
    if (k === "KeyA") keys.a = true;
    if (k === "KeyS") keys.s = true;
    if (k === "KeyD") keys.d = true;
    if (k === "ShiftLeft" || k === "ShiftRight" || k === "Space") {
      e.preventDefault();
      startDash();
    }
    if (k === "KeyQ" && mode === "play" && bombCd <= 0 && rest <= 0) {
      bombCd = 5.4;
      throwBomb();
    }
    if (k === "KeyM") setMuted(!muted);
    if (k === "F3" && pillars) {
      const show = !pillars[0].wire.visible;
      for (let i = 0; i < pillars.length; i++) pillars[i].wire.visible = show;
    }
  });
  document.addEventListener("keyup", function (e) {
    if (e.code === "KeyW") keys.w = false;
    if (e.code === "KeyA") keys.a = false;
    if (e.code === "KeyS") keys.s = false;
    if (e.code === "KeyD") keys.d = false;
  });
  document.addEventListener("mousedown", function (e) {
    if (mode !== "play" || document.pointerLockElement !== canvas) return;
    if (e.button === 0) keys.fire = true;
    if (e.button === 2) keys.aim = true;
  });
  document.addEventListener("mouseup", function (e) {
    if (e.button === 0) keys.fire = false;
    if (e.button === 2) keys.aim = false;
  });
  document.addEventListener("mousemove", function (e) {
    if (document.pointerLockElement !== canvas || mode !== "play") return;
    const s = sens * (keys.aim ? 0.55 : 1);
    yaw -= e.movementX * s;
    pitch -= e.movementY * s;
    pitch = Math.max(-1.15, Math.min(1.15, pitch));
  });
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  document.addEventListener("pointerlockchange", function () {
    if (mode === "play" && document.pointerLockElement !== canvas) {
      mode = "pause";
      keys.fire = false;
      pauseEl.classList.remove("hidden");
    }
  });

  $("start").addEventListener("click", startMatch);
  $("again").addEventListener("click", function () { startMatch(); });
  $("resume").addEventListener("click", function () {
    if (mode !== "pause") return;
    mode = "play";
    pauseEl.classList.add("hidden");
    canvas.requestPointerLock();
    if (clock) clock.getDelta();
  });
  $("mute").addEventListener("click", function () { setMuted(!muted); });
  $("sens").addEventListener("input", function () {
    sens = +$("sens").value;
    try { localStorage.setItem("grok4-arena-sens", String(sens)); } catch (e) {}
  });

  loadBest();
  const params = new URLSearchParams(location.search);
  if (!window.THREE) {
    $("best-line").textContent = "Three.js failed to load.";
  } else if (params.has("test")) {
    title.classList.add("hidden");
    try {
      const result = runTests();
      $("test-result").textContent = result.log;
      document.title = result.ok ? "PASS" : "FAIL";
    } catch (err) {
      $("test-result").textContent = "FAIL\n" + (err && err.stack ? err.stack : err);
      document.title = "FAIL";
    }
  } else if (params.has("shot")) {
    try { preview(); } catch (err) {
      document.title = "FAIL " + err.message;
    }
  } else {
    window.__selfTestControls = runTests;
  }
})();
