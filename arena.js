/* Grok 4 Arena — coliseum wave defense.
   The camera is the only movement frame: forward is its look, flattened;
   right is forward × up. Enemy noses sit on local −z and yaw with atan2(−dx, −dz). */
(function () {
  const ARENA_R = 27;
  const EYE = 1.62;
  const PLAYER_R = 0.42;
  const WELL_R = 4.3;
  const UP = new THREE.Vector3(0, 1, 0);
  const LOW = /[?&]q=low/.test(location.search);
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

  let renderer, scene, camera, clock, world, fx, E;
  let wellMat, curtain, stepPhase = 0;
  let flashLight, boomLight;
  let yaw = 0, pitch = 0, recoil = 0, bobT = 0, shakeAmp = 0;
  let player, pillars, enemies, shots, bombs, pickups;
  let mode = "title";
  let wave = 1, queue = [], spawnIn = 0, rest = 0, waveLive = false;
  let health = 100, shield = 0, score = 0, best = 0, combo = 1, comboT = 0;
  let dashT = 0, dashCd = 0, dashDirX = 0, dashDirZ = -1, dashSerial = 0, closeCalled = false;
  let bombCd = 0, fireCd = 0, rapidT = 0, iframe = 0, hitStop = 0, slow = 0, hurtFlash = 0;
  let sens = 0.00215, muted = false, hintT = 7, built = false, looping = false, hitUntil = 0;
  let stepN = 0, simT = 0;
  const glowCache = {};
  let shotGeo, bombGeo;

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
    if (E && text !== "RING HELD") sfx("announce", null, null, null, /WARDEN|RAMPAGE|UNSTOPPABLE/.test(text) ? 1 : 0);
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

  function hdr(color, k) { return new THREE.Color(color).multiplyScalar(k); }

  function glowSprite(color, size, k) {
    const key = color + ":" + k;
    if (!glowCache[key]) {
      glowCache[key] = new THREE.SpriteMaterial({
        map: ArenaWorld.glowTexture(64, 0.15), color: hdr(color, k), transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      });
    }
    const sp = new THREE.Sprite(glowCache[key]);
    sp.scale.set(size, size, 1);
    return sp;
  }

  function disposeTree(o) {
    o.traverse(function (n) {
      if (n.geometry) n.geometry.dispose();
      if (n.material && n.material.isMeshStandardMaterial) n.material.dispose();
    });
  }

  function buildGun() {
    const gun = new THREE.Group();
    gun.name = "gun";
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3733, metalness: 0.92, roughness: 0.36 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x16151a, metalness: 0.7, roughness: 0.52 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc89438, metalness: 1, roughness: 0.28 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x1a1008, emissive: 0xe6a040, emissiveIntensity: 2.4, roughness: 0.4 });
    function add(geo, mat, x, y, z, rx) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      gun.add(m);
      return m;
    }
    add(new THREE.BoxGeometry(0.08, 0.09, 0.46), metal, 0, 0, 0);
    add(new THREE.BoxGeometry(0.05, 0.025, 0.4), dark, 0, 0.056, -0.02);
    add(new THREE.BoxGeometry(0.07, 0.1, 0.07), dark, 0, -0.085, 0.13).rotation.x = 0.28;
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 14), dark, 0, 0.025, -0.34, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 14), metal, 0, 0.025, -0.22, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.03, 0.026, 0.07, 14), gold, 0, 0.025, -0.5, Math.PI / 2);
    add(new THREE.BoxGeometry(0.086, 0.012, 0.18), gold, 0, 0.0, -0.02);
    const cell = add(new THREE.BoxGeometry(0.052, 0.04, 0.1), glow, 0, 0.076, -0.05);
    cell.name = "cell";
    add(new THREE.BoxGeometry(0.004, 0.02, 0.16), glow, 0.042, 0.0, -0.08);
    add(new THREE.BoxGeometry(0.004, 0.02, 0.16), glow, -0.042, 0.0, -0.08);
    gun.traverse(function (o) { if (o.material) ArenaWorld.lin(o.material); });
    gun.position.set(0.26, -0.28, -0.55);
    return gun;
  }

  function buildWorld() {
    if (built) return;
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: LOW, powerPreference: "high-performance" });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(0x120d0a, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 220);
    camera.rotation.order = "YXZ";
    ArenaPost.init(renderer, scene, camera, { low: LOW });
    world = ArenaWorld.build({ scene: scene, renderer: renderer, ARENA_R: ARENA_R, WELL_R: WELL_R, low: LOW });
    wellMat = world.wellMat;
    curtain = world.curtain;

    flashLight = new THREE.PointLight(0xffd9a0, 0, 11);
    boomLight = new THREE.PointLight(0xff7a30, 0, 22);
    scene.add(flashLight, boomLight);

    pillars = LAYOUT.map(function (p) {
      const mesh = world.pillar(p.r);
      mesh.position.set(p.x, 0, p.z);
      scene.add(mesh);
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

    camera.add(buildGun());
    scene.add(camera);
    fx = ArenaFX.create(scene, camera);
    shotGeo = new THREE.SphereGeometry(0.13, 12, 8);
    bombGeo = new THREE.SphereGeometry(0.16, 14, 10);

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
    ArenaPost.resize();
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
    if (moving) {
      const ph = Math.floor(bobT * 1.35 / Math.PI);
      if (ph !== stepPhase) { stepPhase = ph; if (E) sfx("step"); }
    }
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

  function createEnemy(kind, x, z, opt) {
    opt = opt || {};
    const k = KIND[kind];
    const scale = opt.hpScale || (1 + (wave - 1) * 0.055);
    const m = ArenaMobs.build(kind, k);
    const g = m.group;
    g.position.set(x, k.y, z);
    let ring = null;
    if (kind === "warden") {
      ring = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 6.4, 40),
        new THREE.MeshBasicMaterial({ color: hdr(0xffb040, 2.2), transparent: true, opacity: 0.4, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
    }
    const bar = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xff5a36, fog: false })
    );
    if (scene && !opt.noScene) {
      scene.add(g);
      scene.add(bar);
      if (ring) scene.add(ring);
    }
    return {
      kind: kind, x: x, z: z, y: k.y, hp: Math.round(k.hp * scale),
      maxHp: Math.round(k.hp * scale),
      r: k.r, hitY: k.hitY, mesh: g, bar: bar, nose: m.nose,
      flash: 0, touchCd: 0, shootCd: 0.6 + Math.random(), chargeCd: 1.2, wind: 0, charging: 0,
      slamCd: 2.5, slam: 0, phase: Math.random() * 6, noDrop: !!opt.noDrop,
      dashHit: 0, dead: false, removed: false, core: m.core, body: m.body, glow: m.glow, tick: m.tick, ring: ring
    };
  }

  function syncEnemy(e, dt) {
    const hop = e.kind === "skitter" ? Math.abs(Math.sin(bobT * 2 + e.phase)) * 0.1 : 0;
    e.mesh.position.set(e.x, e.y + hop, e.z);
    faceFlat(e.mesh, player.x - e.x, player.z - e.z);
    e.mesh.updateMatrixWorld();
    if (e.tick) e.tick(simT + e.phase);
    if (e.flash > 0) {
      e.flash -= dt;
      e.body.emissive.setHex(0xffffff);
      e.body.emissiveIntensity = 0.7;
      e.core.emissiveIntensity = 9;
      e.glow.emissiveIntensity = 8;
    } else {
      const enraged = e.kind === "warden" && e.hp < e.maxHp * 0.45;
      const hot = e.wind > 0 || e.charging > 0 || e.slam > 0;
      e.body.emissive.setHex(enraged ? 0xff4422 : 0x000000);
      e.body.emissiveIntensity = enraged ? 0.25 : 0;
      e.core.emissiveIntensity = hot ? 6.5 : 2.6;
      e.glow.emissiveIntensity = hot ? 6 : enraged ? 4 : 2.4;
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
        sfx("enemy", e.x, e.hitY, e.z, e.kind);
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
      fx.spark(e.x, e.hitY, e.z, 0xffd9a0, 10, 7);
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
    const m = new THREE.Mesh(shotGeo, new THREE.MeshBasicMaterial({ color: hdr(color, 4.5), fog: false }));
    m.add(glowSprite(color, 1.1, 2.4));
    m.position.set(x, y, z);
    scene.add(m);
    shots.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, dmg: dmg, life: 3.2, mesh: m, closed: false });
  }

  function hurtEnemy(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 0.07;
    burst(e.x, e.hitY, e.z, KIND[e.kind].color, 5, 4);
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
    burst(e.x, e.hitY, e.z, KIND[e.kind].color, e.kind === "warden" ? 40 : 18, 8);
    if (e.kind === "warden") { fx.explosion(e.x, e.hitY, e.z); boomLight.position.set(e.x, e.hitY, e.z); boomLight.intensity = 14; }
    else { fx.fire(e.x, e.hitY, e.z, 0.55 + e.r * 0.7, false); fx.puff(e.x, e.hitY, e.z, 3, 0x5a4a3c, 1.2); }
    if (e.kind === "warden") sfx("boom", e.x, e.hitY, e.z);
    else sfx("kill", e.x, e.hitY, e.z, combo, e.kind === "brute" || e.kind === "splitter" ? 1 : 0);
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
    disposeTree(e.mesh);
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
      color: 0x201814, emissive: color, emissiveIntensity: 3.2, roughness: 0.25, metalness: 0.4
    }));
    ArenaWorld.lin(m.material);
    m.add(glowSprite(color, 1.5, 1.6));
    m.castShadow = true;
    m.position.set(x, 0.7, z);
    scene.add(m);
    pickups.push({ type: type, x: x, z: z, mesh: m, t: 0 });
  }

  function takePickup(p) {
    if (p.type === "heal") health = Math.min(100, health + 36);
    if (p.type === "rapid") { rapidT = 5.5; announce("OVERCHARGE"); }
    if (p.type === "shield") { shield = 48; announce("AEGIS"); }
    sfx("pick", null, null, null, p.type);
    fx.spark(p.x, 0.8, p.z, p.type === "heal" ? 0xff5a4a : p.type === "rapid" ? 0xffd36a : 0x8fd0ff, 22, 5);
    scene.remove(p.mesh);
    disposeTree(p.mesh);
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
    sfx("hurt", null, null, null, Math.min(1, n / 28));
    if (health <= 0) die();
  }

  function die() {
    if (mode === "dead") return;
    mode = "dead";
    health = 0;
    saveBest();
    document.exitPointerLock();
    if (E) E.setDead(true);
    $("over-line").textContent = "WAVE " + wave + "  ·  " + score + (score >= best ? "  ·  BEST" : "");
    overEl.classList.remove("hidden");
    sfx("boom", player.x, 0.5, player.z);
  }

  function burst(x, y, z, color, n, speed) {
    fx.spark(x, y, z, color, n, speed);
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
      const gn = camera.getObjectByName("gun");
      const muzzle = camera.localToWorld(new THREE.Vector3(gn.position.x, gn.position.y + 0.025, gn.position.z - 0.5));
      fx.tracer(muzzle.x, muzzle.y, muzzle.z, px || origin.x + aim.x * best, py || origin.y + aim.y * best, pz || origin.z + aim.z * best);
      if (kind === "enemy") {
        hurtEnemy(enemy, 16);
        seen.push(enemy);
        hits++;
        sfx("hit", enemy.x, enemy.hitY, enemy.z);
        $("crosshair").classList.add("hit");
        hitUntil = performance.now() + 90;
        floatText(enemy.x, enemy.hitY, enemy.z, "16", "#f4ecdf");
        origin.x = px + aim.x * 0.3;
        origin.y = py + aim.y * 0.3;
        origin.z = pz + aim.z * 0.3;
        if (hits < pierce) continue;
      } else if (kind === "pillar" || kind === "floor") {
        burst(px, py, pz, 0xffe0b0, 5, 3.5);
        fx.puff(px, py, pz, 1, kind === "floor" ? 0xa3865f : 0xb8a68c, 0.4);
      }
      break;
    }
    recoil = Math.min(0.11, recoil + (keys.aim ? 0.008 : 0.016));
    shakeAmp = Math.max(shakeAmp, 0.035);
    flashLight.intensity = 4.5;
    flashLight.position.copy(camera.position).addScaledVector(aim, 0.9);
    const gun = camera.getObjectByName("gun");
    gun.position.z -= 0.14;
    fx.muzzle();
    sfx("shoot", null, null, null, inWell() || rapidT > 0 ? 1 : 0);
  }

  function throwBomb() {
    cameraBasis();
    const m = new THREE.Mesh(bombGeo, new THREE.MeshBasicMaterial({ color: hdr(0xffb040, 5), fog: false }));
    m.add(glowSprite(0xffa030, 1.6, 2.2));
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
    fx.explosion(x, y, z);
    boomLight.position.set(x, y + 0.5, z);
    boomLight.intensity = 9;
    shakeAmp = Math.max(shakeAmp, 0.28);
    sfx("boom", x, y, z);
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
    burst(e.x, 0.2, e.z, 0xffd36a, 24, 9);
    fx.ring(e.x, e.z, 6.6, 0.55);
    fx.puff(e.x, 0.2, e.z, 8, 0x8c765a, 1.1);
    boomLight.position.set(e.x, 0.8, e.z);
    boomLight.intensity = 6;
    const d = Math.hypot(player.x - e.x, player.z - e.z);
    if (d < 6.4) damagePlayer(28 * (1 - d / 6.4));
    sfx("slam", e.x, 0.3, e.z);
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
    fx.dust(player.x, player.z);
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
      sfx("spawn", w.x, w.hitY, w.z, "warden");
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
    if (flashLight.intensity > 0) flashLight.intensity = Math.max(0, flashLight.intensity - real * 45);
    if (boomLight.intensity > 0) boomLight.intensity = Math.max(0, boomLight.intensity - real * 22);
    const cell = gun.getObjectByName("cell");
    cell.material.emissiveIntensity = rapidT > 0 ? 7 : 2.4;
    fx.flashSprite.position.set(gun.position.x, gun.position.y + 0.025, gun.position.z - 0.45);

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
        const ne = createEnemy(kind, p.x, p.z);
        enemies.push(ne);
        fx.dust(p.x, p.z);
        if (kind !== "skitter" || Math.random() < 0.34) sfx("spawn", p.x, ne.hitY, p.z, kind);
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
        if (pd >= 0.5) fx.spark(s.x, s.y, s.z, 0xffc080, 6, 3);
        scene.remove(s.mesh);
        s.mesh.material.dispose();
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
        b.mesh.material.dispose();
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

    fx.update(step);
    if (dashT > 0 && Math.random() < 0.6) fx.puff(player.x, 0.12, player.z, 1, 0xa3865f, 0.3);
    for (let i = 0; i < pickups.length; i++) pickups[i].mesh.children[0].material.opacity = 0.7 + Math.sin(simT * 5 + i) * 0.3;

    simT += step;
    world.update(step, simT, { inWell: inWell() });
    if (wellMat) wellMat.emissiveIntensity = inWell() ? 1.7 : 0.55 + Math.sin(performance.now() * 0.003) * 0.14;
    updateAudio(real);
    if (hintT > 0) hintT -= real;
    hurtFlash = Math.max(0, hurtFlash - real);
    drawHud();
    stepN++;
  }

  function updateAudio(dt) {
    if (!E) return;
    camera.getWorldDirection(aim);
    const warden = enemies.some(function (e) { return e.kind === "warden"; });
    let inten = 0.16 + wave * 0.055 + enemies.length * 0.024 + Math.min(combo, 20) * 0.018 + (warden ? 0.32 : 0);
    if (rest > 0) inten = 0.2;
    E.setBoss(warden);
    E.update(dt, {
      px: camera.position.x, py: camera.position.y, pz: camera.position.z,
      fx: aim.x, fy: aim.y, fz: aim.z,
      intensity: Math.max(0.1, Math.min(1, inten)), health: health, slow: slow > 0 || hitStop > 0, boss: warden
    });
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
      if (enemies[i].ring) scene.remove(enemies[i].ring);
      disposeTree(enemies[i].mesh);
    }
    enemies.length = 0;
    for (let i = shots.length - 1; i >= 0; i--) { scene.remove(shots[i].mesh); shots[i].mesh.material.dispose(); }
    shots.length = 0;
    for (let i = bombs.length - 1; i >= 0; i--) { scene.remove(bombs[i].mesh); bombs[i].mesh.material.dispose(); }
    bombs.length = 0;
    for (let i = pickups.length - 1; i >= 0; i--) { scene.remove(pickups[i].mesh); disposeTree(pickups[i].mesh); }
    fx.clear();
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
    ensureAudio();
    if (E) { E.setDead(false); E.setPaused(false); }
    resetMatch();
    startMusic();
    clock.getDelta();
    if (!looping) {
      looping = true;
      loop();
    }
    canvas.requestPointerLock();
  }

  function renderFrame(dt) {
    ArenaPost.render(dt, {
      hurt: Math.min(1, hurtFlash * 2.2 + (health < 32 && mode === "play" ? 0.35 + Math.sin(performance.now() * 0.01) * 0.12 : 0)),
      aberr: Math.min(0.012, shakeAmp * 0.02 + hurtFlash * 0.02),
      flash: boomLight.intensity > 5 ? Math.min(0.05, (boomLight.intensity - 5) * 0.008) : 0,
      exposure: 1.0
    });
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!built) return;
    const dt = Math.min(0.05, clock.getDelta());
    if (mode === "play") update(dt);
    else if (mode !== "title") { fx.update(dt); world.update(dt, simT += dt, { inWell: false }); }
    ArenaPost.watch(dt);
    if (mode !== "title") renderFrame(dt);
  }

  function ensureAudio() {
    if (E) { if (E.ctx.state === "suspended") E.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.GrokAudio) return;
    try {
      E = GrokAudio.create(new AC({ latencyHint: "interactive" }));
      E.setMuted(muted);
    } catch (err) { E = null; }
  }

  function startMusic() {
    if (!E) return;
    E.ctx.resume();
    E.start();
  }

  function sfx(name, x, y, z, a, b) {
    if (E) E.sfx(name, x, y, z, a, b);
  }

  function setMuted(v) {
    muted = v;
    $("mute").textContent = muted ? "SOUND" : "MUTE";
    if (E) E.setMuted(v);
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
    renderFrame(0.016);
    clock.getDelta();
    let frames = 0;
    const dt0 = function () { return Math.min(0.05, clock.getDelta()); };
    const still = new URLSearchParams(location.search).has("still");
    const spin = function () {
      if (mode !== "shot") return;
      if (still && (!ArenaWorld.sky.ready || ++frames < 30)) { renderFrame(dt0()); return requestAnimationFrame(spin); }
      if (still) {
        if (/[?&]fx/.test(location.search)) {
          fx.explosion(-1, 1.2, 3.5);
          fx.tracer(camera.position.x + 0.3, camera.position.y - 0.2, camera.position.z - 1, 2, 1.2, 1);
          fx.spark(1.6, 1.8, 2.4, 0x3ec8c4, 24, 6);
          fx.muzzle();
          launchShot(0.6, 1.5, 6.5, 0, 0, 0, 1, 0xff5a36);
          launchShot(-2.2, 1.3, 6.0, 0, 0, 0, 1, 0x3ec8c4);
          boomLight.position.set(-1, 1.7, 3.5); boomLight.intensity = 9;
          for (let i = 0; i < 6; i++) fx.update(0.05);
        }
        renderFrame(0.016);
        const ta = document.createElement("textarea");
        ta.id = "snap";
        ta.textContent = canvas.toDataURL("image/png");
        document.body.appendChild(ta);
        document.title = "SHOT DONE";
        return;
      }
      requestAnimationFrame(spin);
      const dt = Math.min(0.05, clock.getDelta());
      for (let i = 0; i < enemies.length; i++) {
        enemies[i].mesh.rotation.y += dt * 0.15;
        enemies[i].bar.quaternion.copy(camera.quaternion);
      }
      for (let i = 0; i < enemies.length; i++) syncEnemy(enemies[i], dt);
      world.update(dt, simT += dt, { inWell: false });
      fx.update(dt);
      ArenaPost.watch(dt);
      renderFrame(dt);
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
    renderFrame(0.016);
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
      if (E) E.setPaused(true);
      pauseEl.classList.remove("hidden");
    }
  });

  $("start").addEventListener("click", startMatch);
  $("again").addEventListener("click", function () { startMatch(); });
  $("resume").addEventListener("click", function () {
    if (mode !== "pause") return;
    mode = "play";
    if (E) E.setPaused(false);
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
  if (window.ArenaWorld) ArenaWorld.preload();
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
  } else if (params.has("audiotest")) {
    title.classList.add("hidden");
    $("test-result").textContent = "rendering...";
    const keep = setInterval(function () {}, 100);
    GrokAudio.offlineTest(+params.get("audiotest") || 24).then(function (r) {
      const ok = r.nan === 0 && r.peak > 0.05 && r.peak <= 1.0001 && r.rms > 0.005;
      clearInterval(keep);
      $("test-result").textContent = JSON.stringify(r);
      document.title = (ok ? "AUDIO PASS " : "AUDIO FAIL ") + r.peak.toFixed(3) + " " + r.rms.toFixed(4);
    }, function (err) { document.title = "AUDIO FAIL " + err; $("test-result").textContent = String(err && err.stack || err); });
  } else if (params.has("shot")) {
    try { preview(); } catch (err) {
      document.title = "FAIL " + err.message;
    }
  } else {
    window.__selfTestControls = runTests;
  }
})();
