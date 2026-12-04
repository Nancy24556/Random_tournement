const app = document.getElementById("app");
const top = document.getElementById("top");
const overlay = document.getElementById("overlay");
let me = null;
let live = null;
let busy = false;

const STATUS = { draft: "Brouillon", drawing: "Tirage en cours", draw_pending_validation: "Tirage à valider", in_progress: "En cours", finished: "Terminé", suspended: "Suspendu" };
const ROLE = { ORGANIZER: "Organisateur", PARTICIPANT: "Participant", SPECTATOR: "Spectateur", ADMIN: "Admin" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, el = app) => el.querySelector(sel);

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
  setTimeout(() => t.remove(), 4000);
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

function playVideo(title, videoId, sub = "") {
  return new Promise((resolve) => {
    overlay.hidden = false;
    overlay.innerHTML = `<div class="modal"><h2>${esc(title)}</h2>${sub ? `<p class="muted">${esc(sub)}</p>` : ""}${videoId ? `<video playsinline controls autoplay src="/media/${esc(videoId)}"></video>` : ""}<button class="primary" data-close>Continuer</button></div>`;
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
  live = {
    close: () => {
      closed = true;
      if (ws) ws.close();
    },
  };
}

function renderTop() {
  top.innerHTML = `<a class="brand" href="#/">🏆 Random Tournament</a><span class="grow"></span>${
    me
      ? `${me.role === "SUPER_ADMIN" ? `<a href="#/admin">Admin</a>` : ""}<span class="who">${esc(me.email)}</span><button data-act="logout">Déconnexion</button>`
      : ""
  }`;
  const lo = $("[data-act=logout]", top);
  if (lo)
    lo.onclick = async () => {
      await api("/auth/logout", "POST").catch(() => {});
      me = null;
      renderTop();
      location.hash = "#/";
      route();
    };
}

function viewAuth(mode = "login", message = "") {
  const login = mode === "login";
  app.innerHTML = `<section class="card narrow"><h1>${login ? "Connexion" : "Créer un compte"}</h1>${message ? `<p class="muted">${esc(message)}</p>` : ""}
  <form id="auth"><label>Email<input name="email" type="email" required autocomplete="email"></label>
  <label>Mot de passe<input name="password" type="password" required minlength="8" maxlength="72" autocomplete="${login ? "current-password" : "new-password"}"></label>
  <p class="err" id="err"></p><button class="primary">${login ? "Se connecter" : "S'inscrire"}</button></form>
  <p class="muted">${login ? "Pas encore de compte ?" : "Déjà inscrit ?"} <a href="#" id="switch">${login ? "Créer un compte" : "Se connecter"}</a></p></section>`;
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
      renderTop();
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
  app.innerHTML = `<h1>Mes tournois</h1>
  <div class="card"><h2>Nouveau tournoi</h2><form id="create">
  <label>Nom du tournoi<input name="name" required maxlength="60"></label>
  <label>Participants (un par ligne, 64 maximum, modifiable ensuite)<textarea name="participants"></textarea></label>
  <p class="err" id="err"></p><button class="primary">Créer le tournoi</button></form></div>
  <div class="grid">${
    tournaments.length
      ? tournaments.map((t) => `<a class="tcard" href="#/t/${esc(t.id)}"><strong>${esc(t.name)}</strong><span class="badge st-${esc(t.status)}">${esc(STATUS[t.status] || t.status)}</span> <span class="badge">${esc(ROLE[t.role] || t.role)}</span></a>`).join("")
      : `<p class="muted">Aucun tournoi pour l'instant.</p>`
  }</div>
  <details class="card"><summary>Changer mon mot de passe</summary><form id="pwd"><label>Mot de passe actuel<input name="current" type="password" required autocomplete="current-password"></label>
  <label>Nouveau mot de passe<input name="next" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label><p class="err" id="perr"></p><button>Modifier</button></form></details>`;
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
  const r = c - 6;
  g.clearRect(0, 0, w, w);
  const n = names.length;
  if (!n) return;
  const seg = (Math.PI * 2) / n;
  g.font = `bold ${Math.max(11, Math.min(20, 240 / n + 6))}px system-ui, sans-serif`;
  names.forEach((name, i) => {
    const a0 = angle + i * seg;
    g.beginPath();
    g.moveTo(c, c);
    g.arc(c, c, r, a0, a0 + seg);
    g.closePath();
    g.fillStyle = `hsl(${(i * 360) / n + (i % 2) * 18} 68% 46%)`;
    g.fill();
    g.strokeStyle = "#0b1020";
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.translate(c, c);
    g.rotate(a0 + seg / 2);
    g.fillStyle = "#fff";
    g.textAlign = "right";
    g.textBaseline = "middle";
    g.fillText(name.length > 16 ? name.slice(0, 15) + "…" : name, r - 14, 0);
    g.restore();
  });
  g.beginPath();
  g.arc(c, c, 14, 0, Math.PI * 2);
  g.fillStyle = "#0b1020";
  g.fill();
}

function spinTo(wheel, canvas, names, idx) {
  return new Promise((resolve) => {
    const seg = (Math.PI * 2) / names.length;
    const target = -Math.PI / 2 - (idx + 0.5) * seg;
    const from = wheel.angle;
    const to = target + (Math.ceil((from - target) / (Math.PI * 2)) + 5) * Math.PI * 2;
    const dur = 3500;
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
  let pending = false;

  const load = async () => {
    const prev = s;
    s = await api(path);
    render();
    if (prev && prev.status !== "finished" && s.status === "finished" && s.championId) celebrate();
  };

  const names = () => Object.fromEntries(s.participants.map((p) => [p.id, p.name]));

  const celebrate = async () => {
    const name = names()[s.championId] || "";
    speak(`Le grand vainqueur du tournoi est ${name}`);
    await playVideo(`🏆 ${name}`, s.championVideoId, "Champion du tournoi");
  };

  const remainingPool = () => {
    const drawn = new Set(s.steps.flatMap((x) => [x.a, x.b].filter(Boolean)));
    return s.participants.filter((p) => !drawn.has(p.id));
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
    const nm = names();
    if (!id) return `<div class="slot muted">À venir</div>`;
    const canPick = s.canOrganize && s.status === "in_progress" && m.a && m.b && !m.winner;
    if (canPick) return `<button class="slot pick" data-act="win" data-round="${m.round}" data-idx="${m.index}" data-id="${esc(id)}">${esc(nm[id])}</button>`;
    return `<div class="slot ${m.winner === id ? "win" : m.winner ? "lose" : ""}">${esc(nm[id])}</div>`;
  };

  const bracketHtml = () =>
    s.rounds.length
      ? `<div class="card"><h2>Arbre du tournoi</h2><div class="bracket">${s.rounds
          .map(
            (round, ri) =>
              `<div class="round"><h3>${roundLabel(ri + 1, s.rounds.length)}</h3>${round
                .map((m) => (m.bye ? `<div class="match bye">${slot(m, m.a)}<div class="slot muted">Exempt (BYE)</div></div>` : `<div class="match">${slot(m, m.a)}${slot(m, m.b)}</div>`))
                .join("")}</div>`
          )
          .join("")}</div></div>`
      : "";

  const render = () => {
    const nm = names();
    const org = s.canOrganize;
    const suspended = s.status === "suspended";
    let html = `<div class="row"><h1>${esc(s.name)}</h1><span class="badge st-${esc(s.status)}">${esc(STATUS[s.status] || s.status)}</span><span class="badge">${esc(ROLE[s.role] || s.role)}</span></div>`;

    if (s.status === "finished" && s.championId) {
      html += `<div class="card champion"><div class="trophy">🏆</div><div class="cname">${esc(nm[s.championId])}</div><p class="muted">Champion du tournoi</p><button data-act="replay">Rejouer la vidéo du champion</button></div>`;
    }
    if (suspended) html += `<div class="card"><p class="err">Ce tournoi est suspendu par l'administration.</p></div>`;

    if (s.status === "draft") {
      html += `<div class="card"><h2>Participants (${s.participants.length})</h2><ul class="plain">${s.participants
        .map((p) => `<li><span>${esc(p.name)}</span>${org ? `<button class="danger" data-act="del" data-id="${esc(p.id)}">Retirer</button>` : ""}</li>`)
        .join("") || `<li class="muted">Aucun participant</li>`}</ul>${
        org
          ? `<form id="addp" class="row"><input name="name" maxlength="60" placeholder="Nom du participant" required><button>Ajouter</button></form>
             <p><button class="primary big" data-act="start" ${s.participants.length < 2 ? "disabled" : ""}>Lancer le tirage</button></p>`
          : `<p class="muted">L'organisateur n'a pas encore lancé le tirage.</p>`
      }</div>`;
    }

    if (s.status === "drawing") {
      const pool = remainingPool();
      html += `<div class="card"><h2>Tirage au sort — ${pool.length} restant${pool.length > 1 ? "s" : ""}</h2>${
        org
          ? `<div class="wheelbox"><canvas id="wheel" width="440" height="440"></canvas></div><p class="row"><button class="primary big" id="spin" data-act="spin">🎲 Tirer</button></p>`
          : `<p class="muted">Le tirage est en cours, les résultats apparaissent en direct ci-dessous.</p>`
      }</div>`;
    }

    if (s.status === "draw_pending_validation") {
      html += `<div class="card"><h2>Tirage terminé</h2>${
        org
          ? `<p>Vérifie le tirage ci-dessous puis valide-le pour générer l'arbre. Après validation, il ne peut plus être modifié que par le Super Admin.</p><button class="primary big" data-act="validate">Valider le tirage</button>`
          : `<p class="muted">En attente de validation par l'organisateur.</p>`
      }</div>`;
    }

    if (s.steps.length) {
      html += `<div class="card"><h2>Résultats du tirage</h2><ul class="plain">${s.steps
        .map((x) => `<li><span>#${x.no} — ${x.kind === "duel" ? `${esc(nm[x.a])} ⚔ ${esc(nm[x.b])}` : `${esc(nm[x.a])} <span class="muted">(exempt)</span>`}</span></li>`)
        .join("")}</ul></div>`;
    }

    html += bracketHtml();

    if (org && !suspended) {
      html += `<details class="card"><summary>Partager et inviter</summary>
      <p><button data-act="share">Générer un lien spectateur</button></p>
      <form id="invite" class="row"><input name="email" type="email" placeholder="Email de la personne invitée" required><select name="role"><option value="PARTICIPANT">Participant</option><option value="SPECTATOR">Spectateur</option></select><button>Créer l'invitation</button></form>
      <div id="links"></div></details>`;
    }
    app.innerHTML = html;

    const canvas = $("#wheel");
    if (canvas) drawWheel(canvas, remainingPool().map((p) => p.name), wheel.angle);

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
    wrap.innerHTML = `<p class="muted">${esc(label)}</p><div class="linkbox"><input readonly value="${esc(link)}"><button>Copier</button></div>`;
    wrap.querySelector("button").onclick = () => navigator.clipboard.writeText(link).then(() => toast("Lien copié"));
    box.prepend(wrap);
  };

  const doSpin = async () => {
    busy = true;
    const btn = $("#spin");
    if (btn) btn.disabled = true;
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
      pending = false;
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
    else if (a === "validate") {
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
    if (busy) pending = true;
    else load().catch(() => {});
  });
}

async function viewAdmin() {
  if (!me || me.role !== "SUPER_ADMIN") throw new Error("Accès réservé au Super Admin");
  let tab = "tournois";
  const fmt = (d) => new Date(d).toLocaleString("fr-FR");

  const render = async () => {
    const tabs = `<div class="tabs">${["tournois", "videos", "journal"].map((t) => `<button data-tab="${t}" class="${t === tab ? "on" : ""}">${{ tournois: "Tournois", videos: "Vidéos", journal: "Journal d'audit" }[t]}</button>`).join("")}</div>`;
    let body = "";
    if (tab === "tournois") {
      const { tournaments } = await api("/admin/tournaments");
      body = `<div class="card"><table><tr><th>Tournoi</th><th>Organisateur</th><th>Joueurs</th><th>Statut</th><th>Actions</th></tr>${tournaments
        .map(
          (t) => `<tr><td><a href="#/t/${esc(t.id)}">${esc(t.name)}</a></td><td>${esc(t.owner_email)}</td><td>${t.participants}</td><td><span class="badge st-${esc(t.status)}">${esc(STATUS[t.status] || t.status)}</span></td>
          <td class="row">${t.status === "suspended" ? `<button data-a="unsuspend" data-id="${esc(t.id)}">Réactiver</button>` : `<button data-a="suspend" data-id="${esc(t.id)}">Suspendre</button>`}${
            t.status !== "draft" ? `<button class="danger" data-a="reset" data-id="${esc(t.id)}">Réinitialiser le tirage</button>` : ""
          }</td></tr>`
        )
        .join("")}</table></div>`;
    } else if (tab === "videos") {
      const { videos } = await api("/admin/videos");
      body = `<div class="card"><p class="muted">Les vidéos sont celles présentes dans le dépôt. Au moins une doit rester active.</p><table><tr><th>Titre</th><th>Fichier</th><th>Active</th><th></th></tr>${videos
        .map((v) => `<tr><td><input data-vt="${esc(v.id)}" value="${esc(v.title)}" maxlength="80"></td><td class="muted">${esc(v.storage_key)}</td><td><input type="checkbox" data-va="${esc(v.id)}" ${v.active ? "checked" : ""}></td><td><a href="/media/${esc(v.id)}" target="_blank" rel="noopener">Aperçu</a></td></tr>`)
        .join("")}</table></div>`;
    } else {
      const { entries } = await api("/admin/audit");
      body = `<div class="card"><table><tr><th>Date</th><th>Admin</th><th>Action</th><th>Tournoi</th><th>Motif</th></tr>${
        entries.map((x) => `<tr><td>${fmt(x.created_at)}</td><td>${esc(x.admin_email)}</td><td>${esc(x.action)}</td><td>${esc(x.tournament_name || "—")}</td><td>${esc(x.reason || "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Aucune action</td></tr>`
      }</table></div>`;
    }
    app.innerHTML = `<h1>Administration</h1>${tabs}${body}`;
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
  const [, a, b] = (location.hash.slice(1) || "/").split("/");
  try {
    if (a === "s" && b) return await viewTournament({ share: b });
    if (a === "invite" && b) return await viewInvite(b);
    if (!me) return viewAuth();
    if (a === "t" && b) return await viewTournament({ id: b });
    if (a === "admin") return await viewAdmin();
    return await viewDashboard();
  } catch (e) {
    app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><a href="#/">Retour à l'accueil</a></div>`;
  }
}

window.addEventListener("hashchange", route);
try {
  me = (await api("/auth/me")).user;
} catch {}
renderTop();
route();
