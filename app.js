// TOLEUKHANOV TEAM — логика сайта.
// Данные хранятся в Supabase (таблицы kids, comps, att, config и папка фото "photos").
// Смотреть могут все, менять — только вошедший тренер (проверяется правилами в базе).
"use strict";

var BUCKET = "photos";
var sb = null, state = "loading"; // loading | ready | error | noconfig | badkey | nolib
var user = null, canEdit = false;
var kids = [], comps = [], att = {}, cfg = {p1: 10, p2: 7, p3: 5, part: 2, month: 5, since: ""};
var tab = "r", season, openId = null, loginOpen = false, zoomUrl = null, pend = 0, jd, jm, lastSheet = "";

function $(i) { return document.getElementById(i); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]; }); }
function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
// Сезон: с сентября по август.
function seasonOf(s) { var y = +s.slice(0, 4), m = +s.slice(5, 7); return m >= 9 ? y + "/" + (y + 1) : (y - 1) + "/" + y; }
season = seasonOf(today()); jd = today(); jm = today().slice(0, 7);

// ---------- Подсчёт баллов (как в прототипе) ----------
function seasons() { var o = {}; o[seasonOf(today())] = 1; comps.forEach(function (c) { if (c.date) o[seasonOf(c.date)] = 1; }); Object.keys(att).forEach(function (d) { o[seasonOf(d)] = 1; }); return Object.keys(o).sort().reverse(); }
function ptsFor(p) { return p == 1 ? cfg.p1 : p == 2 ? cfg.p2 : p == 3 ? cfg.p3 : cfg.part; }
function compPts(k, s) { var t = 0; comps.forEach(function (c) { if (c.date && seasonOf(c.date) === s && c.results && c.results[k.id] != null) t += ptsFor(c.results[k.id]); }); return t; }
// p — был, a — пропуск, s — болел (болезнь пропуском не считается)
function mStat(k, m) { var r = {p: 0, a: 0, s: 0}; Object.keys(att).forEach(function (d) { if (d.slice(0, 7) === m) { var v = att[d][k.id]; if (v) r[v]++; } }); return r; }
// Бонус за каждый завершённый месяц сезона, где ученик был хотя бы раз и не имел ни одного пропуска.
function bonusN(k, s) { var n = 0, cm = today().slice(0, 7), ms = {}; Object.keys(att).forEach(function (d) { if (seasonOf(d) === s) ms[d.slice(0, 7)] = 1; }); Object.keys(ms).forEach(function (m) { if (m < cm) { var r = mStat(k, m); if (r.p > 0 && r.a === 0) n++; } }); return n; }
function total(k, s) { var o = (k.events || []).filter(function (e) { return e.date && seasonOf(e.date) === s; }).reduce(function (a, e) { return a + (+e.points || 0); }, 0); return compPts(k, s) + bonusN(k, s) * cfg.month + o; }

// ---------- Работа с базой ----------
function photoUrl(p) { return /^https?:/.test(p) ? p : sb.storage.from(BUCKET).getPublicUrl(p).data.publicUrl; }

async function loadAll() {
  var r = await Promise.all([
    sb.from("kids").select("*").order("created_at"),
    sb.from("comps").select("*"),
    sb.from("att").select("*"),
    sb.from("config").select("*").eq("id", "points").maybeSingle()
  ]);
  r.forEach(function (x) { if (x.error) throw x.error; });
  kids = r[0].data.map(function (o) { return {id: o.id, name: o.name, events: o.events || []}; });
  comps = r[1].data.map(function (o) { return {id: o.id, name: o.name, date: o.date, results: o.results || {}, photos: o.photos || []}; });
  att = {}; r[2].data.forEach(function (o) { att[o.day] = o.s || {}; });
  if (r[3].data) {
    var o = r[3].data.data || {};
    ["p1", "p2", "p3", "part", "month"].forEach(function (f) { if (typeof o[f] === "number") cfg[f] = o[f]; });
    if (typeof o.since === "string") cfg.since = o.since;
  }
}
async function reload() {
  try { await loadAll(); state = "ready"; } catch (e) { console.error(e); state = "error"; }
  render();
}
// Выполнить запись в базу, показать ошибку, если не получилось, и обновить данные.
async function save(q) {
  try { var r = await q; if (r && r.error) throw r.error; }
  catch (err) { console.error(err); alert("Не удалось сохранить." + (err && err.message ? "\n" + err.message : "")); }
  await reload();
}

// Уменьшаем фото с телефона до 1600 px, чтобы не забивать бесплатное хранилище (1 ГБ).
async function shrink(file) {
  try {
    var bmp = await createImageBitmap(file);
    var sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    var c = document.createElement("canvas");
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    var blob = await new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.85); });
    return blob || file;
  } catch (e) { return file; }
}
async function uploadPhotos(compId, files, label) {
  var c = cc(compId); if (!c) return;
  label.classList.add("busy"); label.firstChild.textContent = "Загрузка… ";
  var added = [], failed = 0;
  for (var i = 0; i < files.length; i++) {
    try {
      var blob = await shrink(files[i]);
      var path = compId + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ".jpg";
      var up = await sb.storage.from(BUCKET).upload(path, blob, {contentType: blob.type || "image/jpeg", cacheControl: "31536000"});
      if (up.error) throw up.error;
      added.push(path);
    } catch (e) { console.error(e); failed++; }
  }
  if (failed) alert("Не удалось загрузить фото: " + failed + " из " + files.length);
  if (added.length) await save(sb.from("comps").update({photos: (c.photos || []).concat(added)}).eq("id", compId));
  else render();
}

// ---------- Отрисовка ----------
function busy() { var a = document.activeElement; return a && ($("main").contains(a) || $("sheet").contains(a)) && (a.tagName === "INPUT" || a.tagName === "SELECT"); }
function seasonSel() { return '<select data-c="ss">' + seasons().map(function (s) { return '<option' + (s === season ? " selected" : "") + ' value="' + s + '">Сезон ' + s + '</option>'; }).join("") + '</select>'; }
function kidOpts() { return kids.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.name) + '</option>'; }).join(""); }

function vR() {
  var arr = kids.map(function (k) { return {k: k, t: total(k, season)}; }).sort(function (a, b) { return b.t - a.t || String(a.k.name).localeCompare(String(b.k.name)); });
  var h = seasonSel(), r = 0, pv = null;
  arr.forEach(function (x, i) { if (x.t !== pv) { r = i + 1; pv = x.t; } h += '<div class="card k" data-a="open" data-k="' + esc(x.k.id) + '"><div class="rank ' + (r <= 3 && x.t > 0 ? "r" + r : "") + '">' + r + '</div><div class="nm">' + esc(x.k.name) + '</div><div class="pt">' + x.t + '</div></div>'; });
  if (!kids.length) h += '<p class="mut">' + (canEdit ? "Добавьте первого ученика ниже." : "Список пока пуст.") + '</p>';
  if (canEdit) {
    h += '<div class="card"><h3>Добавить ученика</h3><div class="row"><input id="nk" placeholder="Имя и фамилия"><button data-a="addkid">Добавить</button></div></div>';
    h += '<div class="card"><h3>Баллы</h3><div class="row"><input type="number" data-f="p1"><input type="number" data-f="p2"><input type="number" data-f="p3"></div><p class="mut">1, 2, 3 место</p><div class="row"><input type="number" data-f="part"><input type="number" data-f="month"></div><p class="mut">Участие · Месяц без пропусков (начисляются сами)</p><div class="row"><input type="number" data-f="since" placeholder="Год открытия школы"></div></div>';
  }
  return h;
}
function vJ() {
  var h = "";
  if (canEdit) {
    var day = att[jd] || {};
    h += '<div class="card"><h3>Отметить посещаемость</h3><input type="date" data-c="jd" value="' + jd + '">';
    h += kids.length ? kids.map(function (k) { var v = day[k.id]; return '<div class="j"><span>' + esc(k.name) + '</span><span class="mk">' + [["p", "✓ Был"], ["a", "✗"], ["s", "🤒"]].map(function (b) { return '<button data-a="mark" data-k="' + esc(k.id) + '" data-v="' + b[0] + '" class="' + (v === b[0] ? b[0] : "") + '">' + b[1] + '</button>'; }).join("") + '</span></div>'; }).join("") : '<p class="mut">Сначала добавьте учеников во вкладке «Рейтинг».</p>';
    h += '<p class="mut">✓ был · ✗ пропуск · 🤒 болел (не считается пропуском)</p></div>';
  }
  h += '<div class="card"><h3>Итоги за месяц</h3><input type="month" data-c="jm" value="' + jm + '"><table><tr><th>Ученик</th><th>Был</th><th>Проп.</th><th>Болел</th></tr>' + kids.map(function (k) { var r = mStat(k, jm); return '<tr><td>' + esc(k.name) + '</td><td>' + r.p + '</td><td>' + r.a + '</td><td>' + r.s + '</td></tr>'; }).join("") + '</table></div>';
  return h;
}
function pl(p) { return p == 1 ? "🥇 1 место" : p == 2 ? "🥈 2 место" : p == 3 ? "🥉 3 место" : "Участие"; }
function vH() {
  var h = seasonSel();
  if (canEdit) h += '<div class="card"><h3>Новое соревнование</h3><input id="cn" placeholder="Название"><div class="row"><input type="date" id="cd" value="' + today() + '"><button data-a="addcomp">Добавить</button></div></div>';
  var list = comps.filter(function (c) { return c.date && seasonOf(c.date) === season; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  if (!list.length) h += '<p class="mut">В этом сезоне соревнований пока нет.</p>';
  list.forEach(function (c) {
    var res = Object.keys(c.results || {}).sort(function (a, b) { return (c.results[a] || 9) - (c.results[b] || 9); });
    h += '<div class="card"><h3>' + esc(c.name) + '</h3><div class="mut">' + esc(c.date) + '</div>';
    if ((c.photos || []).length) h += '<div class="ph">' + c.photos.map(function (p) { var u = photoUrl(p); return '<div class="phi"><img loading="lazy" alt="" src="' + esc(u) + '" data-a="zoom" data-u="' + esc(u) + '">' + (canEdit ? '<button class="phx" data-a="delphoto" data-c="' + esc(c.id) + '" data-p="' + esc(p) + '" aria-label="Удалить фото">✕</button>' : "") + '</div>'; }).join("") + '</div>';
    h += res.map(function (id) { var k = kids.find(function (x) { return x.id === id; }); return k ? '<div class="j"><span>' + esc(k.name) + '</span><span>' + pl(c.results[id]) + (canEdit ? ' <button class="x" data-a="rr" data-c="' + esc(c.id) + '" data-k="' + esc(id) + '">✕</button>' : "") + '</span></div>' : ""; }).join("");
    if (canEdit) h += '<div class="row"><select data-r="k' + esc(c.id) + '">' + kidOpts() + '</select><select data-r="p' + esc(c.id) + '"><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="0">Участие</option></select><button data-a="addres" data-c="' + esc(c.id) + '">+</button></div><div class="row"><label class="up">📷 Добавить фото<input type="file" accept="image/*" multiple data-c="photo" data-id="' + esc(c.id) + '"></label><button class="g" data-a="delcomp" data-c="' + esc(c.id) + '">Удалить</button></div>';
    h += '</div>';
  });
  return h;
}
function kidSheet(k) {
  var s = season, n = bonusN(k, s);
  var h = '<div class="row" style="justify-content:space-between"><h2 style="margin:0">' + esc(k.name) + '</h2><button class="g" data-a="close">Закрыть</button></div><p class="pt">' + total(k, s) + ' баллов · сезон ' + s + '</p>';
  h += '<div class="j"><span>За соревнования</span><b>' + compPts(k, s) + '</b></div><div class="j"><span>Месяцев без пропусков: ' + n + '</span><b>' + n * cfg.month + '</b></div>';
  if (canEdit) h += '<button class="g" style="width:100%;margin-top:12px" data-a="delkid" data-k="' + esc(k.id) + '">Удалить ученика</button>';
  return h;
}
function loginSheet() {
  return '<div class="row" style="justify-content:space-between"><h2 style="margin:0">Вход для тренера</h2><button class="g" type="button" data-a="close">Закрыть</button></div>' +
    '<form id="lf"><input type="email" id="le" placeholder="E-mail" autocomplete="username" required><input type="password" id="lp" placeholder="Пароль" autocomplete="current-password" required><p class="err" id="lerr"></p><button type="submit" id="lb" style="width:100%">Войти</button></form>';
}
function msg(title, text, retry) { return '<div class="card"><h3>' + title + '</h3><p class="mut">' + text + '</p>' + (retry ? '<button data-a="retry">Повторить</button>' : "") + '</div>'; }

function render() {
  if (busy()) { pend = 1; return; } pend = 0;
  var ss = seasons(); if (ss.indexOf(season) < 0) season = ss[0];
  $("tabs").innerHTML = [["r", "Рейтинг"], ["j", "Журнал"], ["h", "История"]].map(function (t) { return '<button data-a="tab" data-t="' + t[0] + '" class="' + (tab === t[0] ? "on" : "") + '">' + t[1] + '</button>'; }).join("");
  var m;
  if (state === "noconfig") m = msg("Сайт ещё не подключён к базе", "Откройте файл config.js и вставьте адрес проекта Supabase и ключ (см. ИНСТРУКЦИЯ.md, шаг 4).");
  else if (state === "badkey") m = msg("Вставлен секретный ключ!", "В config.js вставлен секретный ключ (secret / service_role). Его нельзя показывать на сайте. Замените его на publishable (или anon) ключ и в Supabase сгенерируйте секретный ключ заново.");
  else if (state === "nolib") m = msg("Нет связи", "Не удалось загрузить нужный модуль. Проверьте интернет и обновите страницу.");
  else if (state === "loading") m = '<p class="mut">Загрузка…</p>';
  else if (state === "error") m = msg("Не удалось загрузить данные", "Проверьте интернет и обновите страницу. Если вы тренер и ошибка не проходит — откройте supabase.com: бесплатный проект мог «уснуть», нажмите там Restore.", true);
  else m = tab === "r" ? vR() : tab === "j" ? vJ() : vH();
  $("main").innerHTML = m;
  $("since").textContent = cfg.since ? " · с " + cfg.since + " года" : "";
  document.querySelectorAll("[data-f]").forEach(function (e) { e.value = cfg[e.dataset.f]; });

  var f = "";
  if (sb) {
    if (canEdit) f = 'Вы вошли как тренер · <button class="lnk" data-a="logout">Выйти</button>';
    else if (user) f = 'У этого аккаунта нет прав на изменения · <button class="lnk" data-a="logout">Выйти</button>';
    else f = '<button class="lnk" data-a="login">Вход для тренера</button>';
  }
  $("foot").innerHTML = f;

  var k = openId && kids.find(function (x) { return x.id === openId; });
  if (!k) openId = null;
  var key = zoomUrl ? "z" : loginOpen && !user ? "login" : k ? "k" : "";
  if (key === "z") $("sheet").innerHTML = '<div class="row" style="justify-content:flex-end"><button class="g" data-a="close">Закрыть</button></div><img class="big" alt="" src="' + esc(zoomUrl) + '">';
  else if (key === "login") { if (lastSheet !== "login") $("sheet").innerHTML = loginSheet(); }
  else if (key === "k") $("sheet").innerHTML = kidSheet(k);
  if (!key) loginOpen = false;
  lastSheet = key;
  $("modal").classList.toggle("hide", !key);
}
function closeModal() {
  var a = document.activeElement; if (a && $("sheet").contains(a)) a.blur();
  openId = null; loginOpen = false; zoomUrl = null; render(); }
function cc(id) { return comps.find(function (c) { return c.id === id; }); }

// ---------- Нажатия ----------
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-a]");
  if (!b) { if (e.target.id === "modal") closeModal(); return; }
  var a = b.dataset.a, d = b.dataset;
  if (a === "tab") { tab = d.t; render(); return; }
  if (a === "open") { openId = d.k; render(); return; }
  if (a === "close") { closeModal(); return; }
  if (a === "zoom") { zoomUrl = d.u; render(); return; }
  if (a === "login") { loginOpen = true; render(); setTimeout(function () { if ($("le")) $("le").focus(); }, 50); return; }
  if (a === "logout") { sb.auth.signOut(); return; }
  if (a === "retry") { state = "loading"; render(); reload(); return; }
  if (!canEdit || state !== "ready") return;

  if (a === "addkid") { var n = $("nk").value.trim(); if (n) save(sb.from("kids").insert({name: n})); }
  else if (a === "delkid") { var kk = kids.find(function (x) { return x.id === d.k; }); if (kk && confirm("Удалить ученика «" + kk.name + "»?")) { openId = null; save(sb.from("kids").delete().eq("id", d.k)); } }
  else if (a === "mark") {
    // Отмечаем сразу на экране, потом сохраняем в базу.
    var day = Object.assign({}, att[jd] || {}), dd = jd;
    if (day[d.k] === d.v) delete day[d.k]; else day[d.k] = d.v;
    att[dd] = day; render();
    sb.from("att").upsert({day: dd, s: day}).then(function (r) { if (r.error) { console.error(r.error); alert("Не удалось сохранить отметку."); reload(); } });
  }
  else if (a === "addcomp") { var nm = $("cn").value.trim(), dt = $("cd").value; if (nm && dt) save(sb.from("comps").insert({name: nm, date: dt})); }
  else if (a === "addres") { var c = cc(d.c), kid = document.querySelector('[data-r="k' + d.c + '"]').value, p = +document.querySelector('[data-r="p' + d.c + '"]').value; if (c && kid) { var r = Object.assign({}, c.results); r[kid] = p; save(sb.from("comps").update({results: r}).eq("id", c.id)); } }
  else if (a === "rr") { var c2 = cc(d.c); if (c2) { var r2 = Object.assign({}, c2.results); delete r2[d.k]; save(sb.from("comps").update({results: r2}).eq("id", c2.id)); } }
  else if (a === "delphoto") {
    var c3 = cc(d.c);
    if (c3 && confirm("Удалить это фото?")) {
      save(sb.from("comps").update({photos: c3.photos.filter(function (x) { return x !== d.p; })}).eq("id", c3.id));
      if (!/^https?:/.test(d.p)) sb.storage.from(BUCKET).remove([d.p]);
    }
  }
  else if (a === "delcomp") {
    var c4 = cc(d.c);
    if (c4 && confirm("Удалить соревнование «" + c4.name + "» вместе с фото?")) {
      var files = (c4.photos || []).filter(function (x) { return !/^https?:/.test(x); });
      if (files.length) sb.storage.from(BUCKET).remove(files);
      save(sb.from("comps").delete().eq("id", c4.id));
    }
  }
});

document.addEventListener("change", function (e) {
  var t = e.target, c = t.dataset.c;
  if (c === "ss") { season = t.value; render(); }
  else if (c === "jd") { jd = t.value || today(); render(); }
  else if (c === "jm") { jm = t.value || jm; render(); }
  else if (c === "photo" && t.files.length && canEdit) { var files = Array.prototype.slice.call(t.files); t.blur(); uploadPhotos(t.dataset.id, files, t.parentNode); }
  else if (t.dataset.f && canEdit) {
    cfg[t.dataset.f] = t.dataset.f === "since" ? t.value.trim() : (+t.value || 0);
    save(sb.from("config").upsert({id: "points", data: cfg}));
  }
});

document.addEventListener("submit", async function (e) {
  if (e.target.id !== "lf") return;
  e.preventDefault();
  $("lb").disabled = true; $("lerr").textContent = "";
  var r = await sb.auth.signInWithPassword({email: $("le").value.trim(), password: $("lp").value});
  if (r.error) {
    $("lerr").textContent = /invalid/i.test(r.error.message) ? "Неверный e-mail или пароль" : /fetch|network/i.test(r.error.message) ? "Нет связи с базой. Проверьте интернет." : "Ошибка входа: " + r.error.message;
    $("lb").disabled = false; return;
  }
  if (document.activeElement) document.activeElement.blur();
  loginOpen = false; render();
});

document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("modal").classList.contains("hide")) closeModal(); });
document.addEventListener("focusout", function () { setTimeout(function () { if (pend) render(); }, 150); });

// ---------- Вход и права ----------
async function refreshUser(session) {
  user = session ? session.user : null; canEdit = false;
  if (user) { try { var r = await sb.rpc("is_admin"); canEdit = r.data === true; } catch (e) { console.error(e); } }
  render();
}

// ---------- Запуск ----------
function looksSecret(key) {
  if (/^sb_secret_/.test(key)) return true;
  try { return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role"; } catch (e) { return false; }
}
(function init() {
  var C = window.SITE_CONFIG || {}, url = String(C.SUPABASE_URL || "").trim(), key = String(C.SUPABASE_KEY || "").trim();
  if (!url || !key || /ВСТАВЬТЕ/.test(url + key)) { state = "noconfig"; render(); return; }
  if (looksSecret(key)) { state = "badkey"; render(); return; }
  if (!window.supabase || !window.supabase.createClient) { state = "nolib"; render(); return; }
  sb = window.supabase.createClient(url, key);
  // Колбэк вызывается при открытии страницы, входе и выходе.
  sb.auth.onAuthStateChange(function (ev, session) { setTimeout(function () { refreshUser(session); }, 0); });
  render();
  reload();
})();
