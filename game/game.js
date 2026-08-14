/* NO BACKUP — demo slice. Three.js r128. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- audio
  var AC = null;
  function audioInit() {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
  }
  function noiseBurst(dur, freq, gain, type) {
    if (!AC) return;
    var t = AC.currentTime;
    var buf = AC.createBuffer(1, AC.sampleRate * dur, AC.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    var src = AC.createBufferSource(); src.buffer = buf;
    var f = AC.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
    var g = AC.createGain(); g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(AC.destination); src.start(t);
  }
  function tone(freq, dur, gain, type) {
    if (!AC) return;
    var t = AC.currentTime;
    var o = AC.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    var g = AC.createGain(); g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + dur);
  }
  var SFX = {
    shot: function () { noiseBurst(0.22, 900, 0.5); tone(150, 0.08, 0.25, 'square'); },
    enemyShot: function () { noiseBurst(0.18, 500, 0.22); },
    dry: function () { tone(1100, 0.05, 0.12, 'square'); },
    reload: function () { tone(520, 0.06, 0.15, 'square'); setTimeout(function(){ tone(760, 0.06, 0.15, 'square'); }, 140); },
    pickup: function () { tone(660, 0.09, 0.18); setTimeout(function(){ tone(990, 0.12, 0.18); }, 90); },
    evidence: function () { tone(440, 0.12, 0.2); setTimeout(function(){ tone(587, 0.14, 0.2); }, 110); setTimeout(function(){ tone(880, 0.2, 0.2); }, 230); },
    hurt: function () { noiseBurst(0.25, 300, 0.35); },
    hit: function () { tone(1200, 0.05, 0.15, 'square'); }
  };

  // ---------------------------------------------------------------- dom
  function $(id) { return document.getElementById(id); }
  var canvas = $('c'), hud = $('hud'), intro = $('intro'), evmodal = $('evmodal'),
      endscreen = $('endscreen'), deadscreen = $('deadscreen'), promptEl = $('prompt');

  // ---------------------------------------------------------------- renderer / scene
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = false;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a14);
  scene.fog = new THREE.FogExp2(0x0a0e1c, 0.016);

  var camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 400);
  var pitchObj = new THREE.Object3D(); pitchObj.add(camera);
  var player = new THREE.Object3D(); player.add(pitchObj);
  pitchObj.position.y = 1.7;
  player.position.set(0, 0, 38);
  scene.add(player);

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // lights
  scene.add(new THREE.HemisphereLight(0x2a3d66, 0x14100c, 0.8));
  var moon = new THREE.DirectionalLight(0x8899cc, 0.45);
  moon.position.set(-40, 60, -30); scene.add(moon);

  // ---------------------------------------------------------------- textures
  function windowTexture(baseColor, litChance) {
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
    var g = cv.getContext('2d');
    g.fillStyle = baseColor; g.fillRect(0, 0, 128, 256);
    for (var y = 8; y < 248; y += 22) {
      for (var x = 8; x < 120; x += 18) {
        var lit = Math.random() < litChance;
        g.fillStyle = lit ? (Math.random() < 0.3 ? '#ffd9a0' : '#6a7890') : '#11141c';
        g.fillRect(x, y, 12, 14);
      }
    }
    var tx = new THREE.CanvasTexture(cv);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    return tx;
  }
  function textTexture(text, fg, bg, w, h, fs) {
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = '900 ' + fs + 'px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = fg; g.shadowBlur = 18;
    g.fillStyle = fg; g.fillText(text, w / 2, h / 2);
    return new THREE.CanvasTexture(cv);
  }
  function chalkOutlineTexture() {
    var cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    var g = cv.getContext('2d');
    g.strokeStyle = 'rgba(240,240,235,0.9)'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    g.arc(128, 52, 24, 0, Math.PI * 2);           // head
    g.moveTo(128, 76); g.lineTo(120, 150);        // torso
    g.moveTo(124, 95); g.lineTo(70, 130);         // arm L
    g.moveTo(124, 95); g.lineTo(185, 118);        // arm R
    g.moveTo(120, 150); g.lineTo(88, 215);        // leg L
    g.moveTo(120, 150); g.lineTo(150, 220);       // leg R
    g.stroke();
    return new THREE.CanvasTexture(cv);
  }

  // ---------------------------------------------------------------- city
  var obstacles = [];      // {minX,maxX,minZ,maxZ}
  var solidMeshes = [];    // for raycasts (bullets / line of sight)

  function addBoxObstacle(mesh, w, d) {
    obstacles.push({
      minX: mesh.position.x - w / 2, maxX: mesh.position.x + w / 2,
      minZ: mesh.position.z - d / 2, maxZ: mesh.position.z + d / 2
    });
    solidMeshes.push(mesh);
  }

  (function buildCity() {
    // ground: asphalt + sidewalks
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300),
      new THREE.MeshLambertMaterial({ color: 0x14161c })
    );
    ground.rotation.x = -Math.PI / 2; scene.add(ground);

    var road = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 220),
      new THREE.MeshLambertMaterial({ color: 0x1b1e26 })
    );
    road.rotation.x = -Math.PI / 2; road.position.y = 0.01; scene.add(road);

    // center dashes
    var dashMat = new THREE.MeshBasicMaterial({ color: 0x9a8f4a });
    for (var z = -100; z < 100; z += 8) {
      var dash = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 3), dashMat);
      dash.rotation.x = -Math.PI / 2; dash.position.set(0, 0.02, z);
      scene.add(dash);
    }

    // buildings flanking the street
    var texA = windowTexture('#1a1f2c', 0.35), texB = windowTexture('#241f28', 0.25), texC = windowTexture('#161c22', 0.45);
    var texes = [texA, texB, texC];
    var bi = 0;
    function building(x, z, w, d, h) {
      var m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshLambertMaterial({ map: texes[bi++ % 3] })
      );
      m.position.set(x, h / 2, z);
      scene.add(m); addBoxObstacle(m, w, d);
      return m;
    }
    for (var i = 0; i < 7; i++) {
      var zz = -90 + i * 30;
      building(-17 - Math.random() * 3, zz, 14 + Math.random() * 6, 22, 12 + Math.random() * 22);
      building(17 + Math.random() * 3, zz + 14, 14 + Math.random() * 6, 22, 12 + Math.random() * 22);
    }
    // street end caps so the player can't walk off the map
    building(0, -115, 60, 20, 26);
    building(0, 62, 60, 20, 20);

    // neon signs
    function neon(text, color, x, y, z, ry, w, h) {
      var mat = new THREE.MeshBasicMaterial({ map: textTexture(text, color, '#0a0a12', 512, 128, 64), transparent: false });
      var s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      s.position.set(x, y, z); s.rotation.y = ry; scene.add(s);
      var l = new THREE.PointLight(new THREE.Color(color), 0.9, 18);
      l.position.set(x + Math.sin(ry) * 1.5, y, z + Math.cos(ry) * 1.5); scene.add(l);
    }
    neon('LIQUOR', '#ff4e6a', -9.4, 6, 20, Math.PI / 2, 8, 2);
    neon('TACOS Y MARISCOS', '#3dff9a', 9.6, 5, -8, -Math.PI / 2, 10, 2);
    neon('CHECKS CASHED', '#ffd23d', -9.2, 5.5, -40, Math.PI / 2, 9, 2);
    neon('VANGUARD SECURES THIS BLOCK', '#4ea0ff', 0, 14, -104.9, 0, 26, 3.2);

    // street lamps (sparse point lights)
    function lamp(x, z) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.6, 6), new THREE.MeshLambertMaterial({ color: 0x2a2e38 }));
      pole.position.set(x, 2.8, z); scene.add(pole);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffdba8 }));
      bulb.position.set(x, 5.5, z); scene.add(bulb);
      var l = new THREE.PointLight(0xffc888, 0.85, 26);
      l.position.set(x, 5.2, z); scene.add(l);
    }
    lamp(-8, 34); lamp(8, 2); lamp(-8, -28); lamp(8, -62);

    // parked cars
    function car(x, z, ry, color) {
      var grp = new THREE.Group();
      var body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.85, 4.4), new THREE.MeshLambertMaterial({ color: color }));
      body.position.y = 0.65; grp.add(body);
      var cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 2.2), new THREE.MeshLambertMaterial({ color: 0x10131a }));
      cab.position.set(0, 1.35, -0.2); grp.add(cab);
      grp.position.set(x, 0, z); grp.rotation.y = ry; scene.add(grp);
      obstacles.push({ minX: x - 1.6, maxX: x + 1.6, minZ: z - 2.4, maxZ: z + 2.4 });
      solidMeshes.push(body);
    }
    car(-5.6, 26, 0.05, 0x35414f); car(-5.7, 12, -0.04, 0x4a3038);
    car(5.8, -18, 0.03, 0x2e3d33); car(5.6, 8, 0, 0x3a3a42);
    car(-5.5, -52, 0.06, 0x46392b);

    // concrete barriers + dumpster near the scene (combat cover)
    function block(x, z, w, h, d, color, ry) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: color }));
      m.position.set(x, h / 2, z); if (ry) m.rotation.y = ry; scene.add(m);
      addBoxObstacle(m, Math.max(w, d * Math.abs(Math.sin(ry || 0)) + w * Math.abs(Math.cos(ry || 0))), Math.max(d, w * Math.abs(Math.sin(ry || 0)) + d * Math.abs(Math.cos(ry || 0))));
    }
    block(-3.2, -4, 2.6, 1.05, 1.0, 0x555a63);
    block(3.4, -12, 2.6, 1.05, 1.0, 0x555a63);
    block(-4.2, -22, 2.2, 1.5, 1.4, 0x2c4034, 0.3); // dumpster
    block(2.5, 16, 2.6, 1.05, 1.0, 0x555a63);
    block(4.8, 31, 2.2, 1.5, 1.4, 0x40342c, -0.2);

    // palms
    for (var p = 0; p < 10; p++) {
      var px = (p % 2 === 0 ? -11.5 : 11.5), pz = -95 + p * 19;
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 7, 6), new THREE.MeshLambertMaterial({ color: 0x4a3d2a }));
      trunk.position.set(px, 3.5, pz); scene.add(trunk);
      var fronds = new THREE.Mesh(new THREE.ConeGeometry(1.7, 1.6, 7), new THREE.MeshLambertMaterial({ color: 0x1e3a24 }));
      fronds.position.set(px, 7.4, pz); scene.add(fronds);
    }

    // ---- the crime scene (alley mouth, west side, z ≈ -30) ----
    var outline = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshBasicMaterial({ map: chalkOutlineTexture(), transparent: true })
    );
    outline.rotation.x = -Math.PI / 2; outline.rotation.z = 0.4;
    outline.position.set(-6.4, 0.03, -31); scene.add(outline);

    // police tape between two posts
    var tapeMat = new THREE.MeshBasicMaterial({ map: textTexture('CRIME SCENE  DO NOT CROSS  CRIME SCENE', '#111111', '#e8c822', 1024, 64, 40), side: THREE.DoubleSide });
    var tape = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.4), tapeMat);
    tape.position.set(-4.6, 1.0, -27.4); tape.rotation.y = 0.25; scene.add(tape);
    var tape2 = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.4), tapeMat.clone());
    tape2.position.set(-4.7, 1.0, -34.8); tape2.rotation.y = -0.2; scene.add(tape2);
  })();

  // ---------------------------------------------------------------- evidence
  var EVIDENCE = [
    {
      x: -5.2, z: -29.2,
      title: 'Shell Casings — .300 BLK Subsonic',
      body: 'Boutique ammunition for a suppressed platform. Street shooters don’t burn two dollars a round — this is contract work. The headstamps match casings recovered at the Alvarado Street killing three weeks ago. Same shooter. Same pattern nobody upstairs wanted to connect.'
    },
    {
      x: -7.4, z: -33.6,
      title: 'Maya’s Burner Phone',
      body: 'One unsent message, drafted 22 minutes before she died: “It’s not a gang war — it’s a clearance sale. The money moves through the marina rebuild. Zoning votes, PAC checks, and somebody’s buying every block the city gave up on. Meeting the reporter at 11.” She never made the meeting.'
    },
    {
      x: -3.0, z: -36.0,
      title: 'Vanguard Patrol Log (Printed)',
      body: 'Vanguard Civil Protection rerouted its patrol off this block from 22:40 to 23:20 — flagged “client request.” The client billing code traces to the same PAC bankrolling the marina redevelopment. Somebody didn’t just kill Maya. Somebody bought a hole in the coverage to do it in.'
    }
  ];
  var evidenceMarkers = [];
  EVIDENCE.forEach(function (ev, idx) {
    var grp = new THREE.Group();
    var core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: 0xffb62e }));
    core.position.y = 0.5; grp.add(core);
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24), new THREE.MeshBasicMaterial({ color: 0xffb62e, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; grp.add(ring);
    grp.position.set(ev.x, 0, ev.z);
    scene.add(grp);
    evidenceMarkers.push({ grp: grp, core: core, ring: ring, data: ev, idx: idx, taken: false });
  });

  // ---------------------------------------------------------------- viewmodel
  var gun = new THREE.Group();
  (function () {
    var mat = new THREE.MeshLambertMaterial({ color: 0x22252c });
    var slide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.07, 0.26), mat);
    var grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), mat);
    grip.position.set(0, -0.09, 0.08); grip.rotation.x = 0.25;
    var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 8), new THREE.MeshLambertMaterial({ color: 0x111318 }));
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.01, -0.16);
    gun.add(slide); gun.add(grip); gun.add(barrel);
    gun.position.set(0.22, -0.2, -0.45);
    camera.add(gun);
  })();
  var muzzleLight = new THREE.PointLight(0xffc060, 0, 8);
  camera.add(muzzleLight); muzzleLight.position.set(0.22, -0.15, -0.7);

  // ---------------------------------------------------------------- enemies
  var enemies = [];
  function makeEnemy(x, z) {
    var grp = new THREE.Group();
    var suitMat = new THREE.MeshLambertMaterial({ color: 0x1c222e });
    var torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.75, 0.34), suitMat);
    torso.position.y = 1.15; grp.add(torso);
    var vest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.5, 0.38), new THREE.MeshLambertMaterial({ color: 0x2e3a52 }));
    vest.position.y = 1.2; grp.add(vest);
    var legs = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), new THREE.MeshLambertMaterial({ color: 0x14171f }));
    legs.position.y = 0.4; grp.add(legs);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 10), new THREE.MeshLambertMaterial({ color: 0x39424f }));
    head.position.y = 1.75; grp.add(head);
    var visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.1), new THREE.MeshBasicMaterial({ color: 0x4ea0ff }));
    visor.position.set(0, 1.76, -0.15); grp.add(visor);
    var rifle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.75), new THREE.MeshLambertMaterial({ color: 0x0e1013 }));
    rifle.position.set(0.22, 1.25, -0.3); grp.add(rifle);
    grp.position.set(x, 0, z);
    scene.add(grp);

    var e = {
      grp: grp, head: head, torso: torso, visor: visor,
      hp: 60, dead: false, surrendered: false,
      shootTimer: 1.2 + Math.random() * 1.5,
      strafe: (Math.random() < 0.5 ? 1 : -1),
      strafeTimer: 1 + Math.random() * 2,
      speed: 2.6 + Math.random() * 0.9,
      hitMeshes: []
    };
    [torso, vest, legs, head].forEach(function (m) { m.userData.enemy = e; m.userData.isHead = (m === head); e.hitMeshes.push(m); });
    enemies.push(e);
    return e;
  }

  // ---------------------------------------------------------------- state
  var STATE = {
    phase: 'intro',        // intro | investigate | combat | choice | done
    paused: true,
    hp: 100, mag: 12, reserve: 36, reloading: false,
    evCount: 0,
    shotsFired: 0, shotsHit: 0,
    lastDamageAt: -99,
    startedAt: 0,
    surrEnemy: null,
    keys: {}, vel: new THREE.Vector3(), onGround: true, vy: 0
  };

  // ---------------------------------------------------------------- hud helpers
  function setObjective(txt) { $('objtxt').textContent = txt; }
  function setEvCount() { $('evct').textContent = 'Evidence: ' + STATE.evCount + ' / 3'; }
  function setHud() {
    $('hpval').textContent = Math.max(0, Math.round(STATE.hp));
    $('hpfill').style.width = Math.max(0, STATE.hp) + '%';
    $('ammoval').innerHTML = STATE.mag + ' <small>/ ' + STATE.reserve + '</small>';
    $('lowhp').style.opacity = STATE.hp < 35 ? 1 : 0;
  }
  var radioBox = $('radio');
  function radio(sender, text, life) {
    var div = document.createElement('div');
    div.innerHTML = '<span class="line"><b>' + sender + ':</b> ' + text + '</span>';
    radioBox.appendChild(div);
    setTimeout(function () { div.remove(); }, life || 9000);
  }
  function showPrompt(html) { promptEl.innerHTML = html; promptEl.classList.remove('hidden'); }
  function hidePrompt() { promptEl.classList.add('hidden'); }

  var vignetteTimer = 0;
  function damageFlash() {
    $('vignette').style.boxShadow = 'inset 0 0 180px 60px rgba(200,20,20,.55)';
    vignetteTimer = 0.3;
  }
  var hmTimer = 0;
  function hitmarker() { $('hitmarker').style.opacity = 1; hmTimer = 0.15; }

  // ---------------------------------------------------------------- input
  // Pointer lock can be unavailable in sandboxed iframes; fall back to raw
  // movementX/Y deltas with the cursor hidden.
  var lockFallback = false;
  function requestLock() {
    try { if (canvas.requestPointerLock) canvas.requestPointerLock(); } catch (err) {}
    setTimeout(function () {
      if (document.pointerLockElement !== canvas && !STATE.paused) {
        lockFallback = true;
        canvas.style.cursor = 'none';
        hidePrompt();
      }
    }, 600);
  }
  function lookActive() {
    return document.pointerLockElement === canvas || (lockFallback && !STATE.paused);
  }
  var yaw = 0, pitch = 0;
  document.addEventListener('mousemove', function (e) {
    if (!lookActive()) return;
    yaw -= e.movementX * 0.0021;
    pitch -= e.movementY * 0.0021;
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
    player.rotation.y = yaw;
    pitchObj.rotation.x = pitch;
  });
  document.addEventListener('keydown', function (e) {
    STATE.keys[e.code] = true;
    if (e.code === 'KeyR') tryReload();
    if (e.code === 'KeyE') tryInteract();
  });
  document.addEventListener('keyup', function (e) { STATE.keys[e.code] = false; });
  canvas.addEventListener('mousedown', function (e) {
    if (STATE.paused) return;
    if (document.pointerLockElement !== canvas && !lockFallback) { requestLock(); return; }
    if (e.button === 0) fire();
  });
  document.addEventListener('pointerlockchange', function () {
    // if the player escapes pointer lock mid-game, show a resume hint via prompt
    if (document.pointerLockElement !== canvas && !lockFallback && !STATE.paused && STATE.phase !== 'intro') {
      showPrompt('Click to resume');
    } else if (STATE.phase === 'combat' || STATE.phase === 'investigate') {
      hidePrompt();
    }
  });

  // ---------------------------------------------------------------- shooting
  var raycaster = new THREE.Raycaster();
  var tracers = [];
  function spawnTracer(from, to, color) {
    var g = new THREE.BufferGeometry().setFromPoints([from, to]);
    var line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: color || 0xffd9a0, transparent: true, opacity: 0.9 }));
    scene.add(line);
    tracers.push({ line: line, life: 0.07 });
  }
  function spawnSpark(pos) {
    var s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
    s.position.copy(pos); scene.add(s);
    tracers.push({ line: s, life: 0.1 });
  }

  function fire() {
    if (STATE.reloading || STATE.phase === 'done') return;
    if (STATE.mag <= 0) { SFX.dry(); return; }
    STATE.mag--; STATE.shotsFired++;
    SFX.shot(); setHud();
    muzzleLight.intensity = 2.4;
    gun.position.z = -0.38; gun.rotation.x = 0.12;

    var origin = new THREE.Vector3(); camera.getWorldPosition(origin);
    var dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    raycaster.set(origin, dir); raycaster.far = 200;

    var targets = solidMeshes.slice();
    enemies.forEach(function (e) { if (!e.dead) targets = targets.concat(e.hitMeshes); });
    var hits = raycaster.intersectObjects(targets, false);
    var muzzle = new THREE.Vector3(0.22, -0.18, -0.6).applyMatrix4(camera.matrixWorld);

    if (hits.length) {
      var h = hits[0];
      spawnTracer(muzzle, h.point);
      spawnSpark(h.point);
      var e = h.object.userData.enemy;
      if (e && !e.dead) {
        var dmg = h.object.userData.isHead ? 60 : 22;
        hurtEnemy(e, dmg);
      }
    } else {
      spawnTracer(muzzle, origin.clone().add(dir.multiplyScalar(120)));
    }
  }

  function hurtEnemy(e, dmg) {
    if (e.surrendered) { executeSurrendered(e); return; }
    e.hp -= dmg;
    hitmarker(); SFX.hit();
    STATE.shotsHit++;
    e.alerted = true;
    if (e.hp <= 0) killEnemy(e);
    else checkSurrender();
  }

  function killEnemy(e) {
    e.dead = true;
    e.grp.rotation.x = -Math.PI / 2;
    e.grp.position.y = 0.25;
    e.visor.material.color.setHex(0x22262c);
    // drop a mag
    var mag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.2), new THREE.MeshBasicMaterial({ color: 0xffb62e }));
    mag.position.set(e.grp.position.x, 0.12, e.grp.position.z);
    scene.add(mag);
    ammoDrops.push(mag);
    checkSurrender();
    checkCombatEnd();
  }

  var ammoDrops = [];

  function checkSurrender() {
    if (STATE.phase !== 'combat') return;
    var alive = enemies.filter(function (e) { return !e.dead; });
    if (alive.length === 1 && alive[0].hp <= 25 && !alive[0].surrendered) {
      var e = alive[0];
      e.surrendered = true;
      STATE.surrEnemy = e;
      STATE.phase = 'choice';
      e.grp.scale.y = 0.62; // knees
      e.visor.material.color.setHex(0xffffff);
      setObjective('He’s down. Your call.');
      radio('Marisol (Westlake CIT)', 'He’s giving up! I’m two blocks out — if you hold him, I can get him talking. Your call, detective.', 20000);
      showPrompt('<b>[E]</b> Arrest him &mdash; make him talk &nbsp;&nbsp;|&nbsp;&nbsp; <b>[Fire]</b> Let the street decide');
    }
  }

  function checkCombatEnd() {
    if (enemies.every(function (e) { return e.dead; }) && STATE.phase === 'combat') {
      // everyone died before a surrender could trigger
      endDemo('street');
    }
  }

  function executeSurrendered(e) {
    e.surrendered = false;
    killEnemy(e);
    hidePrompt();
    endDemo('street');
  }

  function tryReload() {
    if (STATE.paused || STATE.reloading || STATE.mag >= 12 || STATE.reserve <= 0) return;
    STATE.reloading = true; SFX.reload();
    setTimeout(function () {
      var need = 12 - STATE.mag, take = Math.min(need, STATE.reserve);
      STATE.mag += take; STATE.reserve -= take;
      STATE.reloading = false; setHud();
    }, 950);
  }

  // ---------------------------------------------------------------- interaction
  function tryInteract() {
    if (STATE.paused) return;
    if (STATE.phase === 'investigate') {
      for (var i = 0; i < evidenceMarkers.length; i++) {
        var m = evidenceMarkers[i];
        if (m.taken) continue;
        if (player.position.distanceTo(m.grp.position) < 2.6) { collectEvidence(m); return; }
      }
    }
    if (STATE.phase === 'choice' && STATE.surrEnemy) {
      if (player.position.distanceTo(STATE.surrEnemy.grp.position) < 60) {
        hidePrompt();
        endDemo('arrest');
      }
    }
  }

  function collectEvidence(m) {
    m.taken = true;
    m.grp.visible = false;
    STATE.evCount++;
    setEvCount();
    SFX.evidence();
    $('evtitle').textContent = m.data.title;
    $('evbody').textContent = m.data.body;
    STATE.paused = true;
    document.exitPointerLock();
    evmodal.classList.remove('hidden');
  }

  $('evclose').addEventListener('click', function () {
    evmodal.classList.add('hidden');
    STATE.paused = false;
    requestLock();
    if (STATE.evCount >= 3 && STATE.phase === 'investigate') startCombat();
  });

  // ---------------------------------------------------------------- phases
  function startCombat() {
    STATE.phase = 'combat';
    setObjective('Vanguard is coming to scrub the scene. Hold the evidence.');
    radio('Scanner', '…all Vanguard units, code 8 at Loma — site sanitation authorized, client priority…', 10000);
    setTimeout(function () {
      radio('Marisol (Westlake CIT)', 'They pulled our responders off your block. You’ve got no backup — they’re coming from the north end.', 11000);
    }, 2500);
    // staggered spawns from the north end of the street
    var spawns = [[-4, -95], [4, -98], [0, -102], [-6, -100], [6, -104], [-2, -108]];
    spawns.forEach(function (s, i) {
      setTimeout(function () {
        if (STATE.phase === 'combat' || STATE.phase === 'choice') {
          var e = makeEnemy(s[0], s[1]);
          if (STATE.phase === 'choice') e.dead = true, e.grp.visible = false; // safety
        }
      }, 1200 + i * 2600);
    });
  }

  function endDemo(kind) {
    STATE.phase = 'done';
    STATE.paused = true;
    document.exitPointerLock();
    hidePrompt();
    var mins = (performance.now() - STATE.startedAt) / 1000;
    $('s_ev').textContent = STATE.evCount + '/3';
    $('s_acc').textContent = (STATE.shotsFired ? Math.round(100 * STATE.shotsHit / STATE.shotsFired) : 0) + '%';
    $('s_time').textContent = Math.floor(mins / 60) + ':' + ('0' + Math.floor(mins % 60)).slice(-2);
    if (kind === 'arrest') {
      $('endtitle').innerHTML = 'CASE <span>OPEN</span>';
      $('verdict').innerHTML = 'The contractor talks before Marisol even gets him in the van. A name, a billing code, a marina address. Maya was right — it’s a clearance sale, and now you can prove who’s buying.<br><br><i>Community trust in Westlake rises. Vanguard’s lawyers start calling.</i>';
    } else {
      $('endtitle').innerHTML = 'STREET <span>JUSTICE</span>';
      $('verdict').innerHTML = 'Dead men don’t testify. The ledger stays closed, and by morning a cellphone clip of the shooting is running on every feed — cut to start after they dropped their weapons.<br><br><i>Vanguard cites the incident in its new city contract bid. The pattern continues.</i>';
    }
    endscreen.classList.remove('hidden');
  }

  function die() {
    STATE.phase = 'done';
    STATE.paused = true;
    document.exitPointerLock();
    deadscreen.classList.remove('hidden');
  }

  $('startbtn').addEventListener('click', function () {
    audioInit();
    intro.classList.add('hidden');
    hud.classList.remove('hidden');
    STATE.paused = false;
    STATE.phase = 'investigate';
    STATE.startedAt = performance.now();
    requestLock();
    setObjective('Work Maya’s crime scene — find 3 pieces of evidence');
    radio('Marisol (Westlake CIT)', 'Scene’s past the tape, west side. I’m sorry about Maya. Work fast — Vanguard logged a “sanitation” ticket for this block.', 12000);
  });
  $('restartbtn').addEventListener('click', function () { location.reload(); });
  $('retrybtn').addEventListener('click', function () { location.reload(); });

  // ---------------------------------------------------------------- physics
  function resolveCollisions(pos, r) {
    for (var i = 0; i < obstacles.length; i++) {
      var b = obstacles[i];
      if (pos.x > b.minX - r && pos.x < b.maxX + r && pos.z > b.minZ - r && pos.z < b.maxZ + r) {
        var dxl = pos.x - (b.minX - r), dxr = (b.maxX + r) - pos.x;
        var dzl = pos.z - (b.minZ - r), dzr = (b.maxZ + r) - pos.z;
        var m = Math.min(dxl, dxr, dzl, dzr);
        if (m === dxl) pos.x = b.minX - r;
        else if (m === dxr) pos.x = b.maxX + r;
        else if (m === dzl) pos.z = b.minZ - r;
        else pos.z = b.maxZ + r;
      }
    }
  }

  var losRay = new THREE.Raycaster();
  function hasLOS(from, to) {
    var dir = to.clone().sub(from); var dist = dir.length(); dir.normalize();
    losRay.set(from, dir); losRay.far = dist - 0.3;
    return losRay.intersectObjects(solidMeshes, false).length === 0;
  }

  function damagePlayer(dmg) {
    STATE.hp -= dmg;
    STATE.lastDamageAt = clockTime;
    SFX.hurt(); damageFlash(); setHud();
    if (STATE.hp <= 0) die();
  }

  // ---------------------------------------------------------------- loop
  var clock = new THREE.Clock();
  var clockTime = 0;

  function updatePlayer(dt) {
    var speed = STATE.keys['ShiftLeft'] || STATE.keys['ShiftRight'] ? 8.2 : 4.6;
    var f = 0, s = 0;
    if (STATE.keys['KeyW']) f += 1;
    if (STATE.keys['KeyS']) f -= 1;
    if (STATE.keys['KeyA']) s -= 1;
    if (STATE.keys['KeyD']) s += 1;
    var move = new THREE.Vector3(s, 0, -f);
    if (move.lengthSq() > 0) {
      move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar(speed * dt);
      player.position.add(move);
    }
    // jump / gravity
    if (STATE.keys['Space'] && STATE.onGround) { STATE.vy = 5.2; STATE.onGround = false; }
    if (!STATE.onGround) {
      STATE.vy -= 14 * dt;
      player.position.y += STATE.vy * dt;
      if (player.position.y <= 0) { player.position.y = 0; STATE.vy = 0; STATE.onGround = true; }
    }
    resolveCollisions(player.position, 0.45);

    // head bob
    var bobbing = (move.lengthSq() > 0 && STATE.onGround);
    pitchObj.position.y = 1.7 + (bobbing ? Math.sin(clockTime * (speed > 5 ? 13 : 9)) * 0.035 : 0);

    // gun recoil recover
    gun.position.z += (-0.45 - gun.position.z) * Math.min(1, dt * 12);
    gun.rotation.x += (0 - gun.rotation.x) * Math.min(1, dt * 12);
    muzzleLight.intensity *= Math.pow(0.001, dt);

    // out-of-combat regen
    if (STATE.hp > 0 && STATE.hp < 100 && clockTime - STATE.lastDamageAt > 6) {
      STATE.hp = Math.min(100, STATE.hp + 5 * dt); setHud();
    }

    // ammo pickups (walk over)
    for (var i = ammoDrops.length - 1; i >= 0; i--) {
      var d = ammoDrops[i];
      if (player.position.distanceTo(d.position) < 1.1) {
        scene.remove(d); ammoDrops.splice(i, 1);
        STATE.reserve += 8; SFX.pickup(); setHud();
      } else {
        d.rotation.y += dt * 2;
      }
    }
  }

  var camWorld = new THREE.Vector3();
  function updateEnemies(dt) {
    camera.getWorldPosition(camWorld);
    enemies.forEach(function (e) {
      if (e.dead) return;
      var toPlayer = player.position.clone().setY(0).sub(e.grp.position.clone().setY(0));
      var dist = toPlayer.length();
      e.grp.lookAt(player.position.x, e.grp.position.y, player.position.z);

      if (e.surrendered) return; // kneels, hands up, waits

      // movement: close to ~9-14m, then strafe
      var dir = toPlayer.clone().normalize();
      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) { e.strafe *= -1; e.strafeTimer = 1 + Math.random() * 2; }
      var vel = new THREE.Vector3();
      if (dist > 13) vel.add(dir.multiplyScalar(e.speed));
      else if (dist < 8) vel.add(dir.multiplyScalar(-e.speed * 0.5));
      var side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(e.strafe * 1.4);
      if (dist < 20) vel.add(side);
      e.grp.position.add(vel.multiplyScalar(dt));
      resolveCollisions(e.grp.position, 0.4);

      // shooting
      e.shootTimer -= dt;
      if (e.shootTimer <= 0 && dist < 45) {
        e.shootTimer = 1.1 + Math.random() * 1.4;
        var headPos = e.grp.position.clone().setY(1.7);
        if (hasLOS(headPos, camWorld)) {
          SFX.enemyShot();
          var muzzle = e.grp.position.clone().setY(1.3);
          // accuracy falls off with distance & player sprint
          var moving = STATE.keys['KeyW'] || STATE.keys['KeyA'] || STATE.keys['KeyS'] || STATE.keys['KeyD'];
          var hitChance = Math.max(0.08, 0.55 - dist * 0.009 - (moving ? 0.15 : 0));
          if (Math.random() < hitChance) {
            spawnTracer(muzzle, camWorld.clone().add(new THREE.Vector3((Math.random()-0.5)*0.2,(Math.random()-0.5)*0.2,0)), 0x8fb7ff);
            damagePlayer(7 + Math.random() * 8);
          } else {
            var miss = camWorld.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 3));
            spawnTracer(muzzle, miss, 0x8fb7ff);
          }
        }
      }
    });
  }

  function updateFX(dt) {
    for (var i = tracers.length - 1; i >= 0; i--) {
      tracers[i].life -= dt;
      if (tracers[i].life <= 0) { scene.remove(tracers[i].line); tracers.splice(i, 1); }
    }
    if (vignetteTimer > 0) {
      vignetteTimer -= dt;
      if (vignetteTimer <= 0) $('vignette').style.boxShadow = 'inset 0 0 180px 60px rgba(200,20,20,0)';
    }
    if (hmTimer > 0) {
      hmTimer -= dt;
      if (hmTimer <= 0) $('hitmarker').style.opacity = 0;
    }
    // evidence markers pulse + prompt
    var nearEv = null;
    evidenceMarkers.forEach(function (m) {
      if (m.taken) return;
      m.core.rotation.y += dt * 2;
      m.core.position.y = 0.5 + Math.sin(clockTime * 3 + m.idx) * 0.08;
      m.ring.scale.setScalar(1 + Math.sin(clockTime * 3 + m.idx) * 0.12);
      if (STATE.phase === 'investigate' && player.position.distanceTo(m.grp.position) < 2.6) nearEv = m;
    });
    if (STATE.phase === 'investigate') {
      if (nearEv) showPrompt('<b>[E]</b> Examine evidence');
      else if (document.pointerLockElement === canvas) hidePrompt();
    }
  }

  function tick() {
    requestAnimationFrame(tick);
    var dt = Math.min(clock.getDelta(), 0.05);
    if (!STATE.paused) {
      clockTime += dt;
      updatePlayer(dt);
      updateEnemies(dt);
      updateFX(dt);
    }
    renderer.render(scene, camera);
  }
  setHud(); setEvCount();
  tick();
})();
