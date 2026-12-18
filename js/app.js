import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, updateProfile, updatePassword, reauthenticateWithCredential, EmailAuthProvider, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

import { firebaseConfig, API_URL } from "./config.js";
if (/COLE|SEU-/.test(firebaseConfig.apiKey + firebaseConfig.projectId + API_URL)) throw new Error("o arquivo js/config.js ainda não foi preenchido (veja o guia de configuração)");
const API = API_URL.replace(/\/+$/, ""); // endereço do Worker da Cloudflare
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const two = (d) => (d ? `<span class="d">${new Date(d).toLocaleDateString("pt-BR")}</span><span class="t">${new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>` : "—");

let me = null, org = null, logoUrl = null, busy = 0, pvUrl = null;
const revokePv = () => { if (pvUrl) URL.revokeObjectURL(pvUrl); pvUrl = null; };
const fmtDay = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");

// Links externos (WhatsApp): abrem em nova aba.
function openExternal(url) {
  const a = Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener" });
  document.body.append(a); a.click(); a.remove(); return true;
}
const waLink = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
// Abre a conversa do WhatsApp com a mensagem pronta. Se nada abrir, mostra o texto e o link para copiar.
async function sendWhatsApp(phone, text) {
  let ok = false;
  try { ok = openExternal(waLink(phone, text)); } catch {}
  if (!ok) {
    const m = dialog(`<h2>Não foi possível abrir o WhatsApp</h2><p>Copie a mensagem abaixo e envie para <b>${esc(fmtWa(phone))}</b>.</p><div class="field"><textarea id="wat" rows="6" readonly>${esc(text)}</textarea></div><button class="btn sec sm" id="wac">Copiar mensagem</button>`);
    $("#wac", m).onclick = async () => { try { await navigator.clipboard.writeText(text); } catch { $("#wat", m).select(); document.execCommand("copy"); } toast("Mensagem copiada"); };
  }
}


// ---------- utilidades
function toast(msg, err) {
  if (!msg) return;
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : ""); t.textContent = msg;
  $("#toasts").append(t); setTimeout(() => t.remove(), 4500);
}
let routeGen = 0;           // muda a cada navegação: respostas atrasadas de telas antigas são descartadas
class Stale extends Error { constructor() { super(""); this.stale = true; } }
async function api(path, { method = "GET", body, raw, headers: extra, blob, quiet } = {}) {
  const gen = routeGen, isGet = method === "GET" && !quiet;
  if (!auth.currentUser) throw new Stale(); // sessão encerrada (ex.: logoff em andamento): descarta em silêncio
  if (!quiet) { busy++; $("#bar").hidden = false; }
  try {
    const headers = { Authorization: "Bearer " + (await auth.currentUser.getIdToken()), ...extra };
    if (body) headers["Content-Type"] = "application/json";
    let r;
    try { r = await fetch(API + path, { method, headers, body: raw || (body ? JSON.stringify(body) : undefined) }); }
    catch { throw new Error("Não foi possível falar com o servidor. Confira a sua conexão com a internet e tente de novo."); }
    if (blob && r.ok) return await r.blob();
    const j = await r.json().catch(() => ({}));
    if (isGet && gen !== routeGen) throw new Stale();
    if (!r.ok) throw new Error(j.error || "Erro " + r.status);
    return j;
  } finally { if (!quiet && !--busy) $("#bar").hidden = true; }
}
function dialog(html, { ok = "Confirmar", cancel, onOk, big, required } = {}) {
  const m = document.createElement("div");
  m.className = "modal" + (big ? " big" : "");
  m.innerHTML = `<div role="dialog">${html}<div class="acts">${required ? "" : `<button class="btn sec" data-x>${cancel || (onOk ? "Cancelar" : "Fechar")}</button>`}${onOk ? `<button class="btn" data-ok>${ok}</button>` : ""}</div></div>`;
  document.body.append(m);
  const close = () => m.remove();
  m.addEventListener("click", (e) => { if (!required && e.target.dataset.x !== undefined) close(); });
  const b = $("[data-ok]", m);
  if (b) b.onclick = async () => { b.disabled = true; try { if ((await onOk(m)) !== false) close(); } catch (e) { toast(e.message, true); } b.disabled = false; };
  return m;
}
// Com um modal aberto, o fundo fica bloqueado (cliques, foco e rolagem).
new MutationObserver(() => { const open = !!document.querySelector(".modal"), app = $("#app"); if (app) app.inert = open; document.body.classList.toggle("modal-open", open); }).observe(document.body, { childList: true });
document.addEventListener("click", (e) => { const m = $("#umenu"); if (m && !m.hidden && !m.contains(e.target)) { m.hidden = true; $("#um")?.setAttribute("aria-expanded", "false"); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { const m = $("#umenu"); if (m) m.hidden = true; } });
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
// Toda exclusão pede a senha do e-mail de acesso: o Firebase reautentica e o servidor só aceita a exclusão com login recém-confirmado.
function confirmPwd({ title, html, pre, run, ok = "Excluir definitivamente" }) {
  return dialog(`<h2>${title}</h2>${html}<div class="field"><label for="dpw">Senha do seu e-mail de acesso</label><input id="dpw" type="password" autocomplete="current-password"></div>`, { ok, onOk: async (m) => {
    if (pre) pre(m);
    const pw = $("#dpw", m).value;
    if (!pw) throw new Error("Digite a sua senha para confirmar.");
    try {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, pw));
      await auth.currentUser.getIdToken(true);
    } catch (e) { throw new Error(/wrong-password|invalid-credential|invalid-login/.test(e.code || "") ? "Senha incorreta." : authErr(e)); }
    return run(m);
  } });
}

// Rascunhos locais: filtros e textos digitados ficam guardados neste aparelho (localStorage) e voltam ao reabrir a tela.
// Senhas e arquivos nunca são guardados. O rascunho é apagado quando a ação é concluída.
function keepDraft(root, scope) {
  const key = `pw:${me.id}:${scope}`, SKIP = ["password", "file", "button", "submit", "hidden"];
  const fields = [...root.querySelectorAll("input[id],select[id],textarea[id]")].filter((e) => !SKIP.includes(e.type) && !e.dataset.nodraft);
  try {
    const st = JSON.parse(localStorage.getItem(key) || "null");
    if (st && Date.now() - st._t < 30 * 864e5) {
      for (const e of fields) if (e.id in st.v) { if (e.type === "checkbox") e.checked = !!st.v[e.id]; else e.value = st.v[e.id]; }
      root.querySelectorAll("details.wan").forEach((d) => { if ([...d.querySelectorAll("input,textarea")].some((e) => e.value)) d.open = true; });
    }
  } catch { /* sem armazenamento local: segue sem rascunho */ }
  const save = () => { try { localStorage.setItem(key, JSON.stringify({ _t: Date.now(), v: Object.fromEntries(fields.map((e) => [e.id, e.type === "checkbox" ? e.checked : e.value])) })); } catch {} };
  root.addEventListener("input", save); root.addEventListener("change", save);
  return () => { try { localStorage.removeItem(key); } catch {} };
}
let clearDraft = () => {};

// Anexos: só PDF, enviados exatamente como estão (sem compressão e sem conversão).
const MAX_FILES = 10, MAX_MB = 50;
const pdfField = (id, label, { multiple = false, required = false } = {}) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="file" accept="application/pdf" ${multiple ? "multiple" : ""} ${required ? "required" : ""}><div class="note">O PDF é enviado como está, sem compressão (até ${MAX_MB} MB cada).</div></div>`;
const archFileField = (id) => pdfField(id, "Anexo do arquivamento (PDF, opcional) — fica guardado junto com o processo", { multiple: true });
// Cada PDF é enviado separadamente (direto para o armazenamento na nuvem) e depois anexado ao protocolo pelo número do envio.
async function uploadFiles(input) {
  const list = [...(input?.files || [])];
  if (list.length > MAX_FILES) throw new Error(`Envie no máximo ${MAX_FILES} arquivos por vez`);
  for (const f of list) {
    if (!/\.pdf$/i.test(f.name)) throw new Error(`“${f.name}”: envie somente arquivos PDF`);
    if (f.size > MAX_MB * 1048576) throw new Error(`“${f.name}” passa de ${MAX_MB} MB`);
    if (!f.size) throw new Error(`“${f.name}” está vazio`);
  }
  const fileIds = [];
  for (const f of list) {
    const r = await api("/api/uploads", { method: "POST", raw: f, headers: { "Content-Type": "application/pdf", "X-File-Name": encodeURIComponent(f.name) } });
    fileIds.push(r.id);
  }
  return fileIds;
}
async function downloadFile(id, name) {
  const blob = await api("/api/files/" + id, { blob: true }), url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
// Leitor de PDF para celular: os navegadores de celular não mostram PDF dentro da página (ficam em branco ou só baixam),
// então as páginas são desenhadas com o PDF.js, ajustadas à largura da tela, com zoom e rolagem. No computador continua o leitor do navegador.
const isMobile = () => matchMedia("(pointer: coarse)").matches || innerWidth < 820;
const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
let pdfjsP = null;
const loadPdfJs = () => (pdfjsP ||= new Promise((ok, no) => {
  const s = document.createElement("script"); s.src = PDFJS_URL + "pdf.min.js";
  s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_URL + "pdf.worker.min.js"; ok(window.pdfjsLib); };
  s.onerror = () => { pdfjsP = null; no(new Error("Não foi possível carregar o leitor de PDF.")); };
  document.head.append(s);
}));
async function openPdfMobile(id, name, blob) {
  const url = URL.createObjectURL(blob);
  const m = dialog(`<h2><span class="pvt">${esc(name)}</span></h2><div class="pvbar"><button class="btn sec sm" data-z="out" aria-label="Diminuir o zoom">−</button><span class="muted" id="pvz">100%</span><button class="btn sec sm" data-z="in" aria-label="Aumentar o zoom">+</button><button class="btn sec sm" data-z="fit">Ajustar</button><button class="btn sec sm" data-dl2>Baixar</button></div><div class="pvpages" id="pvp"><p class="muted">Carregando…</p></div>`, { big: true });
  let doc = null, onResize = null;
  new MutationObserver(() => { if (!document.body.contains(m)) { URL.revokeObjectURL(url); doc?.destroy(); if (onResize) removeEventListener("resize", onResize); } }).observe(document.body, { childList: true });
  $("[data-dl2]", m).onclick = guard(() => downloadFile(id, name));
  const box = $("#pvp", m);
  try {
    const lib = await loadPdfJs();
    doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const v1 = (await doc.getPage(1)).getViewport({ scale: 1 }), ratio = v1.height / v1.width;
    let zoom = 1, gen = 0;
    const cssW = () => Math.max(160, (box.clientWidth - 16) * zoom), dpr = () => Math.min(devicePixelRatio || 1, 2);
    box.innerHTML = "";
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) { const el = document.createElement("div"), cv = document.createElement("canvas"); el.className = "pvpage"; el.dataset.n = i; el.append(cv); box.append(el); pages.push({ n: i, el, cv, busy: false, done: false, err: 0 }); }
    const size = () => pages.forEach((e) => { e.el.style.width = cssW() + "px"; e.el.style.height = Math.round(cssW() * ratio) + "px"; });
    async function render(e) {
      if (e.busy || e.done || e.err > 2) return;
      e.busy = true; const g = gen;
      try {
        const pg = await doc.getPage(e.n), base = pg.getViewport({ scale: 1 }), w = cssW(), sc = (w / base.width) * dpr();
        let vp = pg.getViewport({ scale: sc });
        if (vp.width * vp.height > 14e6) vp = pg.getViewport({ scale: sc * Math.sqrt(14e6 / (vp.width * vp.height)) }); // limita a memória no celular
        e.el.style.width = w + "px"; e.el.style.height = Math.round((w * base.height) / base.width) + "px";
        e.cv.width = Math.floor(vp.width); e.cv.height = Math.floor(vp.height);
        await pg.render({ canvasContext: e.cv.getContext("2d"), viewport: vp }).promise;
        if (g === gen) e.done = true;
      } catch { e.err++; }
      e.busy = false;
      if (!e.done && e.err <= 2) { io.unobserve(e.el); io.observe(e.el); } // o zoom mudou durante o desenho: desenha de novo
    }
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) render(pages[+x.target.dataset.n - 1]); }), { root: box, rootMargin: "700px 0px" });
    const setZoom = (z) => {
      zoom = Math.min(3, Math.max(0.5, z)); gen++; $("#pvz", m).textContent = Math.round(zoom * 100) + "%";
      pages.forEach((e) => { e.done = false; e.err = 0; e.cv.width = 0; }); size();
      pages.forEach((e) => { io.unobserve(e.el); io.observe(e.el); });
    };
    m.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => setZoom(b.dataset.z === "in" ? zoom * 1.25 : b.dataset.z === "out" ? zoom / 1.25 : 1)));
    onResize = () => setZoom(zoom); addEventListener("resize", onResize);
    size(); pages.forEach((e) => io.observe(e.el));
  } catch {
    box.innerHTML = `<p>Não foi possível exibir este PDF aqui.</p><p class="acts2"><a class="btn" href="${url}" target="_blank" rel="noopener">Abrir em outra aba</a></p>`;
  }
}
async function openFile(id, name, type) {
  const blob = await api("/api/files/" + id, { blob: true });
  if (type === "application/pdf" && isMobile()) return openPdfMobile(id, name, blob);
  const url = URL.createObjectURL(blob);
  const m = dialog(`<h2>${esc(name)} <button class="btn sec sm" data-dl2>Baixar</button></h2>${type === "application/pdf" ? `<iframe src="${url}" title="${esc(name)}"></iframe>` : `<img src="${url}" alt="${esc(name)}">`}`, { big: true });
  new MutationObserver(() => { if (!document.body.contains(m)) URL.revokeObjectURL(url); }).observe(document.body, { childList: true });
  $("[data-dl2]", m).onclick = guard(() => downloadFile(id, name));
}
const own = (f) => (f.holder ? ` <span class="muted">· ${f.holder === "sector" ? "Resposta do setor" : STEP[f.holder]}${f.uploader ? " — " + esc(f.uploader) : ""}</span>` : "");
const fileList = (files) => files.length ? `<ul>${files.map((f) => `<li><button class="link" data-file="${f.id}" data-name="${esc(f.file_name)}" data-type="${f.mime_type}">${esc(f.file_name)}</button> <span class="muted">(${Math.ceil(f.file_size / 1024)} KB)</span> · <button class="link" data-dl="${f.id}" data-name="${esc(f.file_name)}">Baixar</button>${own(f)}</li>`).join("")}</ul>` : "";
const bindFiles = (root) => {
  root.querySelectorAll("[data-file]").forEach((b) => (b.onclick = guard(() => openFile(b.dataset.file, b.dataset.name, b.dataset.type))));
  root.querySelectorAll("[data-dl]").forEach((b) => (b.onclick = guard(() => downloadFile(b.dataset.dl, b.dataset.name))));
};

// ---------- dados do usuário
const profileFields = () => `<div class="field"><label for="pn">Nome completo</label><input id="pn" value="${esc(me.name)}" maxlength="120" autocomplete="name"></div>`;
let avSel = null; // escolha em andamento: { emoji, border, img }
const AV_PX = 256; // lado da foto de perfil, em pixels
// Foto de perfil: corte quadrado pelo centro, redução e conversão para WebP no próprio aparelho (JPEG se o navegador não gerar WebP).
async function toAvatarImage(file) {
  if (!/^image\//.test(file.type)) throw new Error(`“${file.name}” não é uma imagem`);
  if (file.size > 15 * 1048576) throw new Error("A imagem passa de 15 MB");
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`“${file.name}” não é uma imagem válida`)); i.src = URL.createObjectURL(file); }); }
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, side = Math.min(w, h), out = Math.min(side, AV_PX);
  if (!side) throw new Error(`“${file.name}” não é uma imagem válida`);
  const cv = document.createElement("canvas"); cv.width = cv.height = out;
  const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high";
  cx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
  if (img.close) img.close(); else URL.revokeObjectURL(img.src);
  let url = cv.toDataURL("image/webp", 0.82), jpg = false;
  if (!url.startsWith("data:image/webp")) { url = cv.toDataURL("image/jpeg", 0.85); jpg = true; } // Safari antigo: sem WebP
  if (url.length > 150000) throw new Error("A imagem ficou grande demais. Escolha outra.");
  return { url, jpg };
}
const avatarPicker = () => {
  const full = [3, 4].includes(me.step); // emojis e bordas rosas: Deliberação e Jurídico; os demais usuários usam só a foto
  avSel = { emoji: avEmojiOk(me.avatar_emoji) ? me.avatar_emoji : "", border: full ? avBd(me.avatar_border) : 0, img: me.avatar_img || "" };
  const xm = avXmasOk(); // Jurídico: + 5 avatares e 5 molduras de Natal
  return `<h3 class="sech">Foto de perfil</h3><div class="avprev" id="avprev"></div>
    <div class="field"><label for="avf">Enviar uma foto</label><input id="avf" type="file" accept="image/*"><div class="note">A foto é cortada em quadrado (pelo centro), reduzida e convertida para WebP no seu aparelho. Veja a prévia acima e clique em “Salvar dados”.</div></div>
    ${full ? `<p class="muted avhint">Ou escolha um emoji</p>
    <div class="avgrid" id="avem" role="group" aria-label="Escolha um emoji">${AV_EMOJIS.map((e, i) => `<button type="button" class="avo" data-e="${e}" title="${AV_NAMES[i]}" aria-label="${AV_NAMES[i]}">${e}</button>`).join("")}${xm ? AV_XMAS.map((x) => `<button type="button" class="avo" data-e="${x.id}" title="${x.name}" aria-label="${x.name}">${x.svg}</button>`).join("") : ""}</div>
    <p class="muted avhint">Borda <span>(toque de novo na borda escolhida para tirar)</span></p>
    <div class="avgrid" id="avbd" role="group" aria-label="Escolha uma borda">${(xm ? AV_BORDERS_ALL : AV_BORDERS).map((n, i) => `<button type="button" class="avo avb" data-b="${i + 1}" title="${n}" aria-label="${n}"></button>`).join("")}</div>` : ""}
    <button type="button" class="btn sec sm" id="avx">${full ? "Usar ícone padrão" : "Remover foto"}</button>`;
};
function bindAvatarPicker() {
  if (!avSel) return;
  const paint = () => {
    const bd = avSel.border ? " · " + AV_BORDERS_ALL[avSel.border - 1] : "";
    const nm = (e) => (AV_XMAS.find((x) => x.id === e) || {}).name || AV_NAMES[AV_EMOJIS.indexOf(e)];
    $("#avprev").innerHTML = avSel.img ? imgAvatar(avSel.img, avSel.border, 84) + `<b>Sua foto${bd}</b>` : avSel.emoji ? emojiAvatar(avSel.emoji, avSel.border, 84) + `<b>${nm(avSel.emoji)}${bd}</b>` : `<span class="avatar" style="width:84px;height:84px">${ICON.user}</span><b>Ícone padrão</b>`;
    document.querySelectorAll("#avem .avo").forEach((b) => b.setAttribute("aria-pressed", String(!avSel.img && b.dataset.e === avSel.emoji)));
    document.querySelectorAll("#avbd .avo").forEach((b) => { b.innerHTML = avSel.img ? imgAvatar(avSel.img, +b.dataset.b, 52) : emojiAvatar(avSel.emoji, +b.dataset.b, 52); b.setAttribute("aria-pressed", String(+b.dataset.b === avSel.border)); });
  };
  $("#avf").onchange = guard(async () => {
    const f = $("#avf").files[0]; $("#avf").value = ""; if (!f) return;
    const r = await toAvatarImage(f);
    avSel.img = r.url; avSel.emoji = ""; paint();
    if (r.jpg) toast("Este navegador não gera WebP: a foto foi compactada em JPEG.");
  });
  document.querySelectorAll("#avem .avo").forEach((b) => (b.onclick = () => { avSel.emoji = b.dataset.e; avSel.img = ""; paint(); }));
  document.querySelectorAll("#avbd .avo").forEach((b) => (b.onclick = () => { const v = +b.dataset.b; avSel.border = avSel.border === v ? 0 : v; paint(); }));
  $("#avx").onclick = () => { avSel.emoji = ""; avSel.img = ""; avSel.border = 0; paint(); };
  paint();
}
async function saveProfile() {
  const name = $("#pn").value.trim();
  if (name.length < 3) throw new Error("Informe seu nome completo");
  const body = { name };
  if (avSel) { body.avatar_emoji = avSel.emoji; body.avatar_border = avSel.border; body.avatar_img = avSel.img; }
  const r = await api("/api/me/profile", { method: "PUT", body });
  me.name = r.name;
  if (avSel) { me.avatar_emoji = r.avatar_emoji; me.avatar_border = r.avatar_border; me.avatar_img = r.avatar_img; }
}

// ---------- estrutura
const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  c: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  l: svg('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
  n: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'),
  ct: svg('<path d="M4 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4z"/><circle cx="11" cy="10" r="2.5"/><path d="M6.5 17a4.5 4.5 0 0 1 9 0M22 8v2M22 14v2"/>'),
  u: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>'),
  arq: svg('<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>'),
  d: svg('<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>'),
  h: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  ok: svg('<path d="M5 12l5 5L20 7"/>'),
  back: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
  rf: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>'),
  out: svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
  user: '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#5d5a66"/><circle cx="12" cy="9.5" r="4" fill="#e9e6f0"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0a12 12 0 0 1-15 0z" fill="#e9e6f0"/></svg>',
};
ICON.m = ICON.l;
ICON.ed = svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>');
ICON.nt = svg('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>');
// Foto de perfil (só Deliberação): foto enviada ou 10 emojis fofos (o primeiro é o panda) e 5 bordas femininas.
const AV_EMOJIS = ["\u{1F43C}", "\u{1F431}", "\u{1F430}", "\u{1F98A}", "\u{1F43B}", "\u{1F428}", "\u{1F9A5}", "\u{1F984}", "\u{1F439}", "\u{1F438}"];
const AV_NAMES = ["Panda", "Gatinho", "Coelhinho", "Raposinha", "Ursinho", "Coala", "Preguiça", "Unicórnio", "Hamster", "Sapinho"];
const AV_BORDERS = ["Rosa bebê", "Degradê rosa e lilás", "Pêssego e dourado", "Rosa dupla", "Lilás rendado"];
// Natal (só Jurídico): 5 avatares fofos em SVG (guardados como "natal-…" no campo avatar_emoji) e 5 molduras decorativas (bordas 6 a 10).
const AV_XMAS = [
  { id: "natal-rena", name: "Rena", svg: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#fde2c8"/><g stroke="#8d5a34" stroke-width="4" stroke-linecap="round" fill="none"><path d="M36 42 L30 24 M30 24 L23 20 M31 30 L37 25"/><path d="M64 42 L70 24 M70 24 L77 20 M69 30 L63 25"/></g><ellipse cx="29" cy="50" rx="7" ry="4.5" transform="rotate(-25 29 50)" fill="#b07a4f"/><ellipse cx="71" cy="50" rx="7" ry="4.5" transform="rotate(25 71 50)" fill="#b07a4f"/><ellipse cx="50" cy="58" rx="21" ry="19" fill="#b07a4f"/><ellipse cx="50" cy="68" rx="10" ry="7" fill="#f3d9bd"/><circle cx="50" cy="66" r="5" fill="#ff1744"/><circle cx="48.5" cy="64.5" r="1.4" fill="#fff" opacity="0.7"/><circle cx="41" cy="55" r="2.4" fill="#3e2723"/><circle cx="40.2" cy="54.1" r="0.8" fill="#fff"/><circle cx="59" cy="55" r="2.4" fill="#3e2723"/><circle cx="58.2" cy="54.1" r="0.8" fill="#fff"/><ellipse cx="34" cy="62" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><ellipse cx="66" cy="62" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><path d="M47 72 Q50 75.5 53 72" fill="none" stroke="#3e2723" stroke-width="1.5" stroke-linecap="round"/></svg>` },
  { id: "natal-boneco", name: "Boneco de neve", svg: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#dcefff"/><path d="M35 70 L22 62 M65 70 L78 62" stroke="#8d5a34" stroke-width="2.5" stroke-linecap="round"/><circle cx="50" cy="72" r="17" fill="#fff" stroke="#b6d3ea" stroke-width="1.5"/><circle cx="50" cy="44" r="15" fill="#fff" stroke="#b6d3ea" stroke-width="1.5"/><rect x="40" y="16" width="20" height="14" rx="2" fill="#37474f"/><rect x="40" y="25" width="20" height="4" fill="#e53935"/><rect x="35" y="28" width="30" height="4" rx="2" fill="#37474f"/><circle cx="44" cy="42" r="2.4" fill="#3e2723"/><circle cx="43.2" cy="41.1" r="0.8" fill="#fff"/><circle cx="56" cy="42" r="2.4" fill="#3e2723"/><circle cx="55.2" cy="41.1" r="0.8" fill="#fff"/><polygon points="50,45 61,48 50,50" fill="#ff9800"/><ellipse cx="39" cy="48" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><ellipse cx="62" cy="48" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><rect x="36" y="56" width="28" height="6" rx="3" fill="#e53935"/><rect x="56" y="58" width="6" height="14" rx="3" fill="#c62828"/><circle cx="50" cy="68" r="2" fill="#37474f"/><circle cx="50" cy="76" r="2" fill="#37474f"/></svg>` },
  { id: "natal-ursinho", name: "Ursinho de Natal", svg: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#ffdde8"/><circle cx="29" cy="40" r="8" fill="#b97a4a"/><circle cx="71" cy="40" r="8" fill="#b97a4a"/><circle cx="29" cy="40" r="4" fill="#e9b99a"/><circle cx="71" cy="40" r="4" fill="#e9b99a"/><circle cx="50" cy="55" r="23" fill="#c68a5a"/><path d="M34 36 C34 22 46 14 60 17 C68 19 68 30 68 38 Z" fill="#e53935"/><rect x="30" y="32" width="40" height="9" rx="4.5" fill="#fff" stroke="#e3e8ee"/><circle cx="62" cy="14" r="5" fill="#fff" stroke="#e3e8ee"/><ellipse cx="50" cy="64" rx="10" ry="8" fill="#f1d2b0"/><ellipse cx="50" cy="60" rx="3.5" ry="2.5" fill="#3e2723"/><path d="M50 62 V65 M46 66 Q50 69 54 66" fill="none" stroke="#3e2723" stroke-width="1.4" stroke-linecap="round"/><circle cx="40" cy="52" r="2.4" fill="#3e2723"/><circle cx="39.2" cy="51.1" r="0.8" fill="#fff"/><circle cx="60" cy="52" r="2.4" fill="#3e2723"/><circle cx="59.2" cy="51.1" r="0.8" fill="#fff"/><ellipse cx="33" cy="60" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><ellipse cx="67" cy="60" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><rect x="58" y="79" width="9" height="14" rx="4" fill="#c62828"/><rect x="30" y="74" width="40" height="10" rx="5" fill="#e53935"/><path d="M38 74 V84 M46 74 V84 M54 74 V84 M62 74 V84" stroke="#fff" stroke-width="2.5"/></svg>` },
  { id: "natal-biscoito", name: "Biscoito de gengibre", svg: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#fde8f0"/><path d="M50 52 L24 46" stroke="#a8693a" stroke-width="14" stroke-linecap="round" fill="none"/><path d="M50 52 L76 46" stroke="#a8693a" stroke-width="14" stroke-linecap="round" fill="none"/><path d="M44 66 L36 86" stroke="#a8693a" stroke-width="15" stroke-linecap="round" fill="none"/><path d="M56 66 L64 86" stroke="#a8693a" stroke-width="15" stroke-linecap="round" fill="none"/><path d="M50 50 L50 68" stroke="#a8693a" stroke-width="25" stroke-linecap="round" fill="none"/><circle cx="50" cy="32" r="17.5" fill="#a8693a"/><path d="M50 52 L24 46" stroke="#c98a52" stroke-width="11" stroke-linecap="round" fill="none"/><path d="M50 52 L76 46" stroke="#c98a52" stroke-width="11" stroke-linecap="round" fill="none"/><path d="M44 66 L36 86" stroke="#c98a52" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M56 66 L64 86" stroke="#c98a52" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M50 50 L50 68" stroke="#c98a52" stroke-width="22" stroke-linecap="round" fill="none"/><circle cx="50" cy="32" r="15" fill="#c98a52"/><path d="M29 41 V51 M71 41 V51 M32 80 H44 M56 80 H68" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="44" cy="30" r="2.4" fill="#3e2723"/><circle cx="43.2" cy="29.1" r="0.8" fill="#fff"/><circle cx="56" cy="30" r="2.4" fill="#3e2723"/><circle cx="55.2" cy="29.1" r="0.8" fill="#fff"/><ellipse cx="39" cy="36" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><ellipse cx="61" cy="36" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><path d="M45 36 Q50 40 55 36" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><polygon points="50,47 42,42 42,52" fill="#e53935"/><polygon points="50,47 58,42 58,52" fill="#e53935"/><circle cx="50" cy="47" r="2.2" fill="#c62828"/><circle cx="50" cy="57" r="2.4" fill="#e53935"/><circle cx="50" cy="65" r="2.4" fill="#43a047"/></svg>` },
  { id: "natal-sino", name: "Sino de Natal", svg: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#ece4ff"/><path d="M28 68 Q28 32 50 30 Q72 32 72 68 Z" fill="#ffc107" stroke="#e09b00" stroke-width="1.5"/><rect x="24" y="66" width="52" height="8" rx="4" fill="#ffb300" stroke="#e09b00"/><circle cx="50" cy="78" r="5" fill="#e09b00"/><path d="M35 58 Q35 44 44 38" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.5"/><circle cx="42" cy="52" r="2.4" fill="#3e2723"/><circle cx="41.2" cy="51.1" r="0.8" fill="#fff"/><circle cx="58" cy="52" r="2.4" fill="#3e2723"/><circle cx="57.2" cy="51.1" r="0.8" fill="#fff"/><ellipse cx="36" cy="59" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><ellipse cx="64" cy="59" rx="3.6" ry="2.2" fill="#ff7aa2" opacity="0.5"/><path d="M47 57 Q50 60.5 53 57" fill="none" stroke="#3e2723" stroke-width="1.5" stroke-linecap="round"/><ellipse cx="41" cy="27" rx="7" ry="3.6" transform="rotate(-30 41 27)" fill="#2e7d32"/><ellipse cx="59" cy="27" rx="7" ry="3.6" transform="rotate(30 59 27)" fill="#2e7d32"/><circle cx="47" cy="30" r="2.6" fill="#ff1744"/><circle cx="53" cy="30" r="2.6" fill="#ff1744"/><circle cx="50" cy="33" r="2.6" fill="#ff1744"/></svg>` },
];
const AV_FRAMES = [
  { name: "LED de Natal", svg: `<svg class="avfr" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="34" fill="none" stroke="#1b5e20" stroke-width="2"/><g transform="translate(50 16) rotate(0)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ff1744"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(64.8 19.4) rotate(25.7)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ffea00"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(76.6 28.8) rotate(51.4)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#00e676"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(83.1 42.4) rotate(77.1)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#2979ff"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(83.1 57.6) rotate(102.9)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ff4081"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(76.6 71.2) rotate(128.6)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ff1744"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(64.8 80.6) rotate(154.3)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ffea00"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(50 84) rotate(180)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#00e676"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(35.2 80.6) rotate(205.7)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#2979ff"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(23.4 71.2) rotate(231.4)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ff4081"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(16.9 57.6) rotate(257.1)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ff1744"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(16.9 42.4) rotate(282.9)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#ffea00"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(23.4 28.8) rotate(308.6)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#00e676"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g><g transform="translate(35.2 19.4) rotate(334.3)"><rect x="-2.2" y="-5" width="4.4" height="5" fill="#263238"/><ellipse cx="0" cy="-9.5" rx="3.8" ry="5.2" fill="#2979ff"/><ellipse cx="-1.2" cy="-11" rx="1" ry="1.8" fill="#fff" opacity="0.55"/></g></svg>` },
  { name: "Bengala doce", svg: `<svg class="avfr" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="#fff" stroke-width="10"/><circle cx="50" cy="50" r="40" fill="none" stroke="#e53935" stroke-width="10" stroke-dasharray="15.71 15.71"/><circle cx="50" cy="50" r="45" fill="none" stroke="#e53935" stroke-width="1"/><circle cx="50" cy="50" r="35" fill="none" stroke="#e53935" stroke-width="1"/></svg>` },
  { name: "Guirlanda de pinheiro", svg: `<svg class="avfr" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="#2e7d32" stroke-width="6"/><line x1="50" y1="11.5" x2="46" y2="5.8" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="54.5" y1="10.3" x2="59.1" y2="5" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="59.2" y1="9.5" x2="56.6" y2="3.1" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="62.7" y1="13.7" x2="68.4" y2="9.6" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="67.4" y1="14" x2="66.2" y2="7.1" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="72.1" y1="14.9" x2="78.5" y2="12.1" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="74" y1="19.9" x2="74.4" y2="12.9" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="78.3" y1="21.7" x2="85.2" y2="20.5" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="82.4" y1="24.1" x2="84.4" y2="17.4" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="82.6" y1="29.5" x2="89.6" y2="29.9" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="86" y1="32.6" x2="89.5" y2="26.5" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="89.2" y1="36.3" x2="95.9" y2="38.2" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="87.5" y1="41.4" x2="92.2" y2="36.2" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="89.7" y1="45.5" x2="95.9" y2="48.9" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="91.5" y1="50" x2="97.2" y2="46" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="88.3" y1="54.3" x2="93.5" y2="58.9" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="89" y1="58.9" x2="95.5" y2="56.3" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="89.2" y1="63.7" x2="93.3" y2="69.4" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="84.7" y1="66.7" x2="91.6" y2="65.6" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="83.9" y1="71.3" x2="86.6" y2="77.7" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="82.4" y1="75.9" x2="89.4" y2="76.3" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="77.2" y1="77.2" x2="78.4" y2="84.1" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="74.9" y1="81.3" x2="81.7" y2="83.3" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="72.1" y1="85.1" x2="71.7" y2="92.1" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="66.7" y1="84.7" x2="72.8" y2="88.1" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="63.2" y1="87.8" x2="61.3" y2="94.5" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="59.2" y1="90.5" x2="64.4" y2="95.2" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="54.3" y1="88.3" x2="51" y2="94.4" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="50" y1="90" x2="54" y2="95.7" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="45.4" y1="91.2" x2="40.7" y2="96.5" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="41.4" y1="87.5" x2="44.1" y2="94" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="36.8" y1="87.8" x2="31.1" y2="91.8" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="32" y1="87.4" x2="33.1" y2="94.3" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="29.5" y1="82.6" x2="23.1" y2="85.3" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="25.1" y1="81.3" x2="24.6" y2="88.3" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="20.7" y1="79.3" x2="13.8" y2="80.6" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="19.9" y1="74" x2="17.9" y2="80.7" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="16.1" y1="71.3" x2="9.1" y2="70.9" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="12.6" y1="68" x2="9.2" y2="74.1" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="13.7" y1="62.7" x2="6.9" y2="60.8" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="11" y1="58.9" x2="6.3" y2="64.1" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="8.8" y1="54.6" x2="2.6" y2="51.3" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="11.5" y1="50" x2="5.8" y2="54" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="10.3" y1="45.5" x2="5" y2="40.9" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="9.5" y1="40.8" x2="3.1" y2="43.4" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="13.7" y1="37.3" x2="9.6" y2="31.6" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="14" y1="32.6" x2="7.1" y2="33.8" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="14.9" y1="27.9" x2="12.1" y2="21.5" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="19.9" y1="26" x2="12.9" y2="25.6" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="21.7" y1="21.7" x2="20.5" y2="14.8" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="24.1" y1="17.6" x2="17.4" y2="15.6" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="29.5" y1="17.4" x2="29.9" y2="10.4" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="32.6" y1="14" x2="26.5" y2="10.5" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><line x1="36.3" y1="10.8" x2="38.2" y2="4.1" stroke="#66bb6a" stroke-width="2" stroke-linecap="round"/><line x1="41.4" y1="12.5" x2="36.2" y2="7.8" stroke="#1b5e20" stroke-width="2" stroke-linecap="round"/><line x1="45.5" y1="10.3" x2="48.9" y2="4.1" stroke="#43a047" stroke-width="2" stroke-linecap="round"/><circle cx="65.3" cy="13" r="3.2" fill="#ff1744"/><circle cx="64.3" cy="12" r="0.9" fill="#fff" opacity="0.7"/><circle cx="87" cy="34.7" r="3.2" fill="#ff1744"/><circle cx="86" cy="33.7" r="0.9" fill="#fff" opacity="0.7"/><circle cx="87" cy="65.3" r="3.2" fill="#ff1744"/><circle cx="86" cy="64.3" r="0.9" fill="#fff" opacity="0.7"/><circle cx="65.3" cy="87" r="3.2" fill="#ff1744"/><circle cx="64.3" cy="86" r="0.9" fill="#fff" opacity="0.7"/><circle cx="34.7" cy="87" r="3.2" fill="#ff1744"/><circle cx="33.7" cy="86" r="0.9" fill="#fff" opacity="0.7"/><circle cx="13" cy="65.3" r="3.2" fill="#ff1744"/><circle cx="12" cy="64.3" r="0.9" fill="#fff" opacity="0.7"/><circle cx="13" cy="34.7" r="3.2" fill="#ff1744"/><circle cx="12" cy="33.7" r="0.9" fill="#fff" opacity="0.7"/><circle cx="34.7" cy="13" r="3.2" fill="#ff1744"/><circle cx="33.7" cy="12" r="0.9" fill="#fff" opacity="0.7"/></svg>` },
  { name: "Laço de presente", svg: `<svg class="avfr" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="#e53935" stroke-width="9"/><circle cx="50" cy="50" r="34" fill="none" stroke="#ffca28" stroke-width="1.5"/><circle cx="50" cy="50" r="46" fill="none" stroke="#ffca28" stroke-width="1.5"/><polygon points="47,13 42,25 48,22 50,14" fill="#ff5252" stroke="#b71c1c" stroke-width="0.8"/><polygon points="53,13 58,25 52,22 50,14" fill="#ff5252" stroke="#b71c1c" stroke-width="0.8"/><ellipse cx="40" cy="9" rx="9.5" ry="5.5" transform="rotate(-25 40 9)" fill="#ff5252" stroke="#b71c1c" stroke-width="0.8"/><ellipse cx="60" cy="9" rx="9.5" ry="5.5" transform="rotate(25 60 9)" fill="#ff5252" stroke="#b71c1c" stroke-width="0.8"/><circle cx="50" cy="10.5" r="4.2" fill="#ffca28" stroke="#b8860b" stroke-width="0.8"/></svg>` },
  { name: "Pinheirinhos", svg: `<svg class="avfr" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="35" fill="none" stroke="#d50000" stroke-width="5"/><g transform="translate(50 15) rotate(0)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(67.5 19.7) rotate(30)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(80.3 32.5) rotate(60)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(85 50) rotate(90)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(80.3 67.5) rotate(120)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(67.5 80.3) rotate(150)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(50 85) rotate(180)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(32.5 80.3) rotate(210)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(19.7 67.5) rotate(240)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(15 50) rotate(270)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(19.7 32.5) rotate(300)"><polygon points="-5,-3 5,-3 0,-9" fill="#2e7d32"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#2e7d32"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g><g transform="translate(32.5 19.7) rotate(330)"><polygon points="-5,-3 5,-3 0,-9" fill="#00c853"/><polygon points="-3.6,-7 3.6,-7 0,-13" fill="#00c853"/><polygon points="-1.6,-10.6 1.6,-10.6 0,-13" fill="#fff"/><circle cy="-13.6" r="1.1" fill="#ffd600"/></g></svg>` },
];
const AV_BORDERS_ALL = AV_BORDERS.concat(AV_FRAMES.map((f) => f.name)); // 1 a 5 rosas (Deliberação e Jurídico) + 6 a 10 de Natal (só Jurídico)
const avXmasOk = () => me?.step === 4; // opções de Natal: só o Jurídico
const avEmojiOk = (e) => AV_EMOJIS.includes(e) || (avXmasOk() && AV_XMAS.some((x) => x.id === e));
const avBorderOk = (b) => +b <= 5 || (avXmasOk() && +b <= 5 + AV_FRAMES.length);
const avBd = (b) => (avBorderOk(b) ? +b || 0 : 0);
const isFrame = (b) => +b >= 6 && !!AV_FRAMES[+b - 6];
// Moldura de Natal: o avatar encolhe (66%) dentro de um anel desenhado em SVG, com o centro vazio.
const framed = (core, b, px) => `<span class="avf" style="width:${px}px;height:${px}px">${core}${AV_FRAMES[+b - 6].svg}</span>`;
const imgCore = (src, bd, px) => `<img class="avatar pic b${bd}" style="width:${px}px;height:${px}px" src="${src}" alt="Foto de perfil">`;
const emojiCore = (emoji, bd, px) => {
  const x = AV_XMAS.find((v) => v.id === emoji);
  return x ? `<span class="avatar emo xm b${bd}" style="width:${px}px;height:${px}px" role="img" aria-label="Foto de perfil">${x.svg}</span>`
    : `<span class="avatar emo b${bd}" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.58)}px" role="img" aria-label="Foto de perfil">${emoji}</span>`;
};
const imgAvatar = (src, border, px) => isFrame(border) ? framed(imgCore(src, 0, Math.round(px * 0.66)), border, px) : imgCore(src, +border || 0, px);
const emojiAvatar = (emoji, border, px) => isFrame(border) ? framed(emojiCore(emoji, 0, Math.round(px * 0.66)), border, px) : emojiCore(emoji, +border || 0, px);
const avatar = (px) => {
  if (me?.avatar_img) return imgAvatar(me.avatar_img, [3, 4].includes(me.step) ? avBd(me.avatar_border) : 0, px);
  if ([3, 4].includes(me?.step) && avEmojiOk(me.avatar_emoji)) return emojiAvatar(me.avatar_emoji, avBd(me.avatar_border), px);
  const u = auth.currentUser?.photoURL; return u ? `<img class="avatar" style="width:${px}px;height:${px}px" src="${esc(u)}" referrerpolicy="no-referrer" alt="">` : `<span class="avatar" style="width:${px}px;height:${px}px">${ICON.user}</span>`;
};
const hashStr = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0; return h; };
function shell(inner, active) {
  const dev = me.role === "dev";
  const sig = [me.id, me.funcao, me.name, org.name, logoUrl, me.avatar_emoji, me.avatar_border, hashStr(me.avatar_img || "")].join("|");
  const cur = $("#app .shell");
  if (cur && cur.dataset.sig === sig) { // mesma estrutura: só troca o conteúdo e a aba ativa, com transição
    cur.querySelectorAll(".side nav a").forEach((a) => a.classList.toggle("on", a.dataset.k === active));
    const mn = $("main", cur); mn.classList.remove("fade"); mn.innerHTML = inner; void mn.offsetWidth; mn.classList.add("fade");
    window.scrollTo(0, 0); paintBadge(); return;
  }
  const nav = (h, t, k, b) => `<a href="${h}" data-k="${k}" class="${active === k ? "on" : ""}"><span class="ni">${ICON[k] || ICON.m}</span><span class="nt">${t}</span>${b ? `<span class="nbadge" id="${b}" hidden></span>` : ""}</a>`;
  $("#app").innerHTML = `<div class="shell" data-sig="${sig}"><header class="top"><span class="brandbar"><img class="logo" src="${logoSrc()}" alt=""><span class="org">${esc(org.name)}</span></span>
      <span class="who"><button class="uchip" id="um" aria-haspopup="true" aria-expanded="false" title="${esc(me.name)} (${esc(me.email)})">${avatar(34)}<b>${esc(String(me.name || me.email).split(" ")[0])}</b></button>
      <div class="umenu" id="umenu" hidden><div class="uinfo">${avatar(64)}<b>${esc(me.name)}</b><span class="muted">${esc(me.email)}</span></div><button class="btn sec" id="out">${ICON.out}<span>Sair</span></button></div></span></header>
    <div class="body"><aside class="side"><nav>
    ${canNew() ? nav("#/central/novo", "Novo protocolo", "n") : ""}${dev ? "" : nav("#/central/protocolos", "Protocolos", "l", me.step === 1 ? "" : "nb-prot")}${me.step === 1 ? nav("#/central/arquivamento", "Arquivamento", "arq", "nb-prot") : ""}${dev ? "" : nav("#/historico", "Histórico", "h")}${me.step === 2 ? nav("#/edicoes", "Solicitações de edição", "ed", "nb-edit") : ""}${dev ? "" : nav("#/notificacoes", "Notificações", "nt", "nb-notif")}${dev ? nav("#/central/usuarios", "Usuários", "u") + nav("#/central/dev", "Dev", "d") : ""}${nav("#/config", "Configurações", "c")}</nav></aside>
    <main class="fade">${inner}</main></div></div>`;
  $("#out").onclick = logout;
  const um = $("#um"), menu = $("#umenu");
  um.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; um.setAttribute("aria-expanded", String(!menu.hidden)); };
  document.querySelectorAll("img.avatar").forEach((i) => (i.onerror = () => i.replaceWith(Object.assign(document.createElement("span"), { className: "avatar", innerHTML: ICON.user }))));
  paintBadge();
}
// Login por e-mail e senha e cadastro de novos usuários. Quem se cadastra fica sem função até o dev definir (Protocolo, Despacho, Deliberação ou Jurídico), em Usuários.
let regBusy = false;
const AUTH_ERR = { "auth/invalid-credential": "E-mail ou senha incorretos.", "auth/invalid-login-credentials": "E-mail ou senha incorretos.", "auth/wrong-password": "E-mail ou senha incorretos.", "auth/user-not-found": "E-mail ou senha incorretos.", "auth/invalid-email": "E-mail inválido.", "auth/email-already-in-use": "Este e-mail já está cadastrado. Use a aba Entrar.", "auth/weak-password": "A senha deve ter pelo menos 6 caracteres.", "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.", "auth/network-request-failed": "Sem conexão. Tente novamente.", "auth/operation-not-allowed": "O login por e-mail e senha não está ativado no Firebase.", "auth/user-disabled": "Esta conta foi desativada." };
const authErr = (e) => (e.code ? AUTH_ERR[e.code] || "Não foi possível concluir (" + e.code + ")." : e.message);
const loginView = (mode = "in") => {
  const reg = mode === "reg";
  $("#app").innerHTML = `<div class="login"><div class="panel"><img class="mark" src="protoweb.svg" alt="" width="64" height="64"><h1>ProtoWeb</h1><p class="org-l">Protocolos e tramitação de documentos</p>
    <div class="tabs2"><button type="button" id="t-in" class="${reg ? "" : "on"}">Entrar</button><button type="button" id="t-reg" class="${reg ? "on" : ""}">Criar conta</button></div>
    <form id="lf" class="lform" novalidate>
      ${reg ? `<div class="field"><label for="ln">Nome completo</label><input id="ln" maxlength="120" autocomplete="name"></div>` : ""}
      <div class="field"><label for="le">E-mail</label><input id="le" type="email" maxlength="120" autocomplete="email" inputmode="email"></div>
      <div class="field"><label for="lp">Senha</label><input id="lp" type="password" autocomplete="${reg ? "new-password" : "current-password"}"></div>
      ${reg ? `<div class="field"><label for="lp2">Repita a senha</label><input id="lp2" type="password" autocomplete="new-password"></div>` : ""}
      <button class="btn" id="lb">${reg ? "Criar conta" : "Entrar"}</button>
      ${reg ? `<p class="muted">Depois de criar a conta, você cria a sua organização ou entra em uma já existente com um código de convite.</p>` : `<p><button type="button" class="link" id="lr">Esqueci a senha</button></p>`}
    </form><p class="track"><a href="${API}/acompanhar" target="_blank" rel="noopener">Acompanhar um protocolo</a></p></div></div>`;
  $("#t-in").onclick = () => loginView("in"); $("#t-reg").onclick = () => loginView("reg");
  if (!reg) $("#lr").onclick = async () => {
    const email = $("#le").value.trim();
    if (!email) return toast("Digite o seu e-mail e clique em “Esqueci a senha” de novo.", true);
    try { await sendPasswordResetEmail(auth, email); toast("Se o e-mail estiver cadastrado, você receberá o link para criar uma nova senha."); } catch (e) { toast(authErr(e), true); }
  };
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("#lb"), email = $("#le").value.trim(), pw = $("#lp").value;
    try {
      if (!email || !pw) throw new Error("Informe o e-mail e a senha.");
      b.disabled = true;
      if (!reg) return await signInWithEmailAndPassword(auth, email, pw);
      const name = $("#ln").value.trim();
      if (name.length < 3) throw new Error("Informe seu nome completo.");
      if (pw.length < 6) throw new Error("A senha deve ter pelo menos 6 caracteres.");
      if (pw !== $("#lp2").value) throw new Error("As senhas não conferem.");
      regBusy = true;
      const cred = await createUserWithEmailAndPassword(auth, email, pw);
      try { await updateProfile(cred.user, { displayName: name }); } catch {}
      await boot(cred.user);
    } catch (err) { toast(authErr(err), true); if (b) b.disabled = false; }
    finally { regBusy = false; }
  };
};

// ---------- organização (logotipo) e primeiro acesso
const logoSrc = () => logoUrl || "protoweb.svg";
function revokeLogo() { if (logoUrl) URL.revokeObjectURL(logoUrl); logoUrl = null; }
async function loadLogo() {
  revokeLogo();
  if (!org?.has_logo) return;
  try { logoUrl = URL.createObjectURL(await api("/api/org/logo", { blob: true, quiet: true })); } catch { logoUrl = null; }
}

// Primeiro acesso de uma conta nova. Se ainda não existe organização, quem se cadastra cria a organização e vira o único administrador (Dev).
// Nos demais casos, a pessoa entra com o código de convite e fica sem função até o Dev definir.
function onboardingView(user, first) {
  const create = !!first;
  $("#app").innerHTML = `<div class="login"><div class="panel"><img class="mark" src="protoweb.svg" alt="" width="64" height="64"><h1>${create ? "Primeiro acesso" : "Bem-vindo(a)"}</h1><p class="org-l">${create ? "Configure a sua organização" : "Falta pouco para começar"}</p>
    <form id="of" class="lform" novalidate>
      <div class="field"><label for="on">Seu nome completo</label><input id="on" maxlength="120" value="${esc(user.displayName || "")}" autocomplete="name"></div>
      ${create
        ? `<div class="field"><label for="oo">Nome da organização</label><input id="oo" maxlength="120" placeholder="Ex.: Prefeitura Municipal de …"></div><p class="muted">Você será o administrador (Dev) do sistema e o único com esse perfil. Depois, convide a equipe com o código de convite.</p>`
        : `<div class="field"><label for="oc">Código de convite</label><input id="oc" maxlength="20" autocomplete="off" class="code"></div><p class="muted">Peça o código ao administrador da sua organização (menu Configurações). Depois, ele define a sua função.</p>`}
      <button class="btn" id="ob">${create ? "Criar e entrar" : "Entrar na organização"}</button>
      <p><button type="button" class="link" id="oout">Sair</button></p>
    </form></div></div>`;
  $("#oout").onclick = logout;
  $("#of").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("#ob"); b.disabled = true;
    try {
      const body = { mode: create ? "create" : "join", name: $("#on").value.trim() };
      if (create) body.org_name = $("#oo").value.trim(); else body.code = $("#oc").value.trim();
      await api("/api/onboarding", { method: "POST", body });
      await boot(auth.currentUser);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  };
}

// ---------- avisos dentro da página (contador e alerta enquanto o sistema está aberto)
let storageWarned = false, badge = null, editBadge = null, unreadBadge = null, timer = null;
const setBadge = (id, n) => { const el = $("#" + id); if (el) { el.hidden = !n; el.textContent = n > 99 ? "99+" : n || ""; } };
function paintBadge() {
  const n = badge || 0, e = editBadge || 0, u = unreadBadge || 0;
  setBadge("nb-prot", n); setBadge("nb-edit", e); setBadge("nb-notif", u);
  const tot = n + e + u;
  document.title = (tot ? `(${tot}) ` : "") + "ProtoWeb" + (org ? " · " + org.name : "");
}
async function poll() {
  if (!me || !staff()) return;
  try {
    const { count, edits = 0, unread = 0, storage_warn = false } = await api("/api/notifications", { quiet: true });
    if (storage_warn && !storageWarned) { storageWarned = true; toast("Aviso: o armazenamento está perto de 10 GB. Os envios continuam normais."); }
    const pc = badge, pe = editBadge, pu = unreadBadge; badge = count; editBadge = edits; unreadBadge = unread; paintBadge();
    if (pc !== null && count > pc) toast("Há um protocolo aguardando a sua ação.");
    if (pe !== null && edits > pe) toast("Nova solicitação de edição aguardando a sua autorização.");
    else if (pu !== null && unread > pu) toast("Você tem uma nova notificação.");
  } catch { /* tenta de novo no próximo ciclo */ }
}
function startNotifications() { clearInterval(timer); badge = editBadge = unreadBadge = null; poll(); timer = setInterval(poll, 20000); }
async function logout() {
  clearInterval(timer); routeGen++; me = null; org = null; // zera antes de sair: nenhuma tela tenta chamar a API sem sessão
  try { await signOut(auth); } finally { location.hash = ""; }
}

// ---------- fluxo de tramitação: funções de apoio
// Fluxo definitivo: Protocolo → Despacho → Deliberação → (volta ao) Protocolo → Arquivamento. Sem setores externos e sem links temporários.
const STEP = { u1: "Protocolo", u2: "Despacho", u3: "Deliberação", u4: "Jurídico", sector: "Setor (antigo)" };
const ROLE = { dev: "Dev", user1: "Protocolo", user2: "Despacho", user3: "Deliberação", user4: "Jurídico" };
const FIELD_LABEL = { protocol_number: "Nº do protocolo", oficio_number: "Nº do ofício", entry_date: "Data", entry_time: "Hora", subject: "Assunto", description: "Descrição", comment: "Texto registrado" };
const same = (a, b) => (a ?? "") === (b ?? "");
const cut = (v, n = 220) => { v = String(v ?? ""); return v.length > n ? v.slice(0, n) + "…" : v; };
const fmtVal = (f, v) => (v == null || v === "" ? '<i class="muted">(vazio)</i>' : esc(f === "entry_date" ? fmtDay(v) : cut(v)));
// Lista "campo: antes → depois" de uma edição ({ campo: { from, to } }).
const chgList = (changes) => `<ul class="chg">${Object.entries(changes || {}).map(([f, v]) => `<li><b>${FIELD_LABEL[f] || f}</b>: <span class="old pw">${fmtVal(f, v.from)}</span> → <span class="new pw">${fmtVal(f, v.to)}</span></li>`).join("")}</ul>`;
const staff = () => me.role === "dev" || me.step > 0;
const canNew = () => me.step === 1;
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fmtWa = (p) => (p ? `+${p.slice(0, 2)} (${p.slice(2, 4)}) ${p.slice(4, -4)}-${p.slice(-4)}` : "—");
const pendChip = (p) => (p.pending_exec && !p.closed_at ? ' <span class="chip pend">Pendente-Executivo</span>' : "");
const stageChip = (p) => (p.closed_at ? '<span class="chip respondido">Arquivado</span>' : p.stage === "u2" ? `<span class="chip u">No Despacho${p.jur_phase === 2 ? " (via Jurídico)" : ""}</span>` : p.stage === "u3" ? '<span class="chip u">Na Deliberação</span>' : p.stage === "u4" ? '<span class="chip u">No Jurídico</span>' : '<span class="chip visualizado">Aguardando arquivamento</span>')+pendChip(p);
const confirmDo = (text, fn) => dialog(`<h2>Confirmar</h2><p>${text}</p>`, { ok: "Confirmar", onOk: fn });
const prevBox = (x, label) => x ? `<div class="msg"><small>${label}: <b>${esc(x.author || STEP[x.holder])}</b> · ${fmt(x.exited_at)}</small>${x.comment ? `<div class="pw">${esc(x.comment)}</div>` : ""}</div>` : "";

// Notificação por WhatsApp: só na Deliberação, sempre opcional. O número é digitado na hora, junto com o texto da mensagem (nada fica guardado).
const waSection = (id) => `<details class="wan"><summary>Enviar notificação por WhatsApp (opcional)</summary>
  <div class="field"><label for="${id}p">Número do WhatsApp (com DDD)</label><input id="${id}p" inputmode="tel" autocomplete="off" placeholder="(92) 99999-9999"></div>
  <div class="field"><label for="${id}m">Mensagem da notificação</label><textarea id="${id}m" maxlength="1000" placeholder="Escreva a mensagem que será enviada."></textarea></div>
  <p class="muted">Ao concluir, o WhatsApp abre com a mensagem pronta para você enviar. Se deixar em branco, nada é enviado.</p></details>`;
function waRead(id, defText) {
  const raw = ($(`#${id}p`)?.value || "").trim(), msg = ($(`#${id}m`)?.value || "").trim();
  if (!raw && !msg) return null;
  if (!raw) throw new Error("Informe o número do WhatsApp para enviar a notificação (ou apague a mensagem).");
  let d = raw.replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!/^55\d{10,11}$/.test(d)) throw new Error("Número de WhatsApp inválido. Informe o DDD e o número.");
  return { phone: d, text: msg || defText };
}
function offerWhatsApp({ phone, text }) {
  dialog(`<h2>Notificação por WhatsApp</h2><p>Mensagem para <b>${esc(fmtWa(phone))}</b>:</p><div class="msg"><div class="pw">${esc(text)}</div></div>`, { ok: "Abrir WhatsApp", cancel: "Agora não", onOk: () => { sendWhatsApp(phone, text); } });
}

// Uma passagem do processo, com a descrição do que foi feito em cada etapa (histórico interno).
const pwl = (label, text) => `${label}: <span class="pw">${esc(text)}</span>`;
// Cada função só edita o texto que ela mesma registrou (a etapa de registro do Protocolo se edita pelos dados do protocolo).
const canEditStep = (st) => !!me.step && !st.recipient_id && !!st.exited_at && (st.holder === "u1" ? st.leg === "volta" && me.step === 1 : st.leg === "ida" && ({ u2: 2, u3: 3, u4: 4 })[st.holder] === me.step);
function stepLi(st, p, files, recs, prev) {
  const att = files.filter((f) => f.step_id === st.id), pdfs = att.filter((f) => f.mime_type === "application/pdf");
  const person = st.author || st.viewer, L = [], who = (v) => (v ? ` por <b>${esc(v)}</b>` : "");
  const seen = () => st.viewed_at ? `Visualizado${who(st.viewer)} em ${fmt(st.viewed_at)}` : !st.exited_at && st.entered_at ? "Ainda não visualizado" : "";
  const files2 = () => { if (pdfs.length) L.push(`Documento(s) anexado(s): ${pdfs.map((f) => esc(f.file_name)).join("; ")}`); };
  const ofs = () => { if (pdfs.length) L.push(`Ofício(s) anexado(s): ${pdfs.map((f) => esc(f.file_name)).join("; ")}`); };
  const fromJur = prev?.holder === "u4", fromDel = prev?.holder === "u3";
  let title = STEP[st.holder];
  if (st.holder === "u1" && st.leg === "ida") {
    L.push(`Protocolo registrado: nº <b>${esc(p.protocol_number)}</b> em ${fmtDay(p.entry_date)}${p.entry_time ? " às " + esc(p.entry_time) : ""}${who(st.author)}`);
    if (p.oficio_number) L.push(`Nº do ofício: ${esc(p.oficio_number)}`);
    L.push(pwl("Assunto adicionado", p.subject));
    L.push(p.description ? pwl("Descrição adicionada", p.description) : "Descrição: não informada");
    files2();
    if (st.exited_at) L.push(`Encaminhado ao Despacho em ${fmt(st.exited_at)}${who(st.author)}`);
  } else if (st.holder === "u2" && st.leg === "ida") {
    if (fromJur) title = "Despacho · a pedido do Jurídico";
    if (st.entered_at) L.push(`Recebido pelo Despacho${fromJur ? " (encaminhado pelo Jurídico)" : ""} em ${fmt(st.entered_at)}`);
    L.push(seen());
    if (st.exited_at) {
      L.push(st.comment ? pwl("Informações e ações realizadas", st.comment) : "Informações e ações realizadas: não registradas");
      files2();
      L.push(st.to_holder === "u4" ? `Devolvido ao Jurídico em ${fmt(st.exited_at)}${who(st.author)}` : `Encaminhado à Deliberação em ${fmt(st.exited_at)}${who(st.author)}`);
    } else if (st.entered_at) L.push("Em andamento no Despacho");
  } else if (st.holder === "u3" && st.leg === "ida") {
    if (fromJur) title = "Deliberação · retorno do Jurídico";
    if (st.entered_at) L.push(`Recebido pela Deliberação${fromJur ? " (retorno do Jurídico)" : ""} em ${fmt(st.entered_at)}`);
    L.push(seen());
    if (st.exited_at) {
      L.push(st.comment ? pwl("Informações e decisões tomadas", st.comment) : "Informações e decisões tomadas: não registradas");
      ofs();
      L.push(st.to_holder === "u4" ? `Encaminhado ao Jurídico (fluxo Jurídico - Administrativo) em ${fmt(st.exited_at)}${who(st.author)}`
        : st.to_holder === "arq" ? `Processo finalizado e arquivado pela Deliberação em ${fmt(st.exited_at)}${who(st.author)}`
        : `Encaminhado ao Protocolo para arquivamento em ${fmt(st.exited_at)}${who(st.author)}`);
    } else if (st.entered_at) L.push("Em andamento na Deliberação");
  } else if (st.holder === "u4" && st.leg === "ida") {
    if (prev?.holder === "u2") title = "Jurídico · retorno do Despacho";
    if (st.entered_at) L.push(`Recebido pelo Jurídico${fromDel ? " (encaminhado pela Deliberação)" : prev?.holder === "u2" ? " (devolvido pelo Despacho)" : ""} em ${fmt(st.entered_at)}`);
    L.push(seen());
    if (st.exited_at) {
      L.push(st.comment ? pwl("Informações e decisões tomadas", st.comment) : "Informações e decisões tomadas: não registradas");
      ofs();
      L.push(st.to_holder === "u2" ? `Encaminhado ao Despacho em ${fmt(st.exited_at)}${who(st.author)}` : `Encaminhado à Deliberação em ${fmt(st.exited_at)}${who(st.author)}`);
    } else if (st.entered_at) L.push("Em andamento no Jurídico");
  } else if (st.holder === "u1" && st.leg === "volta") {
    title = "Protocolo · retorno e arquivamento";
    if (st.entered_at) L.push(`Recebido de volta da Deliberação em ${fmt(st.entered_at)}`);
    L.push(seen());
    if (st.exited_at) {
      L.push(`Processo arquivado em ${fmt(st.exited_at)}${who(st.author)}`);
      if (st.comment) L.push(pwl("Observação do arquivamento", st.comment));
      if (pdfs.length) L.push(`Anexo(s) do arquivamento: ${pdfs.map((f) => esc(f.file_name)).join("; ")}`);
      L.push("Ciclo do histórico encerrado.");
    } else L.push("Aguardando arquivamento pelo Protocolo");
  }
  const done = !!st.exited_at, cur = !done && !!st.entered_at;
  const edit = canEditStep(st) ? `<div class="when noprint"><button type="button" class="btn sec sm" data-es="${st.id}">Editar texto</button></div>` : "";
  return `<li class="${done ? "done" : cur ? "cur" : "wait"}"><span class="dot">${done ? ICON.ok : ""}</span><div><b>${title}${person ? ` · <span class="who2">${esc(person)}</span>` : ""}</b>${L.filter(Boolean).map((l) => `<div class="when">${l}</div>`).join("")}${edit}</div></li>`;
}
const curStep = (st) => !st.recipient_id && (st.leg === "ida" ? ["u1", "u2", "u3", "u4"].includes(st.holder) : st.holder === "u1"); // sem os envios antigos a setores
const histList = (d) => { const list = d.steps.filter(curStep); return `<ol class="stp">${list.map((st, i) => stepLi(st, d.protocol, d.files, d.recipients, list[i - 1])).join("")}${d.protocol.closed_at ? `<li class="done"><span class="dot">${ICON.ok}</span><div><b>Ciclo encerrado (arquivado)</b><div class="when">Processo arquivado em ${fmt(d.protocol.closed_at)}. Não há mais movimentações.</div></div></li>` : ""}</ol>`; };

// ---------- edição controlada: nada é aplicado na hora; o Despacho autoriza ou rejeita
const editNote = `<p class="muted">A edição <b>não é aplicada na hora</b>: ela é enviada ao Despacho, que autoriza ou rejeita. Você recebe o resultado em Notificações.</p>`;
function editProtocolDialog(p) {
  dialog(`<h2>Editar dados do protocolo</h2>${editNote}
    <div class="frow3" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div class="field"><label for="ed-n">Número do protocolo</label><input id="ed-n" maxlength="40" value="${esc(p.protocol_number)}" autocomplete="off"></div><div class="field"><label for="ed-o">Nº do ofício</label><input id="ed-o" maxlength="40" value="${esc(p.oficio_number || "")}" autocomplete="off"></div>
    <div class="field"><label for="ed-d">Data</label><input id="ed-d" type="date" value="${esc(p.entry_date)}"></div><div class="field"><label for="ed-t">Hora</label><input id="ed-t" type="time" value="${esc(p.entry_time || "")}"></div></div>
    <div class="field"><label for="ed-s">Assunto</label><input id="ed-s" maxlength="200" value="${esc(p.subject)}"></div>
    <div class="field"><label for="ed-x">Descrição</label><textarea id="ed-x" maxlength="5000">${esc(p.description)}</textarea></div>
    <div class="field"><label for="ed-r">Motivo da edição (opcional)</label><textarea id="ed-r" maxlength="1000" style="min-height:64px"></textarea></div>`, { ok: "Enviar para autorização", onOk: async (m) => {
    const v = { protocol_number: $("#ed-n", m).value, oficio_number: $("#ed-o", m).value, entry_date: $("#ed-d", m).value, entry_time: $("#ed-t", m).value, subject: $("#ed-s", m).value, description: $("#ed-x", m).value };
    const changes = {};
    for (const k of Object.keys(v)) if (!same(v[k].trim(), String(p[k] ?? "").trim())) changes[k] = v[k];
    if (!Object.keys(changes).length) throw new Error("Nenhuma alteração foi informada");
    await api(`/api/protocols/${p.id}/edits`, { method: "POST", body: { target: "protocol", changes, reason: $("#ed-r", m).value } });
    toast("Edição enviada ao Despacho para autorização");
  } });
}
function editStepDialog(st, pid) {
  dialog(`<h2>Editar texto registrado — ${esc(STEP[st.holder])}</h2>${editNote}
    <div class="field"><label for="es-c">Texto</label><textarea id="es-c" maxlength="5000">${esc(st.comment || "")}</textarea></div>
    <div class="field"><label for="es-r">Motivo da edição (opcional)</label><textarea id="es-r" maxlength="1000" style="min-height:64px"></textarea></div>`, { ok: "Enviar para autorização", onOk: async (m) => {
    const c = $("#es-c", m).value.trim();
    if (same(c, (st.comment || "").trim())) throw new Error("Nenhuma alteração foi informada");
    if (!c && st.holder !== "u1") throw new Error("O texto registrado não pode ficar vazio");
    await api(`/api/protocols/${pid}/edits`, { method: "POST", body: { target: "step", step_id: st.id, changes: { comment: c }, reason: $("#es-r", m).value } });
    toast("Edição enviada ao Despacho para autorização");
  } });
}

const views = {
  async config() {
    const F = { dev: "Dev", user1: "Protocolo", user2: "Despacho", user3: "Deliberação", user4: "Jurídico", nenhuma: "Sem função" }, dev = me.role === "dev";
    const o = dev ? await api("/api/org") : null;
    const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0);
    const szb = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(b % 1073741824 ? 2 : 0).replace(".", ",") + " GB" : mb(b) + " MB");
    const orgPanel = dev ? `<div class="panel"><h2>Organização</h2>
      <div class="field"><label for="on2">Nome da organização</label><input id="on2" value="${esc(o.name)}" maxlength="120"></div>
      <p><button class="btn sec sm" id="osv">Salvar nome</button></p>
      <h2 class="sech">Logotipo</h2>
      <div class="logorow"><img class="logo prev" id="lgp" src="${logoSrc()}" alt="">
        <div><input id="lgf" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml"><div class="note">PNG, JPG, WEBP ou SVG, até 1 MB. Aparece no topo do sistema.</div>
        ${o.has_logo ? `<p><button class="link" id="lgd">Remover logotipo</button></p>` : ""}</div></div>
      <h2 class="sech">Convidar a equipe</h2>
      <p class="muted">Quem criar uma conta e informar este código entra na organização (sem função, até você definir em <a href="#/central/usuarios">Usuários</a>).</p>
      <div class="invite"><code id="inv">${esc(o.invite_code)}</code><button class="btn sec sm" id="invc">Copiar</button><button class="btn sec sm" id="invn">Gerar novo código</button></div>
      <h2 class="sech">Uso</h2>
      <p class="muted">Usuários cadastrados: <b>${o.users}</b></p>
      <div class="usage"><span>Armazenamento: <b>${szb(o.storage_bytes)}</b> de ${szb(o.storage_limit_mb * 1048576)}</span><div class="pbar2"><i style="width:${Math.min(100, (o.storage_bytes / 1048576 / o.storage_limit_mb) * 100)}%"></i></div></div>
      ${o.storage_warn ? `<p class="exwarn">${o.storage_bytes >= o.storage_limit_mb * 1048576 ? "O armazenamento passou de" : "O armazenamento está perto de"} ${szb(o.storage_limit_mb * 1048576)}. É só um aviso: os envios continuam funcionando.</p>` : ""}</div></div>` : "";
    shell(`<h1>Configurações</h1><div class="cfg"><div class="panel"><h2>Meus dados</h2>${profileFields()}${avatarPicker()}<p class="muted">E-mail: ${esc(me.email)}<br>Função: <b>${F[me.funcao] || "Sem função"}</b> (definida pelo administrador)<br>Organização: <b>${esc(org.name)}</b></p><button class="btn" id="sv">Salvar dados</button></div>
      <div class="panel"><h2>Alterar senha</h2><form id="pwf" novalidate><div class="field"><label for="pw0">Senha atual</label><input id="pw0" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="pw1">Nova senha (mínimo 6 caracteres)</label><input id="pw1" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="pw2">Repita a nova senha</label><input id="pw2" type="password" autocomplete="new-password"></div><button class="btn" id="pw">Alterar senha</button></form></div>${orgPanel ? `<div class="wide">${orgPanel}</div>` : ""}</div>`, "c");
    bindAvatarPicker();
    $("#sv").onclick = guard(async () => { await saveProfile(); toast("Dados salvos"); route(); });
    $("#pwf").onsubmit = guard(async (e) => {
      e.preventDefault();
      const a = $("#pw0").value, n = $("#pw1").value;
      if (!a) throw new Error("Digite a sua senha atual.");
      if (n.length < 6) throw new Error("A nova senha precisa ter ao menos 6 caracteres.");
      if (n !== $("#pw2").value) throw new Error("A confirmação não confere com a nova senha.");
      if (n === a) throw new Error("A nova senha deve ser diferente da atual.");
      try { await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, a)); await updatePassword(auth.currentUser, n); }
      catch (err) { throw new Error(authErr(err)); }
      $("#pwf").reset(); toast("Senha alterada com sucesso");
    });
    if (dev) {
      $("#osv").onclick = guard(async () => { const r = await api("/api/org", { method: "PUT", body: { name: $("#on2").value } }); org.name = r.name; toast("Nome salvo"); route(); });
      $("#lgf").onchange = guard(async () => {
        const f = $("#lgf").files[0]; if (!f) return;
        if (f.size > 1048576) { $("#lgf").value = ""; throw new Error("O logotipo deve ter até 1 MB"); }
        await api("/api/org/logo", { method: "PUT", raw: f, headers: { "Content-Type": f.type } });
        org.has_logo = true; await loadLogo(); toast("Logotipo atualizado"); route();
      });
      if ($("#lgd")) $("#lgd").onclick = () => confirmPwd({ title: "Remover logotipo", html: "<p>Remover o logotipo da organização?</p>", ok: "Remover", run: async () => { await api("/api/org/logo", { method: "DELETE" }); org.has_logo = false; await loadLogo(); toast("Logotipo removido"); route(); } });
      $("#invc").onclick = guard(async () => { try { await navigator.clipboard.writeText(o.invite_code); } catch { /* sem permissão */ } toast("Código copiado"); });
      $("#invn").onclick = () => confirmDo("Gerar um novo código? O código atual deixa de funcionar para novos cadastros.", async () => { await api("/api/org/invite", { method: "POST" }); toast("Novo código gerado"); route(); });
    }
  },
  // Histórico interno: todas as movimentações do processo, com o que foi feito em cada etapa. Pode ser impresso.
  async historico(id) {
    if (!id) return staffList("Histórico", "h", "hist");
    const [d, ed] = await Promise.all([api("/api/protocols/" + id + "?h=1"), api(`/api/protocols/${id}/edits`)]), p = d.protocol;
    const edHtml = ed.rows.length ? `<div class="panel"><h2>Alterações autorizadas</h2><ul class="elog">${ed.rows.map((r) => `<li><b>${fmt(r.decided_at)}</b> — solicitada por ${esc(r.requested_by_name)} (${ROLE[r.requested_role] || ""}), autorizada por ${esc(r.decided_by_name)} (Despacho)${chgList(r.changes)}</li>`).join("")}</ul></div>` : "";
    shell(`<div class="hhead"><a class="backbtn noprint" href="#/historico" title="Voltar ao histórico" aria-label="Voltar ao histórico">${ICON.back}</a><div><h1>${esc(p.protocol_number)}${p.subject ? " — " + esc(p.subject) : ""}</h1><p class="muted">${stageChip(p)}${p.jur_phase ? ' <span class="chip u">Fluxo Jurídico - Administrativo</span>' : ""}${p.closed_at ? ` &nbsp; Arquivado em ${fmt(p.closed_at)}` : ""}</p>${p.pending_exec && !p.closed_at ? `<p class="muted">Pendente-Executivo desde ${fmt(p.pending_exec_at)}${p.pending_exec_by ? " · " + esc(p.pending_exec_by) : ""}${p.pending_exec_note ? ": " + esc(p.pending_exec_note) : ""}</p>` : ""}</div><button class="btn sec sm noprint" id="pr" type="button">Imprimir histórico</button></div>
      <div class="printhead"><b>${esc(org.name)}</b><div>Histórico interno de movimentações · Protocolo nº ${esc(p.protocol_number)}</div><small>Impresso em ${fmt(new Date().toISOString())} por ${esc(me.name)}</small></div>
      <div class="hist">${d.steps.some(curStep) ? histList(d) : `<div class="panel empty">Sem movimentações registradas.</div>`}${edHtml}</div>`, "h");
    bindFiles($("main"));
    document.querySelectorAll("[data-es]").forEach((b) => (b.onclick = () => editStepDialog(d.steps.find((x) => x.id == b.dataset.es), p.id)));
    $("#pr").onclick = () => window.print();
    poll();
  },
  // Solicitações de edição (só o Despacho): autorizar ou rejeitar. Nada é aplicado antes da autorização.
  async edicoes() {
    if (me.step !== 2) return (location.hash = "#/central/protocolos");
    shell(`<h1>Solicitações de edição</h1><p class="muted">Nenhuma edição é aplicada na hora: toda solicitação do Protocolo, do Despacho, da Deliberação e do Jurídico fica aqui até você autorizar ou rejeitar. Ao autorizar, a alteração é aplicada e as demais funções recebem um aviso.</p>
      <div class="tabs2" style="max-width:340px"><button type="button" id="et-p" class="on">Pendentes</button><button type="button" id="et-d">Decididas</button></div><div id="eres"></div>`, "ed");
    let tab = "pendente";
    const card = (e) => {
      const pend = e.status === "pendente", lab = (f) => (f === "comment" ? `Texto do ${STEP[e.holder] || "histórico"}` : FIELD_LABEL[f] || f);
      const chip = pend ? '<span class="chip visualizado">Pendente</span>' : e.status === "aprovada" ? '<span class="chip respondido">Autorizada</span>' : '<span class="chip falha">Rejeitada</span>';
      const rows = e.items.map((it) => `<tr><td class="nw">${lab(it.field)}</td><td class="pw">${fmtVal(it.field, pend ? it.current : it.from)}${pend && !same(it.current, it.from) ? '<div class="exwarn">Este valor mudou desde a solicitação.</div>' : ""}</td><td class="pw">${fmtVal(it.field, it.to)}</td></tr>`).join("");
      return `<div class="panel edit"><div class="ehead"><div><b class="num">${esc(e.protocol_number)}</b>${e.subject ? " — " + esc(e.subject) : ""}<div class="muted">Solicitado por <b>${esc(e.requested_by_name)}</b> (${ROLE[e.requested_role] || ""}) em ${fmt(e.requested_at)}${e.mine ? " · por você" : ""}</div></div>${chip}</div>
        ${e.reason ? `<p class="pw"><b>Motivo informado:</b> ${esc(e.reason)}</p>` : ""}
        <div class="wrap"><table class="etab"><tr><th>Campo</th><th>${pend ? "Valor atual" : "Antes"}</th><th>Proposto</th></tr>${rows}</table></div>
        ${pend ? `<div class="acts2"><button class="btn sm" data-ap="${e.id}">Autorizar</button><button class="btn sec sm" data-rj="${e.id}">Rejeitar</button><a class="btn sec sm" style="text-decoration:none" href="#/protocolo/${e.protocol_id}">Abrir protocolo</a></div>`
          : `<p class="muted">${e.status === "aprovada" ? "Autorizada" : "Rejeitada"} por <b>${esc(e.decided_by_name || "—")}</b> em ${fmt(e.decided_at)}${e.decision_note ? ` · Motivo: <span class="pw">${esc(e.decision_note)}</span>` : ""}</p>`}</div>`;
    };
    const load = guard(async () => {
      const { rows } = await api("/api/edits?status=" + (tab === "pendente" ? "pendente" : "decididas"));
      $("#eres").innerHTML = rows.map(card).join("") || `<div class="panel empty">${tab === "pendente" ? "Nenhuma solicitação aguardando decisão." : "Nenhuma solicitação decidida ainda."}</div>`;
      document.querySelectorAll("[data-ap]").forEach((b) => (b.onclick = () => confirmDo("Autorizar esta alteração? Ela será aplicada agora e as demais funções serão avisadas.", async () => {
        await api(`/api/edits/${b.dataset.ap}/approve`, { method: "POST", body: {} }); toast("Alteração autorizada e aplicada"); poll(); load();
      })));
      document.querySelectorAll("[data-rj]").forEach((b) => (b.onclick = () => dialog(`<h2>Rejeitar solicitação</h2><p class="muted">A alteração não será aplicada. Quem pediu recebe um aviso.</p><div class="field"><label for="rj-n">Motivo (opcional)</label><textarea id="rj-n" maxlength="1000"></textarea></div>`, { ok: "Rejeitar", onOk: async (m) => {
        await api(`/api/edits/${b.dataset.rj}/reject`, { method: "POST", body: { note: $("#rj-n", m).value } }); toast("Solicitação rejeitada"); poll(); load();
      } })));
    });
    const setTab = (t) => { tab = t; $("#et-p").classList.toggle("on", t === "pendente"); $("#et-d").classList.toggle("on", t !== "pendente"); load(); };
    $("#et-p").onclick = () => setTab("pendente"); $("#et-d").onclick = () => setTab("decididas");
    load(); poll();
  },
  // Notificações: novas solicitações (Despacho) e alterações realizadas (demais funções).
  async notificacoes() {
    if (me.role === "dev") return (location.hash = "#/central/usuarios");
    const { rows } = await api("/api/notifications/list");
    const link = (r) => (r.kind === "edit_request" ? (me.step === 2 ? `<a href="#/edicoes">Ver solicitação</a>` : "") : r.protocol_id ? `<a href="#/protocolo/${r.protocol_id}">Abrir protocolo</a>` : "");
    shell(`<h1>Notificações</h1><p class="muted">${me.step === 2 ? "Novas solicitações de edição e o resultado das decisões aparecem aqui." : "Avisos sobre as alterações realizadas nos protocolos. Toda edição só é aplicada depois que o Despacho autoriza."}</p>
      ${rows.map((r) => `<div class="panel nitem ${r.read_at ? "" : "unread"}"><div class="muted">${fmt(r.created_at)}${r.read_at ? "" : ' &nbsp;<span class="newb">Nova</span>'}</div><p class="pw">${esc(r.message)}</p>${r.kind === "edit_applied" && r.changes ? chgList(r.changes) : ""}${link(r)}</div>`).join("") || `<div class="panel empty">Nenhuma notificação.</div>`}`, "nt");
    if (rows.some((r) => !r.read_at)) { try { await api("/api/notifications/read", { method: "POST", quiet: true }); } catch {} poll(); }
  },
  async protocolos() { await staffList("Protocolos", "l", "prot"); },
  // Novo protocolo: exclusivo do Protocolo. Sobe o PDF, registra protocolo e data e encaminha ao Despacho.
  async novo() {
    shell(`<h1>Novo protocolo</h1><form class="panel" id="f"><div class="frow3"><div class="field"><label for="pn">Número do protocolo</label><input id="pn" required maxlength="40" autocomplete="off" placeholder="123/2026"></div><div class="field"><label for="po">Nº do ofício</label><input id="po" maxlength="40" autocomplete="off" placeholder="Ex.: 45/2026"></div><div class="field"><label for="pd">Data</label><input id="pd" type="date" required value="${today()}"></div><div class="field"><label for="pt">Hora</label><input id="pt" type="time" required value="${new Date().toTimeString().slice(0, 5)}"></div></div><div class="field"><label for="s">Assunto</label><input id="s" required maxlength="200"></div>
    <div class="field"><label for="d">Descrição</label><textarea id="d" maxlength="5000"></textarea></div>
    ${pdfField("a", "PDF do documento (pode anexar mais de um)", { multiple: true, required: true })}
    <p class="muted">Ao enviar, o documento é encaminhado ao Despacho. Os arquivos ficam guardados na nuvem e acompanham o processo até o arquivamento.</p>
    <button class="btn">Enviar ao Despacho</button></form>`, "n");
    const clr = keepDraft($("#f"), "novo");
    $("#f").onsubmit = guard(async (e) => {
      e.preventDefault();
      confirmDo("Encaminhar este protocolo ao Despacho? Essa ação não pode ser desfeita.", async () => {
        const pdfs = await uploadFiles($("#a"));
        if (!pdfs.length) throw new Error("Anexe o PDF do documento");
        const r = await api("/api/protocols", { method: "POST", body: { protocol_number: $("#pn").value, entry_date: $("#pd").value, entry_time: $("#pt").value, oficio_number: $("#po").value, subject: $("#s").value, description: $("#d").value, file_ids: pdfs } });
        clr(); toast("Protocolo enviado ao Despacho: " + r.protocol_number); location.hash = "#/central/protocolos";
      });
    });
  },
  // Arquivamento: processos que voltaram da Deliberação ao Protocolo. Arquivar encerra o ciclo do histórico.
  async arquivamento() { await staffList("Arquivamento", "arq", "arq"); },
  async usuarios() {
    if (me.role !== "dev") return (location.hash = "#/central/protocolos");
    const users = await api("/api/users");
    const F = { dev: "Dev", user1: "Protocolo", user2: "Despacho", user3: "Deliberação", user4: "Jurídico", nenhuma: "Sem função" };
    shell(`<h1>Usuários</h1><p class="muted">Cada pessoa se cadastra com e-mail e senha e entra na organização com o código de convite (veja em Configurações), ficando <b>sem função</b>. Aqui você define Protocolo, Despacho, Deliberação ou Jurídico e bloqueia acessos. Só existe um Dev: quem fez o primeiro acesso. Quem mudar de função precisa atualizar a página.</p>
    <div class="wrap"><table><tr><th>Nome</th><th>E-mail</th><th>Função</th><th>Acesso</th><th></th></tr>${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${F[u.funcao] || "Sem função"}</td><td>${u.active ? "Ativo" : "Bloqueado"}</td><td class="nw"><button class="btn sec sm" data-u="${u.id}">Editar</button>${u.id !== me.id ? ` <button class="btn sec sm" data-del="${u.id}">Excluir</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nenhum usuário.</td></tr>`}</table></div>`, "u");
    document.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
      const u = users.find((x) => x.id == b.dataset.del);
      confirmPwd({ title: "Excluir usuário", html: `<p>Excluir o usuário <b>${esc(u.name)}</b>? Se ele tiver movimentações no histórico, a exclusão será recusada (nesse caso, bloqueie o acesso).</p>`, run: async () => { await api("/api/users/" + u.id, { method: "DELETE" }); toast("Usuário excluído"); route(); } });
    }));
    document.querySelectorAll("[data-u]").forEach((b) => (b.onclick = () => {
      const u = users.find((x) => x.id == b.dataset.u), self = u.id === me.id;
      dialog(`<h2>${esc(u.name)}</h2><div class="field"><label for="ust">Função</label><select id="ust" ${self ? "disabled" : ""}><option value="nenhuma">Sem função</option>${[["user1", "Protocolo — registra protocolos e arquiva os processos"], ["user2", "Despacho — registra informações e ações e encaminha à Deliberação"], ["user3", "Deliberação — registra informações e decisões; encaminha ao Protocolo ou ao Jurídico"], ["user4", "Jurídico — recebe da Deliberação, encaminha ao Despacho e devolve à Deliberação"], ["dev", "Dev — acesso total (único)"]].filter(([v]) => v !== "dev" || u.funcao === "dev").map(([v, t]) => `<option value="${v}" ${u.funcao === v ? "selected" : ""}>${t}</option>`).join("")}</select></div><label class="checks"><span><input type="checkbox" id="ua" ${u.active ? "checked" : ""}> Acesso ao sistema ativo</span></label>`, { ok: "Salvar", onOk: async () => {
        await api("/api/users/" + u.id, { method: "PUT", body: { active: $("#ua").checked, role: $("#ust").value } });
        toast("Alterações salvas. A pessoa precisa atualizar a página."); route();
      } });
    }));
  },
  // Dev: limpeza de dados (ações permanentes).
  async dev() {
    if (me.role !== "dev") return (location.hash = "#/central/protocolos");
    const ops = [["usuarios", "Apagar todos os usuários (menos o seu)"], ["tudo", "Apagar tudo: protocolos e usuários (menos o seu)"]];
    const F = { dev: "Dev", user1: "Protocolo", user2: "Despacho", user3: "Deliberação", user4: "Jurídico", nenhuma: "Sem função" };
    const wusers = await api("/api/users");
    shell(`<h1>Dev · Backup e limpeza de dados</h1>
    <div class="panel"><h2>Backup dos dados do sistema</h2><p class="muted">Baixa um arquivo (.json) com usuários, protocolos, andamentos (histórico) e a lista de arquivos. Os PDFs em si ficam guardados na nuvem (R2) e não vão dentro do arquivo. O arquivo tem dados pessoais: guarde em local seguro. Faça o backup antes de apagar qualquer coisa.</p>
      <div class="drow"><span id="bkinfo" class="muted"></span><button class="btn" id="bk">Baixar backup</button></div></div>
    <div class="panel"><h2>Importar dados exportados</h2><p class="muted">Escolha um arquivo de backup (.json) gerado nesta tela. A importação só acrescenta: nada do que já existe é apagado ou alterado, e protocolos com número já existente são ignorados. Os PDFs não vão dentro do backup: os arquivos importados só abrem se ainda estiverem guardados na nuvem.</p>
      <label class="chk"><input type="checkbox" id="imu" checked> Importar também usuários e funções</label>
      <div class="drow"><input type="file" id="imf" accept=".json,application/json"><button class="btn" id="imgo" disabled>Importar</button></div></div>
    <p class="muted">Ações permanentes e sem volta. Para confirmar, digite APAGAR e a senha do seu e-mail. Usuários apagados podem se cadastrar de novo; para remover também a conta de login, apague-a no Firebase (Authentication → Users). Excluir um protocolo isolado: use a busca por número acima ou o botão na tela do próprio protocolo.</p>
    <div class="panel"><h2>Excluir um protocolo pelo número</h2><p class="muted">Busque o número e exclua o protocolo, com os arquivos e o histórico. A senha do seu e-mail é pedida para confirmar.</p>
      <form id="sf" class="drow"><input id="sn" maxlength="40" autocomplete="off" placeholder="Ex.: 123/2026" aria-label="Número do protocolo"><button class="btn sec sm">Buscar</button></form><div id="sres"></div></div>
    <div class="panel"><h2>Apagar protocolos (com arquivos e históricos)</h2>
      <div class="frow3" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="field"><label for="wy">Ano</label><select id="wy"><option value="">Todos</option></select></div>
      <div class="field"><label for="wm">Mês</label><select id="wm"><option value="">Todos</option>${["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"].map((m, i) => `<option value="${String(i + 1).padStart(2, "0")}">${m}</option>`).join("")}</select></div>
      <div class="field"><label for="wu">Usuário (que criou ou atuou)</label><select id="wu"><option value="">Todos</option>${wusers.map((u) => `<option value="${u.id}">${esc(u.name)} · ${F[u.funcao] || "Sem função"}</option>`).join("")}</select></div></div>
      <div class="drow"><span id="wcount" class="muted">Contando…</span><button class="btn sec sm" id="wgo" disabled>Apagar protocolos</button></div></div>
    <div class="panel">${ops.map(([k, t]) => `<div class="drow"><span>${t}</span><button class="btn sec sm" data-w="${k}">Apagar</button></div>`).join("")}</div>`, "d");
    $("#bk").onclick = guard(async () => {
      const b = await api("/api/dev/backup", { blob: true }), d = JSON.parse(await b.text()), t = new Date(), p = (n) => String(n).padStart(2, "0");
      const name = `protoweb-backup-${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}.json`;
      const url = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" })), a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      $("#bkinfo").textContent = `Backup de ${fmt(d.gerado_em)}: ${d.totais.protocolos} protocolo(s), ${d.totais.usuarios} usuário(s), ${d.totais.arquivos} arquivo(s).`;
      toast("Backup baixado");
    });
    let imData = null;
    $("#imf").onchange = guard(async (e) => {
      imData = null; $("#imgo").disabled = true;
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 25 * 1048576) throw new Error("Arquivo grande demais (máximo 25 MB).");
      try { imData = JSON.parse(await f.text()); } catch { throw new Error("O arquivo não é um JSON válido."); }
      if (!imData || imData.sistema !== "ProtoWeb") { imData = null; throw new Error("Este não é um arquivo de backup do ProtoWeb."); }
      $("#imgo").disabled = false;
    });
    $("#imgo").onclick = guard(async () => {
      if (!imData) return;
      const body = { data: imData, users: $("#imu").checked };
      const r = await api("/api/dev/import", { method: "POST", body: { ...body, dry: true } });
      const li = (n, o) => (o.novos || o.existentes || o.ignorados ? `<li>${n}: <b>${o.novos}</b> a importar${o.existentes ? `, ${o.existentes} já existem` : ""}${o.ignorados ? `, ${o.ignorados} ignorado(s)` : ""}</li>` : "");
      dialog(`<h2>Importar backup de ${fmt(imData.gerado_em)}</h2><ul>${li("Protocolos", r.protocolos)}${li("Contatos", r.contatos)}${li("Usuários", r.usuarios)}${li("Andamentos", r.etapas)}${li("Setores", r.destinatarios)}${li("Arquivos (registros)", r.arquivos)}${li("Envios", r.envios)}</ul><p class="muted">Nada do que já existe será apagado ou alterado.</p>`, { ok: "Importar", onOk: async () => {
        await api("/api/dev/import", { method: "POST", body }); toast("Dados importados"); route();
      } });
    });
    const filt = () => ({ year: $("#wy").value, month: $("#wm").value, user_id: $("#wu").value });
    const count = guard(async () => {
      const r = await api("/api/dev/wipe", { method: "POST", body: { scope: "protocolos", dry: true, ...filt() } });
      if (!$("#wy").dataset.ok) { $("#wy").dataset.ok = 1; r.years.forEach((y) => $("#wy").insertAdjacentHTML("beforeend", `<option>${y}</option>`)); }
      $("#wcount").textContent = r.count ? `${r.count} protocolo(s) serão apagados.` : "Nenhum protocolo com esse filtro."; $("#wgo").disabled = !r.count;
    });
    ["wy", "wm", "wu"].forEach((id) => ($("#" + id).onchange = count)); count();
    $("#wgo").onclick = () => confirmPwd({ title: "Apagar protocolos", html: `<p>${esc($("#wcount").textContent)} Essa ação não pode ser desfeita. Digite <b>APAGAR</b> e a sua senha para confirmar.</p><div class="field"><input id="wc" autocomplete="off" placeholder="APAGAR"></div>`, ok: "Apagar definitivamente",
      pre: (m) => { if ($("#wc", m).value.trim() !== "APAGAR") throw new Error("Digite APAGAR para confirmar"); },
      run: async () => { await api("/api/dev/wipe", { method: "POST", body: { scope: "protocolos", confirm: "APAGAR", ...filt() } }); toast("Protocolos apagados"); route(); } });
    document.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.w, t = ops.find((o) => o[0] === k)[1];
      confirmPwd({ title: t, html: `<p>Essa ação não pode ser desfeita. Digite <b>APAGAR</b> e a sua senha para confirmar.</p><div class="field"><input id="wc" autocomplete="off" placeholder="APAGAR"></div>`, ok: "Apagar definitivamente",
        pre: (m) => { if ($("#wc", m).value.trim() !== "APAGAR") throw new Error("Digite APAGAR para confirmar"); },
        run: async () => { await api("/api/dev/wipe", { method: "POST", body: { scope: k, confirm: "APAGAR" } }); toast("Dados apagados"); route(); } });
    }));
    // Excluir um protocolo isolado: busca pelo número e confirma com a senha.
    const sres = $("#sres");
    keepDraft($("#sf"), "dev-busca");
    $("#sf").onsubmit = guard(async (e) => {
      e.preventDefault();
      const q = $("#sn").value.trim();
      if (!q) throw new Error("Digite o número do protocolo");
      const r = await api("/api/dev/protocols?number=" + encodeURIComponent(q));
      sres.innerHTML = r.rows.length ? `<div class="wrap"><table><tr><th>Número</th><th>Assunto</th><th>Data</th><th>Situação</th><th></th></tr>${r.rows.map((x) => `<tr><td>${esc(x.protocol_number)}</td><td>${esc(x.subject)}</td><td>${fmtDay(x.entry_date)}</td><td>${stageChip(x)}</td><td class="nw"><button type="button" class="btn sec sm" data-dp="${x.id}">Excluir</button></td></tr>`).join("")}</table></div>` : `<p class="muted">Nenhum protocolo com esse número.</p>`;
      sres.querySelectorAll("[data-dp]").forEach((b) => (b.onclick = () => {
        const x = r.rows.find((y) => y.id == b.dataset.dp);
        confirmPwd({ title: "Excluir protocolo", html: `<p>Excluir o protocolo <b>${esc(x.protocol_number)}</b>${x.subject ? " — " + esc(x.subject) : ""}, com ${x.files} arquivo(s) e todo o histórico? Não dá para desfazer.</p>`, run: async () => {
          await api("/api/protocols/" + x.id, { method: "DELETE" }); toast("Protocolo excluído"); $("#sf").requestSubmit();
        } });
      }));
    });
  },
  // Painel do protocolo: dados, documentos e a ação da etapa (Despacho, Deliberação, Jurídico ou arquivamento).
  async protocolo(pid) {
    const d = await api("/api/protocols/" + pid), { protocol: p, steps } = d, files = d.files.filter((f) => !f.recipient_id), dev = me.role === "dev";
    const s = me.step || (dev ? ({ u2: 2, u3: 3, u4: 4, sector: 1 })[p.stage] || 0 : 0), open = !p.closed_at, ph = p.jur_phase || 0;
    const archSteps = new Set(steps.filter((x) => !x.recipient_id && x.holder === "u1" && x.leg === "volta").map((x) => x.id)), arqFiles = files.filter((f) => f.holder === "u1" && archSteps.has(f.step_id));
    const pdfs = files.filter((f) => f.mime_type === "application/pdf" && !["u3", "u4"].includes(f.holder) && !arqFiles.includes(f)), oficios = files.filter((f) => f.holder === "u3"), juridico = files.filter((f) => f.holder === "u4");
    const prev = steps.filter((x) => !x.recipient_id && x.leg === "ida" && x.exited_at).pop();
    const recv = prev ? "Recebido " + ({ u1: "do Protocolo", u2: "do Despacho", u3: "da Deliberação", u4: "do Jurídico" })[prev.holder] : "Recebido de";
    const area = (id, label, ph2) => `<div class="field"><label for="${id}">${label}</label><textarea id="${id}" required maxlength="5000" placeholder="${ph2}"></textarea></div>`;
    const ofic = pdfField("of", "Ofício (PDF, opcional) — fica anexado ao processo, junto com os demais arquivos", { multiple: true });
    let act = "";
    if (open && p.stage === "u2" && s === 2) {
      const back = ph === 2; // Despacho a pedido do Jurídico: devolve ao Jurídico
      act = `<div class="panel act"><h2>Despacho — registrar e ${back ? "devolver ao Jurídico" : "encaminhar à Deliberação"}</h2>${prevBox(prev, recv)}<form id="ff">${area("fd", "Informações e ações realizadas", "Descreva o que foi analisado e as ações realizadas no Despacho.")}<button class="btn">${back ? "Devolver ao Jurídico" : "Encaminhar à Deliberação"}</button></form></div>`;
    } else if (open && p.stage === "u3" && s === 3) {
      const dest = `<div class="field dest"><span class="dlab">Encaminhamento</span>
        <label><input type="radio" name="dest" value="protocolo" checked><span><b>Protocolo</b> — o processo volta ao Protocolo para ser arquivado</span></label>
        <label><input type="radio" name="dest" value="juridico"><span><b>Jurídico</b> — fluxo Jurídico - Administrativo: segue ao Jurídico, depois ao Despacho, volta ao Jurídico e retorna à Deliberação</span></label>
        ${ph === 4 ? `<label><input type="radio" name="dest" value="arquivar"><span><b>Finalizar e arquivar</b> — a Deliberação encerra o processo, sem passar pelo Protocolo</span></label>` : ""}</div>`;
      const pend = p.pending_exec ? `<div class="pendbox"><b>Pendente-Executivo</b> desde ${fmt(p.pending_exec_at)}${p.pending_exec_by ? " · " + esc(p.pending_exec_by) : ""}${p.pending_exec_note ? `<div class="pw">${esc(p.pending_exec_note)}</div>` : ""}<p class="muted">O processo segue na Deliberação, sinalizado como aguardando uma tratativa externa. Para encaminhar, retome o fluxo.</p><button type="button" class="btn sec sm" id="pend-off">Retomar fluxo</button></div>`
        : `<div class="pendbox off"><button type="button" class="btn sec sm" id="pend-on">Marcar como Pendente-Executivo</button><span class="muted"> Use quando a operação depender de uma resolução externa. Só altera o status; nada do que já foi feito é perdido.</span></div>`;
      act = `<div class="panel act"><h2>Deliberação — registrar e encaminhar</h2>${prevBox(prev, recv)}${pend}<form id="ff">${area("fd", "Informações e decisões tomadas", "Descreva as informações e as decisões tomadas na Deliberação.")}${ofic}${waSection("wa")}${dest}<button class="btn">Encaminhar</button></form></div>`;
    } else if (open && p.stage === "u4" && s === 4) {
      // Jurídico: mesmo layout da Deliberação, sem o campo de WhatsApp
      const toDesp = ph === 1;
      act = `<div class="panel act"><h2>Jurídico — registrar e encaminhar ${toDesp ? "ao Despacho" : "à Deliberação"}</h2>${prevBox(prev, recv)}<form id="ff">${area("fd", "Informações e decisões tomadas", "Descreva as informações e as decisões tomadas no Jurídico.")}${ofic}<p class="muted">${toDesp ? "Ao encaminhar, o processo segue para o Despacho e depois retorna ao Jurídico." : "Ao encaminhar, o processo retorna à Deliberação."}</p><button class="btn">${toDesp ? "Encaminhar ao Despacho" : "Encaminhar à Deliberação"}</button></form></div>`;
    } else if (open && p.stage === "sector" && s === 1) act = `<div class="panel act"><h2>Arquivamento</h2>${prevBox(prev, "Recebido da Deliberação")}<form id="af"><div class="field"><label for="ac">Observação do arquivamento (opcional)</label><textarea id="ac" maxlength="5000"></textarea></div>${archFileField("ax")}<p class="muted">Ao arquivar, o ciclo do histórico é encerrado e não pode ser reaberto.</p><button class="btn">Arquivar processo</button></form></div>`;
    shell(`<p><a class="backbtn" href="#/central/protocolos" title="Voltar à lista" aria-label="Voltar à lista">${ICON.back}</a></p><h1>${esc(p.protocol_number)}${p.subject ? " — " + esc(p.subject) : ""}</h1>
    <div class="panel"><p><b>Ato administrativo nº ${esc(p.protocol_number)}</b> &nbsp; ${stageChip(p)}${ph ? ' <span class="chip u">Fluxo Jurídico - Administrativo</span>' : ""}</p>${p.closed_at ? `<p class="exwarn ok">Processo arquivado em ${fmt(p.closed_at)}. O ciclo do histórico está encerrado.</p>` : ""}<p class="muted">Protocolado em ${fmtDay(p.entry_date)}${p.entry_time ? " às " + esc(p.entry_time) : ""}${p.oficio_number ? " · Ofício nº " + esc(p.oficio_number) : ""}</p><p class="pw">${esc(p.description)}</p>${p.review_description ? `<h3 class="sech">Informações e ações do Despacho</h3><p class="pw">${esc(p.review_description)}</p>` : ""}<h2 class="sech">Documento e anexos</h2>${fileList(pdfs) || '<p class="muted">Sem arquivos.</p>'}${oficios.length ? `<h3 class="sech">Ofício da Deliberação</h3>${fileList(oficios)}` : ""}${juridico.length ? `<h3 class="sech">Documentos do Jurídico</h3>${fileList(juridico)}` : ""}${arqFiles.length ? `<h3 class="sech">Anexos do arquivamento</h3>${fileList(arqFiles)}` : ""}<p><a class="btn sec sm" style="text-decoration:none" href="#/historico/${p.id}">Ver histórico de movimentações</a> ${me.step ? `<button class="btn sec sm" id="ep">Editar dados</button>` : ""} ${dev ? `<button class="btn sec sm" id="dp">Excluir protocolo</button>` : ""}</p></div>
    ${act}`, "l");
    bindFiles($("main")); poll();
    if ($("#ep")) $("#ep").onclick = () => editProtocolDialog(p);
    if ($("#pend-on")) $("#pend-on").onclick = () => dialog(`<h2>Marcar como Pendente-Executivo</h2><p class="muted">O processo continua na Deliberação e nada é cancelado. Os demais envolvidos passam a ver que ele aguarda uma tratativa externa.</p><div class="field"><label for="pe-n">O que está pendente? (opcional)</label><textarea id="pe-n" maxlength="1000" style="min-height:80px"></textarea></div>`, { ok: "Marcar como pendente", onOk: async (m) => {
      await api(`/api/protocols/${pid}/pending`, { method: "POST", body: { pending: true, note: $("#pe-n", m).value } }); toast("Status alterado para Pendente-Executivo"); route();
    } });
    if ($("#pend-off")) $("#pend-off").onclick = () => confirmDo("Retomar o fluxo? O status Pendente-Executivo será removido.", async () => {
      await api(`/api/protocols/${pid}/pending`, { method: "POST", body: { pending: false } }); toast("Fluxo retomado"); route();
    });
    if ($("#dp")) $("#dp").onclick = () => confirmPwd({ title: "Excluir protocolo", html: `<p>Excluir o protocolo <b>${esc(p.protocol_number)}</b>, os arquivos e o histórico definitivamente? Não dá para desfazer.</p>`, run: async () => { await api("/api/protocols/" + pid, { method: "DELETE" }); toast("Protocolo excluído"); location.hash = "#/central/protocolos"; } });
    const subj = p.subject ? " — " + p.subject : "";
    clearDraft = $("#ff") ? keepDraft($("#ff"), "p" + pid) : $("#af") ? keepDraft($("#af"), "a" + pid) : () => {};
    if ($("#ff")) $("#ff").onsubmit = guard(async (e) => {
      e.preventDefault();
      const txt = $("#fd").value.trim();
      if (p.pending_exec) throw new Error("O processo está Pendente-Executivo. Retome o fluxo antes de encaminhar");
      if (!txt) throw new Error(s === 2 ? "Descreva as informações e ações realizadas" : "Descreva as informações e decisões tomadas");
      const to = s === 3 ? ($("input[name=dest]:checked")?.value || "protocolo") : null;
      const wa = s === 3 ? waRead("wa", `Protocolo nº ${p.protocol_number}${subj} ${to === "arquivar" ? "foi finalizado e arquivado." : to === "juridico" ? "foi encaminhado ao Jurídico." : "foi encaminhado ao Protocolo para arquivamento."} ${org.name}`) : null; // WhatsApp: só na Deliberação
      const ask = s === 2 ? (ph === 2 ? "Devolver ao Jurídico?" : "Encaminhar à Deliberação?")
        : s === 4 ? (ph === 1 ? "Encaminhar ao Despacho?" : "Encaminhar à Deliberação?")
        : to === "juridico" ? "Encaminhar ao Jurídico (fluxo Jurídico - Administrativo)?" : to === "arquivar" ? "Finalizar e arquivar este processo? O ciclo do histórico será encerrado e não poderá ser reaberto." : "Encaminhar ao Protocolo para arquivamento?";
      const done = s === 2 ? (ph === 2 ? "Devolvido ao Jurídico" : "Encaminhado à Deliberação") : s === 4 ? (ph === 1 ? "Encaminhado ao Despacho" : "Encaminhado à Deliberação") : to === "juridico" ? "Encaminhado ao Jurídico" : to === "arquivar" ? "Processo arquivado" : "Encaminhado ao Protocolo";
      confirmDo(ask + (to === "arquivar" ? "" : " Essa ação não pode ser desfeita."), async () => {
        const file_ids = s === 3 || s === 4 ? await uploadFiles($("#of")) : [];
        await api(`/api/protocols/${pid}/forward`, { method: "POST", body: { description: txt, file_ids, to } });
        clearDraft();
        poll(); toast(done); location.hash = "#/central/protocolos";
        if (wa) offerWhatsApp(wa);
      });
    });
    if ($("#af")) $("#af").onsubmit = guard(async (e) => {
      e.preventDefault();
      confirmDo("Arquivar este processo? O ciclo do histórico será encerrado e não poderá ser reaberto.", async () => {
        const file_ids = await uploadFiles($("#ax"));
        await api(`/api/protocols/${pid}/archive`, { method: "POST", body: { comment: $("#ac").value, file_ids } });
        clearDraft(); poll(); toast("Processo arquivado"); route();
      });
    });
  },
};

// Lista de protocolos. mode: "prot" (Protocolos), "hist" (Histórico) ou "arq" (Arquivamento).
function archiveDialog(r, done) {
  const m = dialog(`<h2>Arquivar ${esc(r.protocol_number)}</h2><p class="muted">O processo será arquivado e o ciclo do histórico será encerrado. Essa ação não pode ser desfeita.</p><div class="field"><label for="ac2">Observação do arquivamento (opcional)</label><textarea id="ac2" maxlength="5000"></textarea></div>${archFileField("ax2")}`, { ok: "Arquivar", onOk: async () => {
    const file_ids = await uploadFiles($("#ax2", m));
    await api(`/api/protocols/${r.pid}/archive`, { method: "POST", body: { comment: $("#ac2", m).value, file_ids } });
    clr(); toast("Processo arquivado"); poll(); done();
  } });
  const clr = keepDraft(m, "arq" + r.pid);
}
async function staffList(title, active, mode = "prot") {
  const arq = mode === "arq", hist = mode === "hist";
  const ETAPAS = arq ? [["back", "Aguardando arquivamento"], ["done", "Arquivados"]] : [["mine", "Aguardando minha ação"], ["u2", "No Despacho"], ["u3", "Na Deliberação"], ["u4", "No Jurídico"], ["back", "Aguardando arquivamento"], ["done", "Arquivados"]];
  shell(`<h1>${title}</h1>${arq ? `<p class="muted">Processos que voltaram da Deliberação ao Protocolo. Ao arquivar, o ciclo do histórico é encerrado.</p>` : ""}<form class="panel filters c" id="ff"><div><label for="q">Número ou assunto</label><input id="q"></div>
    <div><label for="et">Etapa</label><select id="et">${arq ? "" : '<option value="">Todas</option>'}${ETAPAS.filter((e) => e[0] !== "mine" || me.step).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label for="fr">De</label><input id="fr" type="date"></div><div><label for="to">Até</label><input id="to" type="date"></div>
    <div><label for="od">Ordenar por data</label><select id="od"><option value="desc">Decrescente (mais recentes)</option><option value="asc">Crescente (mais antigos)</option></select></div><button class="btn">Pesquisar</button></form><div id="res"></div>`, active);
  const load = guard(async (page = 1) => {
    const q = new URLSearchParams({ q: $("#q").value, etapa: $("#et").value, from: $("#fr").value, to: $("#to").value, order: $("#od").value, page });
    const { rows, total, pages, page: cur } = await api("/api/protocols?" + q);
    const pager = total > 50 ? `<div class="pager"><button class="btn sec sm" data-pg="${cur - 1}" ${cur <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${cur} de ${pages} · ${total} protocolos</span><button class="btn sec sm" data-pg="${cur + 1}" ${cur >= pages ? "disabled" : ""}>Próxima</button></div>` : "";
    $("#res").innerHTML = `<div class="wrap"><table><tr><th>Ato (nº do protocolo)</th><th>Assunto</th><th>Entrada</th><th>Situação</th><th></th></tr>${rows.map((r) => `<tr class="${r.mine ? "new" : ""}"><td class="num">${esc(r.protocol_number)}${r.mine ? `<br><span class="newb">Aguardando você</span>` : ""}</td><td class="subj">${esc(r.subject) || "—"}</td><td class="nw">${fmtDay(r.entry_date)}</td><td>${stageChip(r)}</td><td class="nw">${arq && !r.closed_at ? `<button class="btn sm" data-ar="${r.pid}">Arquivar</button> ` : ""}<a class="btn sec sm" style="text-decoration:none" href="#/${hist ? "historico" : "protocolo"}/${r.pid}">${hist ? "Ver histórico" : "Abrir"}</a></td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nenhum protocolo encontrado.</td></tr>`}</table></div>${pager}`;
    document.querySelectorAll("[data-pg]").forEach((b) => (b.onclick = () => { load(+b.dataset.pg); window.scrollTo({ top: 0 }); }));
    document.querySelectorAll("[data-ar]").forEach((b) => (b.onclick = () => archiveDialog(rows.find((x) => x.pid == b.dataset.ar), () => load(cur))));
  });
  keepDraft($("#ff"), "lista-" + mode);
  $("#ff").onsubmit = (e) => { e.preventDefault(); load(1); };
  $("#od").onchange = () => load(1);
  load();
}

async function route() {
  if (!me || !staff()) return;
  routeGen++;
  const h = location.hash.replace(/^#\//, "").split("/"), home = me.role === "dev" ? "#/central/usuarios" : "#/central/protocolos";
  try {
    if (!h[0]) return (location.hash = home);
    let name = h[0], arg = h[1];
    if (name === "central") { name = ["protocolos", "novo", "arquivamento", "usuarios", "dev"].includes(h[1]) ? h[1] : (me.role === "dev" ? "usuarios" : "protocolos"); arg = undefined; }
    if ((name === "usuarios" || name === "dev") && me.role !== "dev") return (location.hash = home);
    if (me.role === "dev" && (name === "historico" || name === "arquivamento" || name === "protocolos" || name === "edicoes" || name === "notificacoes")) return (location.hash = home);
    if (name === "edicoes" && me.step !== 2) return (location.hash = home);
    if (name === "arquivamento" && me.step !== 1) return (location.hash = home);
    if (name === "novo" && !canNew()) return (location.hash = home);
    if (!views[name]) return (location.hash = home);
    await views[name](arg);
  } catch (e) {
    if (e.stale) return;
    toast(e.message, true);
    if (h[0] === "protocolo" || !$("#app").querySelector(".shell")) location.hash = home;
  }
}
addEventListener("hashchange", route);
addEventListener("hashchange", revokePv);

// Conta criada mas ainda sem função: aguarda o dev definir (Protocolo, Despacho ou Deliberação).
function noRoleView() {
  clearInterval(timer);
  $("#app").innerHTML = `<div class="login"><div class="panel"><img class="mark" src="protoweb.svg" alt="" width="64" height="64"><h1>ProtoWeb</h1><p class="org-l">${esc(org.name)}</p><p>Olá, <b>${esc(me.name)}</b>! Sua conta foi criada, mas ainda <b>não tem função</b> no sistema.</p><p class="muted">Peça ao dev para definir a sua função (Protocolo, Despacho, Deliberação ou Jurídico) e depois clique em “Verificar de novo”.</p><div class="acts2" style="justify-content:center"><button class="btn" id="re">Verificar de novo</button><button class="btn sec" id="out2">Sair</button></div></div></div>`;
  $("#re").onclick = guard(() => boot(auth.currentUser)); $("#out2").onclick = logout;
}
async function boot(user) {
  try {
    const r = await api("/api/me");
    if (!r.user) { me = null; org = null; return onboardingView(user, !!r.first_run); }
    me = r.user; org = r.org; await loadLogo();
    if (!staff()) return noRoleView();
    route(); startNotifications();
  } catch (e) { if (!e.stale) toast(e.message, true); await signOut(auth); }
}
onAuthStateChanged(auth, async (user) => {
  if (!user) { me = null; org = null; revokeLogo(); clearInterval(timer); sessionStorage.clear(); return loginView(); }
  if (regBusy) return;
  await boot(user);
});
