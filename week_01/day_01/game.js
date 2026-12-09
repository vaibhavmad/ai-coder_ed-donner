// Pitfire — one-on-one arena duel.
// Arrow keys: turn and move. Space: shoot. The Warden aims with a red laser, then fires a bolt.

(function () {
  const HALF = 16;
  const SHOT_Y = 1.42;
  const PLAYER_SPEED = 8;
  const TURN_SPEED = 2.35;
  const PLAYER_RADIUS = 0.45;
  const ENEMY_RADIUS = 0.52;
  const FIRE_COOLDOWN = 0.34;
  const PLAYER_DAMAGE = 25;
  const ENEMY_DAMAGE = 16;
  const BAR_W = 1.2;
  const CONTROL_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);

  const pillars = [
    { x: 7.2, z: 7.2, r: 1.15 },
    { x: -7.2, z: 7.2, r: 1.15 },
    { x: 7.2, z: -7.2, r: 1.15 },
    { x: -7.2, z: -7.2, r: 1.15 },
  ];

  const crates = [{ x: 0, z: 0, hw: 1.45, hd: 1.45, h: 2.6 }];

  const canvas = document.getElementById("view");
  const overlay = document.getElementById("overlay");
  const hud = document.getElementById("hud");
  const minimap = document.getElementById("minimap");
  const crosshair = document.getElementById("crosshair");
  const playBtn = document.getElementById("play");
  const titleEl = document.getElementById("title");
  const eyebrow = document.getElementById("eyebrow");
  const blurb = document.getElementById("blurb");
  const youHp = document.getElementById("you-hp");
  const foeHp = document.getElementById("foe-hp");
  const youBar = document.getElementById("you-bar");
  const foeBar = document.getElementById("foe-bar");
  const coolBar = document.getElementById("cool-bar");
  const timerEl = document.getElementById("timer");
  const hitsEl = document.getElementById("hits");
  const ammoEl = document.getElementById("ammo");
  const hintEl = document.getElementById("hint");
  const foePanel = document.getElementById("foe-panel");
  const toastEl = document.getElementById("toast");
  const hurtEl = document.getElementById("hurt");
  const mapCtx = minimap.getContext("2d");

  if (typeof THREE === "undefined") {
    blurb.textContent = "The 3D engine did not load. Reload this page from the day_01 folder.";
    return;
  }

  const keys = Object.create(null);
  const bolts = [];
  const sparks = [];
  const tracers = [];
  const flashMats = [];
  const scratch = new THREE.Vector3();

  let state = "menu";
  let menuTime = 0;
  let hurtFlash = 0;
  let shake = 0;
  let gunKick = 0;
  let walk = 0;
  let moving = false;
  let toastLife = 0;
  let hitMarkerUntil = 0;
  let audioCtx = null;

  const player = {
    x: 0,
    z: 11.5,
    yaw: 0,
    hp: 100,
    radius: PLAYER_RADIUS,
    cooldown: 0,
    invuln: 0,
    shots: 0,
    hits: 0,
    time: 0,
    alive: true,
  };

  const enemy = {
    x: 0,
    z: -11.5,
    yaw: Math.PI,
    hp: 100,
    radius: ENEMY_RADIUS,
    speed: 4.7,
    cooldown: 0.8,
    windup: 0,
    strafe: 1,
    strafeTimer: 1.4,
    stuck: 0,
    alive: true,
    moving: false,
    hitFlash: 0,
    group: null,
  };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch (error) {
    blurb.textContent = "This browser could not start WebGL, so the arena cannot run.";
    return;
  }

  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b232c);
  scene.fog = new THREE.Fog(0x1b232c, 26, 62);

  const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 90);
  scene.add(camera);

  const clock = new THREE.Clock();
  const boltCoreGeo = new THREE.SphereGeometry(0.11, 10, 10);
  const boltGlowGeo = new THREE.SphereGeometry(0.26, 10, 10);
  const sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);

  const gun = new THREE.Group();
  const muzzle = new THREE.Object3D();
  const flash = new THREE.PointLight(0xbff7ff, 0, 7, 2);
  const flashMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xf4fdff })
  );
  let visorMat = null;
  let barGroup = null;
  let barFg = null;
  let laser = null;

  buildScene();
  bindInput();
  resize();
  reset();
  state = "menu";
  requestAnimationFrame(frame);

  function buildScene() {
    scene.add(new THREE.HemisphereLight(0xc9d7e4, 0x2a2118, 0.78));
    const sun = new THREE.DirectionalLight(0xfff4e5, 0.9);
    sun.position.set(10, 18, 8);
    scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 6, HALF * 2 + 6), floorMaterial());
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    addWalls();
    pillars.forEach(addPillar);
    crates.forEach(addCrate);
    addLamps();

    const built = buildEnemy();
    enemy.group = built.group;
    visorMat = built.visor;
    scene.add(enemy.group);

    barGroup = new THREE.Group();
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(BAR_W + 0.1, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x2a1210, side: THREE.DoubleSide })
    );
    barFg = new THREE.Mesh(
      new THREE.PlaneGeometry(BAR_W, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f, side: THREE.DoubleSide })
    );
    barFg.position.z = -0.02;
    barGroup.add(barBg, barFg);
    scene.add(barGroup);

    const laserGeo = new THREE.BufferGeometry();
    laserGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    laser = new THREE.Line(
      laserGeo,
      new THREE.LineBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.9 })
    );
    laser.frustumCulled = false;
    scene.add(laser);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1b2128, metalness: 0.65, roughness: 0.38 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.42), bodyMat);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.36), bodyMat);
    barrel.position.set(0, 0.04, -0.36);
    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.028, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x8ef6ff })
    );
    accent.position.set(0, 0.09, -0.02);
    muzzle.position.set(0, 0.04, -0.56);
    flashMesh.visible = false;
    muzzle.add(flash, flashMesh);
    gun.add(body, barrel, accent, muzzle);
    gun.position.set(0.28, -0.28, -0.55);
    gun.visible = false;
    camera.add(gun);
  }

  function floorMaterial() {
    const board = document.createElement("canvas");
    board.width = 256;
    board.height = 256;
    const g = board.getContext("2d");
    g.fillStyle = "#171b20";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#313a44";
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(board);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    tex.encoding = THREE.sRGBEncoding;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0.05 });
  }

  function wallMaterial() {
    const board = document.createElement("canvas");
    board.width = 128;
    board.height = 256;
    const g = board.getContext("2d");
    g.fillStyle = "#1c2229";
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = "#2d3742";
    for (let y = 20; y < 240; y += 32) g.fillRect(0, y, 128, 2);
    g.fillStyle = "#e2ff4d";
    g.fillRect(0, 226, 128, 12);
    g.fillStyle = "#8ef6ff";
    g.fillRect(0, 16, 128, 5);
    const tex = new THREE.CanvasTexture(board);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 1);
    tex.encoding = THREE.sRGBEncoding;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.1 });
  }

  function addWalls() {
    const mat = wallMaterial();
    const height = 5.4;
    const thick = 0.7;
    const span = HALF * 2 + thick * 2;
    const specs = [
      [0, HALF + thick / 2, span, thick],
      [0, -(HALF + thick / 2), span, thick],
      [HALF + thick / 2, 0, thick, span],
      [-(HALF + thick / 2), 0, thick, span],
    ];
    specs.forEach(function (spec) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(spec[2], height, spec[3]), mat);
      mesh.position.set(spec[0], height / 2, spec[1]);
      scene.add(mesh);
    });
  }

  function addPillar(pillar) {
    const height = 3.3;
    const group = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(pillar.r, pillar.r, height, 18),
      new THREE.MeshStandardMaterial({ color: 0x3a424c, roughness: 0.62, metalness: 0.28 })
    );
    shaft.position.y = height / 2;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(pillar.r + 0.04, pillar.r + 0.04, 0.1, 18),
      new THREE.MeshBasicMaterial({ color: 0xe2ff4d })
    );
    band.position.y = 1.15;
    group.add(shaft, band);
    group.position.set(pillar.x, 0, pillar.z);
    scene.add(group);
  }

  function addCrate(crate) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(crate.hw * 2, crate.h, crate.hd * 2),
      new THREE.MeshStandardMaterial({ color: 0x343b44, roughness: 0.7, metalness: 0.22 })
    );
    mesh.position.set(crate.x, crate.h / 2, crate.z);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(crate.hw * 2 + 0.06, 0.08, crate.hd * 2 + 0.06),
      new THREE.MeshBasicMaterial({ color: 0xe2ff4d })
    );
    band.position.y = crate.h / 2 - 0.16;
    mesh.add(band);
    scene.add(mesh);
  }

  function addLamps() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff1d4 });
    const spots = [
      [0, HALF - 0.08, 0, 0],
      [0, -HALF + 0.08, 0, 0],
      [HALF - 0.08, 0, 0, Math.PI / 2],
      [-HALF + 0.08, 0, 0, Math.PI / 2],
    ];
    spots.forEach(function (spot) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.16), mat);
      lamp.position.set(spot[0], 2.7, spot[1]);
      lamp.rotation.y = spot[3];
      scene.add(lamp);
      const light = new THREE.PointLight(0xffe4c4, 0.55, 18, 2);
      light.position.set(spot[0], 2.5, spot[1]);
      scene.add(light);
    });
  }

  function paint(color, emissive) {
    const mat = new THREE.MeshStandardMaterial({
      color: color,
      emissive: emissive,
      emissiveIntensity: 1,
      roughness: 0.5,
      metalness: 0.32,
    });
    mat.userData.base = emissive;
    flashMats.push(mat);
    return mat;
  }

  function buildEnemy() {
    const group = new THREE.Group();
    const armor = paint(0x9a221c, 0x3a0808);
    const dark = paint(0x2a2e33, 0x000000);
    const visor = new THREE.MeshStandardMaterial({
      color: 0xffc27a,
      emissive: 0xff5a1f,
      emissiveIntensity: 0.9,
      roughness: 0.28,
    });
    const legGeo = new THREE.BoxGeometry(0.18, 0.55, 0.2);
    const leftLeg = new THREE.Mesh(legGeo, dark);
    const rightLeg = new THREE.Mesh(legGeo, dark);
    leftLeg.position.set(-0.16, 0.28, 0);
    rightLeg.position.set(0.16, 0.28, 0);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.74, 0.36), armor);
    torso.position.y = 0.96;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.32), dark);
    head.position.y = 1.52;
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.04), visor);
    slit.position.set(0, 1.54, 0.17);
    const armGeo = new THREE.BoxGeometry(0.14, 0.46, 0.14);
    const leftArm = new THREE.Mesh(armGeo, dark);
    const rightArm = new THREE.Mesh(armGeo, armor);
    leftArm.position.set(-0.42, 0.98, 0);
    rightArm.position.set(0.42, 1.0, -0.08);
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.56), dark);
    rifle.position.set(0.42, 0.92, -0.42);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.95, 6),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f })
    );
    mast.position.y = 2.45;
    group.add(leftLeg, rightLeg, torso, head, slit, leftArm, rightArm, rifle, mast);
    return { group: group, visor: visor };
  }

  function bindInput() {
    window.addEventListener("keydown", function (event) {
      if (CONTROL_KEYS.has(event.code)) event.preventDefault();
      if (event.code === "Enter" && state !== "play") {
        event.preventDefault();
        begin();
        return;
      }
      keys[event.code] = true;
    });
    window.addEventListener("keyup", function (event) {
      keys[event.code] = false;
    });
    window.addEventListener("blur", clearKeys);
    playBtn.addEventListener("click", begin);
    window.addEventListener("resize", resize);
  }

  function clearKeys() {
    Object.keys(keys).forEach(function (key) {
      keys[key] = false;
    });
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  }

  function reset() {
    player.x = 0;
    player.z = 11.5;
    player.yaw = 0;
    player.hp = 100;
    player.cooldown = 0;
    player.invuln = 0;
    player.shots = 0;
    player.hits = 0;
    player.time = 0;
    player.alive = true;
    enemy.x = 0;
    enemy.z = -11.5;
    enemy.yaw = Math.PI;
    enemy.hp = 100;
    enemy.cooldown = 0.75;
    enemy.windup = 0;
    enemy.strafe = 1;
    enemy.strafeTimer = 1.5;
    enemy.stuck = 0;
    enemy.alive = true;
    enemy.moving = false;
    enemy.hitFlash = 0;
    if (enemy.group) enemy.group.visible = true;
    clearFx();
    hurtFlash = 0;
    shake = 0;
    gunKick = 0;
    walk = 0;
    moving = false;
    toastLife = 0;
    updateHud();
  }

  function begin() {
    if (state === "play") return;
    reset();
    clearKeys();
    state = "play";
    overlay.hidden = true;
    hud.hidden = false;
    minimap.hidden = false;
    crosshair.hidden = false;
    gun.visible = true;
    ensureAudio();
  }

  function showOverlay(kind) {
    overlay.hidden = false;
    crosshair.hidden = true;
    if (kind === "menu") {
      hud.hidden = true;
      minimap.hidden = true;
      eyebrow.textContent = "Arena duel";
      titleEl.textContent = "PITFIRE";
      blurb.textContent =
        "A one-on-one pit. Turn and move with the arrow keys, fire with the space bar. Pillars and the center block stop bullets. When the Warden paints you with a red laser, break line of sight.";
      playBtn.textContent = "Enter arena";
      return;
    }
    hud.hidden = false;
    minimap.hidden = false;
    const accuracy = player.shots ? Math.round((player.hits / player.shots) * 100) : 0;
    if (kind === "win") {
      eyebrow.textContent = "You win";
      titleEl.textContent = "WARDEN DOWN";
      blurb.textContent =
        player.hits +
        " hits from " +
        player.shots +
        " shots (" +
        accuracy +
        "%) in " +
        player.time.toFixed(1) +
        "s.";
    } else {
      eyebrow.textContent = "Warden wins";
      titleEl.textContent = "YOU FELL";
      blurb.textContent =
        "The Warden dropped you in " +
        player.time.toFixed(1) +
        "s. You landed " +
        player.hits +
        " of " +
        player.shots +
        " shots.";
    }
    playBtn.textContent = "Rematch";
    playBtn.focus();
  }

  function endGame(won) {
    if (state !== "play") return;
    state = won ? "win" : "lose";
    if (won) tone(523, 0.2, "square", 0.04, 880);
    else tone(130, 0.28, "sawtooth", 0.05, 48);
    showOverlay(state);
    updateHud();
  }

  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (state === "menu") updateMenu(dt);
    else if (state === "play") updatePlay(dt);
    updateFx(dt);
    syncEnemy(dt);
    if (state === "menu") laser.visible = false;
    else {
      updateLaser();
      drawMinimap();
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  function updateMenu(dt) {
    menuTime += dt;
    gun.visible = false;
    camera.position.set(Math.sin(menuTime * 0.18) * 14, 7.2, Math.cos(menuTime * 0.18) * 14);
    camera.lookAt(0, 1.2, 0);
    const dx = camera.position.x - enemy.x;
    const dz = camera.position.z - enemy.z;
    enemy.yaw = Math.atan2(-dx, -dz);
    enemy.moving = false;
  }

  function updatePlay(dt) {
    player.time += dt;
    player.invuln = Math.max(0, player.invuln - dt);
    player.cooldown = Math.max(0, player.cooldown - dt);

    const forwardX = -Math.sin(player.yaw);
    const forwardZ = -Math.cos(player.yaw);
    let mx = 0;
    let mz = 0;
    if (keys.ArrowUp) {
      mx += forwardX;
      mz += forwardZ;
    }
    if (keys.ArrowDown) {
      mx -= forwardX;
      mz -= forwardZ;
    }
    const length = Math.hypot(mx, mz);
    moving = length > 0;
    if (moving) {
      const step = (PLAYER_SPEED * dt) / length;
      moveBody(player, mx * step, mz * step, enemy.alive ? enemy : null);
      walk = (walk + dt * 10) % (Math.PI * 2);
    }
    const turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
    player.yaw += turn * TURN_SPEED * dt;

    if (keys.Space && player.cooldown <= 0) playerShoot();

    if (state === "play") updateEnemy(dt);
    if (state === "play") updateBolts(dt);

    const bob = moving ? Math.sin(walk) * 0.045 : 0;
    const sx = (Math.random() - 0.5) * shake * 0.14;
    const sy = (Math.random() - 0.5) * shake * 0.1;
    camera.rotation.order = "YXZ";
    camera.rotation.set(-0.07, player.yaw, turn * -0.03);
    camera.position.set(player.x + sx, 1.62 + bob + sy, player.z + (Math.random() - 0.5) * shake * 0.08);
    shake = Math.max(0, shake - dt * 1.7);
    gun.position.z = -0.55 + gunKick * 0.14;
    gunKick = Math.max(0, gunKick - dt * 7);
    flash.intensity = Math.max(0, flash.intensity - dt * 28);
    flashMesh.visible = flash.intensity > 0.5;

    const pulse = player.hp > 0 && player.hp <= 35 ? 0.2 + Math.sin(performance.now() / 180) * 0.08 : 0;
    hurtFlash = Math.max(0, hurtFlash - dt * 1.4);
    hurtEl.style.opacity = String(Math.max(pulse, hurtFlash));
    if (performance.now() > hitMarkerUntil) crosshair.classList.remove("hit");
    updateHud();
  }

  function updateEnemy(dt) {
    if (!enemy.alive) return;
    const dx = player.x - enemy.x;
    const dz = player.z - enemy.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    enemy.yaw = dampAngle(enemy.yaw, Math.atan2(-dx, -dz), 6, dt);
    enemy.strafeTimer -= dt;
    if (enemy.strafeTimer <= 0) {
      enemy.strafe *= -1;
      enemy.strafeTimer = 1.3 + Math.random() * 1.2;
    }

    let goalX = player.x;
    let goalZ = player.z;
    if (dist < 4.6) {
      goalX = enemy.x - (dx / dist) * 5;
      goalZ = enemy.z - (dz / dist) * 5;
    } else if (dist < 9.5) {
      goalX = player.x + (-dz / dist) * enemy.strafe * 4.5;
      goalZ = player.z + (dx / dist) * enemy.strafe * 4.5;
    }
    const goal = detour(enemy, goalX, goalZ);
    enemy.moving = false;
    if (enemy.windup <= 0) {
      enemy.moving = stepToward(enemy, goal.x, goal.z, dt, player.alive ? player : null);
    }
    if (!enemy.moving) enemy.stuck += dt;
    else enemy.stuck = 0;
    if (enemy.stuck > 0.45) {
      enemy.strafe *= -1;
      enemy.stuck = 0;
    }

    enemy.cooldown -= dt;
    const sees = seesPlayer();
    if (enemy.windup > 0) {
      enemy.windup -= dt;
      if (!sees) enemy.windup = 0;
      else if (enemy.windup <= 0 && state === "play") enemyFire();
    } else if (enemy.cooldown <= 0 && sees && dist < 28 && state === "play") {
      enemy.windup = 0.42;
      enemy.cooldown = 1.28;
    }
  }

  function playerShoot() {
    const dirX = -Math.sin(player.yaw);
    const dirZ = -Math.cos(player.yaw);
    const hit = cast(player.x, player.z, dirX, dirZ, false);
    muzzle.getWorldPosition(scratch);
    addTracer(scratch.x, scratch.y, scratch.z, hit.x, SHOT_Y, hit.z, 0x9af7ff);
    spawnSparks(hit.x, SHOT_Y, hit.z, hit.kind === "enemy" ? 0xff5a45 : 0xe2ff4d);
    player.shots += 1;
    player.cooldown = FIRE_COOLDOWN;
    gunKick = 1;
    flash.intensity = 2.4;
    flashMesh.visible = true;
    shake = Math.min(1, shake + 0.15);
    tone(740, 0.055, "square", 0.025, 170);
    if (hit.kind === "enemy") {
      player.hits += 1;
      damageEnemy(PLAYER_DAMAGE);
      toast("HIT");
      crosshair.classList.add("hit");
      hitMarkerUntil = performance.now() + 100;
    }
  }

  function enemyFire() {
    let dx = player.x - enemy.x;
    let dz = player.z - enemy.z;
    const dist = Math.hypot(dx, dz) || 1;
    dx /= dist;
    dz /= dist;
    const spread = (Math.random() - 0.5) * 0.1;
    const cos = Math.cos(spread);
    const sin = Math.sin(spread);
    const rdx = dx * cos - dz * sin;
    const rdz = dx * sin + dz * cos;
    const speed = 11;
    spawnBolt(enemy.x + rdx * 0.95, enemy.z + rdz * 0.95, rdx * speed, rdz * speed);
    tone(150, 0.12, "sawtooth", 0.035, 55);
  }

  function damageEnemy(amount) {
    if (!enemy.alive || state !== "play") return;
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hitFlash = 0.12;
    noise(0.07, 0.05, 900);
    const awayX = enemy.x - player.x;
    const awayZ = enemy.z - player.z;
    const away = Math.hypot(awayX, awayZ) || 1;
    const knocked = resolve(enemy.x + (awayX / away) * 0.32, enemy.z + (awayZ / away) * 0.32, enemy.radius, null);
    enemy.x = knocked.x;
    enemy.z = knocked.z;
    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.windup = 0;
      spawnSparks(enemy.x, 1.2, enemy.z, 0xff3b2f);
      spawnSparks(enemy.x, 1.6, enemy.z, 0xffd2a8);
      endGame(true);
    }
  }

  function damagePlayer(amount) {
    if (state !== "play" || player.invuln > 0 || !player.alive) return;
    player.hp = Math.max(0, player.hp - amount);
    player.invuln = 0.28;
    hurtFlash = 0.88;
    shake = Math.min(1, shake + 0.7);
    tone(96, 0.14, "triangle", 0.05, 42);
    if (player.hp <= 0) {
      player.alive = false;
      endGame(false);
    }
  }

  function updateBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i -= 1) {
      const bolt = bolts[i];
      const prevX = bolt.x;
      const prevZ = bolt.z;
      bolt.x += bolt.vx * dt;
      bolt.z += bolt.vz * dt;
      bolt.age += dt;
      bolt.mesh.position.set(bolt.x, SHOT_Y, bolt.z);
      let dead = bolt.age > 2.6 || Math.abs(bolt.x) > HALF || Math.abs(bolt.z) > HALF;
      if (!dead) {
        for (let p = 0; p < pillars.length; p += 1) {
          if (Math.hypot(bolt.x - pillars[p].x, bolt.z - pillars[p].z) < pillars[p].r) dead = true;
        }
      }
      if (!dead) {
        for (let c = 0; c < crates.length; c += 1) {
          const crate = crates[c];
          if (SHOT_Y <= crate.h && Math.abs(bolt.x - crate.x) <= crate.hw && Math.abs(bolt.z - crate.z) <= crate.hd) {
            dead = true;
          }
        }
      }
      if (!dead && player.alive && state === "play") {
        const gap = pointSegmentDist(prevX, prevZ, bolt.x, bolt.z, player.x, player.z);
        if (gap < PLAYER_RADIUS + 0.12) {
          dead = true;
          spawnSparks(bolt.x, SHOT_Y, bolt.z, 0xff4d2e);
          damagePlayer(ENEMY_DAMAGE);
        }
      }
      if (dead) removeBolt(i);
    }
  }

  function spawnBolt(x, z, vx, vz) {
    const group = new THREE.Group();
    const glow = new THREE.Mesh(
      boltGlowGeo,
      new THREE.MeshBasicMaterial({ color: 0xff4d1f, transparent: true, opacity: 0.45, depthWrite: false })
    );
    const core = new THREE.Mesh(boltCoreGeo, new THREE.MeshBasicMaterial({ color: 0xfff4ea }));
    group.add(glow, core);
    group.position.set(x, SHOT_Y, z);
    scene.add(group);
    bolts.push({ x: x, z: z, vx: vx, vz: vz, age: 0, mesh: group });
  }

  function removeBolt(index) {
    const bolt = bolts[index];
    scene.remove(bolt.mesh);
    bolt.mesh.traverse(function (child) {
      if (child.material) child.material.dispose();
    });
    bolts.splice(index, 1);
  }

  function addTracer(x1, y1, z1, x2, y2, z2, color) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x1, y1, z1),
      new THREE.Vector3(x2, y2, z2),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: 1 });
    const line = new THREE.Line(geo, mat);
    scene.add(line);
    tracers.push({ mesh: line, life: 0.06 });
  }

  function spawnSparks(x, y, z, color) {
    for (let i = 0; i < 8; i += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      sparks.push({
        mesh: mesh,
        vx: (Math.random() - 0.5) * 7,
        vy: 1.5 + Math.random() * 4,
        vz: (Math.random() - 0.5) * 7,
        life: 0.22 + Math.random() * 0.16,
      });
    }
  }

  function updateFx(dt) {
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const spark = sparks[i];
      spark.vy -= 14 * dt;
      spark.mesh.position.x += spark.vx * dt;
      spark.mesh.position.y += spark.vy * dt;
      spark.mesh.position.z += spark.vz * dt;
      spark.life -= dt;
      spark.mesh.material.opacity = Math.max(0, spark.life * 4);
      if (spark.life <= 0) {
        scene.remove(spark.mesh);
        spark.mesh.material.dispose();
        sparks.splice(i, 1);
      }
    }
    for (let i = tracers.length - 1; i >= 0; i -= 1) {
      tracers[i].life -= dt;
      tracers[i].mesh.material.opacity = Math.max(0, tracers[i].life * 16);
      if (tracers[i].life <= 0) {
        scene.remove(tracers[i].mesh);
        tracers[i].mesh.geometry.dispose();
        tracers[i].mesh.material.dispose();
        tracers.splice(i, 1);
      }
    }
    toastLife -= dt;
    toastEl.style.opacity = toastLife > 0 ? String(Math.min(1, toastLife * 3)) : "0";
  }

  function clearFx() {
    while (bolts.length) removeBolt(bolts.length - 1);
    while (sparks.length) {
      const spark = sparks.pop();
      scene.remove(spark.mesh);
      spark.mesh.material.dispose();
    }
    while (tracers.length) {
      const tracer = tracers.pop();
      scene.remove(tracer.mesh);
      tracer.mesh.geometry.dispose();
      tracer.mesh.material.dispose();
    }
    toastEl.textContent = "";
    toastEl.style.opacity = "0";
  }

  function syncEnemy(dt) {
    if (!enemy.group) return;
    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    enemy.group.visible = enemy.alive;
    const bob = Math.sin(performance.now() / 150) * (enemy.moving ? 0.05 : 0.012);
    enemy.group.position.set(enemy.x, bob, enemy.z);
    enemy.group.rotation.y = enemy.yaw;
    flashMats.forEach(function (mat) {
      if (enemy.hitFlash > 0) {
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.75;
      } else {
        mat.emissive.setHex(mat.userData.base);
        mat.emissiveIntensity = 1;
      }
    });
    if (visorMat) {
      visorMat.emissiveIntensity = enemy.windup > 0 ? 1.5 + Math.sin(performance.now() / 40) * 0.5 : 0.85;
    }
    const ratio = Math.max(0, enemy.hp / 100);
    barGroup.visible = enemy.alive && state !== "menu";
    barGroup.position.set(enemy.x, 2.22, enemy.z);
    barGroup.lookAt(camera.position);
    barFg.scale.x = Math.max(0.001, ratio);
    barFg.position.x = ((ratio - 1) * BAR_W) / 2;
    if (foePanel) foePanel.classList.toggle("locking", state === "play" && enemy.windup > 0);
  }

  function updateLaser() {
    if (state !== "play" || !enemy.alive || enemy.windup <= 0) {
      laser.visible = false;
      return;
    }
    const dx = player.x - enemy.x;
    const dz = player.z - enemy.z;
    const dist = Math.hypot(dx, dz) || 1;
    const hit = cast(enemy.x, enemy.z, dx / dist, dz / dist, true);
    const reach = Math.min(hit.t, dist);
    const attr = laser.geometry.attributes.position;
    attr.setXYZ(0, enemy.x, SHOT_Y, enemy.z);
    attr.setXYZ(1, enemy.x + (dx / dist) * reach, SHOT_Y, enemy.z + (dz / dist) * reach);
    attr.needsUpdate = true;
    laser.material.opacity = 0.55 + Math.sin(performance.now() / 45) * 0.35;
    laser.visible = true;
  }

  function updateHud() {
    const hpRatio = Math.max(0, player.hp / 100);
    const foeRatio = Math.max(0, enemy.hp / 100);
    youHp.textContent = String(Math.ceil(player.hp));
    foeHp.textContent = String(Math.ceil(enemy.hp));
    youBar.style.transform = "scaleX(" + hpRatio + ")";
    foeBar.style.transform = "scaleX(" + foeRatio + ")";
    const cool = player.cooldown <= 0 ? 1 : 1 - player.cooldown / FIRE_COOLDOWN;
    coolBar.style.transform = "scaleX(" + Math.max(0, Math.min(1, cool)) + ")";
    ammoEl.textContent = player.cooldown <= 0 ? "Ready" : "Bolt";
    timerEl.textContent = player.time.toFixed(1) + "s";
    hitsEl.textContent = player.hits + (player.hits === 1 ? " hit" : " hits");
    hintEl.textContent = "Arrows move and turn · Space shoots";
  }

  function toast(text) {
    toastEl.textContent = text;
    toastLife = 0.45;
  }

  function drawMinimap() {
    const size = minimap.width;
    const scale = size / (HALF * 2);
    const toX = function (x) {
      return (x + HALF) * scale;
    };
    const toZ = function (z) {
      return (z + HALF) * scale;
    };
    mapCtx.clearRect(0, 0, size, size);
    mapCtx.fillStyle = "rgba(10, 12, 14, 0.92)";
    mapCtx.fillRect(0, 0, size, size);
    mapCtx.strokeStyle = "#e2ff4d";
    mapCtx.lineWidth = 2;
    mapCtx.strokeRect(1, 1, size - 2, size - 2);
    mapCtx.fillStyle = "#3d4650";
    crates.forEach(function (crate) {
      mapCtx.fillRect(toX(crate.x - crate.hw), toZ(crate.z - crate.hd), crate.hw * 2 * scale, crate.hd * 2 * scale);
    });
    pillars.forEach(function (pillar) {
      mapCtx.beginPath();
      mapCtx.arc(toX(pillar.x), toZ(pillar.z), pillar.r * scale, 0, Math.PI * 2);
      mapCtx.fill();
    });
    bolts.forEach(function (bolt) {
      mapCtx.fillStyle = "#ff4d1f";
      mapCtx.fillRect(toX(bolt.x) - 1.5, toZ(bolt.z) - 1.5, 3, 3);
    });
    if (enemy.alive) {
      mapCtx.fillStyle = "#ff3b2f";
      mapCtx.beginPath();
      mapCtx.arc(toX(enemy.x), toZ(enemy.z), 4, 0, Math.PI * 2);
      mapCtx.fill();
    }
    mapCtx.save();
    mapCtx.translate(toX(player.x), toZ(player.z));
    mapCtx.rotate(-player.yaw);
    mapCtx.fillStyle = "#e2ff4d";
    mapCtx.beginPath();
    mapCtx.moveTo(0, -6);
    mapCtx.lineTo(4.5, 5);
    mapCtx.lineTo(-4.5, 5);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.restore();
  }

  function moveBody(entity, dx, dz, other) {
    const slidX = resolve(entity.x + dx, entity.z, entity.radius, other);
    const slidZ = resolve(slidX.x, slidX.z + dz, entity.radius, other);
    entity.x = slidZ.x;
    entity.z = slidZ.z;
  }

  function stepToward(entity, gx, gz, dt, other) {
    const dx = gx - entity.x;
    const dz = gz - entity.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.08) return false;
    const step = Math.min(dist, entity.speed * dt);
    const ux = dx / dist;
    const uz = dz / dist;
    const options = [
      [ux, uz],
      [uz, -ux],
      [-uz, ux],
    ];
    let best = null;
    let bestScore = dist;
    options.forEach(function (dir) {
      const next = resolve(entity.x + dir[0] * step, entity.z + dir[1] * step, entity.radius, other);
      const score = Math.hypot(gx - next.x, gz - next.z);
      if (score < bestScore - 0.0001) {
        bestScore = score;
        best = next;
      }
    });
    if (!best) return false;
    entity.x = best.x;
    entity.z = best.z;
    return true;
  }

  function detour(entity, gx, gz) {
    const clamped = clampArena(gx, gz, 0.4);
    gx = clamped.x;
    gz = clamped.z;
    if (!segmentBlocked(entity.x, entity.z, gx, gz)) return { x: gx, z: gz };
    const dx = gx - entity.x;
    const dz = gz - entity.z;
    const dist = Math.hypot(dx, dz) || 1;
    const sideX = -dz / dist;
    const sideZ = dx / dist;
    const left = clampArena(entity.x + sideX * 3.6, entity.z + sideZ * 3.6, entity.radius);
    const right = clampArena(entity.x - sideX * 3.6, entity.z - sideZ * 3.6, entity.radius);
    const leftBlocked = segmentBlocked(entity.x, entity.z, left.x, left.z);
    const rightBlocked = segmentBlocked(entity.x, entity.z, right.x, right.z);
    if (leftBlocked && !rightBlocked) return right;
    if (rightBlocked && !leftBlocked) return left;
    const leftScore = Math.hypot(gx - left.x, gz - left.z);
    const rightScore = Math.hypot(gx - right.x, gz - right.z);
    return leftScore <= rightScore ? left : right;
  }

  function resolve(x, z, radius, other) {
    for (let pass = 0; pass < 2; pass += 1) {
      const arena = clampArena(x, z, radius);
      x = arena.x;
      z = arena.z;
      for (let i = 0; i < pillars.length; i += 1) {
        const pushed = pushCircle(x, z, pillars[i].x, pillars[i].z, pillars[i].r + radius);
        x = pushed.x;
        z = pushed.z;
      }
      for (let i = 0; i < crates.length; i += 1) {
        const pushed = pushBox(x, z, radius, crates[i]);
        x = pushed.x;
        z = pushed.z;
      }
      if (other && other.alive) {
        const pushed = pushCircle(x, z, other.x, other.z, other.radius + radius);
        x = pushed.x;
        z = pushed.z;
      }
    }
    return clampArena(x, z, radius);
  }

  function clampArena(x, z, radius) {
    const limit = HALF - radius;
    return {
      x: Math.max(-limit, Math.min(limit, x)),
      z: Math.max(-limit, Math.min(limit, z)),
    };
  }

  function pushCircle(x, z, cx, cz, minDist) {
    let dx = x - cx;
    let dz = z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist >= minDist) return { x: x, z: z };
    if (dist < 1e-6) {
      dx = minDist;
      dz = 0;
      return { x: cx + minDist, z: cz };
    }
    return { x: cx + (dx / dist) * minDist, z: cz + (dz / dist) * minDist };
  }

  function pushBox(x, z, radius, box) {
    const minX = box.x - box.hw - radius;
    const maxX = box.x + box.hw + radius;
    const minZ = box.z - box.hd - radius;
    const maxZ = box.z + box.hd + radius;
    if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) return { x: x, z: z };
    const left = x - minX;
    const right = maxX - x;
    const down = z - minZ;
    const up = maxZ - z;
    const nearest = Math.min(left, right, down, up);
    if (nearest === left) return { x: minX, z: z };
    if (nearest === right) return { x: maxX, z: z };
    if (nearest === down) return { x: x, z: minZ };
    return { x: x, z: maxZ };
  }

  function seesPlayer() {
    return !segmentBlocked(enemy.x, enemy.z, player.x, player.z);
  }

  function segmentBlocked(x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001) return false;
    const hit = cast(x1, z1, dx / dist, dz / dist, true);
    return hit.t < dist - 0.25;
  }

  function cast(ox, oz, dx, dz, ignoreEnemy) {
    let bestT = rayWalls(ox, oz, dx, dz);
    let kind = "wall";
    for (let i = 0; i < pillars.length; i += 1) {
      const t = rayCircle(ox, oz, dx, dz, pillars[i].x, pillars[i].z, pillars[i].r);
      if (t !== null && t > 0.05 && t < bestT) bestT = t;
    }
    for (let i = 0; i < crates.length; i += 1) {
      if (SHOT_Y > crates[i].h) continue;
      const t = rayBox(ox, oz, dx, dz, crates[i]);
      if (t !== null && t > 0.05 && t < bestT) bestT = t;
    }
    if (!ignoreEnemy && enemy.alive) {
      const t = rayCircle(ox, oz, dx, dz, enemy.x, enemy.z, enemy.radius + 0.08);
      if (t !== null && t > 0.25 && t < bestT) {
        bestT = t;
        kind = "enemy";
      }
    }
    return { t: bestT, kind: kind, x: ox + dx * bestT, z: oz + dz * bestT };
  }

  function rayWalls(ox, oz, dx, dz) {
    let best = Infinity;
    if (dx > 1e-8) best = Math.min(best, (HALF - ox) / dx);
    else if (dx < -1e-8) best = Math.min(best, (-HALF - ox) / dx);
    if (dz > 1e-8) best = Math.min(best, (HALF - oz) / dz);
    else if (dz < -1e-8) best = Math.min(best, (-HALF - oz) / dz);
    return best;
  }

  function rayCircle(ox, oz, dx, dz, cx, cz, radius) {
    const fx = ox - cx;
    const fz = oz - cz;
    const b = fx * dx + fz * dz;
    const c = fx * fx + fz * fz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    const near = -b - root;
    if (near >= 0) return near;
    const far = -b + root;
    return far >= 0 ? far : null;
  }

  function rayBox(ox, oz, dx, dz, box) {
    const minX = box.x - box.hw;
    const maxX = box.x + box.hw;
    const minZ = box.z - box.hd;
    const maxZ = box.z + box.hd;
    let tmin = 0;
    let tmax = Infinity;
    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) return null;
    } else {
      let t1 = (minX - ox) / dx;
      let t2 = (maxX - ox) / dx;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) return null;
    } else {
      let t1 = (minZ - oz) / dz;
      let t2 = (maxZ - oz) / dz;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    if (tmax < 0) return null;
    return tmin >= 0 ? tmin : tmax;
  }

  function pointSegmentDist(x1, z1, x2, z2, px, pz) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    let t = 0;
    if (len2 > 1e-8) t = ((px - x1) * dx + (pz - z1) * dz) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
  }

  function dampAngle(current, target, speed, dt) {
    let delta = target - current;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return current + delta * Math.min(1, speed * dt);
  }

  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function tone(freq, duration, type, gainValue, slideTo) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), ctx.currentTime + duration);
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  function noise(duration, gainValue, freq) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const count = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, count, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < count; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / count);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();
  }
})();
