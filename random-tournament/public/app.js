const app = document.getElementById("app");
const top = document.getElementById("top");
const side = document.getElementById("side");
const shell = document.querySelector(".shell");
const overlay = document.getElementById("overlay");
let me = null;
let live = null;
let busy = false;

const STATUS = { draft: "Brouillon", drawing: "Tirage en cours", draw_pending_validation: "Tirage à valider", in_progress: "En cours", finished: "Terminé", suspended: "Suspendu" };
const ROLE = { ORGANIZER: "Organisateur", PARTICIPANT: "Participant", SPECTATOR: "Spectateur", ADMIN: "Admin" };
const WHEEL = ["#13a874", "#d4143f", "#8e3fd4", "#e3aa0f", "#1583d9", "#e2561f"];

const svg = (d, size = 20) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  trophy: (s) => svg('<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M5 5H3v1a3 3 0 0 0 3 3M19 5h2v1a3 3 0 0 1-3 3M12 13v4M8 21h8M10 17h4"/>', s),
  grid: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>', 22),
  shield: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>', 22),
  out: svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>', 22),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>', 18),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 18),
  eye: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 18),
  play: svg('<path d="M7 5l12 7-12 7z"/>', 16),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 16),
  upload: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>', 34),
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, el = app) => el.querySelector(sel);
const initial = (n) => esc(String(n || "?").trim().charAt(0).toUpperCase());
const mb = (b) => (b / 1048576).toFixed(b >= 10485760 ? 0 : 1);

async function api(path, method = "GET", body) {
  const r = await fetch("/api" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Erreur ${r.status}`);
  return data;
}

function toast(msg, type = "info") {
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 4200);
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "fr-FR";
  const v = speechSynthesis.getVoices().find((x) => x.lang && x.lang.toLowerCase().startsWith("fr"));
  if (v) u.voice = v;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function confetti(ms = 7000) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.getElementById("confetti");
  const g = c.getContext("2d");
  c.width = innerWidth;
  c.height = innerHeight;
  const cols = ["#22e6a0", "#5b6cff", "#ffcc4d", "#ff4d6d", "#22d3ee", "#9b5cff"];
  const parts = Array.from({ length: 170 }, () => ({
    x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.6, r: 4 + Math.random() * 5,
    vx: -1 + Math.random() * 2, vy: 2 + Math.random() * 3.5, rot: Math.random() * 6, vr: -0.2 + Math.random() * 0.4, col: cols[Math.floor(Math.random() * cols.length)],
  }));
  const t0 = performance.now();
  const frame = (t) => {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.col; g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore();
    }
    if (t - t0 < ms) requestAnimationFrame(frame);
    else g.clearRect(0, 0, c.width, c.height);
  };
  requestAnimationFrame(frame);
}

function playVideo(title, videoId, sub = "") {
  return new Promise((resolve) => {
    overlay.hidden = false;
    overlay.innerHTML = `<div class="modal"><h2>${esc(title)}</h2>${sub ? `<p class="muted">${esc(sub)}</p>` : ""}${videoId ? `<video playsinline controls autoplay src="/media/${esc(videoId)}"></video>` : ""}<button class="btn primary" data-close>Continuer</button></div>`;
    const v = overlay.querySelector("video");
    const done = () => {
      if (v) v.pause();
      overlay.hidden = true;
      overlay.innerHTML = "";
      resolve();
    };
    overlay.querySelector("[data-close]").onclick = done;
    if (v) {
      v.onended = done;
      v.play().catch(() => {
        v.muted = true;
        v.play().catch(() => {});
      });
    }
  });
}

function closeLive() {
  if (live) live.close();
  live = null;
}

function openLive(sub, onUpdate) {
  let closed = false;
  let ws;
  const connect = () => {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    ws.onopen = () => ws.send(JSON.stringify(sub));
    ws.onmessage = (e) => {
      try {
        if (JSON.parse(e.data).type === "update") onUpdate();
      } catch {}
    };
    ws.onclose = () => {
      if (!closed) setTimeout(connect, 3000);
    };
  };
  connect();
  live = { close: () => { closed = true; if (ws) ws.close(); } };
}

function renderChrome() {
  shell.classList.toggle("noside", !me);
  const here = location.hash.startsWith("#/admin") ? "admin" : "home";
  side.innerHTML = me
    ? `<div class="logo">${ICON.trophy(30)}</div><a href="#/" class="${here === "home" ? "on" : ""}" title="Mes tournois">${ICON.grid}</a>${me.role === "SUPER_ADMIN" ? `<a href="#/admin" class="${here === "admin" ? "on" : ""}" title="Administration">${ICON.shield}</a>` : ""}<span class="grow"></span><button data-act="logout" title="Déconnexion">${ICON.out}</button>`
    : "";
  top.innerHTML = me
    ? `<a class="brand" href="#/">${ICON.trophy(22)} RANDOM TOURNAMENT</a><span class="navm"><a class="btn ghost" href="#/">Tournois</a>${me.role === "SUPER_ADMIN" ? `<a class="btn ghost" href="#/admin">Admin</a>` : ""}</span><span class="grow"></span><span class="who">${esc(me.email)}</span><button class="btn ghost" data-act="logout">Déconnexion</button>`
    : "";
  document.querySelectorAll("[data-act=logout]").forEach((b) => {
    b.onclick = async () => {
      await api("/auth/logout", "POST").catch(() => {});
      me = null;
      location.hash = "#/";
      renderChrome();
      route();
    };
  });
}

function viewAuth(mode = "login", message = "") {
  const login = mode === "login";
  app.innerHTML = `<div class="authwrap"><section class="auth">
  <div class="brand">${ICON.trophy(40)}<span>RANDOM<br><b>TOURNAMENT</b></span></div>
  <h1>${login ? "Se connecter" : "Créer un compte"}</h1><p class="sub">${login ? "Accédez à votre espace tournoi" : "Rejoignez la plateforme de tournois"}</p>
  ${message ? `<p class="notice">${esc(message)}</p>` : ""}
  <form id="auth"><label>Email</label><div class="field">${ICON.mail}<input name="email" type="email" required autocomplete="email" placeholder="nom@exemple.com"></div>
  <label>Mot de passe</label><div class="field">${ICON.lock}<input name="password" id="pw" type="password" required minlength="8" maxlength="72" autocomplete="${login ? "current-password" : "new-password"}" placeholder="${login ? "••••••••" : "8 caractères minimum"}"><button type="button" class="eye" id="eye" aria-label="Afficher le mot de passe">${ICON.eye}</button></div>
  <p class="err" id="err"></p><button class="btn primary wide big">${login ? "Se connecter" : "S'inscrire"}</button></form>
  <p class="alt">${login ? "Pas encore inscrit ?" : "Déjà inscrit ?"} <a href="#" id="switch">${login ? "Créer un compte" : "Se connecter"}</a></p></section></div>`;
  $("#eye").onclick = () => {
    const i = $("#pw");
    i.type = i.type === "password" ? "text" : "password";
  };
  $("#switch").onclick = (e) => {
    e.preventDefault();
    viewAuth(login ? "register" : "login", message);
  };
  $("#auth").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await api(login ? "/auth/login" : "/auth/register", "POST", { email: f.get("email"), password: f.get("password") });
      me = r.user;
      renderChrome();
      route();
    } catch (err) {
      $("#err").textContent = err.message;
    }
  };
}

async function viewInvite(token) {
  if (!me) return viewAuth("login", "Connecte-toi (ou crée un compte) avec l'adresse email invitée pour rejoindre le tournoi.");
  const r = await api("/invitations/accept", "POST", { token });
  toast("Invitation acceptée");
  location.hash = `#/t/${r.tournamentId}`;
}

async function viewDashboard() {
  const { tournaments } = await api("/tournaments");
  app.innerHTML = `<div class="pagehead"><h1>Mes tournois</h1></div>
  <div class="dgrid">${
    tournaments.length
      ? tournaments.map((t) => `<a class="tcard" href="#/t/${esc(t.id)}"><strong>${esc(t.name)}</strong><div class="row"><span class="pill st-${esc(t.status)}">${esc(STATUS[t.status] || t.status)}</span><span class="pill">${esc(ROLE[t.role] || t.role)}</span></div></a>`).join("")
      : `<p class="muted">Aucun tournoi pour l'instant : crée le premier ci-dessous.</p>`
  }</div>
  <section class="panel"><div class="phead"><h2>Nouveau tournoi</h2></div><form id="create">
  <label>Nom du tournoi</label><input name="name" required maxlength="60" placeholder="Ex. Coupe des champions">
  <label>Joueurs (un par ligne, 64 maximum, modifiable ensuite)</label><textarea name="participants"></textarea>
  <p class="err" id="err"></p><button class="btn primary">Créer le tournoi</button></form></section>
  <details class="panel"><summary>Changer mon mot de passe</summary><form id="pwd"><label>Mot de passe actuel</label><input name="current" type="password" required autocomplete="current-password">
  <label>Nouveau mot de passe</label><input name="next" type="password" required minlength="8" maxlength="72" autocomplete="new-password"><p class="err" id="perr"></p><button class="btn">Modifier</button></form></details>`;
  $("#create").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const participants = String(f.get("participants") || "").split("\n").map((x) => x.trim()).filter(Boolean);
    try {
      const r = await api("/tournaments", "POST", { name: f.get("name"), participants });
      location.hash = `#/t/${r.id}`;
    } catch (err) {
      $("#err").textContent = err.message;
    }
  };
  $("#pwd").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api("/auth/change-password", "POST", { current: f.get("current"), next: f.get("next") });
      e.target.reset();
      toast("Mot de passe modifié");
    } catch (err) {
      $("#perr").textContent = err.message;
    }
  };
}

function drawWheel(canvas, names, angle) {
  const g = canvas.getContext("2d");
  const w = canvas.width;
  const c = w / 2;
  const r = c - 14;
  g.clearRect(0, 0, w, w);
  g.beginPath();
  g.arc(c, c, c - 4, 0, Math.PI * 2);
  g.fillStyle = "#1a2447";
  g.fill();
  g.strokeStyle = "#35457d";
  g.lineWidth = 4;
  g.stroke();
  const n = names.length;
  if (!n) {
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fillStyle = "#101935";
    g.fill();
    g.fillStyle = "#8c98bf";
    g.font = "600 20px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText("Aucun joueur", c, c - 50);
    return;
  }
  const seg = (Math.PI * 2) / n;
  g.font = `700 ${Math.max(11, Math.min(22, 250 / n + 8))}px system-ui, sans-serif`;
  names.forEach((name, i) => {
    const a0 = angle + i * seg;
    let col = i % WHEEL.length;
    if (i === n - 1 && n > 1 && col === 0) col = WHEEL.length - 1;
    g.beginPath();
    g.moveTo(c, c);
    g.arc(c, c, r, a0, a0 + seg);
    g.closePath();
    g.fillStyle = WHEEL[col];
    g.fill();
    g.strokeStyle = "rgba(7,12,26,.55)";
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.translate(c, c);
    g.rotate(a0 + seg / 2);
    g.fillStyle = "#fff";
    g.textAlign = "right";
    g.textBaseline = "middle";
    g.shadowColor = "rgba(0,0,0,.45)";
    g.shadowBlur = 4;
    g.fillText(name.length > 15 ? name.slice(0, 14) + "…" : name, r - 18, 0);
    g.restore();
  });
}

function spinTo(wheel, canvas, names, idx) {
  return new Promise((resolve) => {
    const seg = (Math.PI * 2) / names.length;
    const target = -Math.PI / 2 - (idx + 0.5) * seg;
    const from = wheel.angle;
    const to = target + (Math.ceil((from - target) / (Math.PI * 2)) + 5) * Math.PI * 2;
    const dur = 3600;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      wheel.angle = from + (to - from) * (1 - Math.pow(1 - k, 3));
      drawWheel(canvas, names, wheel.angle);
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

function roundLabel(round, total) {
  const left = total - round;
  return left === 0 ? "Finale" : left === 1 ? "Demi-finales" : left === 2 ? "Quarts de finale" : `Tour ${round}`;
}

async function viewTournament(src) {
  const path = src.share ? `/public/${src.share}` : `/tournaments/${src.id}`;
  const wheel = { angle: 0 };
  let s = null;
  let player = null;

  const load = async () => {
    const prev = s;
    s = await api(path);
    render();
    if (prev && prev.status !== "finished" && s.status === "finished" && s.championId) celebrate();
  };

  const names = () => Object.fromEntries(s.participants.map((p) => [p.id, p.name]));
  const remainingPool = () => {
    const drawn = new Set(s.steps.flatMap((x) => [x.a, x.b].filter(Boolean)));
    return s.participants.filter((p) => !drawn.has(p.id));
  };

  const celebrate = async () => {
    const name = names()[s.championId] || "";
    confetti();
    speak(`Le grand vainqueur du tournoi est ${name}`);
    await playVideo(`🏆 ${name}`, s.championVideoId, "Champion du tournoi");
  };

  const act = async (fn, okMsg) => {
    try {
      await fn();
      if (okMsg) toast(okMsg);
    } catch (e) {
      toast(e.message, "err");
    }
    await load();
  };

  const slot = (m, id) => {
    if (!id) return `<div class="slot empty">À venir</div>`;
    const nm = names()[id];
    const inner = `<span class="av">${initial(nm)}</span><span class="nm">${esc(nm)}</span>`;
    if (s.canOrganize && s.status === "in_progress" && m.a && m.b && !m.winner)
      return `<button class="slot" data-act="win" data-round="${m.round}" data-idx="${m.index}" data-id="${esc(id)}">${inner}</button>`;
    return `<div class="slot ${m.winner === id ? "win" : m.winner ? "lose" : ""}">${inner}</div>`;
  };

  const matchCard = (m, r, i) => {
    const done = !!m.winner;
    const liveNow = s.status === "in_progress" && m.a && m.b && !m.winner;
    const tag = done ? `<span class="tag">${m.bye ? "EXEMPT" : "VAINQUEUR"}</span>` : liveNow ? `<span class="tag live">EN COURS</span>` : "";
    return `<div class="mcard ${done ? "done" : liveNow ? "live" : "wait"}" data-r="${r}" data-i="${i}">${tag}${m.bye ? `${slot(m, m.a)}<div class="slot ghost">Exempt (BYE)</div>` : `${slot(m, m.a)}${slot(m, m.b)}`}</div>`;
  };

  const bracketHtml = () =>
    s.rounds.length
      ? `<section class="panel"><div class="phead"><h2>Arbre du tournoi</h2></div><div class="bwrap"><div class="bcanvas" id="bc">${s.rounds
          .map((_, r) => `<div class="rlabel" data-r="${r}">${roundLabel(r + 1, s.rounds.length)}</div>`)
          .join("")}<svg class="blines" id="bl" aria-hidden="true"></svg>${s.rounds.map((round, r) => round.map((m, i) => matchCard(m, r, i)).join("")).join("")}</div></div></section>`
      : "";

  const layoutBracket = () => {
    const bc = $("#bc");
    if (!bc) return;
    const R = s.rounds;
    const total = R.length;
    const CW = 214, CH = 80, UH = 104, GAP = 70, LH = 38;
    const H = R[0].length * UH;
    const W = total * CW + (total - 1) * GAP;
    const cy = (r, i) => LH + (i + 0.5) * UH * 2 ** r;
    bc.style.width = W + "px";
    bc.style.height = H + LH + "px";
    bc.querySelectorAll(".rlabel").forEach((el) => {
      el.style.left = el.dataset.r * (CW + GAP) + "px";
      el.style.width = CW + "px";
    });
    bc.querySelectorAll(".mcard").forEach((el) => {
      const r = +el.dataset.r;
      const i = +el.dataset.i;
      el.style.left = r * (CW + GAP) + "px";
      el.style.top = cy(r, i) - CH / 2 + "px";
      el.style.width = CW + "px";
      el.style.height = CH + "px";
    });
    const sv = $("#bl");
    sv.setAttribute("width", W);
    sv.setAttribute("height", H + LH);
    sv.setAttribute("viewBox", `0 0 ${W} ${H + LH}`);
    let d = "";
    for (let r = 0; r < total - 1; r++)
      R[r].forEach((m, i) => {
        const x1 = r * (CW + GAP) + CW;
        const y1 = cy(r, i);
        const x2 = (r + 1) * (CW + GAP);
        const y2 = cy(r + 1, i >> 1);
        const mx = (x1 + x2) / 2;
        d += `<path class="${m.winner ? "win" : ""}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
      });
    sv.innerHTML = d;
  };

  const podiumHtml = () => {
    const nm = names();
    const final = s.rounds[s.rounds.length - 1]?.[0];
    const runner = final ? (final.a === s.championId ? final.b : final.a) : null;
    return `<div class="podium">${
      runner ? `<div class="pod"><div class="av">${initial(nm[runner])}</div><div class="pname">${esc(nm[runner])}</div><div class="block">2e</div></div>` : ""
    }<div class="pod first"><div class="crown">👑</div><div class="av">${initial(nm[s.championId])}</div><div class="pname">${esc(nm[s.championId])}</div><div class="block">1er</div></div></div>
    <div class="center-actions"><p class="muted">Grande finale — champion du tournoi</p><button class="btn" data-act="replay">Rejouer l'annonce et la vidéo du champion</button></div>`;
  };

  const centerHtml = (org) => {
    const n = s.participants.length;
    if (s.status === "draft" || s.status === "drawing") {
      const hub = org && s.status === "drawing" ? `<button class="hub" data-act="spin">TIRER</button>` : `<div class="hub idle">${ICON.trophy(30)}</div>`;
      let actions = "";
      if (s.status === "draft") {
        const need = n - s.videosActive;
        actions = org
          ? `<button class="btn spin big" data-act="start" ${n < 2 || need > 0 ? "disabled" : ""}>Lancer le tirage</button>${
              n < 2 ? `<p class="muted hint">Ajoute au moins 2 joueurs pour lancer le tirage.</p>` : ""
            }${need > 0 && n >= 2 ? `<p class="err hint">Il faut ${n} vidéos actives pour ${n} joueurs (chaque joueur reçoit une vidéo unique). Il en manque ${need} : demande au Super Admin de les ajouter.</p>` : ""}`
          : `<p class="muted">L'organisateur n'a pas encore lancé le tirage.</p>`;
      } else {
        const left = remainingPool().length;
        actions = org ? `<button class="btn spin big" data-act="spin">🎲 Tirer au sort</button><p class="muted">${left} joueur${left > 1 ? "s" : ""} restant${left > 1 ? "s" : ""}</p>` : `<p class="muted">Le tirage est en cours, les résultats s'affichent en direct.</p>`;
      }
      return `<div class="wheelbox"><canvas id="wheel" width="460" height="460"></canvas>${hub}</div><div class="center-actions">${actions}</div>`;
    }
    if (s.status === "draw_pending_validation")
      return `<div class="center-actions"><h2>Tirage terminé 🎉</h2>${
        org ? `<p class="muted hint">Vérifie les duels à droite, puis valide pour générer l'arbre. Seul le Super Admin pourra ensuite corriger le tirage.</p><button class="btn primary big" data-act="validate">Valider le tirage</button>` : `<p class="muted">En attente de validation par l'organisateur.</p>`
      }</div>`;
    if (s.status === "finished") return podiumHtml();
    const todo = s.rounds.flat().filter((m) => m.a && m.b && !m.winner && !m.bye);
    const nm = names();
    return `<ul class="todo">${
      todo
        .slice(0, 8)
        .map((m) => `<li><span>${esc(nm[m.a])} <span class="vs">VS</span> ${esc(nm[m.b])}</span>${org ? `<span class="row"><button class="btn" data-act="win" data-round="${m.round}" data-idx="${m.index}" data-id="${esc(m.a)}">${esc(nm[m.a])} gagne</button><button class="btn" data-act="win" data-round="${m.round}" data-idx="${m.index}" data-id="${esc(m.b)}">${esc(nm[m.b])} gagne</button></span>` : ""}</li>`)
        .join("") || `<li class="muted">En attente des résultats précédents</li>`
    }</ul>`;
  };

  const render = () => {
    const nm = names();
    const org = s.canOrganize;
    const n = s.participants.length;
    const spinOf = Object.fromEntries(s.spins.map((x) => [x.participantId, x.videoId]));
    const drawn = new Set(s.steps.flatMap((x) => [x.a, x.b].filter(Boolean)));
    const liveNow = s.status === "drawing" || s.status === "in_progress";
    let h = `<div class="pagehead"><h1>${esc(s.name)}</h1>${liveNow ? `<span class="pill live"><i></i>LIVE</span>` : ""}<span class="pill st-${esc(s.status)}">${esc(STATUS[s.status] || s.status)}</span><span class="pill">${n} joueur${n > 1 ? "s" : ""}</span><span class="pill">${esc(ROLE[s.role] || s.role)}</span></div>`;
    if (s.status === "suspended") h += `<section class="panel"><p class="err">Ce tournoi est suspendu par l'administration.</p></section>`;

    h += `<div class="tgrid"><section class="panel"><div class="phead"><h2>Liste des joueurs</h2><span class="count">${n}</span></div><ul class="plist">${
      s.participants
        .map((p) => `<li class="${drawn.has(p.id) ? "drawn" : ""}"><span class="pn">${esc(p.name)}</span><span class="acts">${spinOf[p.id] ? `<button class="icon" data-act="play" data-id="${esc(p.id)}" title="Voir sa vidéo">${ICON.play}</button>` : ""}${org && s.status === "draft" ? `<button class="icon danger" data-act="del" data-id="${esc(p.id)}" title="Retirer">${ICON.trash}</button>` : ""}</span></li>`)
        .join("") || `<li class="empty muted">Aucun joueur</li>`
    }</ul>${org && s.status === "draft" ? `<form id="addp" class="addp"><input name="name" maxlength="60" placeholder="Ajouter un joueur" required><button class="btn primary">Ajouter</button></form>` : ""}</section>`;

    h += `<section class="panel"><div class="phead"><h2>${s.status === "finished" ? "Tournoi terminé" : s.status === "in_progress" ? "Prochains matchs" : "Roue du tirage"}</h2></div>${centerHtml(org)}</section>`;

    h += `<div class="col-side"><section class="panel"><div class="phead"><h2>Tirages en direct</h2></div><ul class="pairs">${
      s.steps.map((x) => `<li><span class="no">#${x.no}</span>${x.kind === "duel" ? `${esc(nm[x.a])} <span class="vs">VS</span> ${esc(nm[x.b])}` : `${esc(nm[x.a])} <span class="muted">exempt</span>`}</li>`).join("") || `<li class="muted">Aucun tirage pour l'instant</li>`
    }</ul></section><section class="panel"><div class="phead"><h2>Lecteur vidéo</h2></div><div class="player">${
      player ? `<video controls playsinline autoplay src="/media/${esc(player.videoId)}"></video><p>${esc(player.name)}</p>` : `<p class="muted">Clique sur ▶ à côté d'un joueur pour revoir sa vidéo.</p>`
    }</div></section></div></div>`;

    h += bracketHtml();
    if (org && s.status !== "suspended")
      h += `<details class="panel"><summary>Partager et inviter</summary><p><button class="btn" data-act="share">Générer un lien spectateur</button></p>
      <form id="invite" class="row"><input name="email" type="email" placeholder="Email de la personne invitée" required><select name="role"><option value="PARTICIPANT">Participant</option><option value="SPECTATOR">Spectateur</option></select><button class="btn">Créer l'invitation</button></form><div id="links"></div></details>`;
    app.innerHTML = h;

    const canvas = $("#wheel");
    if (canvas) drawWheel(canvas, (s.status === "draft" ? s.participants : remainingPool()).map((p) => p.name), wheel.angle);
    layoutBracket();

    const form = $("#addp");
    if (form)
      form.onsubmit = (e) => {
        e.preventDefault();
        const name = new FormData(form).get("name");
        act(() => api(`/tournaments/${s.id}/participants`, "POST", { name }));
      };
    const inv = $("#invite");
    if (inv)
      inv.onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(inv);
        try {
          const r = await api(`/tournaments/${s.id}/invitations`, "POST", { email: f.get("email"), role: f.get("role") });
          showLink("Lien d'invitation (valable 7 jours, à envoyer à la personne)", r.link);
          inv.reset();
        } catch (err) {
          toast(err.message, "err");
        }
      };
  };

  const showLink = (label, link) => {
    const box = $("#links");
    if (!box) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = `<p class="muted">${esc(label)}</p><div class="linkbox"><input readonly value="${esc(link)}"><button class="btn">Copier</button></div>`;
    wrap.querySelector("button").onclick = () => navigator.clipboard.writeText(link).then(() => toast("Lien copié"));
    box.prepend(wrap);
  };

  const doSpin = async () => {
    busy = true;
    app.querySelectorAll("[data-act=spin]").forEach((b) => (b.disabled = true));
    try {
      const res = await api(`/tournaments/${s.id}/draw/next`, "POST");
      const canvas = $("#wheel");
      let pool = remainingPool();
      for (const d of res.drawn) {
        const idx = pool.findIndex((p) => p.id === d.participantId);
        if (idx < 0) continue;
        await spinTo(wheel, canvas, pool.map((p) => p.name), idx);
        await playVideo(pool[idx].name, d.videoId, "Tiré au sort");
        pool = pool.filter((_, i) => i !== idx);
        drawWheel(canvas, pool.map((p) => p.name), wheel.angle);
      }
    } catch (e) {
      toast(e.message, "err");
    } finally {
      busy = false;
      await load();
    }
  };

  app.onclick = async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || !s) return;
    const a = el.dataset.act;
    if (a === "del") act(() => api(`/tournaments/${s.id}/participants/${el.dataset.id}`, "DELETE"));
    else if (a === "start") act(() => api(`/tournaments/${s.id}/draw/start`, "POST"));
    else if (a === "spin") doSpin();
    else if (a === "play") {
      const v = s.spins.find((x) => x.participantId === el.dataset.id);
      if (v) {
        player = { videoId: v.videoId, name: names()[el.dataset.id] };
        render();
        $(".player")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    } else if (a === "validate") {
      if (confirm("Valider le tirage ? Il ne pourra plus être modifié.")) act(() => api(`/tournaments/${s.id}/draw/validate`, "POST"), "Tirage validé");
    } else if (a === "win") {
      const name = names()[el.dataset.id];
      if (confirm(`Valider ${name} comme vainqueur de ce match ?`)) act(() => api(`/tournaments/${s.id}/matches/${el.dataset.round}/${el.dataset.idx}/winner`, "POST", { winnerId: el.dataset.id }));
    } else if (a === "share") {
      try {
        const r = await api(`/tournaments/${s.id}/share`, "POST");
        showLink("Lien spectateur (public, un nouveau lien remplace l'ancien)", r.link);
      } catch (err) {
        toast(err.message, "err");
      }
    } else if (a === "replay") celebrate();
  };

  await load();
  openLive(src.share ? { shareToken: src.share } : { tournamentId: src.id }, () => {
    if (!busy) load().catch(() => {});
  });
}

async function viewAdmin() {
  if (!me || me.role !== "SUPER_ADMIN") throw new Error("Accès réservé au Super Admin");
  let tab = "videos";
  const fmt = (d) => new Date(d).toLocaleString("fr-FR");

  const uploadFiles = async (files) => {
    const list = $("#ups");
    let ok = 0;
    for (const f of files) {
      const row = document.createElement("div");
      row.className = "uprow";
      row.innerHTML = `<span>${esc(f.name)}</span><progress max="100" value="0"></progress><em class="muted">En attente…</em>`;
      list.append(row);
      const msg = row.querySelector("em");
      if (!/\.mp4$/i.test(f.name) && f.type !== "video/mp4") { msg.textContent = "Format refusé (MP4 uniquement)"; continue; }
      if (f.size > 50 * 1024 * 1024) { msg.textContent = "Trop lourde (50 Mo max)"; continue; }
      await new Promise((resolve) => {
        const x = new XMLHttpRequest();
        x.open("POST", "/api/admin/videos/upload?title=" + encodeURIComponent(f.name.replace(/\.mp4$/i, "").slice(0, 80)));
        x.setRequestHeader("Content-Type", "video/mp4");
        x.upload.onprogress = (e) => {
          if (e.lengthComputable) row.querySelector("progress").value = Math.round((e.loaded / e.total) * 100);
        };
        x.onload = () => {
          if (x.status < 300) { msg.textContent = "✓ Ajoutée"; ok++; }
          else {
            try { msg.textContent = JSON.parse(x.responseText).error; } catch { msg.textContent = "Erreur " + x.status; }
          }
          resolve();
        };
        x.onerror = () => { msg.textContent = "Échec réseau"; resolve(); };
        x.send(f);
      });
    }
    if (ok) toast(`${ok} vidéo${ok > 1 ? "s" : ""} ajoutée${ok > 1 ? "s" : ""}`);
    setTimeout(render, ok ? 1200 : 0);
  };

  const render = async () => {
    const tabs = `<div class="tabs">${["videos", "tournois", "journal"].map((t) => `<button data-tab="${t}" class="${t === tab ? "on" : ""}">${{ videos: "Vidéos", tournois: "Tournois", journal: "Journal d'audit" }[t]}</button>`).join("")}</div>`;
    let body = "";
    if (tab === "tournois") {
      const { tournaments } = await api("/admin/tournaments");
      body = `<section class="panel"><table><tr><th>Tournoi</th><th>Organisateur</th><th>Joueurs</th><th>Statut</th><th>Actions</th></tr>${tournaments
        .map(
          (t) => `<tr><td><a href="#/t/${esc(t.id)}">${esc(t.name)}</a></td><td>${esc(t.owner_email)}</td><td>${t.participants}</td><td><span class="pill st-${esc(t.status)}">${esc(STATUS[t.status] || t.status)}</span></td>
          <td><div class="row">${t.status === "suspended" ? `<button class="btn" data-a="unsuspend" data-id="${esc(t.id)}">Réactiver</button>` : `<button class="btn" data-a="suspend" data-id="${esc(t.id)}">Suspendre</button>`}${
            t.status !== "draft" ? `<button class="btn danger" data-a="reset" data-id="${esc(t.id)}">Réinitialiser le tirage</button>` : ""
          }</div></td></tr>`
        )
        .join("")}</table></section>`;
    } else if (tab === "videos") {
      const { videos, totalBytes, limitBytes } = await api("/admin/videos");
      const active = videos.filter((v) => v.active).length;
      body = `<section class="panel"><div class="phead"><h2>Bibliothèque de vidéos</h2><span class="count">${active} active${active > 1 ? "s" : ""} / ${videos.length}</span></div>
      <div class="dz" id="dz"><div>${ICON.upload}</div><p><b>Glisse-dépose tes vidéos MP4 ici</b></p><p class="muted">50 Mo maximum par vidéo, plusieurs fichiers possibles</p>
      <label class="btn ghost">Parcourir les fichiers<input type="file" id="files" accept="video/mp4,.mp4" multiple hidden></label><div id="ups"></div></div>
      <p class="muted">Chaque joueur reçoit une vidéo unique : un tournoi de N joueurs demande au moins N vidéos actives.</p>
      <p class="muted">Stockage des vidéos uploadées : ${mb(totalBytes)} Mo / ${mb(limitBytes)} Mo</p><div class="bar"><i id="barfill"></i></div>
      <table><tr><th>Titre</th><th>Source</th><th>Taille</th><th>Utilisée</th><th>Active</th><th></th></tr>${videos
        .map(
          (v) => `<tr><td><input data-vt="${esc(v.id)}" value="${esc(v.title)}" maxlength="80"></td><td><span class="chip">${v.uploaded ? "Upload" : "Dépôt"}</span></td><td class="muted">${v.size_bytes ? mb(Number(v.size_bytes)) + " Mo" : "—"}</td><td class="muted">${v.used} fois</td><td><input type="checkbox" data-va="${esc(v.id)}" ${v.active ? "checked" : ""}></td>
          <td><div class="row"><button class="icon" data-pv="${esc(v.id)}" data-t="${esc(v.title)}" title="Aperçu">${ICON.play}</button>${v.uploaded && v.used === 0 ? `<button class="icon danger" data-dv="${esc(v.id)}" title="Supprimer">${ICON.trash}</button>` : ""}</div></td></tr>`
        )
        .join("")}</table></section>`;
      setTimeout(() => {
        const bf = $("#barfill");
        if (bf) bf.style.width = Math.min(100, (totalBytes / limitBytes) * 100) + "%";
        const dz = $("#dz");
        const fi = $("#files");
        if (!dz) return;
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("over"); };
        dz.ondragleave = () => dz.classList.remove("over");
        dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("over"); uploadFiles([...e.dataTransfer.files]); };
        fi.onchange = () => uploadFiles([...fi.files]);
      }, 0);
    } else {
      const { entries } = await api("/admin/audit");
      body = `<section class="panel"><table><tr><th>Date</th><th>Admin</th><th>Action</th><th>Tournoi</th><th>Motif</th></tr>${
        entries.map((x) => `<tr><td>${fmt(x.created_at)}</td><td>${esc(x.admin_email)}</td><td>${esc(x.action)}</td><td>${esc(x.tournament_name || "—")}</td><td>${esc(x.reason || "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Aucune action</td></tr>`
      }</table></section>`;
    }
    app.innerHTML = `<div class="pagehead"><h1>Super Admin</h1></div>${tabs}${body}`;
  };

  const safe = async (fn) => {
    try {
      await fn();
    } catch (e) {
      toast(e.message, "err");
    }
    await render();
  };

  app.onclick = (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      return render();
    }
    const pv = e.target.closest("[data-pv]");
    if (pv) return void playVideo(pv.dataset.t, pv.dataset.pv, "Aperçu");
    const dv = e.target.closest("[data-dv]");
    if (dv) {
      if (confirm("Supprimer définitivement cette vidéo ?")) safe(() => api(`/admin/videos/${dv.dataset.dv}`, "DELETE"));
      return;
    }
    const b = e.target.closest("[data-a]");
    if (!b) return;
    const reason = prompt("Motif (obligatoire, 5 caractères minimum) :");
    if (!reason) return;
    const path = { suspend: "suspend", unsuspend: "unsuspend", reset: "draw/reset" }[b.dataset.a];
    safe(() => api(`/admin/tournaments/${b.dataset.id}/${path}`, "POST", { reason }));
  };
  app.onchange = (e) => {
    const el = e.target;
    if (el.dataset.va) safe(() => api(`/admin/videos/${el.dataset.va}`, "PATCH", { active: el.checked }));
    else if (el.dataset.vt) safe(() => api(`/admin/videos/${el.dataset.vt}`, "PATCH", { title: el.value }));
  };
  await render();
}

async function route() {
  closeLive();
  busy = false;
  app.onclick = null;
  app.onchange = null;
  renderChrome();
  const [, a, b] = (location.hash.slice(1) || "/").split("/");
  try {
    if (a === "s" && b) {
      shell.classList.add("noside");
      return await viewTournament({ share: b });
    }
    if (a === "invite" && b) return await viewInvite(b);
    if (!me) return viewAuth();
    if (a === "t" && b) return await viewTournament({ id: b });
    if (a === "admin") return await viewAdmin();
    return await viewDashboard();
  } catch (e) {
    app.innerHTML = `<section class="panel"><p class="err">${esc(e.message)}</p><a href="#/">Retour à l'accueil</a></section>`;
  }
}

window.addEventListener("hashchange", route);
try {
  me = (await api("/auth/me")).user;
} catch {}
route();
