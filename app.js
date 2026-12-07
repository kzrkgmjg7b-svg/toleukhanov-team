// TOLEUKHANOV TEAM — логика сайта.
// Данные хранятся в Supabase (таблицы kids, comps, att, config и папка фото "photos").
// Смотреть могут все, менять — только вошедший тренер (проверяется правилами в базе).
"use strict";

var BUCKET = "photos";
var sb = null, state = "loading"; // loading | ready | error | noconfig | badkey | nolib
var user = null, canEdit = false;
var kids = [], comps = [], att = {}, cfg = {p1: 10, p2: 7, p3: 5, part: 2, month: 5, since: ""};
var tab = "r", season, openId = null, loginOpen = false, zoom = null, pend = 0, jd, jm, lastSheet = "", lastLb = "";
// Анимации: animNext — проиграть появление при следующей отрисовке (смена вкладки, сезона, первая загрузка).
var TABS = ["r", "j", "h"], animNext = true, tabDir = 0;
// Страницы: "h" — главная, "s" — «Ученикам» (адрес …/#students). gallery — фото галереи из таблицы gallery.
var page = "h", gallery = [], WA = "77757068548", topSeen = false, topPlayed = false;
// Цена абонемента (тренер меняет на сайте; хранится в таблице config, строка "prices").
var prices = {price: 15000, lessons: 12};
var reviews = [], lastRev = "", lastRevAdd = null;
// Оплаты (видит только тренер): payments["2026-12"][kidId] = сумма. pm — выбранный месяц.
var payments = {}, onlyDebt = false;
var MONTHS_N = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
async function loadPayments() {
  if (!canEdit || !sb || !sb.from) { payments = {}; notes = {}; details = {}; return; }
  try {
    var r = await sb.from("payments").select("month,kid_id,amount");
    payments = {};
    if (!r.error) r.data.forEach(function (p) { (payments[p.month] = payments[p.month] || {})[p.kid_id] = p.amount; });
  } catch (e) { payments = {}; }
  // Данные детей для заявок (дата рождения, вес, кю…) — только для тренера
  try { var kd = await sb.from("kid_details").select("*"); details = {}; if (!kd.error) kd.data.forEach(function (x) { details[x.kid_id] = x; }); }
  catch (e) { details = {}; }
  // Причины баллов от тренера — тоже только для тренера
  try { var bn = await sb.from("bonus_notes").select("id,reason"); notes = {}; if (!bn.error) bn.data.forEach(function (x) { notes[x.id] = x.reason; }); }
  catch (e) { notes = {}; }
}
var notes = {};

// ---------- Заявка на турнир (только тренер) ----------
// details[kidId] = {birth, weight, kyu, gender, category} — хранится в закрытой таблице kid_details.
var details = {};
function lsGet(k, d) { try { var v = localStorage.getItem("tt_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem("tt_" + k, JSON.stringify(v)); } catch (e) {} }
var Z = lsGet("zayavka", {date: today(), place: "г. Өскемен", team: "Toleukhanov «Seiken» Team", coach: "Төлеуханов Әли", sel: {}});
Z.sel = Z.sel || {};
function zSave() { lsSet("zayavka", Z); }
function ddmmyyyy(iso) { if (!iso) return ""; var p = String(iso).split("-"); return p[2] + "." + p[1] + "." + p[0]; }
// Полных лет на дату турнира
function ageOn(birth, d) { if (!birth || !d) return ""; var b = birth.split("-"), t = d.split("-"), a = +t[0] - +b[0]; if (t[1] + t[2] < b[1] + b[2]) a--; return a; }
// Подсказка категории по возрасту: 4-5, 6-7, 8-9 лет… (+ «(дев)» для девочек). Вес тренер дописывает сам.
function catHint(age, g) { if (age === "") return "напр. 8-9 лет -30кг"; var lo = age - (age % 2); return lo + "-" + (lo + 1) + " лет …кг" + (g === "f" ? " (дев)" : ""); }
function zKids() { return kids.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ru"); }); }
function zSelected() {
  return kids.filter(function (k) { return Z.sel[k.id]; }).sort(function (a, b) {
    var x = (details[a.id] || {}).birth || "", y = (details[b.id] || {}).birth || "";
    if (x && y && x !== y) return x < y ? 1 : -1; // младшие сверху, как в вашей заявке
    if (!!x !== !!y) return x ? -1 : 1;
    return String(a.name).localeCompare(String(b.name), "ru");
  });
}
function vZ() {
  var sel = zSelected(), h = "";
  h += '<div class="card"><h3>📝 Заявка на турнир <span class="mut">(видите только вы)</span></h3>' +
    '<label class="fld"><span>Дата турнира</span><input type="date" data-c="zset" data-k="date" value="' + esc(Z.date) + '"></label>' +
    '<label class="fld"><span>Где проходит (в тексте: «на участие в турнире … который пройдет»)</span><input data-c="zset" data-k="place" value="' + esc(Z.place) + '"></label>' +
    '<div class="row"><label class="fld"><span>Команда</span><input data-c="zset" data-k="team" value="' + esc(Z.team) + '"></label>' +
    '<label class="fld"><span>Тренер (в таблице)</span><input data-c="zset" data-k="coach" value="' + esc(Z.coach) + '"></label></div></div>';
  h += '<div class="card"><h3>Кто едет: ' + sel.length + '</h3><input id="z-filter" placeholder="🔍 Найти ребёнка">' +
    '<div class="row"><button class="g" data-a="zall">Выбрать всех</button><button class="g" data-a="znone">Снять всех</button></div><div class="zlist">' +
    zKids().map(function (k) { return '<label class="zk" data-n="' + esc(String(k.name).toLowerCase()) + '"><input type="checkbox" data-c="zsel" data-id="' + esc(k.id) + '"' + (Z.sel[k.id] ? " checked" : "") + '> ' + esc(k.name) + '</label>'; }).join("") + '</div></div>';
  if (sel.length) {
    h += '<div class="card"><h3>Данные для заявки</h3><p class="mut">Заполняются один раз и запоминаются. Возраст считается сам на дату турнира.</p>';
    sel.forEach(function (k) {
      var d = details[k.id] || {}, age = ageOn(d.birth, Z.date);
      h += '<div class="zrow"><div class="zn"><b>' + esc(k.name) + '</b></div>' +
        '<div class="row"><label class="fld"><span>Дата рождения</span><input type="date" data-c="zd" data-zf="birth" data-id="' + esc(k.id) + '" value="' + esc(d.birth || "") + '"></label>' +
        '<div class="fld" style="max-width:96px"><span>Полных лет</span><div class="zage' + (age === "" ? " empty" : "") + '" title="Считается сам на дату турнира">' + (age !== "" ? age : "—") + '</div></div>' +
        '<label class="fld" style="max-width:90px"><span>Вес, кг</span><input type="number" step="0.1" data-c="zd" data-zf="weight" data-id="' + esc(k.id) + '" value="' + esc(d.weight == null ? "" : d.weight) + '"></label></div>' +
        '<div class="row"><label class="fld" style="max-width:80px"><span>Кю</span><input type="number" data-c="zd" data-zf="kyu" data-id="' + esc(k.id) + '" value="' + esc(d.kyu == null ? "" : d.kyu) + '"></label>' +
        '<label class="fld" style="max-width:90px"><span>Пол</span><select data-c="zd" data-zf="gender" data-id="' + esc(k.id) + '"><option value=""' + (!d.gender ? " selected" : "") + '>—</option><option value="m"' + (d.gender === "m" ? " selected" : "") + '>м</option><option value="f"' + (d.gender === "f" ? " selected" : "") + '>д</option></select></label>' +
        '<label class="fld"><span>Весовая категория</span><input data-c="zd" data-zf="category" data-id="' + esc(k.id) + '" value="' + esc(d.category || "") + '" placeholder="' + esc(catHint(age, d.gender)) + '"></label></div></div>';
    });
    h += '<button class="btn" style="width:100%;margin-top:10px" data-a="zdocx">⬇️ Скачать Word (' + sel.length + ')</button></div>';
  }
  return h;
}
function xmlEsc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
// Собираем Word по вашему образцу: шаблон zayavka-template.docx, строка таблицы повторяется для каждого ребёнка.
async function makeDocx(btn) {
  var sel = zSelected();
  if (!sel.length) { alert("Отметьте детей, которые едут."); return; }
  var old = btn.textContent; btn.disabled = true; btn.textContent = "Собираю файл…";
  try {
    if (!window.JSZip) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js");
    var buf = await (await fetch("zayavka-template.docx?v=1")).arrayBuffer();
    var zip = await JSZip.loadAsync(buf), xml = await zip.file("word/document.xml").async("string");
    xml = xml.split("{PLACE}").join(xmlEsc(Z.place)).split("{DATE}").join(xmlEsc(ddmmyyyy(Z.date))).split("{TEAM}").join(xmlEsc(Z.team));
    var row = xml.match(/<w:tr[ >](?:(?!<w:tr[ >])[\s\S])*?\{FIO\}[\s\S]*?<\/w:tr>/)[0];
    var rows = sel.map(function (k) {
      var d = details[k.id] || {}, vals = {FIO: k.name, BD: ddmmyyyy(d.birth), AGE: ageOn(d.birth, Z.date), CAT: d.category || "", W: d.weight == null ? "" : d.weight, KYU: d.kyu == null ? "" : d.kyu, COACH: Z.coach};
      var r = row; Object.keys(vals).forEach(function (key) { r = r.split("{" + key + "}").join(xmlEsc(vals[key])); }); return r;
    }).join("");
    xml = xml.split(row).join(rows);
    zip.file("word/document.xml", xml, {createFolders: false});
    Object.keys(zip.files).forEach(function (n) { if (zip.files[n].dir) zip.remove(n); }); // без записей-папок: так файл открывается везде
    var blob = await zip.generateAsync({type: "blob", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "Заявка " + ddmmyyyy(Z.date) + ".docx";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    var miss = sel.filter(function (k) { var d = details[k.id] || {}; return !d.birth || d.weight == null || !d.category; }).map(function (k) { return k.name; });
    if (miss.length) setTimeout(function () { alert("Файл готов. Не все данные заполнены у: " + miss.join(", ") + ". Эти клетки в Word будут пустыми."); }, 300);
  } catch (e) { console.error(e); alert("Не удалось собрать файл. Проверьте интернет и попробуйте ещё раз."); }
  btn.disabled = false; btn.textContent = old;
}
function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16); }); }
function seasonEvents(k, s) { return (k.events || []).filter(function (e) { return e.date && seasonOf(e.date) === s; }); }
var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
function fmtDate(d) { if (!d) return ""; var p = String(d).split("-"); return (+p[2]) + " " + MONTHS[+p[1] - 1] + " " + p[0]; }
function money(n) { return String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " "); }
function openWA(text) { window.open("https://wa.me/" + WA + "?text=" + encodeURIComponent(text), "_blank", "noopener"); }
function reduceMotion() { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; }
function ini(name) { return String(name || "?").trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join("").toUpperCase(); }

function $(i) { return document.getElementById(i); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]; }); }
function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
// Сезон: с мая по апрель (май–октябрь 2026 — это сезон 2026/2027). Месяц начала — SEASON_START.
var SEASON_START = 5;
function seasonOf(s) { var y = +s.slice(0, 4), m = +s.slice(5, 7); return m >= SEASON_START ? y + "/" + (y + 1) : (y - 1) + "/" + y; }
season = seasonOf(today()); jd = today(); jm = today().slice(0, 7);

// ---------- Подсчёт баллов (как в прототипе) ----------
// Архивные сезоны: соревнования там «на память», баллы не начисляются.
var ARCHIVE = ["2025/2026"];
function isArchive(s) { return ARCHIVE.indexOf(s) >= 0; }
function seasonRange(s) { var y = +s.slice(0, 4), m = String(SEASON_START).padStart(2, "0"), e = new Date(y + 1, SEASON_START - 1, 0); return [y + "-" + m + "-01", e.getFullYear() + "-" + String(e.getMonth() + 1).padStart(2, "0") + "-" + String(e.getDate()).padStart(2, "0")]; }
function seasons() { var o = {}; o[seasonOf(today())] = 1; ARCHIVE.forEach(function (s) { o[s] = 1; }); comps.forEach(function (c) { if (c.date) o[seasonOf(c.date)] = 1; }); Object.keys(att).forEach(function (d) { o[seasonOf(d)] = 1; }); return Object.keys(o).sort().reverse(); }
function ptsFor(p) { return p == 1 ? cfg.p1 : p == 2 ? cfg.p2 : p == 3 ? cfg.p3 : cfg.part; }
function compPts(k, s) { var t = 0; comps.forEach(function (c) { if (c.date && seasonOf(c.date) === s && c.results && c.results[k.id] != null) t += ptsFor(c.results[k.id]); }); return t; }
// p — был, a — пропуск, s — болел (болезнь пропуском не считается)
function mStat(k, m) { var r = {p: 0, a: 0, s: 0}; Object.keys(att).forEach(function (d) { if (d.slice(0, 7) === m) { var v = att[d][k.id]; if (v) r[v]++; } }); return r; }
// Бонус за каждый завершённый месяц сезона, где ученик был хотя бы раз и не имел ни одного пропуска.
function bonusN(k, s) { var n = 0, cm = today().slice(0, 7), ms = {}; Object.keys(att).forEach(function (d) { if (seasonOf(d) === s) ms[d.slice(0, 7)] = 1; }); Object.keys(ms).forEach(function (m) { if (m < cm) { var r = mStat(k, m); if (r.p > 0 && r.a === 0) n++; } }); return n; }
function total(k, s) { if (isArchive(s)) return 0; var o = (k.events || []).filter(function (e) { return e.date && seasonOf(e.date) === s; }).reduce(function (a, e) { return a + (+e.points || 0); }, 0); return compPts(k, s) + bonusN(k, s) * cfg.month + o; }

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
  try {
    var pr = await sb.from("config").select("*").eq("id", "prices").maybeSingle();
    if (pr.data && pr.data.data) { var pd = pr.data.data; if (+pd.price > 0) prices.price = +pd.price; if (+pd.lessons > 0) prices.lessons = +pd.lessons; }
  } catch (e) {}
  try { var rv = await sb.from("reviews").select("*").order("date", {ascending: false}).order("created_at", {ascending: false}); reviews = rv.error ? [] : rv.data; }
  catch (e) { reviews = []; }
  await loadPayments();
  // Галерея грузится отдельно: если таблицы ещё нет, остальной сайт всё равно работает.
  try { var g = await sb.from("gallery").select("*").order("created_at", {ascending: false}); gallery = g.error ? [] : g.data; }
  catch (e) { gallery = []; }
}
async function reload() {
  try { await loadAll(); if (state !== "ready") animNext = true; state = "ready"; } catch (e) { console.error(e); state = "error"; }
  render();
}
// Выполнить запись в базу, показать ошибку, если не получилось, и обновить данные.
async function save(q) {
  try { var r = await q; if (r && r.error) throw r.error; }
  catch (err) { console.error(err); alert("Не удалось сохранить." + (err && err.message ? "\n" + err.message : "")); }
  await reload();
}

// Уменьшаем фото с телефона до 1600 px, чтобы не забивать бесплатное хранилище (1 ГБ).
// Ограничение по времени: если что-то зависло, не ждём бесконечно.
function withTimeout(p, ms, what) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error(what)); }, ms); })]); }
function drawToJpeg(src, w, h) {
  var sc = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.round(w * sc); c.height = Math.round(h * sc);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.85); });
}
// Уменьшаем фото с телефона до 1600 px (≈300–700 КБ). Два способа: быстрый и запасной (для фото с айфона).
async function shrink(file) {
  try { var bmp = await withTimeout(createImageBitmap(file), 20000, "decode"); var b1 = await drawToJpeg(bmp, bmp.width, bmp.height); if (b1) return b1; } catch (e) {}
  try {
    var url = URL.createObjectURL(file);
    var img = await withTimeout(new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = url; }), 20000, "decode");
    var b2 = await drawToJpeg(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(url);
    if (b2) return b2;
  } catch (e) {}
  return null; // браузер не смог прочитать фото — такое у других тоже не откроется (было бы чёрным квадратом)
}
// Загружает фото по одному, показывает прогресс. Возвращает список путей удачно загруженных.
async function uploadFiles(files, label, prefix) {
  var done = [], errs = [], orig = label.firstChild.textContent;
  label.classList.add("busy");
  for (var i = 0; i < files.length; i++) {
    label.firstChild.textContent = "Загрузка " + (i + 1) + " из " + files.length + "… ";
    try {
      var blob = await shrink(files[i]);
      if (!blob) throw new Error("decode");
      if (blob.size > 10 * 1024 * 1024) throw new Error("big");
      var path = prefix + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + ".jpg";
      var up = await withTimeout(sb.storage.from(BUCKET).upload(path, blob, {contentType: blob.type && blob.type !== "image/heic" ? blob.type : "image/jpeg", cacheControl: "31536000"}), 90000, "timeout");
      if (up.error) throw up.error;
      done.push(path);
    } catch (e) {
      console.error(e);
      var em = e && e.message;
      errs.push((files[i].name || "фото") + ": " + (em === "decode" ? "не удалось открыть фото (возможно, формат HEIC)" : em === "big" ? "слишком большое (больше 10 МБ)" : em === "timeout" ? "долго грузится — проверьте интернет" : em || "ошибка"));
    }
  }
  // Кнопку всегда возвращаем в обычный вид
  label.classList.remove("busy"); label.firstChild.textContent = orig;
  if (errs.length) alert("Не удалось загрузить фото: " + errs.length + " из " + files.length + "\n" + errs.join("\n") +
    "\n\nСовет: на айфоне можно сделать скриншот фото и загрузить скриншот, или в Настройки → Камера → Форматы выбрать «Наиболее совместимый».");
  return done;
}
async function uploadPhotos(compId, files, label) {
  try {
    var added = await uploadFiles(files, label, compId), c = cc(compId);
    if (added.length && c) { await save(sb.from("comps").update({photos: (c.photos || []).concat(added)}).eq("id", compId)); return; }
  } catch (e) { console.error(e); }
  render(); // в любом случае возвращаем кнопку в обычный вид
}
async function uploadGallery(files, label) {
  try {
    var paths = await uploadFiles(files, label, "gallery");
    if (paths.length) { await save(sb.from("gallery").insert(paths.map(function (p) { return {path: p}; }))); return; }
  } catch (e) { console.error(e); }
  render();
}
// Все фото для галереи: сначала из галереи, потом с соревнований (новые сверху).
function galleryList() {
  var out = gallery.map(function (g) { return {url: photoUrl(g.path), id: g.id, path: g.path}; });
  comps.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (c) {
    (c.photos || []).forEach(function (p) { out.push({url: photoUrl(p), comp: c.name}); });
  });
  return out;
}

// ---------- Отрисовка ----------
function busy() { var a = document.activeElement; return a && ($("main").contains(a) || $("sheet").contains(a)) && (a.tagName === "INPUT" || a.tagName === "SELECT"); }
function seasonSel() { return '<select data-c="ss">' + seasons().map(function (s) { return '<option' + (s === season ? " selected" : "") + ' value="' + s + '">Сезон ' + s + '</option>'; }).join("") + '</select>'; }
function kidOpts() { return kids.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.name) + '</option>'; }).join(""); }
// Выбор в «добавить результат» запоминается для каждого соревнования, чтобы не сбрасывался после «+».
var selR = {};
function freeKids(c) { return kids.filter(function (k) { return !(c.results || {}).hasOwnProperty(k.id); }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ru"); }); }
function resultRow(c) {
  var free = freeKids(c), s = selR[c.id] || {};
  if (!free.length) return '<p class="mut">Все ученики уже добавлены в это соревнование.</p>';
  if (!free.some(function (k) { return k.id === s.k; })) s.k = free[0].id;
  selR[c.id] = s;
  var places = [["1", "1 место"], ["2", "2 место"], ["3", "3 место"], ["0", "Участие"]];
  return '<div class="row"><select data-r="k' + esc(c.id) + '">' + free.map(function (k) { return '<option value="' + esc(k.id) + '"' + (k.id === s.k ? " selected" : "") + '>' + esc(k.name) + '</option>'; }).join("") + '</select>' +
    '<select data-r="p' + esc(c.id) + '" style="max-width:120px">' + places.map(function (p) { return '<option value="' + p[0] + '"' + (String(s.p || "1") === p[0] ? " selected" : "") + '>' + p[1] + '</option>'; }).join("") + '</select>' +
    '<button data-a="addres" data-c="' + esc(c.id) + '">+</button></div>';
}

function rankedFor(s) {
  var arr = kids.map(function (k) { return {k: k, t: total(k, s)}; }).sort(function (a, b) { return b.t - a.t || String(a.k.name).localeCompare(String(b.k.name)); });
  // Места без пропусков: 1, 2, 2, 3 (у кого поровну баллов — одно место, следующее идёт по порядку)
  var r = 0, pv = null;
  return arr.map(function (x) { if (x.t !== pv) { r++; pv = x.t; } return {k: x.k, t: x.t, r: r}; });
}
// Пьедестал 2 — 1 — 3 для первых трёх учеников с баллами
function podium(top) {
  if (!top.length) return "";
  var slot = function (x, cls) {
    if (!x) return '<div class="pc ' + cls + ' empty"></div>';
    return '<div class="pc ' + cls + '" data-a="open" data-k="' + esc(x.k.id) + '"><div class="av r' + x.r + '">' + esc(ini(x.k.name)) + '</div><div class="pn">' + esc(x.k.name) + '</div><div class="pp" data-n="' + x.t + '">' + x.t + '</div><div class="ped r' + x.r + '"><span>' + x.r + '</span></div></div>';
  };
  return '<div class="pod">' + slot(top[1], "p2") + slot(top[0], "p1") + slot(top[2], "p3") + '</div>';
}
// Защита от ошибки с годом: дата не из выбранного сезона — спрашиваем.
function dateOkForSeason(dt) {
  var ds = seasonOf(dt);
  if (ds === season) return true;
  return confirm("Дата " + fmtDate(dt) + " относится к сезону " + ds + (isArchive(ds) ? " (архив)" : "") + ", а сейчас выбран сезон " + season + ".\n\nПроверьте год. Всё равно сохранить с этой датой?");
}
function archiveNote() { return '<div class="card arch"><h3>🗂 Сезон ' + season + ' — архив</h3><p class="mut">Соревнования этого сезона сохранены на память: места и фото есть, а баллы в рейтинг не начисляются.</p></div>'; }
function vR() {
  if (isArchive(season)) return seasonSel() + archiveNote() + '<button class="btn o" style="width:100%" data-a="tab" data-t="h">Смотреть соревнования сезона →</button>';
  var h = seasonSel(), ranked = rankedFor(season);
  var top = ranked.filter(function (x, i) { return i < 3 && x.t > 0; });
  h += podium(top);
  ranked.slice(top.length).forEach(function (x) { h += '<div class="card k" data-a="open" data-k="' + esc(x.k.id) + '"><div class="rank ' + (x.r <= 3 && x.t > 0 ? "r" + x.r : "") + '">' + x.r + '</div><div class="nm">' + esc(x.k.name) + '</div><div class="pt" data-n="' + x.t + '">' + x.t + '</div></div>'; });
  if (!kids.length) h += '<p class="mut">' + (canEdit ? "Добавьте первого ученика ниже." : "Список пока пуст.") + '</p>';
  if (canEdit) {
    h += '<div class="card"><h3>Добавить ученика</h3><div class="row"><input id="nk" placeholder="Имя и фамилия"><button data-a="addkid">Добавить</button></div></div>';
    var fld = function (f, label) { return '<label class="fld"><span>' + label + '</span><input type="number" data-f="' + f + '"></label>'; };
    h += '<div class="card"><h3>Баллы</h3><div class="row">' + fld("p1", "🥇 1 место") + fld("p2", "🥈 2 место") + fld("p3", "🥉 3 место") + '</div>' +
      '<div class="row">' + fld("part", "Участие") + fld("month", "Месяц без пропусков") + '</div></div>' +
      '<div class="card"><h3>О школе</h3><div class="row">' + fld("since", "Год открытия школы (на сайте: «с … года»)") + '</div></div>';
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
    // Оплата за месяц — только для тренера
    var pay = payments[jm] || {}, paid = kids.filter(function (k) { return pay[k.id] != null; });
    var sum = paid.reduce(function (a, k) { return a + (+pay[k.id] || 0); }, 0), mm = +jm.slice(5, 7);
    h += '<div class="card"><h3>💰 Оплата за месяц <span class="mut">(видите только вы)</span></h3><input type="month" data-c="jm" value="' + jm + '">' +
      '<div class="paysum"><div><b>' + paid.length + ' из ' + kids.length + '</b><span>оплатили за ' + MONTHS_N[mm - 1].toLowerCase() + '</span></div><div><b>' + money(sum) + ' ₸</b><span>собрано</span></div></div>' +
      '<label class="chk"><input type="checkbox" data-c="onlydebt"' + (onlyDebt ? " checked" : "") + '> Показать только не оплативших (' + (kids.length - paid.length) + ')</label>' +
      kids.filter(function (k) { return !onlyDebt || pay[k.id] == null; }).map(function (k) {
        var on = pay[k.id] != null;
        return '<div class="j"><span>' + esc(k.name) + '</span><button class="paybtn' + (on ? " on" : "") + '" data-a="pay" data-k="' + esc(k.id) + '">' + (on ? "✓ Оплачено" : "Не оплачено") + '</button></div>';
      }).join("") + '<p class="mut">Нажмите на кнопку, чтобы отметить оплату или снять отметку. Сумма берётся из цены абонемента (' + money(prices.price) + ' ₸).</p></div>';
  }
  h += '<div class="card"><h3>Итоги за месяц</h3><input type="month" data-c="jm" value="' + jm + '"><table><tr><th>Ученик</th><th>Был</th><th>Проп.</th><th>Болел</th></tr>' + kids.map(function (k) { var r = mStat(k, jm); return '<tr><td>' + esc(k.name) + '</td><td>' + r.p + '</td><td>' + r.a + '</td><td>' + r.s + '</td></tr>'; }).join("") + '</table></div>';
  return h;
}
function pl(p) { return p == 1 ? "🥇 1 место" : p == 2 ? "🥈 2 место" : p == 3 ? "🥉 3 место" : "Участие"; }
function vH() {
  var h = seasonSel(), arch = isArchive(season), rng = seasonRange(season);
  if (arch) h += archiveNote();
  // Дата нового соревнования — внутри выбранного сезона (для архива — по умолчанию его последний день)
  var dflt = arch ? rng[1] : today();
  if (canEdit) h += '<div class="card"><h3>Новое соревнование' + (arch ? " в архив " + season : "") + '</h3><input id="cn" placeholder="Название"><div class="row"><input type="date" id="cd" min="' + rng[0] + '" max="' + rng[1] + '" value="' + dflt + '"><button data-a="addcomp">Добавить</button></div>' + (arch ? '<p class="mut">Укажите дату турнира между ' + fmtDate(rng[0]) + ' и ' + fmtDate(rng[1]) + '.</p>' : "") + '</div>';
  var list = comps.filter(function (c) { return c.date && seasonOf(c.date) === season; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  if (!list.length) h += '<p class="mut">В этом сезоне соревнований пока нет.</p>';
  list.forEach(function (c) {
    var res = Object.keys(c.results || {}).sort(function (a, b) { return (c.results[a] || 9) - (c.results[b] || 9); });
    h += '<div class="card"><h3>' + esc(c.name) + '</h3>' + (canEdit
      ? '<label class="cdate mut">Дата: <input type="date" data-c="cdate" data-id="' + esc(c.id) + '" value="' + esc(c.date) + '"></label>'
      : '<div class="mut">' + esc(fmtDate(c.date)) + '</div>');
    if ((c.photos || []).length) h += '<div class="ph">' + c.photos.map(function (p, i) { var u = photoUrl(p); return '<div class="phi"><img loading="lazy" alt="" src="' + esc(u) + '" data-a="zoom" data-c="' + esc(c.id) + '" data-i="' + i + '">' + (canEdit ? '<button class="phx" data-a="delphoto" data-c="' + esc(c.id) + '" data-p="' + esc(p) + '" aria-label="Удалить фото">✕</button>' : "") + '</div>'; }).join("") + '</div>';
    h += res.map(function (id) { var k = kids.find(function (x) { return x.id === id; }); return k ? '<div class="j"><span>' + esc(k.name) + '</span><span>' + pl(c.results[id]) + (canEdit ? ' <button class="x" data-a="rr" data-c="' + esc(c.id) + '" data-k="' + esc(id) + '">✕</button>' : "") + '</span></div>' : ""; }).join("");
    if (canEdit) h += resultRow(c) + '<div class="row"><label class="up">📷 Добавить фото<input type="file" accept="image/*" multiple data-c="photo" data-id="' + esc(c.id) + '"></label><button class="g" data-a="delcomp" data-c="' + esc(c.id) + '">Удалить</button></div>';
    h += '</div>';
  });
  return h;
}
function kidSheet(k) {
  var s = isArchive(season) ? seasonOf(today()) : season, n = bonusN(k, s);
  var h = '<div class="grab"></div><div class="row" style="justify-content:space-between"><h2 style="margin:0">' + esc(k.name) + '</h2><button class="g" data-a="close">Закрыть</button></div><p class="pt">' + total(k, s) + ' баллов · сезон ' + s + '</p>';
  h += '<div class="j"><span>За соревнования</span><b>' + compPts(k, s) + '</b></div><div class="j"><span>Месяцев без пропусков: ' + n + '</span><b>' + n * cfg.month + '</b></div>';
  var ev = seasonEvents(k, s), evSum = ev.reduce(function (a, e) { return a + (+e.points || 0); }, 0);
  // Родители видят только сумму, без причин
  if (ev.length) h += '<div class="j"><span>Дополнительные баллы</span><b>' + (evSum > 0 ? "+" : "") + evSum + '</b></div>';
  if (canEdit) {
    h += '<div class="bonus"><h3>⭐ Баллы от тренера <span class="mut">(причины видите только вы)</span></h3>';
    h += ev.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (e) {
      var p = +e.points || 0;
      return '<div class="j"><span><b class="' + (p < 0 ? "neg" : "posv") + '">' + (p > 0 ? "+" : "") + p + '</b> · ' + esc(fmtDate(e.date)) + (notes[e.id] ? ' · ' + esc(notes[e.id]) : '') + '</span><button class="x" data-a="delbonus" data-k="' + esc(k.id) + '" data-id="' + esc(e.id || "") + '" aria-label="Удалить">✕</button></div>';
    }).join("");
    h += '<div class="row"><input type="number" id="bn-pts" placeholder="Баллы, напр. 3 или -2" style="max-width:150px"><input type="date" id="bn-date" value="' + today() + '"></div>' +
      '<input id="bn-reason" placeholder="За что (видите только вы)"><button data-a="addbonus" data-k="' + esc(k.id) + '" style="width:100%;margin-top:8px">Начислить</button></div>';
  }
  if (canEdit) { var cm = today().slice(0, 7), isPaid = (payments[cm] || {})[k.id] != null;
    h += '<div class="j"><span>Оплата за ' + MONTHS_N[+cm.slice(5, 7) - 1].toLowerCase() + ' <span class="mut">(видите только вы)</span></span><button class="paybtn' + (isPaid ? " on" : "") + '" data-a="pay" data-m="' + cm + '" data-k="' + esc(k.id) + '">' + (isPaid ? "✓ Оплачено" : "Не оплачено") + '</button></div>'; }
  if (canEdit) h += '<button class="g" style="width:100%;margin-top:12px" data-a="delkid" data-k="' + esc(k.id) + '">Удалить ученика</button>';
  return h;
}
function loginSheet() {
  return '<div class="grab"></div><div class="row" style="justify-content:space-between"><h2 style="margin:0">Вход для тренера</h2><button class="g" type="button" data-a="close">Закрыть</button></div>' +
    '<form id="lf"><input type="email" id="le" placeholder="E-mail" autocomplete="username" required><input type="password" id="lp" placeholder="Пароль" autocomplete="current-password" required><p class="err" id="lerr"></p><button type="submit" id="lbtn" style="width:100%">Войти</button></form>';
}
function msg(title, text, retry) { return '<div class="card"><h3>' + title + '</h3><p class="mut">' + text + '</p>' + (retry ? '<button data-a="retry">Повторить</button>' : "") + '</div>'; }

function render() {
  if (busy()) { pend = 1; return; } pend = 0;
  var ss = seasons(); if (ss.indexOf(season) < 0) season = ss[0];
  // Вкладки строятся один раз, чтобы красная «таблетка» плавно переезжала.
  // Вкладка «Заявка» есть только у тренера
  var tdefs = [["r", "Рейтинг"], ["j", "Журнал"], ["h", "История"]].concat(canEdit ? [["z", "Заявка"]] : []);
  TABS = tdefs.map(function (t) { return t[0]; });
  if (TABS.indexOf(tab) < 0) tab = "r";
  if ($("tabs").dataset.k !== TABS.join()) {
    $("tabs").dataset.k = TABS.join();
    $("tabs").innerHTML = '<span class="pill" id="pill"></span>' + tdefs.map(function (t) { return '<button data-a="tab" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join("");
    $("pill").style.width = "calc((100% - " + (8 + 4 * (TABS.length - 1)) + "px) / " + TABS.length + ")";
  }
  $("tabs").querySelectorAll("button").forEach(function (b) { b.classList.toggle("on", b.dataset.t === tab); });
  $("pill").style.transform = "translateX(calc(" + TABS.indexOf(tab) + " * (100% + 4px)))";
  var anim = animNext && !reduceMotion(); animNext = false;
  var main = $("main");
  main.classList.remove("enter");
  var m;
  if (state === "noconfig") m = msg("Сайт ещё не подключён к базе", "Откройте файл config.js и вставьте адрес проекта Supabase и ключ (см. ИНСТРУКЦИЯ.md, шаг 4).");
  else if (state === "badkey") m = msg("Вставлен секретный ключ!", "В config.js вставлен секретный ключ (secret / service_role). Его нельзя показывать на сайте. Замените его на publishable (или anon) ключ и в Supabase сгенерируйте секретный ключ заново.");
  else if (state === "nolib") m = msg("Нет связи", "Не удалось загрузить нужный модуль. Проверьте интернет и обновите страницу.");
  else if (state === "loading") m = '<p class="mut">Загрузка…</p>';
  else if (state === "error") m = msg("Не удалось загрузить данные", "Проверьте интернет и обновите страницу. Если вы тренер и ошибка не проходит — откройте supabase.com: бесплатный проект мог «уснуть», нажмите там Restore.", true);
  else m = tab === "r" ? vR() : tab === "j" ? vJ() : tab === "z" ? vZ() : vH();
  // Сохраняем место прокрутки, чтобы страница не прыгала вверх после сохранения
  var keepY = window.scrollY;
  // В заявке запоминаем прокрутку списка детей и текст поиска, чтобы после галочки ничего не прыгало
  var zl = main.querySelector(".zlist"), zlTop = zl ? zl.scrollTop : 0, zq = $("z-filter") ? $("z-filter").value : "";
  main.innerHTML = m;
  if (!anim && window.scrollY !== keepY) window.scrollTo(0, keepY);
  if (zl && main.querySelector(".zlist")) {
    if (zq) { $("z-filter").value = zq; var q = zq.trim().toLowerCase(); main.querySelectorAll(".zk").forEach(function (el) { el.style.display = !q || el.dataset.n.indexOf(q) >= 0 ? "" : "none"; }); }
    main.querySelector(".zlist").scrollTop = zlTop;
  }
  if (anim) {
    // Блоки появляются по очереди и выезжают с той стороны, куда переключили вкладку.
    main.style.setProperty("--dx", (tabDir * 28) + "px");
    Array.prototype.forEach.call(main.children, function (el, i) { el.style.animationDelay = Math.min(i, 12) * 45 + "ms"; });
    void main.offsetWidth; main.classList.add("enter");
    countUp();
  }
  tabDir = 0;
  $("since").textContent = cfg.since ? " · с " + cfg.since + " года" : "";
  document.querySelectorAll(".since-txt").forEach(function (e) { e.textContent = cfg.since ? ", тренируемся с " + cfg.since + " года" : ""; });
  $("home").classList.toggle("hidden", page !== "h");
  $("students").classList.toggle("hidden", page !== "s");
  $("revpage").classList.toggle("hidden", page !== "r");
  $("m-h").classList.toggle("on", page === "h");
  $("m-s").classList.toggle("on", page === "s");
  $("m-r").classList.toggle("on", page === "r");
  renderHome();
  onScroll();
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
  var key = loginOpen && !user ? "login" : k ? "k" : "";
  if (key === "login") { if (lastSheet !== "login") $("sheet").innerHTML = loginSheet(); }
  else if (key === "k") $("sheet").innerHTML = kidSheet(k);
  if (!key) loginOpen = false;
  lastSheet = key;
  $("modal").classList.toggle("open", !!key);
  renderLb();
}

// ---------- Главная: топ-3 и галерея ----------
var lastHome = "";
// ---------- Отзывы ----------
function revCard(r) {
  var n = Math.max(1, Math.min(5, +r.stars || 5));
  return '<div class="rc"><div class="rh"><div class="ra">' + esc(ini(r.name)) + '</div><div><div class="rn">' + esc(r.name) + '</div><div class="rd">' + esc(fmtDate(r.date)) + '</div></div></div>' +
    '<div class="rst" aria-label="' + n + ' из 5">' + "★★★★★".slice(0, n) + '<span style="opacity:.25">' + "★★★★★".slice(n) + '</span></div>' +
    '<p class="rt">' + esc(r.text) + '</p><span class="rsrc">Отзыв с 2ГИС</span>' +
    (canEdit ? '<button class="phx" data-a="delrev" data-id="' + esc(r.id) + '" aria-label="Удалить отзыв">✕</button>' : "") + '</div>';
}
function renderReviews() {
  var key = JSON.stringify([reviews, canEdit]);
  if (key !== lastRev) {
    lastRev = key;
    $("homerev-sec").classList.toggle("hidden", !reviews.length);
    $("homerev").innerHTML = '<div class="revs">' + reviews.slice(0, 6).map(revCard).join("") + '</div>';
    var avg = reviews.length ? reviews.reduce(function (a, r) { return a + (+r.stars || 5); }, 0) / reviews.length : 0;
    $("rsum").innerHTML = reviews.length ? '<b>' + avg.toFixed(1).replace(".", ",") + ' ★</b><span>' + reviews.length + ' ' + plural(reviews.length, "отзыв", "отзыва", "отзывов") + ' родителей</span>' : "";
    $("revlist").innerHTML = reviews.length ? reviews.map(revCard).join("") : '<p class="mut">Отзывы скоро появятся.</p>';
  }
  if (lastRevAdd !== canEdit) {
    lastRevAdd = canEdit;
    $("revadd").innerHTML = canEdit ? '<div class="card radd"><h3>⚡ Быстрый перенос из 2ГИС (видите только вы)</h3>' +
      '<p class="mut">1) Откройте страницу отзывов в 2ГИС на компьютере. 2) Нажмите Ctrl+A, затем Ctrl+C. 3) Щёлкните в поле ниже и нажмите Ctrl+V.</p>' +
      '<textarea id="gis-raw" placeholder="Вставьте сюда всю страницу 2ГИС"></textarea>' +
      '<button data-a="gisparse" style="width:100%;margin-top:8px">Найти отзывы</button><div id="gis-res"></div></div>' +
      '<div class="card radd"><h3>Добавить один отзыв вручную</h3>' +
      '<input id="ra-name" placeholder="Имя родителя, например: Айгерим К.">' +
      '<div class="row"><select id="ra-stars"><option value="5">★★★★★ 5</option><option value="4">★★★★ 4</option><option value="3">★★★ 3</option><option value="2">★★ 2</option><option value="1">★ 1</option></select><input id="ra-date" type="date" value="' + today() + '"></div>' +
      '<textarea id="ra-text" placeholder="Вставьте текст отзыва из 2ГИС"></textarea>' +
      '<button data-a="addrev" style="width:100%;margin-top:8px">Добавить отзыв</button></div>' : "";
  }
}
// Быстрый импорт: тренер копирует всю страницу отзывов 2ГИС (Ctrl+A, Ctrl+C) и вставляет сюда.
// Каждый отзыв на 2ГИС выглядит так: имя → «N отзывов» → дата → текст → «Читать целиком» → «Полезно?».
var DATE_RE = /^(сегодня|вчера|\d{1,2}\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(\s+\d{4})?)/i;
function gisDate(s) {
  var d = new Date(); s = s.toLowerCase();
  if (/^вчера/.test(s)) d.setDate(d.getDate() - 1);
  var m = s.match(/^(\d{1,2})\s+(\S+)(?:\s+(\d{4}))?/);
  if (m && MONTHS.indexOf(m[2]) >= 0) d = new Date(+(m[3] || d.getFullYear()), MONTHS.indexOf(m[2]), +m[1]);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// «Alina Zhurabekova» → «Alina Z.» (только имя и первая буква фамилии)
function shortName(n) {
  var p = n.replace(/[ㅤ​ ]/g, " ").replace(/\s+\.$/, "").trim().split(/\s+/);
  var isWord = function (w) { return /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(w); };
  if (!isWord(p[0])) return p.join(" ");
  return p.length > 1 && isWord(p[1]) ? p[0] + " " + p[1].charAt(0).toUpperCase() + "." : p[0];
}
function parseGis(raw) {
  var out = [], L = raw.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean), starts = [];
  // Начало отзыва: строка «N отзывов», за ней дата
  for (var i = 1; i < L.length - 1; i++) if (/^\d+\s+отзыв(а|ов)?$/i.test(L[i]) && DATE_RE.test(L[i + 1])) starts.push(i);
  starts.forEach(function (at, k) {
    var end = k + 1 < starts.length ? starts[k + 1] - 1 : L.length, body = [];
    for (var j = at + 2; j < end; j++) {
      if (/^(Полезно\?|Карта)$/i.test(L[j])) break;
      if (/^(Читать целиком|\d+|Ответ организации.*)$/i.test(L[j])) continue;
      body.push(L[j]);
    }
    // Кружок с инициалами следующего автора (например «ЮВ») — не часть текста
    if (k + 1 < starts.length && body.length && /^[A-ZА-ЯЁӘҒҚҢӨҰҮҺІ]{1,2}$/.test(body[body.length - 1])) body.pop();
    var text = body.join("\n").trim();
    if (text) out.push({name: shortName(L[at - 1]), stars: 5, date: gisDate(L[at + 1]), text: text});
  });
  // Не добавляем то, что уже есть на сайте
  return out.filter(function (r) { return !reviews.some(function (x) { return x.text.trim() === r.text; }); });
}
var gisFound = [];

function plural(n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; }

var lastPrEdit = null;
function renderPrices() {
  $("pr-price").textContent = money(prices.price);
  $("pr-lessons").textContent = prices.lessons;
  if (lastPrEdit !== canEdit) {
    lastPrEdit = canEdit;
    $("pr-edit").innerHTML = canEdit ? '<div class="card pedit"><h3>Изменить абонемент (видите только вы)</h3><div class="row"><input type="number" min="0" data-pf="price" placeholder="Цена, ₸"><input type="number" min="1" data-pf="lessons" placeholder="Тренировок"></div><p class="mut">Цена в тенге · сколько тренировок в месяц. Сохраняется сразу.</p></div>' : "";
  }
  document.querySelectorAll("[data-pf]").forEach(function (e) { if (document.activeElement !== e) e.value = prices[e.dataset.pf]; });
}
function renderHome() {
  if (state !== "ready") return;
  renderPrices();
  renderReviews();
  var cs = seasonOf(today());
  var top = rankedFor(cs).filter(function (x, i) { return i < 3 && x.t > 0; });
  var gl = galleryList();
  // Перерисовываем, только если что-то изменилось — чтобы анимации не повторялись зря.
  var key = JSON.stringify([top.map(function (x) { return [x.k.id, x.k.name, x.t, x.r]; }), gl.map(function (g) { return g.url; }), canEdit]);
  if (key === lastHome) return;
  lastHome = key;
  $("best-season").textContent = cs;
  var ht = $("hometop");
  ht.innerHTML = top.length ? podium(top) : '<p class="mut ctr">Новый сезон только начался — первые баллы появятся после соревнований.</p>';
  ht.classList.remove("enter"); topPlayed = false;
  if (topSeen) playTop();

  var h = "";
  if (gl.length) h += '<div class="gg">' + gl.map(function (g, i) {
    return '<div class="gi"><img loading="lazy" alt="" src="' + esc(g.url) + '" data-a="gzoom" data-i="' + i + '">' +
      (canEdit && g.id ? '<button class="phx" data-a="delgal" data-id="' + esc(g.id) + '" data-p="' + esc(g.path) + '" aria-label="Удалить фото">✕</button>' : "") + '</div>';
  }).join("") + '</div>';
  else h += '<p class="mut">Скоро здесь появятся фото с тренировок и турниров.</p>';
  if (canEdit) h += '<div class="gadd"><label class="up">📷 Добавить фото в галерею<input type="file" accept="image/*" multiple data-c="galphoto"></label></div>';
  $("gal").innerHTML = h;
}
function playTop() {
  var ht = $("hometop");
  if (topPlayed || !ht.querySelector(".pod")) return;
  topPlayed = true;
  if (reduceMotion()) { ht.classList.add("enter"); return; }
  void ht.offsetWidth; ht.classList.add("enter"); countUp(ht);
}

// «Набегающие» баллы: число растёт от 0 до нужного значения.
function countUp(root) {
  (root || $("main")).querySelectorAll("[data-n]").forEach(function (el) {
    var n = +el.dataset.n; if (!n) return;
    var t0 = performance.now(), dur = 900;
    el.textContent = "0";
    (function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      el.textContent = Math.round(n * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  });
}

// ---------- Фото на весь экран ----------
// zoom = {c: id соревнования} — фото соревнования; zoom = {gal: true} — вся галерея.
function lbList() {
  if (!zoom) return null;
  if (zoom.gal) { var gl = galleryList(); return {title: "Галерея", urls: gl.map(function (g) { return g.url; }), caps: gl.map(function (g) { return g.comp || ""; })}; }
  var c = cc(zoom.c); return c ? {title: c.name, urls: c.photos.map(photoUrl), caps: []} : null;
}
function renderLb() {
  var lb = $("lb"), L = lbList();
  if (!L || !L.urls.length) { zoom = null; lastLb = ""; lb.classList.remove("open"); return; }
  zoom.i = Math.max(0, Math.min(L.urls.length - 1, zoom.i));
  var key = L.title + ":" + zoom.i + ":" + L.urls.length;
  if (key === lastLb) return;
  lastLb = key;
  var n = L.urls.length;
  lb.innerHTML = '<img class="lbi' + (zoom.d > 0 ? " from-r" : zoom.d < 0 ? " from-l" : "") + '" alt="" src="' + esc(L.urls[zoom.i]) + '">' +
    '<div class="lbc">' + esc(L.caps[zoom.i] || L.title) + (n > 1 ? " · " + (zoom.i + 1) + " / " + n : "") + '</div>' +
    '<button class="lbx" data-a="lbclose" aria-label="Закрыть">✕</button>' +
    (n > 1 ? '<button class="lbn prev" data-a="lbprev" aria-label="Назад">‹</button><button class="lbn next" data-a="lbnext" aria-label="Вперёд">›</button>' : "");
  lb.classList.add("open");
}
function stepLb(d) {
  var L = lbList(); if (!L) return;
  var i = zoom.i + d; if (i < 0 || i >= L.urls.length) return;
  zoom.i = i; zoom.d = d; renderLb();
}
function closeLb() { zoom = null; renderLb(); }
function setTab(t) {
  if (t === tab) return;
  tabDir = TABS.indexOf(t) > TABS.indexOf(tab) ? 1 : -1;
  tab = t; animNext = true; render();
}
function closeModal() {
  var a = document.activeElement; if (a && $("sheet").contains(a)) a.blur();
  openId = null; loginOpen = false; render(); }
function cc(id) { return comps.find(function (c) { return c.id === id; }); }

// ---------- Нажатия ----------
document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-a]");
  if (!b) { if (e.target.id === "modal") closeModal(); else if (e.target.id === "lb") closeLb(); return; }
  var a = b.dataset.a, d = b.dataset;
  if (a === "home") { e.preventDefault(); if (location.hash) history.pushState(null, "", location.pathname + location.search); route(); window.scrollTo(0, 0); return; }
  if (a === "buy") { openWA("Здравствуйте! Хочу оформить абонемент TOLEUKHANOV TEAM на месяц: " + prices.lessons + " тренировок, " + money(prices.price) + " ₸.\nИмя ребёнка: "); return; }
  if (a === "family") { openWA("Здравствуйте! Хочу узнать про семейную скидку в TOLEUKHANOV TEAM. У нас занимаются (или хотят заниматься) дети: "); return; }
  if (a === "copykaspi") {
    var num = "+7 775 706 85 48", done = function () { b.textContent = "Номер скопирован ✓"; setTimeout(function () { b.textContent = "Скопировать номер"; }, 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(num).then(done, function () { prompt("Номер для Kaspi-перевода:", num); });
    else prompt("Номер для Kaspi-перевода:", num);
    return;
  }
  if (a === "gzoom") { zoom = {gal: true, i: +d.i, d: 0}; renderLb(); return; }
  if (a === "tab") { setTab(d.t); return; }
  if (a === "open") { openId = d.k; render(); return; }
  if (a === "close") { closeModal(); return; }
  if (a === "zoom") { zoom = {c: d.c, i: +d.i, d: 0}; renderLb(); return; }
  if (a === "lbclose") { closeLb(); return; }
  if (a === "lbprev") { stepLb(-1); return; }
  if (a === "lbnext") { stepLb(1); return; }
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
  else if (a === "zall") { kids.forEach(function (k) { Z.sel[k.id] = true; }); zSave(); render(); }
  else if (a === "znone") { Z.sel = {}; zSave(); render(); }
  else if (a === "zdocx") { makeDocx(b); }
  else if (a === "addbonus") {
    var bk = kids.find(function (x) { return x.id === d.k; }), pts = parseInt($("bn-pts").value, 10), bdate = $("bn-date").value || today(), reason = $("bn-reason").value.trim();
    if (!bk) return;
    if (!pts) { alert("Впишите количество баллов, например 3 или -2."); return; }
    if (isArchive(seasonOf(bdate))) { alert("Эта дата в архивном сезоне " + seasonOf(bdate) + " — там баллы не считаются. Выберите дату текущего сезона."); return; }
    var nid = uid(), evs = (bk.events || []).concat([{id: nid, date: bdate, points: pts}]);
    b.disabled = true;
    (async function () {
      if (reason) {
        var nr = await sb.from("bonus_notes").insert({id: nid, kid_id: bk.id, reason: reason});
        if (nr.error) { b.disabled = false; alert("Не удалось сохранить причину." + (/bonus_notes/.test(nr.error.message) ? "\nЗапустите в Supabase файл обновление-бонусы.sql" : "\n" + nr.error.message)); return; }
        notes[nid] = reason;
      }
      await save(sb.from("kids").update({events: evs}).eq("id", bk.id));
    })();
  }
  else if (a === "delbonus") {
    var dk = kids.find(function (x) { return x.id === d.k; });
    if (!dk || !confirm("Удалить эти баллы?")) return;
    var left = (dk.events || []).filter(function (e) { return (e.id || "") !== d.id; });
    save(sb.from("kids").update({events: left}).eq("id", dk.id));
    if (d.id) sb.from("bonus_notes").delete().eq("id", d.id).then(function () {});
  }
  else if (a === "pay") {
    // Отмечаем сразу на экране, потом сохраняем в базу.
    var pmon = d.m || jm, pmap = payments[pmon] = Object.assign({}, payments[pmon] || {}), was = pmap[d.k] != null;
    if (was) delete pmap[d.k]; else pmap[d.k] = prices.price;
    render();
    var q = was ? sb.from("payments").delete().eq("month", pmon).eq("kid_id", d.k)
                : sb.from("payments").upsert({month: pmon, kid_id: d.k, amount: prices.price});
    q.then(function (r) { if (r.error) { console.error(r.error); alert("Не удалось сохранить оплату." + (/payments/.test(r.error.message) ? "\nЗапустите в Supabase файл обновление-оплата.sql" : "")); reload(); } });
  }
  else if (a === "addcomp") {
    var nm = $("cn").value.trim(), dt = $("cd").value;
    if (!nm || !dt) { alert("Впишите название и дату."); return; }
    if (!dateOkForSeason(dt)) return;
    save(sb.from("comps").insert({name: nm, date: dt}));
  }
  else if (a === "addres") {
    var c = cc(d.c), ks = document.querySelector('[data-r="k' + d.c + '"]'), ps = document.querySelector('[data-r="p' + d.c + '"]');
    if (c && ks && ks.value) {
      var kid = ks.value, p = +ps.value, r = Object.assign({}, c.results); r[kid] = p;
      // Сразу ставим в списке следующего по алфавиту ребёнка, место оставляем как было
      var free = freeKids(c), ix = free.findIndex(function (k) { return k.id === kid; }), next = free[ix + 1] || free[ix - 1];
      selR[c.id] = {k: next ? next.id : null, p: String(p)};
      c.results = r; render(); // показываем сразу, не дожидаясь базы
      save(sb.from("comps").update({results: r}).eq("id", c.id));
    }
  }
  else if (a === "rr") { var c2 = cc(d.c); if (c2) { var r2 = Object.assign({}, c2.results); delete r2[d.k]; save(sb.from("comps").update({results: r2}).eq("id", c2.id)); } }
  else if (a === "delphoto") {
    var c3 = cc(d.c);
    if (c3 && confirm("Удалить это фото?")) {
      save(sb.from("comps").update({photos: c3.photos.filter(function (x) { return x !== d.p; })}).eq("id", c3.id));
      if (!/^https?:/.test(d.p)) sb.storage.from(BUCKET).remove([d.p]);
    }
  }
  else if (a === "addrev") {
    var rn = $("ra-name").value.trim(), rt = $("ra-text").value.trim();
    if (!rn || !rt) { alert("Впишите имя и текст отзыва."); return; }
    save(sb.from("reviews").insert({name: rn, stars: +$("ra-stars").value, date: $("ra-date").value || today(), text: rt}));
    $("ra-name").value = ""; $("ra-text").value = "";
  }
  else if (a === "gisparse") {
    gisFound = parseGis($("gis-raw").value);
    $("gis-res").innerHTML = gisFound.length
      ? '<p><b>Найдено новых отзывов: ' + gisFound.length + '</b></p>' + gisFound.map(function (r) { return '<div class="j"><span>' + esc(r.name) + '</span><span class="mut">' + esc(fmtDate(r.date)) + '</span></div>'; }).join("") +
        '<button data-a="gisadd" style="width:100%;margin-top:10px">Добавить все (' + gisFound.length + ')</button>'
      : '<p class="err">Новых отзывов не нашлось. Проверьте, что скопирована именно вкладка «Отзывы» в 2ГИС, или они уже добавлены.</p>';
  }
  else if (a === "gisadd") {
    if (!gisFound.length) return;
    b.disabled = true; b.textContent = "Добавляю…";
    // Сохраняем порядок как в 2ГИС (первый — сверху)
    var now = Date.now(), batch = gisFound.map(function (r, i) { return Object.assign({}, r, {created_at: new Date(now - i * 1000).toISOString()}); });
    gisFound = [];
    save(sb.from("reviews").insert(batch)).then(function () { $("gis-raw").value = ""; $("gis-res").innerHTML = '<p><b>Готово! Добавлено отзывов: ' + batch.length + '</b></p>'; });
  }
  else if (a === "delrev") { if (confirm("Удалить этот отзыв с сайта?")) save(sb.from("reviews").delete().eq("id", d.id)); }
  else if (a === "delgal") {
    if (confirm("Удалить это фото из галереи?")) {
      save(sb.from("gallery").delete().eq("id", d.id));
      sb.storage.from(BUCKET).remove([d.p]);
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
  if (c === "ss") { season = t.value; animNext = true; t.blur(); render(); }
  else if (c === "jd") { jd = t.value || today(); render(); }
  else if (c === "jm") { jm = t.value || jm; t.blur(); render(); }
  else if (c === "onlydebt") { onlyDebt = t.checked; t.blur(); render(); }
  // ---- Заявка ----
  else if (c === "zset") { Z[t.dataset.k] = t.value.trim() || (t.dataset.k === "date" ? today() : ""); zSave(); t.blur(); render(); }
  else if (c === "zsel") { if (t.checked) Z.sel[t.dataset.id] = true; else delete Z.sel[t.dataset.id]; zSave(); t.blur(); render(); }
  else if (c === "zd" && canEdit) {
    var zid = t.dataset.id, zf = t.dataset.zf, raw = t.value.trim(), zv;
    if (zf === "weight") zv = raw === "" ? null : parseFloat(raw.replace(",", "."));
    else if (zf === "kyu") zv = raw === "" ? null : parseInt(raw, 10);
    else zv = raw === "" ? null : raw;
    if (zv !== null && typeof zv === "number" && isNaN(zv)) { alert("Введите число."); return; }
    // Дата рождения: пока год вводится (0002, 0020…), ничего не делаем — ждём полный год
    if (zf === "birth" && zv) { var by = +zv.slice(0, 4); if (by < 1990 || by > new Date().getFullYear()) return; }
    var row = Object.assign({kid_id: zid, birth: null, weight: null, kyu: null, gender: null, category: null}, details[zid] || {});
    row[zf] = zv; delete row.updated_at; details[zid] = row;
    sb.from("kid_details").upsert(row).then(function (r) {
      if (r.error) { console.error(r.error); alert("Не удалось сохранить." + (/kid_details/.test(r.error.message) ? "\nЗапустите в Supabase файл обновление-заявки.sql" : "\n" + r.error.message)); }
    });
    // Возраст и подсказку обновляем прямо на месте, без перерисовки — чтобы не сбивать ввод
    var zrow = t.closest(".zrow");
    if (zrow) {
      var zd2 = details[zid], zage = ageOn(zd2.birth, Z.date), box = zrow.querySelector(".zage"), catIn = zrow.querySelector('[data-zf="category"]');
      if (box) { box.textContent = zage !== "" ? zage : "—"; box.classList.toggle("empty", zage === ""); }
      if (catIn) catIn.placeholder = catHint(zage, zd2.gender);
    }
  }
  else if (c === "cdate" && canEdit) {
    var cc1 = cc(t.dataset.id), nd = t.value;
    if (!cc1 || !nd || nd === cc1.date) return;
    var yy = +nd.slice(0, 4); if (yy < 2000 || yy > 2100) return; // год ещё вводится

    var ns = seasonOf(nd);
    if (!confirm("Поменять дату «" + cc1.name + "» на " + fmtDate(nd) + "?\nСоревнование будет в сезоне " + ns + (isArchive(ns) ? " (архив, без баллов)" : "") + ".")) { t.value = cc1.date; return; }
    t.blur();
    if (ns !== season) { season = ns; } // переходим в сезон, куда переехало соревнование
    save(sb.from("comps").update({date: nd}).eq("id", cc1.id));
  }
  else if (t.dataset.r) { var rid = t.dataset.r.slice(1); selR[rid] = selR[rid] || {}; selR[rid][t.dataset.r.charAt(0)] = t.value; }
  else if (c === "photo" && t.files.length && canEdit) { var files = Array.prototype.slice.call(t.files); t.blur(); uploadPhotos(t.dataset.id, files, t.parentNode); }
  else if (c === "galphoto" && t.files.length && canEdit) { var gf = Array.prototype.slice.call(t.files); t.blur(); uploadGallery(gf, t.parentNode); }
  else if (t.dataset.pf && canEdit) {
    var v = Math.round(+t.value || 0); if (v <= 0) { renderPrices(); return; }
    prices[t.dataset.pf] = v; renderPrices();
    save(sb.from("config").upsert({id: "prices", data: prices}));
  }
  else if (t.dataset.f && canEdit) {
    cfg[t.dataset.f] = t.dataset.f === "since" ? t.value.trim() : (+t.value || 0);
    save(sb.from("config").upsert({id: "points", data: cfg}));
  }
});

// Запись на пробное: открываем WhatsApp тренера с готовым сообщением.
document.addEventListener("submit", function (e) {
  if (e.target.id !== "sf") return;
  e.preventDefault();
  var name = $("sf-name").value.trim(), age = $("sf-age").value.trim();
  var text = "Здравствуйте! Хочу записать ребёнка на пробное занятие в TOLEUKHANOV TEAM.\nИмя ребёнка: " + name + "\nВозраст: " + age;
  openWA(text);
});

document.addEventListener("submit", async function (e) {
  if (e.target.id !== "lf") return;
  e.preventDefault();
  $("lbtn").disabled = true; $("lerr").textContent = "";
  var r = await sb.auth.signInWithPassword({email: $("le").value.trim(), password: $("lp").value});
  if (r.error) {
    $("lerr").textContent = /invalid/i.test(r.error.message) ? "Неверный e-mail или пароль" : /fetch|network/i.test(r.error.message) ? "Нет связи с базой. Проверьте интернет." : "Ошибка входа: " + r.error.message;
    $("lbtn").disabled = false; return;
  }
  if (document.activeElement) document.activeElement.blur();
  loginOpen = false; render();
});

// Поиск ребёнка в заявке — без перерисовки, просто прячем лишних
document.addEventListener("input", function (e) {
  if (e.target.id !== "z-filter") return;
  var q = e.target.value.trim().toLowerCase();
  document.querySelectorAll(".zk").forEach(function (el) { el.style.display = !q || el.dataset.n.indexOf(q) >= 0 ? "" : "none"; });
});

document.addEventListener("keydown", function (e) {
  if (zoom) { if (e.key === "Escape") closeLb(); else if (e.key === "ArrowLeft") stepLb(-1); else if (e.key === "ArrowRight") stepLb(1); return; }
  if (e.key === "Escape" && $("modal").classList.contains("open")) closeModal();
});

// ---------- Свайпы ----------
// Влево/вправо по странице — соседняя вкладка; вниз по окну ученика — закрыть; в фото — листать / вниз закрыть.
var touch = null;
document.addEventListener("touchstart", function (e) {
  if (e.touches.length !== 1) { touch = null; return; }
  touch = {x: e.touches[0].clientX, y: e.touches[0].clientY, el: e.target};
}, {passive: true});
document.addEventListener("touchend", function (e) {
  if (!touch) return;
  var dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y, el = touch.el;
  touch = null;
  var ax = Math.abs(dx), ay = Math.abs(dy);
  if (zoom) { if (ax > 50 && ax > ay) stepLb(dx < 0 ? 1 : -1); else if (dy > 90 && ay > ax) closeLb(); return; }
  if ($("modal").classList.contains("open")) { if ($("sheet").contains(el) && dy > 90 && ay > 1.5 * ax && $("sheet").scrollTop <= 0) closeModal(); return; }
  if (!$("main").contains(el) || el.closest("input,select,textarea,table,.ph")) return;
  if (ax > 70 && ax > 2 * ay) { var i = TABS.indexOf(tab) + (dx < 0 ? 1 : -1); if (i >= 0 && i < TABS.length) setTab(TABS[i]); }
}, {passive: true});
document.addEventListener("focusout", function () { setTimeout(function () { if (pend) render(); }, 150); });

// ---------- Вход и права ----------
async function refreshUser(session) {
  user = session ? session.user : null; canEdit = false;
  if (user) { try { var r = await sb.rpc("is_admin"); canEdit = r.data === true; } catch (e) { console.error(e); } }
  await loadPayments();
  render();
}

// ---------- Запуск ----------
function looksSecret(key) {
  if (/^sb_secret_/.test(key)) return true;
  try { return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role"; } catch (e) { return false; }
}
// ---------- Страницы, шапка, появление при прокрутке ----------
function route() {
  var h = location.hash.replace("#", "");
  var np = h === "students" ? "s" : h === "reviews" ? "r" : "h";
  if (np !== page) {
    page = np;
    if (page === "s") animNext = true;
    render();
    var el = $(page === "s" ? "students" : page === "r" ? "revpage" : "home");
    if (!reduceMotion()) { el.classList.remove("page-in"); void el.offsetWidth; el.classList.add("page-in"); }
    // На главной можно сразу прыгнуть к разделу (например, #signup), иначе — наверх.
    var target = page === "h" && h && document.getElementById(h);
    if (target) setTimeout(function () { target.scrollIntoView({behavior: reduceMotion() ? "auto" : "smooth"}); }, 30);
    else window.scrollTo(0, 0);
    revealCheck();
  }
}
window.addEventListener("hashchange", route);

function onScroll() { $("top").classList.toggle("solid", window.scrollY > 40 || page !== "h"); }
window.addEventListener("scroll", onScroll, {passive: true});

var io = null;
function revealCheck() {
  var els = document.querySelectorAll(".rv:not(.in)");
  if (!io || reduceMotion()) { els.forEach(function (el) { el.classList.add("in"); }); return; }
  els.forEach(function (el) { io.observe(el); });
}
if ("IntersectionObserver" in window) {
  io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      en.target.classList.add("in"); io.unobserve(en.target);
    });
  }, {rootMargin: "0px 0px -8% 0px", threshold: 0.12});
  // Пьедестал на главной «вырастает», когда до него долистали.
  new IntersectionObserver(function (entries, obs) {
    if (entries[0].isIntersecting) { topSeen = true; playTop(); obs.disconnect(); }
  }, {threshold: 0.35}).observe($("hometop"));
} else { topSeen = true; }

page = location.hash === "#students" ? "s" : location.hash === "#reviews" ? "r" : "h";
onScroll(); revealCheck();

// Демо с выдуманными учениками — только при просмотре на своём компьютере (http://localhost:8765/?demo).
function demo() {
  state = "ready"; cfg = {p1: 4, p2: 3, p3: 2, part: 1, month: 2, since: "2025"};
  sb = {storage: {from: function () { return {getPublicUrl: function (p) { return {data: {publicUrl: p}}; }}; }}};
  kids = [["a", "Қасым Ислам"], ["b", "Дана Ким"], ["c", "Ерлан Тұрсын"], ["d", "Айдар Серікұлы"], ["e", "Мирас Ахмет"]].map(function (x) { return {id: x[0], name: x[1], events: []}; });
  comps = [{id: "x", name: "Турнир о памяти Разуваева", date: "2026-11-29", results: {a: 1, b: 2, c: 3, d: 0},
    photos: ["https://picsum.photos/id/1011/1000/700", "https://picsum.photos/id/1012/1000/700", "https://picsum.photos/id/1015/1000/700"]}];
  gallery = [{id: "g1", path: "hero.jpg"}, {id: "g2", path: "https://picsum.photos/id/1025/800/800"}];
  // Выдуманные отзывы только для демо (на сайте будут настоящие из базы).
  reviews = [{id: "r1", name: "Родитель А.", stars: 5, date: "2026-12-02", text: "Демо-отзыв: здесь будет текст из 2ГИС. Карточка показывает имя, дату и звёзды."},
    {id: "r2", name: "Родитель Б.", stars: 5, date: "2026-12-01", text: "Второй демо-отзыв, чуть длиннее, чтобы было видно, как длинный текст аккуратно обрезается на главной странице, а целиком показывается во вкладке «Отзывы». Ещё немного текста для проверки обрезки длинных отзывов на маленьком экране телефона."},
    {id: "r3", name: "Родитель В.", stars: 4, date: "2026-11-28", text: "Третий демо-отзыв."}];
  att = {}; animNext = true; render();
  $("foot").textContent = "Демо-режим: выдуманные данные, база не трогается";
}
(function init() {
  if (location.hostname === "localhost" && /demo/.test(location.search)) { demo(); return; }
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
