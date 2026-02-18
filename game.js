(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const scoreValue = document.getElementById("scoreValue");
  const timeValue = document.getElementById("timeValue");
  const meterBars = document.getElementById("meterBars");
  const messageEl = document.getElementById("message");

  // =========================
  // TUNING CONSTANTS (EDIT)
  // =========================
  const TUNE = {
    gameDurationSec: 120,
    touchdownMeterMax: 12,

    // Lane positions as percentages of screen height.
    laneYPct: {
      // Equal yard spacing: 25, 20, 15, 10, 5, GL
      qb: 0.94,         // 25
      defShort: 0.79,   // 20
      short: 0.64,      // 15
      defMedium: 0.49,  // 10
      medium: 0.34,     // 5
      defEndzone: 0.19, // GL
      endzone: 0.09     // middle of endzone
    },

    // Swipe-up distance windows (as fractions of screen height).
    swipeDepthWindows: {
      short: { min: 0.28, max: 0.33 },
      medium: { min: 0.47, max: 0.56 },
      endzone: { min: 0.68, max: 0.86 }
    },

    // Throw behavior
    holdForLobMs: 100,
    passDurationSec: {
      // Example alignment: short lob == medium fast
      fast: { short: 0.3, medium: 0.5, endzone: 0.7 },
      lob: { short: 0.4, medium: 0.7, endzone: 0.9 }
    },
    incompleteLingeringSec: 0.4,

    // Receiver crossing times
    receiverCrossSec: {
      short: 4,
      medium: 6,
      endzone: 8
    },

    // Defender lateral speed multipliers (field width per second)
    defenderSpeedX: {
      short: 0.24,
      medium: 0.2,
      endzone: 0.16
    },

    // Spawning
    minSpawnIntervalSec: 0.7,
    maxSpawnIntervalSec: 1.5,

    // Collision sizes
    receiverRadius: 16,
    defenderRadius: 15,
    ballRadius: 8,

    // Visuals
    catchPoseSec: 0.75,
    fireworksCount: 80,

    // Testing
    showTuningPanel: true
  };
  const DEFAULT_TUNE = JSON.parse(JSON.stringify(TUNE));

  const DEPTHS = ["short", "medium", "endzone"];

  const SCORE_TABLE = {
    short: 200,
    medium: 400,
    endzone: 600,
    endzoneBoosted: 1200
  };

  const METER_GAIN = {
    short: 3,
    medium: 4
  };

  let width = 0;
  let height = 0;

  const state = {
    now: 0,
    lastTs: 0,
    running: true,
    gameOver: false,
    endingPendingBall: false,

    score: 0,
    meter: 0,
    timerSec: TUNE.gameDurationSec,

    receivers: [],
    defenders: [],
    ball: null,

    spawnCooldown: 0,

    swipe: {
      active: false,
      startX: 0,
      startY: 0,
      currentX: 0,
      currentY: 0,
      holdStartTs: 0,
      pointerId: null
    },

    message: {
      text: "",
      until: 0
    },

    celebration: {
      active: false,
      particles: [],
      teamBounceT: 0
    }
  };

  function getByPath(obj, path) {
    const keys = path.split(".");
    let cur = obj;
    for (const key of keys) cur = cur[key];
    return cur;
  }

  function setByPath(obj, path, value) {
    const keys = path.split(".");
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i += 1) {
      cur = cur[keys[i]];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function copyValues(target, source) {
    for (const key of Object.keys(source)) {
      if (source[key] && typeof source[key] === "object" && !Array.isArray(source[key])) {
        copyValues(target[key], source[key]);
      } else {
        target[key] = source[key];
      }
    }
  }

  function buildTuningPanel() {
    if (!TUNE.showTuningPanel) return;

    const panel = document.createElement("div");
    panel.id = "tuningPanel";
    panel.innerHTML = `
      <div class="tuningHeader">
        <div class="tuningTitle">Tuning</div>
        <div class="tuningButtons">
          <button type="button" id="tuneToggle">Hide</button>
          <button type="button" id="tuneReset">Reset</button>
        </div>
      </div>
      <div id="tuningBody"></div>
    `;
    document.body.appendChild(panel);

    const fields = [
      { label: "Y 25 (QB)", path: "laneYPct.qb", step: "0.01" },
      { label: "Y 20 (Def S)", path: "laneYPct.defShort", step: "0.01" },
      { label: "Y 15 (Short)", path: "laneYPct.short", step: "0.01" },
      { label: "Y 10 (Def M)", path: "laneYPct.defMedium", step: "0.01" },
      { label: "Y 5 (Medium)", path: "laneYPct.medium", step: "0.01" },
      { label: "Y GL (Def EZ)", path: "laneYPct.defEndzone", step: "0.01" },
      { label: "Y EZ Mid", path: "laneYPct.endzone", step: "0.01" },

      { label: "Swipe S min", path: "swipeDepthWindows.short.min", step: "0.01" },
      { label: "Swipe S max", path: "swipeDepthWindows.short.max", step: "0.01" },
      { label: "Swipe M min", path: "swipeDepthWindows.medium.min", step: "0.01" },
      { label: "Swipe M max", path: "swipeDepthWindows.medium.max", step: "0.01" },
      { label: "Swipe EZ min", path: "swipeDepthWindows.endzone.min", step: "0.01" },
      { label: "Swipe EZ max", path: "swipeDepthWindows.endzone.max", step: "0.01" },

      { label: "Hold ms (long=fast)", path: "holdForLobMs", step: "10" },
      { label: "Fast short sec", path: "passDurationSec.fast.short", step: "0.01" },
      { label: "Fast medium sec", path: "passDurationSec.fast.medium", step: "0.01" },
      { label: "Fast endzone sec", path: "passDurationSec.fast.endzone", step: "0.01" },
      { label: "Lob short sec", path: "passDurationSec.lob.short", step: "0.01" },
      { label: "Lob medium sec", path: "passDurationSec.lob.medium", step: "0.01" },
      { label: "Lob endzone sec", path: "passDurationSec.lob.endzone", step: "0.01" }
    ];

    const body = panel.querySelector("#tuningBody");
    const inputs = [];
    for (const field of fields) {
      const row = document.createElement("div");
      row.className = "tuningRow";

      const label = document.createElement("label");
      label.textContent = field.label;

      const input = document.createElement("input");
      input.type = "number";
      input.step = field.step;
      input.value = String(getByPath(TUNE, field.path));
      input.addEventListener("change", () => {
        const v = Number(input.value);
        if (Number.isNaN(v)) return;
        setByPath(TUNE, field.path, v);
      });

      row.appendChild(label);
      row.appendChild(input);
      body.appendChild(row);
      inputs.push({ input, path: field.path });
    }

    const toggleBtn = panel.querySelector("#tuneToggle");
    const resetBtn = panel.querySelector("#tuneReset");
    let hidden = false;

    toggleBtn.addEventListener("click", () => {
      hidden = !hidden;
      body.style.display = hidden ? "none" : "grid";
      toggleBtn.textContent = hidden ? "Show" : "Hide";
    });

    resetBtn.addEventListener("click", () => {
      copyValues(TUNE, DEFAULT_TUNE);
      for (const item of inputs) {
        item.input.value = String(getByPath(TUNE, item.path));
      }
    });
  }

  function initMeterUI() {
    meterBars.innerHTML = "";
    for (let i = 0; i < TUNE.touchdownMeterMax; i += 1) {
      const bar = document.createElement("div");
      bar.className = "meterBar";
      meterBars.appendChild(bar);
    }
    renderMeter();
  }

  function renderMeter() {
    const children = meterBars.children;
    for (let i = 0; i < children.length; i += 1) {
      children[i].classList.toggle("filled", i < state.meter);
    }
  }

  function showMessage(text, ms = 700) {
    state.message.text = text;
    state.message.until = performance.now() + ms;
    messageEl.textContent = text;
    messageEl.classList.add("show");
  }

  function updateMessage(ts) {
    if (ts > state.message.until) {
      messageEl.classList.remove("show");
    }
  }

  function resize() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ensureDefenders();
  }

  function yForLane(lane) {
    return height * TUNE.laneYPct[lane];
  }

  function qbPos() {
    return { x: width * 0.5, y: yForLane("qb") };
  }

  function updateTimer(dt) {
    if (state.gameOver) return;

    state.timerSec = Math.max(0, state.timerSec - dt);
    const min = Math.floor(state.timerSec / 60);
    const sec = Math.floor(state.timerSec % 60);
    timeValue.textContent = `${min}:${sec.toString().padStart(2, "0")}`;

    if (state.timerSec <= 0 && !state.gameOver) {
      if (state.ball) {
        state.endingPendingBall = true;
      } else {
        triggerGameOver();
      }
    }
  }

  function triggerGameOver() {
    state.gameOver = true;
    state.running = false;
    startCelebration();
    showMessage(`FINAL SCORE ${state.score}`, 5000);
  }

  function startCelebration() {
    state.celebration.active = true;
    state.celebration.teamBounceT = 0;
    state.celebration.particles = [];
    for (let i = 0; i < TUNE.fireworksCount; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 220;
      state.celebration.particles.push({
        x: width * (0.2 + Math.random() * 0.6),
        y: height * (0.2 + Math.random() * 0.3),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1 + Math.random() * 1.5,
        color: ["#ffd54a", "#ff6b6b", "#6bc1ff", "#8cff77"][Math.floor(Math.random() * 4)]
      });
    }
  }

  function ensureDefenders() {
    if (state.defenders.length === 3) return;
    state.defenders = [
      makeDefender("short", "defShort"),
      makeDefender("medium", "defMedium"),
      makeDefender("endzone", "defEndzone")
    ];
  }

  function makeDefender(depth, laneKey) {
    const startX = width * (0.15 + Math.random() * 0.7);
    return {
      kind: "defender",
      depth,
      x: startX,
      y: yForLane(laneKey),
      laneKey,
      vx: (Math.random() < 0.5 ? -1 : 1) * TUNE.defenderSpeedX[depth] * width,
      radius: TUNE.defenderRadius
    };
  }

  function updateDefenders(dt) {
    const minX = width * 0.08;
    const maxX = width * 0.92;
    for (const d of state.defenders) {
      d.y = yForLane(d.laneKey);
      d.x += d.vx * dt;
      if (d.x < minX) {
        d.x = minX;
        d.vx *= -1;
      } else if (d.x > maxX) {
        d.x = maxX;
        d.vx *= -1;
      }
    }
  }

  function maybeSpawnReceiver(dt) {
    if (state.gameOver || state.timerSec <= 0) return;
    state.spawnCooldown -= dt;
    if (state.spawnCooldown > 0) return;

    if (state.receivers.filter((r) => r.active).length >= 2) {
      scheduleNextSpawn();
      return;
    }

    const usedDepths = new Set(state.receivers.filter((r) => r.active).map((r) => r.depth));
    const candidates = DEPTHS.filter((d) => !usedDepths.has(d));
    if (!candidates.length) {
      scheduleNextSpawn();
      return;
    }

    const depth = candidates[Math.floor(Math.random() * candidates.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir === 1 ? width * 0.03 : width * 0.97;
    const targetX = dir === 1 ? width * 0.97 : width * 0.03;
    const y = yForLane(depth);
    const crossSec = TUNE.receiverCrossSec[depth];
    const vx = (targetX - startX) / crossSec;

    state.receivers.push({
      kind: "receiver",
      depth,
      x: startX,
      y,
      vx,
      radius: TUNE.receiverRadius,
      active: true,
      caughtPoseTimer: 0,
      justCaught: false
    });

    scheduleNextSpawn();
  }

  function scheduleNextSpawn() {
    state.spawnCooldown =
      TUNE.minSpawnIntervalSec + Math.random() * (TUNE.maxSpawnIntervalSec - TUNE.minSpawnIntervalSec);
  }

  function updateReceivers(dt) {
    for (const r of state.receivers) {
      r.y = yForLane(r.depth);
      if (!r.active) continue;

      if (r.justCaught) {
        r.caughtPoseTimer -= dt;
        if (r.caughtPoseTimer <= 0) {
          r.active = false;
        }
        continue;
      }

      r.x += r.vx * dt;
      if (r.x < -30 || r.x > width + 30) {
        r.active = false;
      }
    }

    state.receivers = state.receivers.filter((r) => r.active);
  }

  function pickDepthBySwipeDistance(swipeUpPct) {
    const windows = TUNE.swipeDepthWindows;

    for (const depth of DEPTHS) {
      const range = windows[depth];
      if (swipeUpPct >= range.min && swipeUpPct <= range.max) {
        return depth;
      }
    }

    let closestDepth = "short";
    let bestDist = Infinity;
    for (const depth of DEPTHS) {
      const mid = (windows[depth].min + windows[depth].max) * 0.5;
      const d = Math.abs(swipeUpPct - mid);
      if (d < bestDist) {
        bestDist = d;
        closestDepth = depth;
      }
    }
    return closestDepth;
  }

  function startSwipe(e) {
    if (state.gameOver || state.timerSec <= 0) return;
    if (state.ball) return;
    const p = getPointerPos(e);
    state.swipe.active = true;
    state.swipe.pointerId = e.pointerId;
    state.swipe.startX = p.x;
    state.swipe.startY = p.y;
    state.swipe.currentX = p.x;
    state.swipe.currentY = p.y;
    state.swipe.holdStartTs = 0;
  }

  function moveSwipe(e) {
    if (!state.swipe.active || e.pointerId !== state.swipe.pointerId) return;
    const p = getPointerPos(e);
    const moved = Math.hypot(p.x - state.swipe.currentX, p.y - state.swipe.currentY);
    state.swipe.currentX = p.x;
    state.swipe.currentY = p.y;

    if (moved > 2) {
      state.swipe.holdStartTs = 0;
    } else if (!state.swipe.holdStartTs) {
      state.swipe.holdStartTs = performance.now();
    }
  }

  function endSwipe(e) {
    if (!state.swipe.active || e.pointerId !== state.swipe.pointerId) return;
    if (state.ball || state.gameOver || state.timerSec <= 0) {
      resetSwipe();
      return;
    }

    const p = getPointerPos(e);
    state.swipe.currentX = p.x;
    state.swipe.currentY = p.y;

    const swipeUpPx = Math.max(0, state.swipe.startY - state.swipe.currentY);
    const swipeUpPct = swipeUpPx / height;
    const depth = pickDepthBySwipeDistance(swipeUpPct);
    const holdMs = state.swipe.holdStartTs ? performance.now() - state.swipe.holdStartTs : 0;
    // Reversed behavior: short hold = lob, long hold = fast.
    const lob = holdMs < TUNE.holdForLobMs;

    throwBall(depth, state.swipe.currentX, lob);
    resetSwipe();
  }

  function resetSwipe() {
    state.swipe.active = false;
    state.swipe.pointerId = null;
    state.swipe.holdStartTs = 0;
  }

  function getPointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  function throwBall(depth, targetX, lob) {
    const start = qbPos();
    const targetY = yForLane(depth);
    const clampedX = Math.max(width * 0.04, Math.min(width * 0.96, targetX));
    const flightSec = lob ? TUNE.passDurationSec.lob[depth] : TUNE.passDurationSec.fast[depth];

    state.ball = {
      x: start.x,
      y: start.y,
      depth,
      targetX: clampedX,
      targetY,
      startX: start.x,
      startY: start.y,
      t: 0,
      duration: flightSec,
      lob,
      resolved: false,
      linger: 0,
      result: "",
      radius: TUNE.ballRadius
    };
  }

  function updateBall(dt) {
    const b = state.ball;
    if (!b) return;

    if (b.resolved) {
      b.linger -= dt;
      if (b.linger <= 0) {
        state.ball = null;
        if (state.endingPendingBall) {
          state.endingPendingBall = false;
          triggerGameOver();
        }
      }
      return;
    }

    b.t = Math.min(1, b.t + dt / b.duration);
    const u = b.t;
    b.x = b.startX + (b.targetX - b.startX) * u;

    const linearY = b.startY + (b.targetY - b.startY) * u;
    if (b.lob) {
      const arcHeight = Math.max(28, (b.startY - b.targetY) * 0.35);
      b.y = linearY - Math.sin(Math.PI * u) * arcHeight;
    } else {
      b.y = linearY;
    }

    // Defender priority first.
    const defenderHit = firstDefenderCollision(b);
    if (defenderHit) {
      resolveIncomplete("DEFLECTED", true);
      return;
    }

    const receiverHit = firstReceiverCollision(b);
    if (receiverHit) {
      resolveCatch(receiverHit, b.depth);
      return;
    }

    if (b.t >= 1) {
      resolveIncomplete("INCOMPLETE", false);
    }
  }

  function shouldIgnoreDefenderCollision(ball, defenderDepth) {
    if (!ball.lob) return false;
    const depthIndex = DEPTHS.indexOf(ball.depth);
    const defenderIndex = DEPTHS.indexOf(defenderDepth);
    return defenderIndex < depthIndex;
  }

  function firstDefenderCollision(ball) {
    for (const d of state.defenders) {
      if (shouldIgnoreDefenderCollision(ball, d.depth)) continue;
      if (isCollision(ball, d)) return d;
    }
    return null;
  }

  function firstReceiverCollision(ball) {
    for (const r of state.receivers) {
      if (!r.active || r.justCaught) continue;
      if (r.depth !== ball.depth) continue;
      if (isCollision(ball, r)) return r;
    }
    return null;
  }

  function isCollision(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const rr = a.radius + b.radius;
    return dx * dx + dy * dy <= rr * rr;
  }

  function resolveCatch(receiver, depth) {
    const meterFull = state.meter >= TUNE.touchdownMeterMax;

    let scoreGain = 0;
    if (depth === "short") {
      scoreGain = SCORE_TABLE.short;
      state.meter = Math.min(TUNE.touchdownMeterMax, state.meter + METER_GAIN.short);
      showMessage("SHORT COMPLETE", 600);
    } else if (depth === "medium") {
      scoreGain = SCORE_TABLE.medium;
      state.meter = Math.min(TUNE.touchdownMeterMax, state.meter + METER_GAIN.medium);
      showMessage("MEDIUM COMPLETE", 600);
    } else {
      if (meterFull) {
        scoreGain = SCORE_TABLE.endzoneBoosted;
        showMessage("ENDZONE x2", 900);
      } else {
        scoreGain = SCORE_TABLE.endzone;
        state.meter = 0;
        showMessage("ENDZONE", 700);
      }
    }

    state.score += scoreGain;
    scoreValue.textContent = String(state.score);
    renderMeter();

    receiver.justCaught = true;
    receiver.caughtPoseTimer = TUNE.catchPoseSec;

    state.ball.resolved = true;
    state.ball.linger = 0;
    state.ball.result = "catch";
  }

  function resolveIncomplete(label, defenderTouched) {
    state.meter = 0;
    renderMeter();
    showMessage(label, 700);

    state.ball.resolved = true;
    state.ball.linger = TUNE.incompleteLingeringSec;
    state.ball.result = defenderTouched ? "defender" : "ground";
  }

  function updateCelebration(dt) {
    if (!state.celebration.active) return;
    state.celebration.teamBounceT += dt;
    for (const p of state.celebration.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 140 * dt;
      if (p.life <= 0) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 80 + Math.random() * 240;
        p.x = width * (0.2 + Math.random() * 0.6);
        p.y = height * (0.12 + Math.random() * 0.25);
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed;
        p.life = 1 + Math.random() * 1.2;
      }
    }
  }

  function drawField() {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#5e9f4f");
    grad.addColorStop(1, "#2c5a27");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    drawPerspectiveLines();
  }

  function drawPerspectiveLines() {
    const yardLines = [
      { key: "endzone", label: "EZ" },
      { key: "defEndzone", label: "GL" },
      { key: "medium", label: "5" },
      { key: "defMedium", label: "10" },
      { key: "short", label: "15" },
      { key: "defShort", label: "20" },
      { key: "qb", label: "25" }
    ];

    for (const yl of yardLines) {
      const y = yForLane(yl.key);
      const spread = Math.max(0.25, (height - y) / height);
      const margin = width * (0.12 * spread);
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();

      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.font = "12px Trebuchet MS";
      ctx.fillText(yl.label, margin + 6, y - 4);
      ctx.fillText(yl.label, width - margin - 20, y - 4);
    }

    drawSidelineTicks();
  }

  function drawSidelineTicks() {
    const yGL = yForLane("defEndzone");
    const y25 = yForLane("qb");
    const total = y25 - yGL;

    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.5;

    // 1-yard ticks (no numbers), skipping major 5-yard lines already drawn.
    for (let yard = 1; yard < 25; yard += 1) {
      if (yard % 5 === 0) continue;
      const y = yGL + (yard / 25) * total;
      const spread = Math.max(0.25, (height - y) / height);
      const margin = width * (0.12 * spread);
      const tick = 6 + spread * 12;

      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(margin + tick, y);
      ctx.moveTo(width - margin, y);
      ctx.lineTo(width - margin - tick, y);
      ctx.stroke();
    }
  }

  function drawQB() {
    const qb = qbPos();
    drawPlayer(qb.x, qb.y, 28, "#1f4fff", "#f4d2a6", false, false);
  }

  function drawReceivers() {
    for (const r of state.receivers) {
      const bob = r.justCaught ? 0 : Math.sin(state.now * 0.012 + r.x * 0.02) * 1.2;
      drawPlayer(r.x, r.y + bob, 18, "#1f4fff", "#f1c89a", true, r.justCaught);
    }
  }

  function drawDefenders() {
    for (const d of state.defenders) {
      const bob = Math.sin(state.now * 0.01 + d.x * 0.02) * 1.4;
      drawPlayer(d.x, d.y + bob, 18, "#a32929", "#f0c29d", false, false);
    }
  }

  function drawPlayer(x, y, size, jerseyColor, skinColor, isReceiver, caughtPose) {
    ctx.save();
    ctx.translate(x, y);

    const bodyW = size * 0.72;
    const bodyH = size * 1.22;

    ctx.fillStyle = jerseyColor;
    ctx.fillRect(-bodyW / 2, -bodyH / 2, bodyW, bodyH);

    ctx.fillStyle = skinColor;
    ctx.beginPath();
    ctx.arc(0, -bodyH / 2 - size * 0.32, size * 0.33, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#111";
    ctx.lineWidth = 3;

    if (caughtPose) {
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.4, -bodyH * 0.25);
      ctx.lineTo(-size * 0.75, -size * 0.8);
      ctx.moveTo(bodyW * 0.4, -bodyH * 0.25);
      ctx.lineTo(size * 0.75, -size * 0.8);
      ctx.stroke();
    } else {
      const armSwing = Math.sin(state.now * 0.02 + x * 0.03) * size * 0.35;
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.45, -bodyH * 0.2);
      ctx.lineTo(-size * 0.55, armSwing * 0.15);
      ctx.moveTo(bodyW * 0.45, -bodyH * 0.2);
      ctx.lineTo(size * 0.55, -armSwing * 0.15);
      ctx.stroke();
    }

    if (isReceiver && caughtPose) {
      ctx.fillStyle = "#8b4513";
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.95, size * 0.32, size * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawBall() {
    if (!state.ball) return;
    const b = state.ball;

    ctx.fillStyle = "#8b4513";
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#f0e0c0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.x - 3, b.y);
    ctx.lineTo(b.x + 3, b.y);
    ctx.stroke();
  }

  function drawSwipeHint() {
    if (!state.swipe.active || state.gameOver || state.ball) return;
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(state.swipe.startX, state.swipe.startY);
    ctx.lineTo(state.swipe.currentX, state.swipe.currentY);
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath();
    ctx.arc(state.swipe.currentX, state.swipe.currentY, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawCelebration() {
    if (!state.celebration.active) return;

    for (const p of state.celebration.particles) {
      const alpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = colorWithAlpha(p.color, alpha);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const baseY = yForLane("qb") - 25;
    const bounce = Math.abs(Math.sin(state.celebration.teamBounceT * 5)) * 18;
    for (let i = 0; i < 5; i += 1) {
      const x = width * (0.32 + i * 0.09);
      drawPlayer(x, baseY - bounce, 20, "#1f4fff", "#f4d2a6", true, false);
    }

    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${Math.floor(Math.min(width, height) * 0.06)}px Trebuchet MS`;
    ctx.textAlign = "center";
    ctx.fillText("TIME UP", width * 0.5, height * 0.22);
    ctx.font = `700 ${Math.floor(Math.min(width, height) * 0.05)}px Trebuchet MS`;
    ctx.fillText(`FINAL SCORE: ${state.score}`, width * 0.5, height * 0.31);
    ctx.textAlign = "left";
  }

  function colorWithAlpha(hex, alpha) {
    const c = hex.replace("#", "");
    const n = parseInt(c, 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function step(ts) {
    if (!state.lastTs) state.lastTs = ts;
    const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
    state.lastTs = ts;
    state.now = ts;

    if (!state.gameOver) {
      updateTimer(dt);
      ensureDefenders();
      updateDefenders(dt);
      maybeSpawnReceiver(dt);
      updateReceivers(dt);
      updateBall(dt);
    } else {
      updateCelebration(dt);
    }

    updateMessage(ts);

    drawField();
    drawDefenders();
    drawReceivers();
    drawQB();
    drawBall();
    drawSwipeHint();
    drawCelebration();

    requestAnimationFrame(step);
  }

  function bindInput() {
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      startSwipe(e);
    });
    canvas.addEventListener("pointermove", moveSwipe);
    canvas.addEventListener("pointerup", (e) => {
      endSwipe(e);
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    });
    canvas.addEventListener("pointercancel", (e) => {
      resetSwipe();
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    });
  }

  function boot() {
    // Tuning hook for playtesting in browser DevTools.
    window.FOOTBALL_TUNE = TUNE;
    buildTuningPanel();
    initMeterUI();
    resize();
    scheduleNextSpawn();
    bindInput();
    scoreValue.textContent = "0";
    timeValue.textContent = "2:00";
    window.addEventListener("resize", resize);
    requestAnimationFrame(step);
  }

  boot();
})();
